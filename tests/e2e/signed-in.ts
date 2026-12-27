import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, test as base } from "@playwright/test";

export { expect, type Page } from "@playwright/test";

export const COOKIES_FILE = join(import.meta.dirname, "../../test-results/.sessions.json");
export const USER_COUNT = 100;
const USERS_PER_WORKER = 10;

let nextUser = 0;

async function signIn(context: BrowserContext, baseURL: string, workerIndex: number) {
  const cookies: string[] = JSON.parse(readFileSync(COOKIES_FILE, "utf8"));
  const [name, value] =
    cookies[(workerIndex * USERS_PER_WORKER + (nextUser++ % USERS_PER_WORKER)) % USER_COUNT].split(
      "=",
    );
  await context.addCookies([{ name, value, url: baseURL }]);
}

/** Every test starts signed in as a user of its own. */
export const test = base.extend<{ signInAsNewUser: (context: BrowserContext) => Promise<void> }>({
  signInAsNewUser: async ({ baseURL }, use, { workerIndex }) => {
    await use((context) => signIn(context, baseURL ?? "", workerIndex));
  },
  context: async ({ context, signInAsNewUser }, use) => {
    await signInAsNewUser(context);
    await use(context);
  },
});
