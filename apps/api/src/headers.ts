import type { Context } from "hono";

/** For every answer of both APIs. The pages have theirs in each app's public/_headers. */
const API_HEADERS = {
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Strict-Transport-Security": "max-age=31536000",
  "Cache-Control": "no-store",
};

export function addSecurityHeaders(c: Context): void {
  for (const [name, value] of Object.entries(API_HEADERS)) {
    // A file has a policy of its own.
    if (!c.res.headers.has(name)) c.header(name, value);
  }
}
