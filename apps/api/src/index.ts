import { ChatRequestSchema, CreateConversationSchema } from "@chatbot-ai/shared";
import { Hono } from "hono";
import { verifyAccessJwt } from "./access";
import { ChatAgent } from "./chat-agent";
import { type CloudflareEnv, version } from "./types";

const app = new Hono<{ Bindings: CloudflareEnv["Bindings"] }>();

// Simple UUID generation
function generateId(): string {
  return `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
}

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

// Get a conversation with its messages
app.get("/api/conversations/:id", async (c) => {
  const { CHAT_POLICY_AUD, TEAM_DOMAIN } = c.env;

  if (TEAM_DOMAIN) {
    const isValid = await verifyAccessJwt(c, {
      teamDomain: TEAM_DOMAIN,
      audience: CHAT_POLICY_AUD || "",
    });

    if (!isValid) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }

  const conversationId = c.req.param("id");
  if (!conversationId) {
    return c.json({ error: "Missing conversation ID" }, 400);
  }

  try {
    const { DB } = c.env;

    // Get conversation
    const conversation = await DB.prepare("SELECT * FROM conversations WHERE id = ?")
      .bind(conversationId)
      .first();

    if (!conversation) {
      return c.json({ error: "Conversation not found" }, 404);
    }

    // Get messages
    const messagesResult = await DB.prepare(
      `SELECT id, role, created_at, metadata 
       FROM messages 
       WHERE conversation_id = ? 
       ORDER BY created_at ASC`,
    )
      .bind(conversationId)
      .all();

    const messages = (messagesResult.results as any[]).map((row) => {
      const metadata = row.metadata ? JSON.parse(row.metadata) : {};
      return {
        id: row.id,
        role: row.role,
        content: metadata.text || "",
        createdAt: row.created_at,
      };
    });

    return c.json({ conversation, messages });
  } catch (error) {
    console.error("Error fetching conversation:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// Create a new conversation
app.post("/api/conversations", async (c) => {
  const { CHAT_POLICY_AUD, TEAM_DOMAIN } = c.env;

  if (TEAM_DOMAIN) {
    const isValid = await verifyAccessJwt(c, {
      teamDomain: TEAM_DOMAIN,
      audience: CHAT_POLICY_AUD || "",
    });

    if (!isValid) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }

  const body = await c.req.json();
  const validation = CreateConversationSchema.safeParse(body);

  if (!validation.success) {
    return c.json({ error: "Invalid request" }, 400);
  }

  const { modelId } = validation.data;

  try {
    const { DB } = c.env;
    const id = generateId();
    const now = Date.now();

    await DB.prepare(
      `INSERT INTO conversations (id, user_id, model_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
      .bind(id, "user-1", modelId || "default", now, now)
      .run();

    return c.json({ id, modelId: modelId || "default", createdAt: now });
  } catch (error) {
    console.error("Error creating conversation:", error);
    return c.json({ error: "Internal server error" }, 500);
  }
});

// Chat endpoint - streams responses
app.post("/api/chat", async (c) => {
  const { CHAT_POLICY_AUD, TEAM_DOMAIN } = c.env;

  // Verify Access
  if (TEAM_DOMAIN) {
    const isValid = await verifyAccessJwt(c, {
      teamDomain: TEAM_DOMAIN,
      audience: CHAT_POLICY_AUD || "",
    });

    if (!isValid) {
      return c.json({ error: "Unauthorized" }, 401);
    }
  }

  const body = await c.req.json();
  const validation = ChatRequestSchema.safeParse(body);

  if (!validation.success) {
    return c.json({ error: "Invalid request" }, 400);
  }

  const { conversationId, modelId, text } = validation.data;

  const agent = new ChatAgent({ Bindings: c.env });
  const stream = await agent.onChatMessage({
    conversationId,
    modelId,
    text,
  });

  // Convert ReadableStream<string> to ReadableStream<Uint8Array>
  const textStream = stream as ReadableStream<string>;
  const encoder = new TextEncoder();
  const transformStream = new TransformStream<string, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(encoder.encode(chunk));
    },
  });

  textStream.pipeThrough(transformStream);

  return new Response(transformStream.readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});

export default app;
