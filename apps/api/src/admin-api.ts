import { WorkerEntrypoint } from "cloudflare:workers";
import { schema } from "@chatbot-ai/db/schema";
import {
  type AdminLogin,
  AdminLoginSchema,
  AuditQuerySchema,
  CreateModelSchema,
  RemoveConnectionSchema,
  SaveConnectionSchema,
  UpdateModelSchema,
  UpdateSettingsSchema,
  UpdateUserSchema,
  UsageQuerySchema,
  UserQuerySchema,
} from "@chatbot-ai/shared/admin";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { routePath } from "hono/route";
import {
  AdminRuleError,
  addModel,
  deleteModel,
  getSettings,
  listAudit,
  listModels,
  testAndSetDefault,
  testModel,
  updateModel,
  updateSettings,
} from "./admin-models";
import {
  ADMIN_USERNAME,
  clearLoginAttempts,
  createAdminSession,
  getAdminPassword,
  isAdminLogin,
  isAdminSession,
  mayTryLogin,
  SESSION_SECONDS,
} from "./admin-session";
import { getUsageReport } from "./admin-usage";
import { listUsers, revokeSessions, updateUser } from "./admin-users";
import { sendAlert } from "./alerts";
import { listCatalog } from "./catalog";
import { getConnection, removeConnection, saveConnection } from "./connection";
import { addSecurityHeaders } from "./headers";
import { log } from "./log";
import { ModelSetupError } from "./models";
import type { Db } from "./resolve-model";
import { type Env, version } from "./types";

interface AdminEnv {
  Bindings: Env;
  Variables: { db: Db; password: string; requestId: string };
}

const SESSION_COOKIE = "admin_session";
// "Strict" also keeps the session out of frames and links on other sites.
const cookieOptions = (env: Env) =>
  ({
    httpOnly: true,
    sameSite: "Strict",
    secure: env.ENVIRONMENT !== "local",
    path: "/",
  }) as const;

/** Every admin route (rule 13). Reached only through AdminApi's service binding. */
export const adminApp = new Hono<AdminEnv>();

const invalid = (c: Context<AdminEnv>) => c.json({ error: "Some values are not valid." }, 400);
const readJson = (c: Context<AdminEnv>): Promise<unknown> => c.req.json().catch(() => undefined);

function getAdminOrigin(env: Env): string | null {
  if (env.ADMIN_ORIGIN) return new URL(env.ADMIN_ORIGIN).origin;
  return env.ENVIRONMENT === "local" ? `http://localhost:${env.ADMIN_PORT || 5174}` : null;
}

adminApp.onError((error, c) => {
  if (error instanceof AdminRuleError) return c.json({ error: error.message }, error.status);
  // Its message names settings, never their values.
  if (error instanceof ModelSetupError) return c.json({ error: error.message }, 409);
  log.error("admin.request.failed", {
    requestId: c.var.requestId,
    path: routePath(c),
    error: error.name,
  });
  return c.json({ error: "Internal server error" }, 500);
});

adminApp.get("/api/health", (c) => c.json({ status: "ok", version }));

adminApp.use(async (c, next) => {
  c.set("requestId", c.req.header("Cf-Ray") ?? crypto.randomUUID());
  await next();
  c.header("X-Request-Id", c.var.requestId);
  addSecurityHeaders(c);
});

adminApp.use(async (c, next) => {
  const changesState = !["GET", "HEAD"].includes(c.req.method);
  if (changesState) {
    const allowed = getAdminOrigin(c.env);
    if (!allowed || c.req.header("Origin") !== allowed) {
      return c.json({ error: "Origin not allowed" }, 403);
    }
  }
  const password = getAdminPassword(c.env);
  if (!password) return c.json({ error: "The admin password is not set up on the server." }, 500);
  c.set("password", password);
  c.set("db", drizzle(c.env.DB, { schema }));
  await next();
});

const TOO_MANY = "Too many attempts. Try again in 15 minutes.";

/** Checks the admin password, with one attempt limit for the login and for confirmations. */
async function tryPassword(
  c: Context<AdminEnv>,
  login: AdminLogin,
): Promise<"ok" | "wrong" | "blocked"> {
  const address = c.req.header("CF-Connecting-IP") ?? "unknown";
  if (!(await mayTryLogin(c.env, address))) return "blocked";
  if (!isAdminLogin(c.var.password, login)) {
    log.warn("admin.login.refused", { requestId: c.var.requestId });
    return "wrong";
  }
  await clearLoginAttempts(c.env, address);
  return "ok";
}

/** For changes that a stolen session must not be enough for. Null when the password is right. */
async function refuseWithoutPassword(c: Context<AdminEnv>, password: string) {
  const result = await tryPassword(c, { username: ADMIN_USERNAME, password });
  if (result === "blocked") return c.json({ error: TOO_MANY }, 429);
  // Not 401, which would mean that the session is over.
  return result === "wrong" ? c.json({ error: "The admin password is wrong." }, 403) : null;
}

