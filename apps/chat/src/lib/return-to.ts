/**
 * The path to go to after sign-in, from the "next" query. Anything that would leave the site
 * gives "/". It reads the value as the browser does, which a pattern on the text does not.
 */
export function pathOnThisSite(next: unknown, origin: string): string {
  if (typeof next !== "string" || !next.startsWith("/")) return "/";
  const url = new URL(next, origin);
  const path = `${url.pathname}${url.search}${url.hash}`;
  // A path such as "/.//host" comes out as "//host", which is another site.
  return url.origin === origin && !path.startsWith("//") ? path : "/";
}
