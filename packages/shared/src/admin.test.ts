import { describe, expect, it } from "vitest";
import { gatewayUrl, parseGatewayUrl } from "./admin";

const accountId = "0123456789abcdef".repeat(2);
const ids = { accountId, gatewayId: "my-gateway" };
const address = gatewayUrl(accountId, "my-gateway");

describe("parseGatewayUrl", () => {
  it.each([
    address,
    `  ${address}/  `,
    `${address}/compat/chat/completions`,
    `${address}/workers-ai/@cf/openai/gpt-oss-120b?x=1`,
    gatewayUrl(accountId.toUpperCase(), "my-gateway"),
  ])("reads the IDs of %s", (text) => {
    expect(parseGatewayUrl(text)).toEqual(ids);
  });

  it.each([
    "",
    "my-gateway",
    address.replace("https:", "http:"),
    address.replace("gateway.ai.cloudflare.com", "gateway.example.com"),
    address.replace("cloudflare.com", "cloudflare.com.example.com"),
    address.replace("//", "//user@"),
    `https://example.com/?next=${address}`,
    gatewayUrl("abc", "my-gateway"),
    gatewayUrl(accountId, ""),
    gatewayUrl(accountId, ".."),
  ])("refuses %s", (text) => {
    expect(parseGatewayUrl(text)).toBeNull();
  });
});
