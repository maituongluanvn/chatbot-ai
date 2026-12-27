import { verifyAccessJwt } from "@chatbot-ai/shared/access";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const config = { teamDomain: "team.example", audience: "chat" };

describe("verifyAccessJwt", () => {
  let keys: Awaited<ReturnType<typeof generateKeyPair>>;

  const token = (audience: string, expires: string, key = keys.privateKey) =>
    new SignJWT({})
      .setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer("https://team.example")
      .setAudience(audience)
      .setExpirationTime(expires)
      .sign(key);

  beforeAll(async () => {
    keys = await generateKeyPair("RS256", { extractable: true });
  });

  const useCerts = async () => {
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k", alg: "RS256" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [jwk] })),
    );
  };
  afterEach(() => vi.unstubAllGlobals());

  it("accepts a valid token", async () => {
    await useCerts();
    expect(await verifyAccessJwt(await token("chat", "1h"), config)).toMatchObject({ aud: "chat" });
  });

  it("refuses a missing, expired, wrong-audience or wrongly signed token", async () => {
    await useCerts();
    const other = await generateKeyPair("RS256");
    expect(await verifyAccessJwt(undefined, config)).toBeNull();
    expect(await verifyAccessJwt(await token("chat", "-1h"), config)).toBeNull();
    expect(await verifyAccessJwt(await token("admin", "1h"), config)).toBeNull();
    expect(await verifyAccessJwt(await token("chat", "1h", other.privateKey), config)).toBeNull();
  });

  it("stays closed when the keys cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await verifyAccessJwt(await token("chat", "1h"), config)).toBeNull();
  });
});
