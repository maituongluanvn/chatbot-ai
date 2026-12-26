import type { Context } from "hono";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";

interface AccessConfig {
  teamDomain?: string;
  audience: string;
}

export async function verifyAccessJwt(ctx: Context, config: AccessConfig): Promise<boolean> {
  const identity = await verifyAccessJwtAndGetIdentity(ctx, config);
  return identity !== null;
}

export async function verifyAccessJwtAndGetIdentity(
  ctx: Context,
  config: AccessConfig,
): Promise<string | null> {
  const token = ctx.req.header("Cf-Access-Jwt-Assertion");

  if (!token || !config.teamDomain || !config.audience) {
    return null;
  }

  try {
    const issuer = `https://${config.teamDomain}`;
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
    const keys = createLocalJWKSet(await response.json<JSONWebKeySet>());

    const result = await jwtVerify(token, keys, { issuer, audience: config.audience });
    const subject = result.payload.sub;
    return typeof subject === "string" && subject.length > 0 ? subject : null;
  } catch (error) {
    console.error("Access JWT verification failed:", error);
    return null;
  }
}
