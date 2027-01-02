import { expect, type Page, test } from "./signed-in";

// Fonts differ between systems, so other browsers than the Linux one would always fail.
test.skip(
  !process.env.CI && !process.env.SCREENSHOTS,
  "Run scripts/update-screenshots.sh, which uses the Linux browser",
);

const QUESTION = "Compare the two plans, with an example.";
const ANSWER = [
  "## Two plans",
  "The **first** plan is `simple`. See [the guide](https://example.com/).",
  "- Quick to start\n- Easy to change",
  "| Plan | Days |\n| --- | ---: |\n| First | 3 |\n| Second | 12 |",
  "```js\n// Adds the days\nconst total = days.reduce((sum, day) => sum + day, 0);\n```",
].join("\n\n");

const saved = [
  {
    id: "u1",
    role: "user",
    parts: [
      {
        type: "data-file",
        data: { id: crypto.randomUUID(), name: "plans.pdf", mime: "application/pdf", size: 48_000 },
      },
      { type: "text", text: QUESTION },
    ],
  },
  {
    id: "a1",
    role: "assistant",
    parts: [
      { type: "reasoning", text: "The user wants a table." },
      { type: "text", text: ANSWER },
    ],
  },
];

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

const model = (id: string, label: string, values: object = {}) => ({
  id,
  providerModelId: `@cf/example/${id}`,
  label,
  description: "",
  supportsTools: true,
  supportsImages: false,
  contextTokens: 128000,
  maxOutputTokens: 8192,
  reasoningEffort: null,
  inputPrice: 0.35,
  outputPrice: 0.75,
  dailyMessages: null,
  enabled: true,
  isDefault: false,
  fallbackModelId: null,
  health: "ok",
  failures: 0,
  lastTestedAt: null,
  lastLatencyMs: 1200,
  lastError: null,
  ...values,
});
const sums = { messages: 42, failures: 1, tokens: 90_000, costUsd: 0.31 };
/** Fixed answers of AdminApi, so that the pictures do not change with the data. */
const ADMIN_DATA: Record<string, object> = {
  session: { username: "olga", role: "owner" },
  team: {
    members: [
      { id: "admin", username: "admin", role: "owner", createdAt: null },
      { id: "1", username: "ada", role: "admin", createdAt: 1_798_400_000_000 },
      { id: "2", username: "sam", role: "support", createdAt: 1_798_400_000_000 },
    ],
  },
  users: {
    users: [
      {
        id: "1",
        name: "Mai Lan",
        email: "mai.lan@example.test",
        username: null,
        role: "admin",
        isGuest: false,
        isBanned: false,
        createdAt: 1_798_400_000_000,
        sessions: 1,
        dailyMessages: null,
        dailyTokens: null,
        messagesToday: 12,
        tokensToday: 4_200,
      },
      {
        id: "2",
        name: "sam.vo",
        email: "sam.vo@example.test",
        username: "sam.vo",
        role: "user",
        isGuest: false,
        isBanned: false,
        createdAt: 1_798_400_000_000,
        sessions: 0,
        dailyMessages: 50,
        dailyTokens: null,
        messagesToday: 3,
        tokensToday: 900,
      },
      {
        id: "3",
        name: "Guest 4f2a",
        email: "guest-4f2a@example.test",
        username: null,
        role: "user",
        isGuest: true,
        isBanned: false,
        createdAt: 1_798_400_000_000,
        sessions: 1,
        dailyMessages: null,
        dailyTokens: null,
        messagesToday: 2,
        tokensToday: 300,
      },
    ],
    nextAfter: null,
  },
  models: {
    models: [
      model("big", "Big model", { isDefault: true, fallbackModelId: "small" }),
      model("small", "Small model"),
      model("old", "Old model", {
        enabled: false,
        health: "failed",
        lastError: "CloudflareAIError 403 code 5035",
      }),
    ],
  },
  connection: {
    source: "saved",
    mode: "token",
    accountId: "0123456789abcdef0123456789abcdef",
    gatewayId: "chatbot-ai",
    tokenLast4: "x4Yz",
    updatedAt: null,
    problem: null,
    hasBinding: true,
    canSaveToken: true,
  },
  usage: {
    days: [{ day: "2026-12-28", ...sums }],
    models: [],
    users: [],
    otherUsers: { count: 0, messages: 0, failures: 0, tokens: 0, costUsd: 0 },
    today: { costUsd: 0.31, reservedUsd: 0, limitUsd: 5 },
  },
  settings: {
    defaultModelId: "big",
    titleModelId: null,
    systemPrompt: "Be brief.",
    maxFileMb: 10,
    maxFilesPerMessage: 5,
    userDailyMessages: 100,
    userDailyTokens: 500_000,
    siteDailyCostUsd: 5,
    guestMessages: 20,
    webSearches: 3,
    hasAlertWebhook: false,
    allowsSignUps: false,
  },
  audit: {
    entries: [
      {
        id: 2,
        actor: "olga",
        action: "connection.save",
        target: "chatbot-ai",
        before: null,
        after: { gatewayId: "chatbot-ai" },
        at: 1_798_400_000_000,
      },
    ],
    nextBefore: null,
  },
  logs: {
    entries: [
      {
        id: 3,
        at: 1_798_400_000_000,
        level: "info",
        event: "chat.turn.ended",
        requestId: "a1b2c3d4",
        fields: {
          conversationId: "c1",
          modelId: "mock:@cf/openai/gpt-oss-120b",
          inputTokens: 10,
          outputTokens: 20,
          latencyMs: 840,
          status: "completed",
        },
      },
      {
        id: 2,
        at: 1_798_399_900_000,
        level: "warn",
        event: "admin.login.refused",
        requestId: "e5f6a7b8",
        fields: {},
      },
      {
        id: 1,
        at: 1_798_399_800_000,
        level: "error",
        event: "chat.turn.failed",
        requestId: "c9d0e1f2",
        fields: {
          conversationId: "c2",
          modelId: "mock:@cf/openai/gpt-oss-120b",
          latencyMs: 1200,
          status: "error",
          error: "CloudflareAIError 410 code 3036",
        },
      },
    ],
    nextBefore: 1,
  },
};

