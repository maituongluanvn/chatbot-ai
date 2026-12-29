import { describe, expect, it } from "vitest";
import { SaveConnectionSchema, suggestOutputLimit } from "./admin";

const values = {
  mode: "token",
  accountId: "0123456789abcdef".repeat(2),
  gatewayId: "my-gateway",
  token: "a-token-of-20-letters",
  providerModelId: "@cf/openai/gpt-oss-120b",
  password: "secret",
};

describe("SaveConnectionSchema", () => {
  const accepts = (change: object) =>
    SaveConnectionSchema.safeParse({ ...values, ...change }).success;

  it("takes the four values, and none of the token for this account", () => {
    expect(accepts({})).toBe(true);
    expect(accepts({ token: undefined })).toBe(true);
    const { gatewayId, providerModelId, password } = values;
    const binding = { mode: "binding", gatewayId, providerModelId, password };
    expect(SaveConnectionSchema.safeParse(binding).success).toBe(true);
    expect(SaveConnectionSchema.safeParse({ ...values, mode: "binding" }).success).toBe(false);
  });

  it("takes a model of Workers AI or of another company", () => {
    for (const id of ["@cf/zai-org/glm-5.3", "openai/gpt-6.2-sol", "anthropic/claude-opus-5.6"]) {
      expect(accepts({ providerModelId: id })).toBe(true);
    }
  });

  it.each([
    { accountId: "abc" },
    { accountId: "https://gateway.ai.cloudflare.com/v1/x" },
    { gatewayId: ".." },
    { providerModelId: "gpt-6.2-sol" },
    { providerModelId: "dynamic/route" },
    { providerModelId: "../openai/gpt" },
    { providerModelId: undefined },
    { password: "" },
  ])("refuses %j", (change) => {
    expect(accepts(change)).toBe(false);
  });
});

it("suggests an output limit below the context size", () => {
  expect(suggestOutputLimit(128_000)).toBe(8192);
  expect(suggestOutputLimit(4096)).toBe(2048);
  expect(suggestOutputLimit(null)).toBe(8192);
  expect(suggestOutputLimit(1_000_000, 4096)).toBe(4096);
});
