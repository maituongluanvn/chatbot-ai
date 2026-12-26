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
