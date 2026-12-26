import { describe, it, expect } from "vitest";
import { getMockModel, getModel } from "../src/models";
import app from "../src/index";

describe("API Health", () => {
  it("GET /api/health returns ok status", async () => {
    const response = await app.request("/api/health", {
      method: "GET",
    });

    expect(response.status).toBe(200);
    const data = await response.json();
    expect(data.status).toBe("ok");
    expect(data.version).toBeDefined();
    expect(data.environment).toBeDefined();
    expect(data.database).toBeDefined();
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
    } as any;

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
    } as any;

    await expect(() => getModel(env, "mock")).rejects.toThrow(
      /Missing: AI_API_TOKEN, AI_GATEWAY_ID/
    );
  });

  it("mock model generates response", async () => {
    const model = getMockModel();
    const result = await model.doGenerate({
      prompt: [{ type: "text", text: "Hello" }],
      system: undefined,
      tools: undefined,
      toolChoice: undefined,
    } as any);

    expect(result.text).toBeDefined();
    expect(result.finishReason).toBe("stop");
  });
});
