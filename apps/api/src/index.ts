import { ChatRequestSchema, CreateConversationSchema } from "@chatbot-ai/shared/schemas";
import type { Context } from "hono";
import { Hono } from "hono";
import { verifyAccessJwtAndGetIdentity } from "./access";
import { ChatAgent } from "./chat-agent";
import { type CloudflareEnv, version } from "./types";

const app = new Hono<{ Bindings: CloudflareEnv["Bindings"] }>();
const DEFAULT_MODEL_ID = "default";

function generateId(): string {
  return crypto.randomUUID();
}

async function parseJsonBody(c: Context<{ Bindings: CloudflareEnv["Bindings"] }>) {
  try {
    return await c.req.json();
  } catch {
    return null;
  }
}

async function resolveUserId(
  c: Context<{ Bindings: CloudflareEnv["Bindings"] }>,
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

// Get a conversation with its messages
app.get("/api/conversations/:id", async (c) => {
  const identity = await resolveUserId(c);
  if ("errorResponse" in identity) {
    return identity.errorResponse;
  }
  const userId = identity.userId;

  const conversationId = c.req.param("id");
  if (!conversationId) {
    return c.json({ error: "Missing conversation ID" }, 400);
  }

  try {
    const { DB } = c.env;

    // Get conversation
    const conversation = await DB.prepare(
      "SELECT * FROM conversations WHERE id = ? AND user_id = ?",
    )
      .bind(conversationId, userId)
      .first();

    if (!conversation) {
      return c.json({ error: "Conversation not found" }, 404);
    }

    // Get messages
    const messagesResult = await DB.prepare(
      `SELECT id, role, created_at, metadata 
       FROM messages 
       WHERE conversation_id = ? 
       ORDER BY created_at ASC, rowid ASC`,
    )
      .bind(conversationId)
      .all();

    const messages = (
      messagesResult.results as Array<{
        id: string;
        role: "user" | "assistant";
        created_at: number;
        metadata: string | null;
      }>
    ).map((row) => {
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

// Chat endpoint - streams responses
app.post("/api/chat", async (c) => {
  const identity = await resolveUserId(c);
  if ("errorResponse" in identity) {
    return identity.errorResponse;
  }
  const userId = identity.userId;

  const body = await parseJsonBody(c);
  if (body === null) {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const validation = ChatRequestSchema.safeParse(body);

  if (!validation.success) {
    return c.json({ error: "Invalid request" }, 400);
  }

  const { conversationId, text } = validation.data;

  let stream: ReadableStream<string>;
  try {
    const agent = new ChatAgent({ Bindings: c.env });
    stream = await agent.onChatMessage({
      conversationId,
      userId,
      text,
      abortSignal: c.req.raw.signal,
      waitUntil: (promise) => c.executionCtx.waitUntil(promise),
    });
  } catch (error) {
    if (error instanceof Error && error.message === "CONVERSATION_NOT_FOUND") {
      return c.json({ error: "Conversation not found" }, 404);
    }

    console.error("Error processing chat request:", error);
    return c.json({ error: "Internal server error" }, 500);
  }

  // Convert ReadableStream<string> to ReadableStream<Uint8Array>
  const textStream = stream as ReadableStream<string>;
  const encoder = new TextEncoder();
  const transformStream = new TransformStream<string, Uint8Array>({
    transform(chunk, controller) {
      controller.enqueue(encoder.encode(chunk));
    },
  });

  const responseStream = textStream.pipeThrough(transformStream);

  return new Response(responseStream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});

export default app;
