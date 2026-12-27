import { createLocalJWKSet, type JSONWebKeySet, type JWTPayload, jwtVerify } from "jose";
import { log } from "./log";

interface AccessConfig {
  teamDomain: string;
  audience: string;
}

/**
 * The outer gate of the deployed chat site. Returns the token's claims, or null when it is
 * not valid. Who the user is comes from their session instead.
 */
export async function verifyAccessJwt(
  token: string | undefined,
  { teamDomain, audience }: AccessConfig,
): Promise<JWTPayload | null> {
  if (!token) return null;
  try {
    const issuer = `https://${teamDomain}`;
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
    const keys = createLocalJWKSet((await response.json()) as JSONWebKeySet);
    return (await jwtVerify(token, keys, { issuer, audience })).payload;
  } catch (error) {
    log.error("access.denied", { error: error instanceof Error ? error.name : typeof error });
    return null;
  }
}
