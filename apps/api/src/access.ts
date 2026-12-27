import { createLocalJWKSet, type JSONWebKeySet, jwtVerify } from "jose";

interface AccessConfig {
  teamDomain: string;
  audience: string;
}

/** The outer gate of a deployed site. Who the user is comes from their session instead. */
export async function verifyAccessJwt(
  token: string | undefined,
  { teamDomain, audience }: AccessConfig,
): Promise<boolean> {
  if (!token) return false;
  try {
    const issuer = `https://${teamDomain}`;
    const response = await fetch(`${issuer}/cdn-cgi/access/certs`);
    const keys = createLocalJWKSet(await response.json<JSONWebKeySet>());
    await jwtVerify(token, keys, { issuer, audience });
    return true;
  } catch (error) {
    console.error("access.denied", { error: error instanceof Error ? error.name : typeof error });
    return false;
  }
}
