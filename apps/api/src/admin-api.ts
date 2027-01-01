import { WorkerEntrypoint } from "cloudflare:workers";
import { schema } from "@chatbot-ai/db/schema";
import {
  type AdminLogin,
  AdminLoginSchema,
  type AdminMe,
  type AdminPermission,
  AuditQuerySchema,
  ConfirmSchema,
  CreateModelSchema,
  CreateTeamMemberSchema,
  CreateUserSchema,
  can,
  LogsQuerySchema,
  SaveConnectionSchema,
  UpdateModelSchema,
  UpdateSettingsSchema,
  UpdateTeamMemberSchema,
  UpdateUserSchema,
  UsageQuerySchema,
  UserQuerySchema,
} from "@chatbot-ai/shared/admin";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { routePath } from "hono/route";
import { addMember, changeRole, listTeam, removeMember, resetPassword } from "./admin-accounts";
import { listLogs } from "./admin-logs";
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
  checkAdminLogin,
  clearLoginAttempts,
  createAdminSession,
  getAdminPassword,
  mayTryLogin,
  readAdminSession,
  SESSION_SECONDS,
  type SignedInAdmin,
} from "./admin-session";
import { getUsageReport, hideUsers } from "./admin-usage";
import {
  createUser,
  listUsers,
  resetUserPassword,
  revokeSessions,
  updateUser,
} from "./admin-users";
import { sendAlert } from "./alerts";
import { listCatalog } from "./catalog";
import { getConnection, removeConnection, saveConnection } from "./connection";
import { addSecurityHeaders } from "./headers";
import { logTo } from "./log";
import { ModelSetupError } from "./models";
import type { Db } from "./resolve-model";
import { type Env, version } from "./types";

