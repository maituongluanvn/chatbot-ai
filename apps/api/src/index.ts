import { Hono } from "hono";
import { serveStatic } from "hono/cloudflare-workers";
import { CloudflareEnv, version, environment } from "./types";
import { verifyAccessJwt } from "./access";

const app = new Hono<{ Bindings: CloudflareEnv["Bindings"] }>();

// Health endpoint
app.get("/api/health", async (c) => {
  const { CHAT_POLICY_AUD, TEAM_DOMAIN } = c.env;

  // Verify Access for health endpoint
  if (TEAM_DOMAIN) {
    const isValid = await verifyAccessJwt(c, {
      teamDomain: TEAM_DOMAIN,
      audience: CHAT_POLICY_AUD || "",
    });

    if (!isValid) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }

  // Check database status
  let dbStatus = "unknown";
  try {
    if (c.env.DB) {
      dbStatus = "connected";
    }
  } catch (error) {
    dbStatus = "error";
  }

  return c.json({
    status: "ok",
    version,
    environment,
    database: dbStatus,
  });
});

// Serve chat build with SPA fallback
app.get(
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

export default app;
