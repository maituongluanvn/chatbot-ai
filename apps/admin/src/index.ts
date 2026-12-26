import { Hono } from "hono";

interface AdminEnv {
  Bindings: {
    ADMIN_API: Fetcher;
    TEAM_DOMAIN?: string;
    ADMIN_POLICY_AUD?: string;
  };
}

const admin = new Hono<{ Bindings: AdminEnv["Bindings"] }>();

// Forward /api/* to AdminApi
admin.all("/api/*", async (c) => {
  try {
    return await c.env.ADMIN_API.fetch(c.req.raw);
  } catch {
    return c.json({ error: "Service unavailable" }, 503);
  }
});

export default admin;