adminApp.post("/api/admin/session", async (c) => {
  const body = AdminLoginSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const result = await tryPassword(c, body.data);
  if (result === "blocked") return c.json({ error: TOO_MANY }, 429);
  if (result === "wrong") return c.json({ error: "Wrong username or password." }, 401);
  setCookie(c, SESSION_COOKIE, await createAdminSession(c.env, c.var.password), {
    ...cookieOptions(c.env),
    maxAge: SESSION_SECONDS,
  });
  return c.body(null, 204);
});

adminApp.delete("/api/admin/session", (c) => {
  deleteCookie(c, SESSION_COOKIE, cookieOptions(c.env));
  return c.body(null, 204);
});

// Everything below needs a session.
adminApp.use(async (c, next) => {
  if (!(await isAdminSession(c.env, c.var.password, getCookie(c, SESSION_COOKIE)))) {
    return c.json({ error: "Sign in first." }, 401);
  }
  await next();
});

adminApp.get("/api/admin/models", async (c) => c.json({ models: await listModels(c.var.db) }));

adminApp.post("/api/admin/models", async (c) => {
  const body = CreateModelSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await addModel(c.var.db, c.env, ADMIN_USERNAME, body.data), 201);
});

adminApp.patch("/api/admin/models/:id", async (c) => {
  const body = UpdateModelSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await updateModel(c.var.db, c.env, ADMIN_USERNAME, c.req.param("id"), body.data));
});

adminApp.post("/api/admin/models/:id/test", async (c) =>
  c.json(await testModel(c.var.db, c.env, ADMIN_USERNAME, c.req.param("id"))),
);

adminApp.post("/api/admin/models/:id/default", async (c) =>
  c.json(await testAndSetDefault(c.var.db, c.env, ADMIN_USERNAME, c.req.param("id"))),
);

adminApp.delete("/api/admin/models/:id", async (c) => {
  await deleteModel(c.var.db, c.env, ADMIN_USERNAME, c.req.param("id"));
  return c.body(null, 204);
});

adminApp.get("/api/admin/catalog", async (c) =>
  c.json({ models: await listCatalog(c.var.db, c.env) }),
);

adminApp.get("/api/admin/connection", async (c) => c.json(await getConnection(c.env)));

adminApp.put("/api/admin/connection", async (c) => {
  const body = SaveConnectionSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const refusal = await refuseWithoutPassword(c, body.data.password);
  return refusal ?? c.json(await saveConnection(c.var.db, c.env, ADMIN_USERNAME, body.data));
});

adminApp.delete("/api/admin/connection", async (c) => {
  const body = RemoveConnectionSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const refusal = await refuseWithoutPassword(c, body.data.password);
  return refusal ?? c.json(await removeConnection(c.env, ADMIN_USERNAME));
});

adminApp.get("/api/admin/settings", async (c) => c.json(await getSettings(c.var.db, c.env)));

adminApp.patch("/api/admin/settings", async (c) => {
  const body = UpdateSettingsSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await updateSettings(c.var.db, c.env, ADMIN_USERNAME, body.data));
});

adminApp.get("/api/admin/audit", async (c) => {
  const query = AuditQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  return c.json(await listAudit(c.var.db, query.data));
});

adminApp.post("/api/admin/alerts/test", async (c) => {
  if (!c.env.ALERT_WEBHOOK_URL) {
    throw new AdminRuleError("ALERT_WEBHOOK_URL is not set up on the server.");
  }
  const isSent = await sendAlert(c.env, "This is a test alert from the admin site.");
  if (!isSent) throw new AdminRuleError("The webhook did not accept the alert.");
  return c.body(null, 204);
});

adminApp.get("/api/admin/usage", async (c) => {
  const query = UsageQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  return c.json(await getUsageReport(c.env, c.var.db, query.data.days));
});

adminApp.get("/api/admin/users", async (c) => {
  const query = UserQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  return c.json(await listUsers(c.env, query.data));
});

adminApp.patch("/api/admin/users/:id", async (c) => {
  const body = UpdateUserSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await updateUser(c.env, ADMIN_USERNAME, c.req.param("id"), body.data));
});

adminApp.delete("/api/admin/users/:id/sessions", async (c) =>
  c.json(await revokeSessions(c.env, ADMIN_USERNAME, c.req.param("id"))),
);

adminApp.notFound((c) => c.json({ error: "Not found" }, 404));

/** The admin Worker's service binding. It has no public address. */
export class AdminApi extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Response | Promise<Response> {
    return adminApp.fetch(request, this.env, this.ctx);
  }
}
