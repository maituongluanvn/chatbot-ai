import { verifyAccessJwt } from "@chatbot-ai/shared/access";
import { Hono } from "hono";

interface AdminEnv {
  ADMIN_API: Fetcher;
  ASSETS: Fetcher;
  ENVIRONMENT?: string;
  TEAM_DOMAIN?: string;
  ADMIN_POLICY_AUD?: string;
}

const admin = new Hono<{ Bindings: AdminEnv }>();

// Covers the app's own files too. A deploy without its Access settings stays closed.
admin.use(async (c, next) => {
  if (c.env.ENVIRONMENT !== "local") {
    const { ADMIN_POLICY_AUD: audience, TEAM_DOMAIN: teamDomain } = c.env;
    if (!teamDomain || !audience) return c.json({ error: "Access configuration missing" }, 500);
    const token = c.req.header("Cf-Access-Jwt-Assertion");
    if (!(await verifyAccessJwt(token, { teamDomain, audience }))) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }
  await next();
});

// AdminApi gets the same token, and checks it again with the user's role.
admin.all("/api/*", async (c) => {
  try {
    return await c.env.ADMIN_API.fetch(c.req.raw);
  } catch {
    return c.json({ error: "Service unavailable" }, 503);
  }
});

admin.all("*", (c) => c.env.ASSETS.fetch(c.req.raw));

export default admin;
