import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import admin from "./index";

const access = {
  ENVIRONMENT: "production",
  TEAM_DOMAIN: "team.example",
  ADMIN_POLICY_AUD: "admin",
};

const call = async (path: string, settings: Record<string, string>, token?: string) => {
  const forward = vi.fn(async (_request: Request) => new Response("from AdminApi"));
  const serve = vi.fn(async (_request: Request) => new Response("a file"));
  const response = await admin.request(
    `https://admin.example${path}`,
    { headers: token ? { "Cf-Access-Jwt-Assertion": token } : {} },
    { ...settings, ADMIN_API: { fetch: forward }, ASSETS: { fetch: serve } },
  );
  return { response, forward, serve };
};

describe("the admin Worker", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("serves nothing without a valid Access token", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [] })),
    );
    for (const path of ["/", "/models", "/api/admin/models"]) {
      for (const token of [undefined, "forged"]) {
        const { response, forward, serve } = await call(path, access, token);
        expect(response.status).toBe(401);
        expect(forward).not.toHaveBeenCalled();
        expect(serve).not.toHaveBeenCalled();
      }
    }
  });

  it("stays closed when its settings are missing", async () => {
    for (const settings of [{}, { ENVIRONMENT: "production" }] as Record<string, string>[]) {
      expect((await call("/", settings)).response.status).toBe(500);
    }
  });

  it("serves the app and passes the token on to AdminApi", async () => {
    const keys = await generateKeyPair("RS256", { extractable: true });
    const jwk = { ...(await exportJWK(keys.publicKey)), kid: "k", alg: "RS256" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ keys: [jwk] })),
    );
    const token = await new SignJWT({ email: "boss@example.com" })
      .setProtectedHeader({ alg: "RS256", kid: "k" })
      .setIssuer("https://team.example")
      .setAudience("admin")
      .setExpirationTime("1h")
      .sign(keys.privateKey);

    expect(await (await call("/models", access, token)).response.text()).toBe("a file");
    const { response, forward } = await call("/api/admin/models", access, token);
    expect(await response.text()).toBe("from AdminApi");
    expect(forward.mock.calls[0][0].headers.get("Cf-Access-Jwt-Assertion")).toBe(token);
  });
});
