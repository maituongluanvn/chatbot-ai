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

  it.each([
    { accountId: "abc" },
    { accountId: "https://gateway.ai.cloudflare.com/v1/x" },
    { gatewayId: ".." },
    { providerModelId: "openai/gpt-5" },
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
});
