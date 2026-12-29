import { schema } from "@chatbot-ai/db/schema";
import {
  ConversationListQuerySchema,
  CreateAgentSchema,
  CreateConversationSchema,
  CreateKnowledgeBaseSchema,
  CreateProjectSchema,
  DeleteAccountSchema,
  DeleteProjectQuerySchema,
  MAX_AGENTS,
  MAX_PROJECTS,
  type ModelOption,
  NEEDS_ACCOUNT,
  RenameKnowledgeBaseSchema,
  type SignInOptions,
  UpdateAgentSchema,
  UpdateConversationSchema,
  UpdateMemorySchema,
  UpdateProjectSchema,
  UploadDocumentQuerySchema,
  UploadQuerySchema,
} from "@chatbot-ai/shared/schemas";
import { routeAgentRequest } from "agents";
import { type DrizzleD1Database, drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { verifyAccessJwt } from "./access";
import { clearOldSessions, deleteAccount, exportAccount } from "./account";
import { createAgent, deleteAgent, getAgent, listAgents, ownsAgent, updateAgent } from "./agents";
import { sendAlert } from "./alerts";
import { allowsSignUps, createAuth, getAppOrigin, hasTurnstile, isBanned } from "./auth";
import {
  clearConversations,
  createConversation,
  finishDelete,
  getConversation,
  isOwner,
  listConversations,
  markDeleted,
  retryDeletes,
  updateConversation,
} from "./conversations";
import { deleteUnsentFile, FileRefusedError, getFile, removeUnsentFiles, saveFile } from "./files";
import { mayStartGuest, moveGuest, removeIdleGuests } from "./guests";
import { addSecurityHeaders } from "./headers";
import { checkModels } from "./health";
import {
  clearKnowledgeBases,
  createKnowledgeBase,
  DocumentRefusedError,
  deleteDocument,
  deleteKnowledgeBase,
  getKnowledgeBase,
  getPassage,
  indexDocument,
  listKnowledgeBases,
  ownsKnowledgeBase,
  renameKnowledgeBase,
  resumeDocuments,
  retryDocument,
  retryKnowledgeDeletes,
  saveDocument,
} from "./knowledge";
import { log } from "./log";
import {
  clearProjects,
  createProject,
  deleteProjectMemory,
  finishProjectDelete,
  getProject,
  listProjectMemories,
  listProjects,
  markProjectDeleted,
  projectState,
  retryProjectDeletes,
  updateProject,
  updateProjectMemory,
} from "./projects";
import { clearOldRates, mayCreate, mayExport, mayUpload } from "./rate-limit";
import { fileLimits, knowledgeLimits, loadModels } from "./resolve-model";
import { type Env, version } from "./types";
import { cleanUsage, usageLimits } from "./usage";
import { getUserUsage } from "./user-usage";

export { AdminApi } from "./admin-api";
export { ChatAgent } from "./chat-agent";
export { ProjectStore } from "./project-store";

interface AppEnv {
  Bindings: Env;
  Variables: {
    db: DrizzleD1Database<typeof schema>;
    userId: string;
    /** Chats without signing in (#57). Only requireAccount tells the two apart. */
    isGuest: boolean;
    requestId: string;
  };
}

const app = new Hono<AppEnv>();

const notFound = (c: Context<AppEnv>) => c.json({ error: "Not found" }, 404);
const invalid = (c: Context<AppEnv>) => c.json({ error: "Invalid request" }, 400);

const readJson = (c: Context<AppEnv>): Promise<unknown> => c.req.json().catch(() => undefined);

app.onError((error, c) => {
  // Database errors can carry the query's values, so log only the name.
  log.error("request.failed", {
    requestId: c.var.requestId,
    path: routePath(c),
    error: error.name,
  });
  return c.json({ error: "Internal server error" }, 500);
});

app.use(async (c, next) => {
  // Cloudflare sets Cf-Ray itself, so a browser cannot choose it.
  c.set("requestId", c.req.header("Cf-Ray") ?? crypto.randomUUID());
  c.set("db", drizzle(c.env.DB, { schema }));
  await next();
  // The response of a WebSocket upgrade cannot be changed.
  if (c.res.webSocket) return;
  c.header("X-Request-Id", c.var.requestId);
  addSecurityHeaders(c);
});

// Cloudflare Access, until the public launch. A deploy without its settings stays closed.
app.use(async (c, next) => {
  if (c.env.ENVIRONMENT !== "local" && c.env.IS_PUBLIC !== "true") {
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
  c.set("isGuest", session.user.isAnonymous === true);
  await next();
});

/** After requireUser. A guest may chat, and all else needs an account. */
const requireAccount = createMiddleware<AppEnv>(async (c, next) => {
  if (c.var.isGuest) return c.json({ error: NEEDS_ACCOUNT }, 403);
  await next();
});

/** A guest sees an empty list, so the app needs no other path for them, and changes nothing. */
const requireAccountToChange = createMiddleware<AppEnv>(async (c, next) =>
  c.req.method === "GET" ? next() : requireAccount(c, next),
);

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

// Better Auth and its plugins serve many more routes, such as the admin plugin's (rule 13).
// Only what the app uses gets through.
const AUTH_ROUTES = new Set([
  "GET /api/auth/get-session",
  "GET /api/auth/callback/google",
  "GET /api/auth/callback/github",
  "POST /api/auth/sign-in/social",
  "POST /api/auth/sign-in/anonymous",
  "POST /api/auth/sign-out",
]);

app.all("/api/auth/*", async (c) => {
  const route = `${c.req.method} ${new URL(c.req.url).pathname}`;
  if (!AUTH_ROUTES.has(route)) return notFound(c);
  const { settings } = await loadModels(c.var.db);
  if (route === "POST /api/auth/sign-in/anonymous") {
    if (usageLimits(settings).guestMessages <= 0) return notFound(c);
    if (!(await mayStartGuest(c.env, c.req.header("cf-connecting-ip")))) {
      return c.json({ error: "Too many guests from this address today. Please sign in." }, 429);
    }
  }
  return createAuth(c.env, c.var.db, {
    canSignUp: allowsSignUps(c.env, settings),
    onGuestSignIn: (guestId, userId) => moveGuest(c.env, guestId, userId),
  }).handler(c.req.raw);
});

app.get("/api/sign-in-options", async (c) => {
  const { settings } = await loadModels(c.var.db);
  const options: SignInOptions = {
    allowsSignUps: allowsSignUps(c.env, settings),
    turnstileSiteKey: hasTurnstile(c.env) ? (c.env.TURNSTILE_SITE_KEY ?? null) : null,
    guestMessages: Math.max(0, usageLimits(settings).guestMessages),
    showsSignIn: c.env.SHOWS_SIGN_IN === "true",
  };
  return c.json(options);
});

app.use("/api/account/*", requireUser, requireAccount);

app.get("/api/account/export", async (c) => {
  if (!(await mayExport(c.env, c.var.userId))) {
    return c.json({ error: "You can do this 5 times an hour. Please try again later." }, 429);
  }
  return new Response(await exportAccount(c.var.db, c.env, c.var.userId), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": 'attachment; filename="my-chat-data.json"',
      "Cache-Control": "no-store",
    },
  });
});

