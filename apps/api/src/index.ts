import { Hono } from "hono";
import { verifyAccessJwt } from "./access";
import { type CloudflareEnv, version } from "./types";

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
  let dbStatus = "connected";
  try {
    await c.env.DB.prepare("SELECT 1").first();
  } catch {
    dbStatus = "error";
  }

  return c.json({
    status: "ok",
    version,
    environment: c.env.ENVIRONMENT || "development",
    database: dbStatus,
  });
});

export default app;
