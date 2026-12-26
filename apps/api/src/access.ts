import { Context } from "hono";
import { jwtVerify } from "jose";

interface AccessConfig {
  teamDomain?: string;
  audience: string;
}

export async function verifyAccessJwt(
  ctx: Context,
  config: AccessConfig
): Promise<boolean> {
  const token = ctx.req.header("Cf-Access-Jwt-Assertion");

  if (!token) {
    return false;
  }

  if (!config.teamDomain) {
    return false;
  }

  try {
    const url = new URL(
      `https://${config.teamDomain}/cdn-cgi/access/certs`
    );
    const response = await fetch(url);
    const { keys } = await response.json();
    const keyLike = { keys };

    const verified = await jwtVerify(token, keyLike as never, {
      audience: config.audience,
    });

    return !!verified;
  } catch (error) {
    console.error("Access JWT verification failed:", error);
    return false;
  }
}
