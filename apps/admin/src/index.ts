import { Hono } from "hono";

interface AdminEnv {
  ADMIN_API: Fetcher;
}

const admin = new Hono<{ Bindings: AdminEnv }>();

// AdminApi checks the session of every request. This Worker only gives it an address.
admin.all("/api/*", async (c) => {
  try {
    return await c.env.ADMIN_API.fetch(c.req.raw);
  } catch {
    return c.json({ error: "Service unavailable" }, 503);
  }
});

export default admin;
