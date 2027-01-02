import { readFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { test as signedOut } from "@playwright/test";
import { choose } from "./select";
import { expect, type Page, test } from "./signed-in";

// The Worker serves the built app with its security headers. Vite does not.
const workerUrl = `http://localhost:${process.env.API_PORT || 8787}`;
const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;
// The built admin Worker has its own port, for its _headers.
const adminWorkerUrl = `http://localhost:${process.env.ADMIN_WORKER_PORT || 8788}`;

const scan = async (page: Page) => {
  // Nuxt UI modals fade in; wait for running animations so contrast is checked at rest.
  await page.evaluate(() =>
    Promise.race([
      Promise.all(
        document
          .getAnimations()
          .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => {})),
      ),
      new Promise((resolve) => setTimeout(resolve, 500)),
    ]),
  );
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].html}`)).toEqual([]);
};

const useTurnstile = async (page: Page) => {
  await page.route("**/api/sign-in-options", (route) =>
    route.fulfill({
      json: { allowsSignUps: true, turnstileSiteKey: "site", guestMessages: 0, showsSignIn: true },
    }),
  );
  await page.route("https://challenges.cloudflare.com/**", (route) =>
    route.fulfill({
      contentType: "text/javascript",
      body: `window.turnstile = {
        render: (_element, options) => { window.pass = options.callback; return "1"; },
        reset: () => { window.resets = (window.resets ?? 0) + 1; },
        remove: () => {},
      };`,
    }),
  );
};

signedOut("sign-in says that new accounts are closed, and links to the terms", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByText("New accounts are closed at the moment. You can")).toBeVisible();
  // The buttons fade in once the page knows whether a check is needed.
  const button = page.getByRole("button", { name: "Continue with Google" });
  await expect(button).toHaveCSS("opacity", "1");
  await scan(page);
  for (const [link, title] of [
    ["terms", "Terms"],
    ["privacy page", "Privacy"],
  ]) {
    await page.goto("/sign-in");
    await page.getByRole("link", { name: link }).click();
    await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible();
    await scan(page);
  }
  await page.goto("/sign-in?error=signup_disabled");
  await expect(page.getByRole("alert")).toHaveText("New accounts are closed at the moment.");
});

signedOut("sign-in waits for Turnstile, and sends its token once", async ({ page }) => {
  await useTurnstile(page);
  const tokens: (string | undefined)[] = [];
  await page.route("**/api/auth/sign-in/social", (route) => {
    tokens.push(route.request().headers()["x-captcha-response"]);
    return route.fulfill({ status: 403, json: { message: "no" } });
  });
  let answer = () => {};
  const held = new Promise<void>((resolve) => {
    answer = resolve;
  });
  await page.route("**/api/sign-in-options", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/sign-in");
  const button = page.getByRole("button", { name: "Continue with GitHub" });
  // Too early to know whether a token is needed.
  await expect(button).toBeDisabled();
  answer();
  await page.waitForFunction(() => "pass" in window);
  await expect(button).toBeDisabled();
  await page.evaluate(() => (window as unknown as { pass: (t: string) => void }).pass("good"));
  await button.click();
  await expect(page.getByRole("alert")).toContainText("The security check did not pass");
  await expect(button).toBeDisabled();
  expect(tokens).toEqual(["good"]);
  expect(await page.evaluate(() => (window as unknown as { resets: number }).resets)).toBe(1);
});

test("a user downloads their data and deletes their account", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await page.getByRole("textbox", { name: "Message" }).fill("remember this");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Mock response to: remember this")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

  await page.getByRole("link", { name: /^Your account: \S/ }).click();
  await scan(page);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download" }).click();
  const data = readFileSync(await (await download).path(), "utf8");
  expect(JSON.parse(data).conversations).toHaveLength(1);
  expect(data).toContain("Mock response to: remember this");

  const email = JSON.parse(data).profile.email as string;
  await page.getByRole("button", { name: "Delete account" }).click();
  const dialog = page.getByRole("dialog");
  const confirm = dialog.getByRole("button", { name: "Delete account" });
  await dialog.getByRole("textbox").fill("someone@example.test");
  await expect(confirm).toBeDisabled();
  await scan(page);
  await dialog.getByRole("textbox").fill(email);
  await confirm.click();
  await expect(page.getByText("Your account is deleted.")).toBeVisible();
  expect((await page.request.get("/api/conversations")).status()).toBe(401);
});

test("the built app works under its Content-Security-Policy", async ({ page, baseURL }) => {
  const problems: string[] = [];
  const external = new Set<string>();
  page.on("console", (message) => {
    if (/Content.Security.Policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (!["localhost", "127.0.0.1", "challenges.cloudflare.com"].includes(host)) {
      external.add(host);
    }
  });
  // Chrome takes a page from page.route for one on the internet, and guards localhost from it.
  await page.context().grantPermissions(["local-network-access"]);
  // The built files and their headers, on the only address the local API accepts.
  await page.route(
    (url) => url.origin === baseURL && !/^\/(api|agents)\//.test(url.pathname),
    async (route) => {
      const { pathname } = new URL(route.request().url());
      await route.fulfill({ response: await route.fetch({ url: `${workerUrl}${pathname}` }) });
    },
  );
  await useTurnstile(page);

  const response = await page.goto("/");
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["content-security-policy"]).not.toContain("unsafe");
  expect(headers["x-content-type-options"]).toBe("nosniff");

  // A picture from memory, a socket and highlighted code.
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await page.locator("input[type=file]").setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    ),
  });
  const preview = page.getByRole("list", { name: "Attached files" }).locator("img");
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await page.getByRole("button", { name: "Remove dot.png" }).click();
  await page.getByRole("textbox", { name: "Message" }).fill("```js\nconst a = 1;\n```");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Mock response to:")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

  // A dialog with two portalled Nuxt UI selects.
  await page.getByRole("button", { name: "Settings" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings).toBeVisible();
  await choose(settings, "Theme", "Light");
  await choose(settings, "Language", "English");
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();

  for (const path of ["/account", "/privacy"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  }
  await page.context().clearCookies();
  await page.goto("/sign-in");
  await page.waitForFunction(() => "pass" in window);
  expect(problems).toEqual([]);
  expect([...external]).toEqual([]);

  // Shows that a break of the policy would have been seen.
  await page.evaluate(() => {
    const script = document.createElement("script");
    script.textContent = "window.injected = true";
    document.head.append(script);
  });
  await expect.poll(() => problems.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => "injected" in window)).toBe(false);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("the built admin app works under its Content-Security-Policy", async ({ page }) => {
  const problems: string[] = [];
  const external = new Set<string>();
  page.on("console", (message) => {
    if (/Content.Security.Policy/i.test(message.text())) problems.push(message.text());
  });
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (!["localhost", "127.0.0.1"].includes(host)) external.add(host);
  });
  await page.context().grantPermissions(["local-network-access"]);
  await page.route(
    (url) => url.origin === adminUrl && !/^\/api\//.test(url.pathname),
    async (route) => {
      const { pathname, search } = new URL(route.request().url());
      await route.fulfill({
        response: await route.fetch({ url: `${adminWorkerUrl}${pathname}${search}` }),
      });
    },
  );

  const response = await page.goto(`${adminUrl}/login`);
  const headers = response?.headers() ?? {};
  expect(headers["content-security-policy"]).toContain("default-src 'none'");
  expect(headers["content-security-policy"]).not.toContain("unsafe");
  expect(headers["x-content-type-options"]).toBe("nosniff");

  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("adminadmin");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Default model" })).toBeVisible();
  await page.getByRole("link", { name: "Models", exact: true }).click();
  const more = page.getByRole("button", { name: /^More for / }).first();
  await expect(more).toBeVisible();
  await more.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(more).toBeFocused();

  // A dialog with a portalled select.
  await page.getByRole("button", { name: "Edit", exact: true }).first().click();
  const edit = page.getByRole("dialog", { name: /^Edit / });
  await expect(edit).toBeVisible();
  await edit.getByRole("combobox", { name: "Reasoning effort" }).click();
  await expect(page.getByRole("option").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(edit).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(edit).toBeHidden();
  expect(problems).toEqual([]);
  expect([...external]).toEqual([]);
  await page.unrouteAll({ behavior: "ignoreErrors" });
});
