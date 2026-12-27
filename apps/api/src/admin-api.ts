import { WorkerEntrypoint } from "cloudflare:workers";
import { schema, user } from "@chatbot-ai/db/schema";
import { verifyAccessJwt } from "@chatbot-ai/shared/access";
import {
  AuditQuerySchema,
  CreateModelSchema,
  UpdateModelSchema,
  UpdateSettingsSchema,
} from "@chatbot-ai/shared/admin";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { type Context, Hono } from "hono";
import { routePath } from "hono/route";
import {
  AdminRuleError,
  addModel,
  getSettings,
  listAudit,
  listModels,
  testModel,
  updateModel,
  updateSettings,
} from "./admin-models";
import { isBanned } from "./auth";
import { LOCAL_ADMIN } from "./local-admin";
import type { Db } from "./resolve-model";
import { type Env, version } from "./types";

interface AdminEnv {
  Bindings: Env;
  Variables: { db: Db; email: string; adminId: string };
}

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
  console.error("admin.request.failed", { path: routePath(c), error: error.name });
  return c.json({ error: "Internal server error" }, 500);
});

// The admin Worker checks the token too. This check holds if that Worker has a mistake.
adminApp.use(async (c, next) => {
  if (c.env.ENVIRONMENT === "local") {
    c.set("email", LOCAL_ADMIN.email);
    return next();
  }
  const { ADMIN_POLICY_AUD: audience, TEAM_DOMAIN: teamDomain } = c.env;
  if (!teamDomain || !audience) return c.json({ error: "Access configuration missing" }, 500);
  const token = c.req.header("Cf-Access-Jwt-Assertion");
  const claims = await verifyAccessJwt(token, { teamDomain, audience });
  // A service token is valid but has no email, and it is nobody's admin account.
  if (typeof claims?.email !== "string" || !claims.email) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  c.set("email", claims.email);
  await next();
});

adminApp.get("/api/health", (c) => c.json({ status: "ok", version }));

// Access says who it is. Only the database says who is an admin.
adminApp.use(async (c, next) => {
  const db = drizzle(c.env.DB, { schema });
  const row = await db
    .select()
    .from(user)
    .where(eq(sql`lower(${user.email})`, c.var.email.toLowerCase()))
    .get();
  if (!row?.role?.split(",").includes("admin") || isBanned(row)) {
    return c.json({ error: "This account is not an admin." }, 403);
  }
  c.set("db", db);
  c.set("adminId", row.id);
  await next();
});

adminApp.use(async (c, next) => {
  const changesState = !["GET", "HEAD"].includes(c.req.method);
  if (changesState) {
    const allowed = getAdminOrigin(c.env);
    if (!allowed || c.req.header("Origin") !== allowed) {
      return c.json({ error: "Origin not allowed" }, 403);
    }
  }
  await next();
});

adminApp.get("/api/admin/models", async (c) => c.json({ models: await listModels(c.var.db) }));

adminApp.post("/api/admin/models", async (c) => {
  const body = CreateModelSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await addModel(c.var.db, c.env, c.var.adminId, body.data), 201);
});

adminApp.patch("/api/admin/models/:id", async (c) => {
  const body = UpdateModelSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  const { db, adminId } = c.var;
  return c.json(await updateModel(db, c.env, adminId, c.req.param("id"), body.data));
});

adminApp.post("/api/admin/models/:id/test", async (c) =>
  c.json(await testModel(c.var.db, c.env, c.var.adminId, c.req.param("id"))),
);

adminApp.get("/api/admin/settings", async (c) => c.json(await getSettings(c.var.db)));

adminApp.patch("/api/admin/settings", async (c) => {
  const body = UpdateSettingsSchema.safeParse(await readJson(c));
  if (!body.success) return invalid(c);
  return c.json(await updateSettings(c.var.db, c.env, c.var.adminId, body.data));
});

adminApp.get("/api/admin/audit", async (c) => {
  const query = AuditQuerySchema.safeParse(c.req.query());
  if (!query.success) return invalid(c);
  return c.json(await listAudit(c.var.db, query.data));
});

adminApp.notFound((c) => c.json({ error: "Not found" }, 404));

/** The admin Worker's service binding. It has no public address. */
export class AdminApi extends WorkerEntrypoint<Env> {
  override fetch(request: Request): Response | Promise<Response> {
    return adminApp.fetch(request, this.env, this.ctx);
  }
}
