import { schema } from "@chatbot-ai/db/schema";
import { verifyAccessJwt } from "@chatbot-ai/shared/access";
import {
  ConversationListQuerySchema,
  CreateConversationSchema,
  type ModelOption,
  UpdateConversationSchema,
} from "@chatbot-ai/shared/schemas";
import { routeAgentRequest } from "agents";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { createAuth, getAppOrigin, isBanned } from "./auth";
import {
  createConversation,
  finishDelete,
  getConversation,
  isOwner,
  listConversations,
  markDeleted,
  retryDeletes,
  updateConversation,
} from "./conversations";
import { loadModels } from "./resolve-model";
import { type Env, version } from "./types";

export { AdminApi } from "./admin-api";
export { ChatAgent } from "./chat-agent";

interface AppEnv {
  Bindings: Env;
  Variables: { db: DrizzleD1Database<typeof schema>; userId: string };
}

const app = new Hono<AppEnv>();

const notFound = (c: Context<AppEnv>) => c.json({ error: "Not found" }, 404);
const invalid = (c: Context<AppEnv>) => c.json({ error: "Invalid request" }, 400);

const readJson = (c: Context<AppEnv>): Promise<unknown> => c.req.json().catch(() => undefined);

app.onError((error, c) => {
  // Database errors can carry the query's values, so log only the name.
  console.error("request.failed", { path: routePath(c), error: error.name });
  return c.json({ error: "Internal server error" }, 500);
});

app.use(async (c, next) => {
  c.set("db", drizzle(c.env.DB, { schema }));
  await next();
});

// Cloudflare Access, until the public launch. A deploy without its settings stays closed.
app.use(async (c, next) => {
  if (c.env.ENVIRONMENT !== "local") {
    const { CHAT_POLICY_AUD: audience, TEAM_DOMAIN: teamDomain } = c.env;
    if (!teamDomain || !audience) return c.json({ error: "Access configuration missing" }, 500);
    const token = c.req.header("Cf-Access-Jwt-Assertion");
    if (!(await verifyAccessJwt(token, { teamDomain, audience }))) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }
  await next();
});

// Browsers send cookies with cross-site requests and WebSocket upgrades, but cannot fake Origin.
app.use(async (c, next) => {
  const isUpgrade = c.req.header("Upgrade")?.toLowerCase() === "websocket";
  const changesState = !["GET", "HEAD", "OPTIONS"].includes(c.req.method);
  if ((isUpgrade || changesState) && c.req.header("Origin") !== getAppOrigin(c.env)) {
    return c.json({ error: "Origin not allowed" }, 403);
  }
  await next();
});

const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const session = await createAuth(c.env, c.var.db).api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  if (isBanned(session.user)) return c.json({ error: "Account suspended" }, 403);
  c.set("userId", session.user.id);
  await next();
});

app.get("/api/health", async (c) => {
  const database = await c.env.DB.prepare("SELECT 1")
    .first()
    .then(
      () => "connected",
      () => "error",
    );
  return c.json({
    status: "ok",
    version,
    environment: c.env.ENVIRONMENT || "development",
    database,
  });
});

// The admin plugin also serves its API here. Admin routes belong only in AdminApi (rule 13).
app.all("/api/auth/admin/*", notFound);
app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env, c.var.db).handler(c.req.raw));

app.use("/api/conversations/*", requireUser);

app.post("/api/conversations", async (c) => {
  if (!CreateConversationSchema.safeParse(await readJson(c)).success) return invalid(c);
  return c.json(await createConversation(c.var.db, c.var.userId), 201);
});

app.get("/api/conversations", async (c) => {
  const query = ConversationListQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  return c.json(await listConversations(c.var.db, c.var.userId, query.data));
});

app.get("/api/conversations/:id", async (c) => {
  const conversation = await getConversation(c.var.db, c.var.userId, c.req.param("id"));
  return conversation ? c.json(conversation) : notFound(c);
});

app.patch("/api/conversations/:id", async (c) => {
  const body = UpdateConversationSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const { db, userId } = c.var;
  const id = c.req.param("id");
  const conversation = await updateConversation(db, userId, id, body.data);
  if (conversation) return c.json(conversation);
  // The owner learns that the model was refused. Anyone else sees a missing conversation.
  return (await isOwner(db, userId, id)) ? invalid(c) : notFound(c);
});

app.delete("/api/conversations/:id", async (c) => {
  const { db, userId } = c.var;
  const id = c.req.param("id");
  if (!(await markDeleted(db, userId, id))) return notFound(c);
  try {
    await finishDelete(db, c.env, id);
  } catch (error) {
    // Already gone for the user. The scheduled job clears what is left.
    console.error("conversation.delete.failed", {
      conversationId: id,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
  return c.body(null, 204);
});

app.get("/api/models", requireUser, async (c) => {
  const { rows, settings } = await loadModels(c.var.db);
  const options: ModelOption[] = rows
    .filter(({ enabled }) => enabled)
    .map(({ id, label, description }) => ({
      id,
      label,
      description,
      isDefault: id === settings.default_model_id,
    }));
  return c.json({ models: options });
});

// The chat itself: the WebSocket and the saved messages of one conversation's ChatAgent.
app.all("/agents/*", requireUser, async (c) => {
  const authorize = async (_request: Request, { name }: { name: string }) => {
    if (!(await isOwner(c.var.db, c.var.userId, name))) return notFound(c);
  };
  const response = await routeAgentRequest(c.req.raw, c.env, {
    onBeforeConnect: authorize,
    onBeforeRequest: authorize,
  });
  return response ?? notFound(c);
});

export default {
  fetch: app.fetch,
  async scheduled(_controller, env) {
    const result = await retryDeletes(drizzle(env.DB, { schema }), env);
    if (result.finished || result.failed) console.info("conversation.delete.retried", result);
  },
} satisfies ExportedHandler<Env>;
