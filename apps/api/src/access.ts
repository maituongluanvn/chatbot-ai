import type { Context } from "hono";
import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";

interface AccessConfig {
  teamDomain?: string;
  audience: string;
}

export async function verifyAccessJwt(ctx: Context, config: AccessConfig): Promise<boolean> {
  const token = ctx.req.header("Cf-Access-Jwt-Assertion");

  if (!token || !config.teamDomain || !config.audience) {
    return false;
  }

  try {
    const issuer = `https://${config.teamDomain}`;
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
    const keys = createLocalJWKSet(await response.json<JSONWebKeySet>());

    await jwtVerify(token, keys, { issuer, audience: config.audience });
    return true;
  } catch (error) {
    console.error("Access JWT verification failed:", error);
    return false;
  }
}