app.delete("/api/account", async (c) => {
  const body = DeleteAccountSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const deleted = await deleteAccount(c.env, c.var.userId, body.data.email);
  if (!deleted) return c.json({ error: "This is not the address of your account." }, 400);
  // The account is gone. What takes longer goes on after the answer, and the scheduled job
  // finishes whatever is left.
  c.executionCtx.waitUntil(
    Promise.all([
      clearConversations(c.var.db, c.env, deleted.conversations),
      clearProjects(c.var.db, c.env, deleted.projects),
      clearKnowledgeBases(c.var.db, c.env, deleted.knowledgeBases),
    ]),
  );
  return c.body(null, 204);
});

// Only the caller's own usage: the user ID comes from the session, never from the request.
app.get("/api/usage", requireUser, async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await getUserUsage(c.env, c.var.db, c.var.userId));
});

app.use("/api/conversations/*", requireUser);

app.post("/api/conversations", async (c) => {
  const body = CreateConversationSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const { db, userId } = c.var;
  const { agentId, projectId } = body.data;
  if (!(await mayCreate(c.env, userId))) {
    return c.json({ error: "Too many new chats. Please try again later." }, 429);
  }
  const conversation = await createConversation(db, userId, { agentId, projectId });
  if (conversation) return c.json(conversation, 201);
  // Someone else's agent or project looks the same as one that does not exist.
  if (agentId && !(await ownsAgent(db, userId, agentId))) return notFound(c);
  if (projectId) {
    const project = await projectState(db, userId, projectId);
    if (project === "missing") return notFound(c);
    if (project === "archived") {
      return c.json({ error: "This project is archived. Restore it first." }, 409);
    }
  }
  return c.json({ error: "Unauthorized" }, 401);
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
    log.error("conversation.delete.failed", {
      requestId: c.var.requestId,
      conversationId: id,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
  return c.body(null, 204);
});

app.post("/api/conversations/:id/files", async (c) => {
  const query = UploadQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  const { db, userId } = c.var;
  if (c.var.isGuest) return c.json({ error: NEEDS_ACCOUNT }, 403);
  const conversationId = c.req.param("id");
  // Before the body is read, so nobody can make the Worker work for a chat that is not theirs.
  if (!(await isOwner(db, userId, conversationId))) return notFound(c);
  if (!(await mayUpload(c.env, userId))) {
    return c.json({ error: "Too many files. Please try again later." }, 429);
  }
  try {
    const owner = { userId, conversationId };
    const file = await saveFile(db, c.env, owner, query.data.name, c.req.raw.body);
    return file ? c.json(file, 201) : notFound(c);
  } catch (error) {
    if (error instanceof FileRefusedError) return c.json({ error: error.message }, error.status);
    throw error;
  }
});

app.use("/api/files/*", requireUser);

app.get("/api/files/:id", async (c) => {
  const file = await getFile(c.var.db, c.env, c.var.userId, c.req.param("id"));
  return file ?? notFound(c);
});

app.delete("/api/files/:id", async (c) => {
  const isDeleted = await deleteUnsentFile(c.var.db, c.env, c.var.userId, c.req.param("id"));
  return isDeleted ? c.body(null, 204) : notFound(c);
});

// Not under /agents/*: that path belongs to the chat's WebSocket.
app.use("/api/agents", requireUser, requireAccountToChange);
app.use("/api/agents/*", requireUser, requireAccountToChange);

app.get("/api/agents", async (c) => c.json({ agents: await listAgents(c.var.db, c.var.userId) }));

app.post("/api/agents", async (c) => {
  const body = CreateAgentSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const result = await createAgent(c.var.db, c.var.userId, body.data);
  if (result === "no-user") return c.json({ error: "Unauthorized" }, 401);
  if (result === "model") return invalid(c);
  if (result === "limit") {
    return c.json({ error: `You can have ${MAX_AGENTS} agents at most. Delete one first.` }, 409);
  }
  return c.json(result, 201);
});

app.get("/api/agents/:id", async (c) => {
  const agent = await getAgent(c.var.db, c.var.userId, c.req.param("id"));
  return agent ? c.json(agent) : notFound(c);
});

app.patch("/api/agents/:id", async (c) => {
  const body = UpdateAgentSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const { db, userId } = c.var;
  const id = c.req.param("id");
  const agent = await updateAgent(db, userId, id, body.data);
  if (agent) return c.json(agent);
  // The owner learns that the model was refused. Anyone else sees a missing agent.
  return (await ownsAgent(db, userId, id)) ? invalid(c) : notFound(c);
});

app.delete("/api/agents/:id", async (c) => {
  const isDeleted = await deleteAgent(c.var.db, c.var.userId, c.req.param("id"));
  return isDeleted ? c.body(null, 204) : notFound(c);
});

app.use("/api/projects", requireUser, requireAccountToChange);
app.use("/api/projects/*", requireUser, requireAccountToChange);

app.get("/api/projects", async (c) =>
  c.json({ projects: await listProjects(c.var.db, c.var.userId) }),
);

app.post("/api/projects", async (c) => {
  const body = CreateProjectSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const result = await createProject(c.var.db, c.var.userId, body.data.name);
  if (result === "no-user") return c.json({ error: "Unauthorized" }, 401);
  if (result === "limit") {
    return c.json(
      { error: `You can have ${MAX_PROJECTS} projects at most. Delete one first.` },
      409,
    );
  }
  return c.json(result, 201);
});

// The owner is checked in D1 before the project's store is asked anything.
app.get("/api/projects/:id", async (c) => {
  const project = await getProject(c.var.db, c.env, c.var.userId, c.req.param("id"));
  return project ? c.json(project) : notFound(c);
});

app.patch("/api/projects/:id", async (c) => {
  const body = UpdateProjectSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const project = await updateProject(c.var.db, c.env, c.var.userId, c.req.param("id"), body.data);
  return project ? c.json(project) : notFound(c);
});

// The owner is checked in D1 before the project's store is asked anything.
app.get("/api/projects/:id/memories", async (c) => {
  const memories = await listProjectMemories(c.var.db, c.env, c.var.userId, c.req.param("id"));
  return memories ? c.json({ memories }) : notFound(c);
});

app.patch("/api/projects/:id/memories/:memoryId", async (c) => {
  const body = UpdateMemorySchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const memory = await updateProjectMemory(
    c.var.db,
    c.env,
    c.var.userId,
    c.req.param("id"),
    c.req.param("memoryId"),
    body.data.text,
  );
  return memory ? c.json(memory) : notFound(c);
});

app.delete("/api/projects/:id/memories/:memoryId", async (c) => {
  const removed = await deleteProjectMemory(
    c.var.db,
    c.env,
    c.var.userId,
    c.req.param("id"),
    c.req.param("memoryId"),
  );
  return removed ? c.body(null, 204) : notFound(c);
});

app.delete("/api/projects/:id", async (c) => {
  const query = DeleteProjectQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  const { db, userId } = c.var;
  const id = c.req.param("id");
  const chats = await markProjectDeleted(c.env, userId, id, query.data.chats);
  if (!chats) return notFound(c);
  try {
    await finishProjectDelete(db, c.env, id);
  } catch (error) {
    // Already gone for the user. The scheduled job clears what is left.
    log.error("project.delete.failed", {
      requestId: c.var.requestId,
      projectId: id,
      error: error instanceof Error ? error.name : typeof error,
    });
  }
  c.executionCtx.waitUntil(clearConversations(db, c.env, chats));
  return c.body(null, 204);
});

app.use("/api/knowledge-bases", requireUser, requireAccountToChange);
app.use("/api/knowledge-bases/*", requireUser, requireAccountToChange);

app.get("/api/knowledge-bases", async (c) => {
  const { db } = c.var;
  const { settings } = await loadModels(db);
  return c.json({
    knowledgeBases: await listKnowledgeBases(db, c.var.userId),
    limits: knowledgeLimits(settings),
  });
});

app.post("/api/knowledge-bases", async (c) => {
  const body = CreateKnowledgeBaseSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const { db } = c.var;
  const limits = knowledgeLimits((await loadModels(db)).settings);
  const result = await createKnowledgeBase(db, c.var.userId, body.data.name, limits);
  if (result === "no-user") return c.json({ error: "Unauthorized" }, 401);
  if (result === "limit") {
    return c.json(
      { error: `You can have ${limits.knowledgeBases} knowledge bases at most. Delete one first.` },
      409,
    );
  }
  return c.json(result, 201);
});

// The owner is checked in D1, so another user gets 404 and not a word about it.
app.get("/api/knowledge-bases/:id", async (c) => {
  const base = await getKnowledgeBase(c.var.db, c.var.userId, c.req.param("id"));
  return base ? c.json(base) : notFound(c);
});

app.patch("/api/knowledge-bases/:id", async (c) => {
  const body = RenameKnowledgeBaseSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const base = await renameKnowledgeBase(c.var.db, c.var.userId, c.req.param("id"), body.data.name);
  return base ? c.json(base) : notFound(c);
});

app.delete("/api/knowledge-bases/:id", async (c) => {
  try {
    const deleted = await deleteKnowledgeBase(c.var.db, c.env, c.var.userId, c.req.param("id"));
    return deleted ? c.body(null, 204) : notFound(c);
  } catch (error) {
    // Already gone for the user. The scheduled job clears what is left.
    log.error("knowledge.delete.failed", {
      requestId: c.var.requestId,
      knowledgeBaseId: c.req.param("id"),
      error: error instanceof Error ? error.name : typeof error,
    });
    return c.body(null, 204);
  }
});

app.post("/api/knowledge-bases/:id/documents", async (c) => {
  const query = UploadDocumentQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  const { db, userId } = c.var;
  const baseId = c.req.param("id");
  // Before the body is read, so nobody can make the Worker work for a base that is not theirs.
  if (!(await ownsKnowledgeBase(db, userId, baseId))) return notFound(c);
  if (!(await mayUpload(c.env, userId))) {
    return c.json({ error: "Too many files. Please try again later." }, 429);
  }
  try {
    const document = await saveDocument(db, c.env, userId, baseId, query.data.name, c.req.raw.body);
    if (!document) return notFound(c);
    // Indexing reads the file, embeds it and writes vectors: never inside the upload request.
    c.executionCtx.waitUntil(indexDocument(db, c.env, document.id));
    return c.json(document, 201);
  } catch (error) {
    if (error instanceof DocumentRefusedError) {
      return c.json({ error: error.message }, error.status);
    }
    throw error;
  }
});

// One passage, for the answer that cited it. Another user gets 404 like everywhere else.
app.get("/api/knowledge-bases/:id/documents/:documentId/passages/:position", async (c) => {
  const position = Number(c.req.param("position"));
  if (!Number.isInteger(position) || position < 0) return invalid(c);
  const passage = await getPassage(
    c.var.db,
    c.env,
    c.var.userId,
    c.req.param("id"),
    c.req.param("documentId"),
    position,
  );
  if (!passage) return notFound(c);
  c.header("Cache-Control", "no-store");
  return c.json(passage);
});

app.post("/api/knowledge-bases/:id/documents/:documentId/retry", async (c) => {
  const document = await retryDocument(
    c.var.db,
    c.var.userId,
    c.req.param("id"),
    c.req.param("documentId"),
  );
  if (!document) return notFound(c);
  c.executionCtx.waitUntil(indexDocument(c.var.db, c.env, document.id));
  return c.json(document);
});

app.delete("/api/knowledge-bases/:id/documents/:documentId", async (c) => {
  const removed = await deleteDocument(
    c.var.db,
    c.env,
    c.var.userId,
    c.req.param("id"),
    c.req.param("documentId"),
  );
  return removed ? c.body(null, 204) : notFound(c);
});

app.get("/api/models", requireUser, async (c) => {
  const { rows, settings } = await loadModels(c.var.db);
  const options: ModelOption[] = rows
    .filter(({ enabled }) => enabled)
    .map(({ id, label, description, supportsImages }) => ({
      id,
      label,
      description,
      supportsImages,
      isDefault: id === settings.default_model_id,
    }));
  return c.json({ models: options, files: fileLimits(settings) });
});

// The chat itself: the WebSocket and the saved messages of one conversation's ChatAgent.
app.all("/agents/*", requireUser, async (c) => {
  const authorize = async (request: Request, { name }: { name: string }) => {
    if (!(await isOwner(c.var.db, c.var.userId, name))) return notFound(c);
    // The agent logs the same ID.
    const headers = new Headers(request.headers);
    headers.set("X-Request-Id", c.var.requestId);
    return new Request(request, { headers });
  };
  const response = await routeAgentRequest(c.req.raw, c.env, {
    onBeforeConnect: authorize,
    onBeforeRequest: authorize,
  });
  return response ?? notFound(c);
});

/** The daily schedule in wrangler.jsonc. */
const DAILY = "17 3 * * *";

/** One after the other, and a job that fails does not stop the next. */
async function runDaily(env: Env, db: AppEnv["Variables"]["db"]): Promise<void> {
  const jobs = {
    "files.unsent.removed": async () => ({ count: await removeUnsentFiles(db, env) }),
    "usage.cleaned": () => cleanUsage(env),
    "rates.cleaned": async () => ({ count: (await clearOldRates(env)).meta.changes }),
    "sessions.cleaned": async () => ({ count: (await clearOldSessions(env)).meta.changes }),
    "guests.removed": () => removeIdleGuests(db, env),
    "models.checked": () => checkModels(db, env),
  };
  const failed: string[] = [];
  for (const [event, job] of Object.entries(jobs)) {
    try {
      log.info(event, await job());
    } catch (error) {
      failed.push(event);
      log.error("job.failed", { job: event, error: error instanceof Error ? error.name : "" });
    }
  }
  if (failed.length > 0) await sendAlert(env, `A daily job failed: ${failed.join(", ")}.`);
}

export default {
  fetch: app.fetch,
  async scheduled({ cron }, env) {
    const db = drizzle(env.DB, { schema });
    if (cron === DAILY) return runDaily(env, db);
    // Each runs even when the other fails.
    const [chats, projects, bases, resumed] = await Promise.allSettled([
      retryDeletes(db, env),
      retryProjectDeletes(db, env),
      retryKnowledgeDeletes(db, env),
      resumeDocuments(db, env),
    ]);
    for (const [event, outcome] of [
      ["conversation.delete.retried", chats],
      ["project.delete.retried", projects],
      ["knowledge.delete.retried", bases],
    ] as const) {
      if (outcome.status === "rejected") {
        log.error("job.failed", {
          job: event,
          error: outcome.reason instanceof Error ? outcome.reason.name : "",
        });
      } else if (outcome.value.finished || outcome.value.failed) {
        log.info(event, outcome.value);
      }
    }
    if (resumed.status === "fulfilled" && resumed.value > 0) {
      log.info("knowledge.documents.resumed", { count: resumed.value });
    } else if (resumed.status === "rejected") {
      log.error("job.failed", {
        job: "knowledge.documents.resumed",
        error: resumed.reason instanceof Error ? resumed.reason.name : "",
      });
    }
  },
} satisfies ExportedHandler<Env>;
