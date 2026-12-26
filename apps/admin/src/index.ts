import { Hono } from "hono";
import { serveStatic } from "hono/cloudflare-workers";

interface AdminEnv {
  Bindings: {
    ADMIN_API: Service;
    TEAM_DOMAIN?: string;
    ADMIN_POLICY_AUD?: string;
  };
}

const admin = new Hono<{ Bindings: AdminEnv["Bindings"] }>();

// Forward /api/* to AdminApi
admin.all("/api/*", async (c) => {
  const url = new URL(c.req.url);
  const path = url.pathname;

  try {
    const response = await c.env.ADMIN_API.fetch(new Request(url, c.req));
    return response;
  } catch (error) {
    return c.json({ error: "Service unavailable" }, 503);
  }
});

// Serve admin build with SPA fallback
admin.get(
  "*",
  serveStatic({
    root: "./dist",
    rewriteRequestPath: (path) => {
      if (path === "/" || !path.includes(".")) {
        return "/index.html";
      }
      return path;
    },
  })
);

export default admin;