interface AdminEnv {
  Bindings: Env;
  Variables: { db: Db; password: string; requestId: string; admin: SignedInAdmin };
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

type InputSchema<T> = {
  safeParse: (value: unknown) => { success: true; data: T } | { success: false };
};

/** Parses the body first. A body that does not match is answered with 400. */
const withBody =
  <T, P extends string>(
    schema: InputSchema<T>,
    handler: (c: Context<AdminEnv, P>, body: T) => Response | Promise<Response>,
  ) =>
  async (c: Context<AdminEnv, P>): Promise<Response> => {
    const parsed = schema.safeParse(await readJson(c));
    if (!parsed.success) return invalid(c);
    return handler(c, parsed.data);
  };

/** Parses the query string first. A query that does not match is answered with 400. */
const withQuery =
  <T, P extends string>(
    schema: InputSchema<T>,
    handler: (c: Context<AdminEnv, P>, query: T) => Response | Promise<Response>,
  ) =>
  async (c: Context<AdminEnv, P>): Promise<Response> => {
    const parsed = schema.safeParse(c.req.query());
    if (!parsed.success) return invalid(c);
    return handler(c, parsed.data);
  };

/** Also asks for the password again, for changes that a stolen session must not be enough for. */
const withPassword = <T extends { password: string }, P extends string>(
  schema: InputSchema<T>,
  handler: (c: Context<AdminEnv, P>, body: T) => Response | Promise<Response>,
) =>
  withBody(schema, async (c: Context<AdminEnv, P>, body) => {
    const refusal = await refuseWithoutPassword(c, body.password);
    return refusal ?? handler(c, body);
  });

function getAdminOrigin(env: Env): string | null {
  if (env.ADMIN_ORIGIN) return new URL(env.ADMIN_ORIGIN).origin;
  return env.ENVIRONMENT === "local" ? `http://localhost:${env.ADMIN_PORT || 5174}` : null;
}

adminApp.onError(async (error, c) => {
  if (error instanceof AdminRuleError) return c.json({ error: error.message }, error.status);
  // Its message names settings, never their values.
  if (error instanceof ModelSetupError) return c.json({ error: error.message }, 409);
  await logTo(c.env, "error", "admin.request.failed", {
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

/** Checks a username and password, with one attempt limit for the login and for confirmations. */
async function tryPassword(
  c: Context<AdminEnv>,
  login: AdminLogin,
): Promise<SignedInAdmin | "wrong" | "blocked"> {
  const address = c.req.header("CF-Connecting-IP") ?? "unknown";
  if (!(await mayTryLogin(c.env, address, login.username))) return "blocked";
  const admin = await checkAdminLogin(c.env, c.var.password, login);
  if (!admin) {
    await logTo(c.env, "warn", "admin.login.refused", { requestId: c.var.requestId });
    return "wrong";
  }
  await clearLoginAttempts(c.env, address, login.username);
  return admin;
}

/** For changes that a stolen session must not be enough for. Null when the password is right. */
async function refuseWithoutPassword(c: Context<AdminEnv>, password: string) {
  const result = await tryPassword(c, { username: c.var.admin.username, password });
  if (result === "blocked") return c.json({ error: TOO_MANY }, 429);
  // Not 401, which would mean that the session is over.
  return result === "wrong" ? c.json({ error: "The admin password is wrong." }, 403) : null;
}

adminApp.post(
  "/api/admin/session",
  withBody(AdminLoginSchema, async (c, login) => {
    const result = await tryPassword(c, login);
    if (result === "blocked") return c.json({ error: TOO_MANY }, 429);
    if (result === "wrong") return c.json({ error: "Wrong username or password." }, 401);
    setCookie(c, SESSION_COOKIE, await createAdminSession(c.env, result.credential, result.id), {
      ...cookieOptions(c.env),
      maxAge: SESSION_SECONDS,
    });
    return c.body(null, 204);
  }),
);

adminApp.delete("/api/admin/session", (c) => {
  deleteCookie(c, SESSION_COOKIE, cookieOptions(c.env));
  return c.body(null, 204);
});

// Everything below needs a session.
adminApp.use(async (c, next) => {
  const admin = await readAdminSession(c.env, c.var.password, getCookie(c, SESSION_COOKIE));
  if (!admin) return c.json({ error: "Sign in first." }, 401);
  c.set("admin", admin);
  await next();
});

const refuseRole = (c: Context<AdminEnv>) =>
  c.json({ error: "Your role does not allow this." }, 403);

/** Every route below names the permission it needs. ROUTES in admin-api.test.ts checks each role. */
const needs = (permission: AdminPermission) =>
  createMiddleware<AdminEnv>(async (c, next) => {
    if (!can(c.var.admin.role, permission)) return refuseRole(c);
    await next();
  });

/** The only route that every role may use: who am I. */
adminApp.get("/api/admin/session", (c) => {
  const { username, role } = c.var.admin;
  return c.json({ username, role } satisfies AdminMe);
});

adminApp.get("/api/admin/team", needs("team.manage"), async (c) =>
  c.json({ members: await listTeam(c.env) }),
);

// These ask for the password again. Otherwise a stolen session could make itself an owner with a
// password of its own, and change the connection with that.
adminApp.post(
  "/api/admin/team",
  needs("team.manage"),
  withPassword(CreateTeamMemberSchema, async (c, data) =>
    c.json(await addMember(c.env, c.var.admin, data), 201),
  ),
);

adminApp.patch(
  "/api/admin/team/:id",
  needs("team.manage"),
  withPassword(UpdateTeamMemberSchema, async (c, data) =>
    c.json(await changeRole(c.env, c.var.admin, c.req.param("id"), data.role)),
  ),
);

adminApp.post(
  "/api/admin/team/:id/password",
  needs("team.manage"),
  withPassword(ConfirmSchema, async (c) =>
    c.json(await resetPassword(c.env, c.var.admin, c.req.param("id"))),
  ),
);

adminApp.delete(
  "/api/admin/team/:id",
  needs("team.manage"),
  withPassword(ConfirmSchema, async (c) => {
    await removeMember(c.env, c.var.admin, c.req.param("id"));
    return c.body(null, 204);
  }),
);

adminApp.get("/api/admin/models", needs("models.view"), async (c) =>
  c.json({ models: await listModels(c.var.db) }),
);

adminApp.post(
  "/api/admin/models",
  needs("models.edit"),
  withBody(CreateModelSchema, async (c, data) =>
    c.json(await addModel(c.var.db, c.env, c.var.admin.username, data), 201),
  ),
);

adminApp.patch(
  "/api/admin/models/:id",
  needs("models.edit"),
  withBody(UpdateModelSchema, async (c, data) =>
    c.json(await updateModel(c.var.db, c.env, c.var.admin.username, c.req.param("id"), data)),
  ),
);

adminApp.post("/api/admin/models/:id/test", needs("models.edit"), async (c) =>
  c.json(await testModel(c.var.db, c.env, c.var.admin.username, c.req.param("id"))),
);

adminApp.post("/api/admin/models/:id/default", needs("models.edit"), async (c) =>
  c.json(await testAndSetDefault(c.var.db, c.env, c.var.admin.username, c.req.param("id"))),
);

adminApp.delete("/api/admin/models/:id", needs("models.edit"), async (c) => {
  await deleteModel(c.var.db, c.env, c.var.admin.username, c.req.param("id"));
  return c.body(null, 204);
});

adminApp.get("/api/admin/catalog", needs("models.edit"), async (c) =>
  c.json({ models: await listCatalog(c.var.db, c.env) }),
);

adminApp.get("/api/admin/connection", needs("connection.manage"), async (c) =>
  c.json(await getConnection(c.env)),
);

adminApp.put(
  "/api/admin/connection",
  needs("connection.manage"),
  withPassword(SaveConnectionSchema, async (c, data) =>
    c.json(await saveConnection(c.var.db, c.env, c.var.admin.username, data)),
  ),
);

adminApp.delete(
  "/api/admin/connection",
  needs("connection.manage"),
  withPassword(ConfirmSchema, async (c) =>
    c.json(await removeConnection(c.env, c.var.admin.username)),
  ),
);

adminApp.get("/api/admin/settings", needs("settings.view"), async (c) =>
  c.json(await getSettings(c.var.db, c.env)),
);

adminApp.patch(
  "/api/admin/settings",
  needs("settings.edit"),
  withBody(UpdateSettingsSchema, async (c, data) =>
    c.json(await updateSettings(c.var.db, c.env, c.var.admin.username, data)),
  ),
);

adminApp.get(
  "/api/admin/audit",
  needs("audit.view"),
  withQuery(AuditQuerySchema, async (c, query) => c.json(await listAudit(c.var.db, query))),
);

adminApp.get(
  "/api/admin/logs",
  needs("audit.view"),
  withQuery(LogsQuerySchema, async (c, query) => c.json(await listLogs(c.var.db, query))),
);

adminApp.post("/api/admin/alerts/test", needs("settings.edit"), async (c) => {
  if (!c.env.ALERT_WEBHOOK_URL) {
    throw new AdminRuleError("ALERT_WEBHOOK_URL is not set up on the server.");
  }
  const isSent = await sendAlert(c.env, "This is a test alert from the admin site.");
  if (!isSent) throw new AdminRuleError("The webhook did not accept the alert.");
  return c.body(null, 204);
});

adminApp.get(
  "/api/admin/usage",
  needs("usage.view"),
  withQuery(UsageQuerySchema, async (c, query) => {
    const report = await getUsageReport(c.env, c.var.db, query.days);
    return c.json(can(c.var.admin.role, "users.view") ? report : hideUsers(report));
  }),
);

adminApp.get(
  "/api/admin/users",
  needs("users.view"),
  withQuery(UserQuerySchema, async (c, query) => c.json(await listUsers(c.env, query))),
);

adminApp.post(
  "/api/admin/users",
  needs("users.edit"),
  withBody(CreateUserSchema, async (c, data) =>
    c.json(await createUser(c.env, c.var.admin, data), 201),
  ),
);

adminApp.post("/api/admin/users/:id/password", needs("users.edit"), async (c) =>
  c.json(await resetUserPassword(c.env, c.var.admin, c.req.param("id"))),
);

adminApp.patch(
  "/api/admin/users/:id",
  needs("users.suspend"),
  withBody(UpdateUserSchema, async (c, data) => {
    const { role } = c.var.admin;
    if (!("isBanned" in data) && !can(role, "users.edit")) return refuseRole(c);
    return c.json(await updateUser(c.env, c.var.admin, c.req.param("id"), data));
  }),
);

adminApp.delete("/api/admin/users/:id/sessions", needs("users.suspend"), async (c) =>
  c.json(await revokeSessions(c.env, c.var.admin, c.req.param("id"))),
);

adminApp.notFound((c) => c.json({ error: "Not found" }, 404));

/** The admin Worker's service binding. It has no public address. */
export class AdminApi extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Response | Promise<Response> {
    return adminApp.fetch(request, this.env, this.ctx);
  }
}
