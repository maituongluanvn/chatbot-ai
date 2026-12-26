import { describe, expect, it } from "vitest";
import app from "./index";
import { getModel } from "./models";
import { createConversation, env, request } from "./test-chat";

describe("GET /api/health", () => {
  it("returns the version, environment and database status", async () => {
    const response = await request("/api/health", "alice");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      version: expect.any(String),
      environment: "local",
      database: "connected",
    });
  });

  it("does not trust the dev user header when ENVIRONMENT is missing", async () => {
    const response = await app.request(
      "/api/health",
      { headers: { "x-dev-user-id": "alice" } },
      { ...env, ENVIRONMENT: undefined },
    );
    expect(response.status).toBe(500);
  });
});

describe("conversation access", () => {
  const paths = (id: string): { path: string; headers: Record<string, string> }[] => [
    { path: `/agents/chat-agent/${id}/get-messages`, headers: {} },
    { path: `/agents/chat-agent/${id}`, headers: { Upgrade: "websocket" } },
  ];

  it("returns 404 over HTTP and WebSocket for another user's conversation", async () => {
    const id = await createConversation("alice");
    for (const { path, headers } of paths(id)) {
      const response = await request(path, "bob", { headers });
      expect(response.status).toBe(404);
      expect(response.webSocket).toBeNull();
    }
  });

  it("returns 404 for a conversation that does not exist", async () => {
    for (const { path, headers } of paths(crypto.randomUUID())) {
      expect((await request(path, "alice", { headers })).status).toBe(404);
    }
  });
});

describe("getModel", () => {
  const credentials = { AI_ACCOUNT_ID: "account", AI_API_TOKEN: "token", AI_GATEWAY_ID: "gateway" };
  const binding = {} as Ai;

  it("uses the mock locally without credentials", () => {
    expect(getModel({ ENVIRONMENT: "local" }, "default").modelId).toBe("mock");
  });

  it("uses the AI Gateway REST API locally with all credentials", () => {
    const model = getModel({ ENVIRONMENT: "local", ...credentials }, "default");
    expect(model.modelId).toMatch(/^@cf\//);
  });

  it("names the credentials that are missing", () => {
    expect(() =>
      getModel({ ENVIRONMENT: "local", ...credentials, AI_API_TOKEN: "" }, "default"),
    ).toThrow("Missing: AI_API_TOKEN");
  });

  it("uses the binding when deployed, with the model the server chose", () => {
    const model = getModel(
      { ENVIRONMENT: "production", AI: binding, AI_GATEWAY_ID: "gateway" },
      "@cf/zai-org/glm-5.3",
    );
    expect(model.modelId).toBe("@cf/zai-org/glm-5.3");
  });

  it("never falls back to the mock when deployed", () => {
    expect(() => getModel({ ENVIRONMENT: "production", AI: binding }, "default")).toThrow(
      "AI_GATEWAY_ID is missing",
    );
    expect(() => getModel({}, "default")).toThrow("The AI binding is missing");
  });
});
