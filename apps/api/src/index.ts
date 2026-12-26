import { CreateConversationSchema } from "@chatbot-ai/shared/schemas";
import { routeAgentRequest } from "agents";
import type { Context } from "hono";
import { Hono } from "hono";
import { verifyAccessJwtAndGetIdentity } from "./access";
import { DEFAULT_MODEL_ID } from "./models";
import { type Env, version } from "./types";

export { ChatAgent } from "./chat-agent";

const app = new Hono<{ Bindings: Env }>();

function generateId(): string {
  return crypto.randomUUID();
}

async function parseJsonBody(c: Context<{ Bindings: Env }>) {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function resolveUserId(
  c: Context<{ Bindings: Env }>,
): Promise<{ userId: string } | { errorResponse: Response }> {
  // Fail closed: a deploy with no ENVIRONMENT must not trust the dev header.
  if (c.env.ENVIRONMENT === "local") {
    return { userId: c.req.header("x-dev-user-id") ?? "local-dev-user" };
  }

  const { CHAT_POLICY_AUD, TEAM_DOMAIN } = c.env;
  if (!TEAM_DOMAIN || !CHAT_POLICY_AUD) {
    return {
      errorResponse: c.json({ error: "Access configuration missing" }, 500),
    };
  }

  const userId = await verifyAccessJwtAndGetIdentity(c, {
    teamDomain: TEAM_DOMAIN,
    audience: CHAT_POLICY_AUD,
  });

  if (!userId) {
    return { errorResponse: c.json({ error: "Unauthorized" }, 401) };
  }

  return { userId };
}

// Health endpoint
app.get("/api/health", async (c) => {
  const identity = await resolveUserId(c);
  if ("errorResponse" in identity) {
    return identity.errorResponse;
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

// Create a new conversation
app.post("/api/conversations", async (c) => {
  const identity = await resolveUserId(c);
  if ("errorResponse" in identity) {
    return identity.errorResponse;
  }
  const userId = identity.userId;

  const body = await parseJsonBody(c);
  if (body === null) {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const validation = CreateConversationSchema.safeParse(body);

  if (!validation.success) {
    return c.json({ error: "Invalid request" }, 400);
  }

  try {
    const { DB } = c.env;
    const id = generateId();
    const now = Date.now();

    await DB.prepare(
      `INSERT INTO conversations (id, user_id, model_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, userId, DEFAULT_MODEL_ID, now, now)
      .run();

    return c.json({ id, modelId: DEFAULT_MODEL_ID, createdAt: now });
  } catch (error) {
    console.error("Error creating conversation:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// The chat itself: the WebSocket and the saved messages of one conversation's ChatAgent.
app.all("/agents/*", async (c) => {
  const authorize = async (_request: Request, { name }: { name: string }) => {
    const identity = await resolveUserId(c);
    if ("errorResponse" in identity) return identity.errorResponse;

    const conversation = await c.env.DB.prepare(
      "SELECT id FROM conversations WHERE id = ? AND user_id = ?",
    )
      .bind(name, identity.userId)
      .first();
    if (!conversation) return c.json({ error: "Conversation not found" }, 404);
  };

  const response = await routeAgentRequest(c.req.raw, c.env, {
    onBeforeConnect: authorize,
    onBeforeRequest: authorize,
  });
  return response ?? c.json({ error: "Not found" }, 404);
});

export default app;
