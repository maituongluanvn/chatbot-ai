import { createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env as workerEnv } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import app from "./index";
import { getMockModel, getModel } from "./models";

describe("API Health", () => {
  it("GET /api/health returns ok status", async () => {
    const response = await app.request("/api/health", { method: "GET" }, workerEnv);

    expect(response.status).toBe(200);
    const data = await response.json<Record<string, string>>();
    expect(data.status).toBe("ok");
    expect(data.version).toBeDefined();
    expect(data.environment).toBe("local");
    expect(data.database).toBe("connected");
  });
});

describe("Conversations", () => {
  const request = async (path: string, userId: string, body?: unknown) => {
    const ctx = createExecutionContext();
    const response = await app.request(
      path,
      {
        method: body === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", "x-dev-user-id": userId },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      workerEnv,
      ctx,
    );
    const text = await response.text();
    await waitOnExecutionContext(ctx);
    return { status: response.status, text };
  };

  const createConversation = async (userId: string): Promise<string> =>
    JSON.parse((await request("/api/conversations", userId, {})).text).id;

  it("creates a conversation, answers, and returns the saved messages", async () => {
    const id = await createConversation("alice");
    const answer = await request("/api/chat", "alice", { conversationId: id, text: "Hello" });
    expect(answer).toEqual({ status: 200, text: "Mock response to: Hello..." });

    const saved = JSON.parse((await request(`/api/conversations/${id}`, "alice")).text);
    expect(saved.messages.map((m: { content: string }) => m.content)).toEqual([
      "Hello",
      "Mock response to: Hello...",
    ]);
  });

  it("returns 404 for another user's conversation", async () => {
    const id = await createConversation("alice");
    expect((await request(`/api/conversations/${id}`, "bob")).status).toBe(404);
    expect((await request("/api/chat", "bob", { conversationId: id, text: "Hi" })).status).toBe(
      404,
    );
  });

  it("rejects blank and oversized messages", async () => {
    const id = await createConversation("alice");
    for (const text of ["", "   ", "a".repeat(32_001)]) {
      expect((await request("/api/chat", "alice", { conversationId: id, text })).status).toBe(400);
    }
  });

  it("does not trust the dev user header when ENVIRONMENT is missing", async () => {
    const response = await app.request(
      "/api/health",
      { headers: { "x-dev-user-id": "alice" } },
      { ...workerEnv, ENVIRONMENT: undefined },
    );
    expect(response.status).toBe(500);
  });
});

describe("getModel", () => {
  it("uses mock when all credentials are empty", async () => {
    const env = {
      Bindings: {
        AI_ACCOUNT_ID: "",
        AI_API_TOKEN: "",
        AI_GATEWAY_ID: "",
      },
    };

    const model = await getModel(env, "mock");
    expect(model).toBeDefined();
    expect(model.modelId).toBe("mock");
  });

  it("throws error when credentials are partial", async () => {
    const env = {
      Bindings: {
        AI_ACCOUNT_ID: "test",
        AI_API_TOKEN: "",
        AI_GATEWAY_ID: "",
      },
    };

    await expect(() => getModel(env, "mock")).rejects.toThrow(
      /Missing: AI_API_TOKEN, AI_GATEWAY_ID/,
    );
  });

  it("mock model generates response", async () => {
    const model = getMockModel();
    const result = await model.doGenerate({
      prompt: [{ role: "user", content: [{ type: "text", text: "Hello" }] }],
    });

    expect(result.content).toEqual([{ type: "text", text: "Mock response to: Hello..." }]);
    expect(result.finishReason.unified).toBe("stop");
  });
});