const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
for (const colorScheme of ["light", "dark"] as const) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test.describe(`${size} ${colorScheme}`, () => {
      test.use({ colorScheme, viewport });

      const shoot = (page: Page, name: string) =>
        expect(page).toHaveScreenshot(`${name}-${size}-${colorScheme}.png`, {
          // The name of the test user changes.
          mask: [page.getByRole("navigation", { name: "Chats" }).locator("span[title]")],
        });

      test("main screens", async ({ page }) => {
        test.setTimeout(60_000); // The first page of a run loads slowly.
        await page.route("**/get-messages", (route) => route.fulfill({ json: [] }));
        await page.goto("/");
        await page.getByRole("button", { name: "Start New Chat" }).click();
        await expect(page).toHaveURL(/\/c\//);
        await expect(page.getByRole("heading", { name: "What can I help with?" })).toBeVisible({
          timeout: 15_000,
        });
        await shoot(page, "empty");

        await page.route("**/get-messages", (route) => route.fulfill({ json: saved }));
        await page.reload();
        await expect(page.locator(".hljs-keyword")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
        await shoot(page, "chat");

        if (size === "phone") {
          await page.getByRole("button", { name: "Chats" }).click();
          await shoot(page, "sidebar");
        }
        await page.context().clearCookies();
        await page.goto("/sign-in");
        await expect(page.getByText("New accounts are closed at the moment.")).toBeVisible();
        const button = page.getByRole("button", { name: "Continue with Google" });
        await expect(button).toHaveCSS("opacity", "1");
        await shoot(page, "sign-in");
      });

      test("admin screens", async ({ page }) => {
        test.setTimeout(60_000);
        await page.route("**/api/admin/*", (route) => {
          const name = new URL(route.request().url()).pathname.split("/").at(-1) as string;
          return route.fulfill({ json: ADMIN_DATA[name] });
        });
        for (const [path, ready] of [
          ["overview", "Models that failed"],
          ["models", "Old model"],
          ["connection", "Change the connection"],
          ["users", "Guest 4f2a"],
          ["team", "What each role can do"],
          ["logs", "Saved connection"],
          ["settings", "Largest file"],
        ]) {
          await page.goto(`${adminUrl}/${path}`);
          await expect(page.getByText(ready, { exact: true })).toBeVisible({ timeout: 15_000 });
          await shoot(page, `admin-${path}`);
        }
        if (size === "phone") {
          await page.getByRole("button", { name: "Menu" }).click();
          await shoot(page, "admin-menu");
        }
        await page.goto(`${adminUrl}/logs?tab=server`);
        await expect(page.getByText("chat.turn.failed", { exact: true }).first()).toBeVisible({
          timeout: 15_000,
        });
        await shoot(page, "admin-logs-server");
      });
    });
  }
}
