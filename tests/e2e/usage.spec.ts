import { choose } from "./select";
import { expect, test } from "./signed-in";
import { openUsage, usageBar } from "./usage-bar";

/** The same formatting as the page: `format.number` follows the browser's locale, en-US here. */
const number = (value: number) => new Intl.NumberFormat("en-US").format(value);

test("the account page and model menu show the user's own limit as a bar", async ({ page }) => {
  // The limits are admin settings and the admin tests change them, so read them here.
  const mine = async () =>
    (await (await page.request.get("/api/usage")).json()) as {
      limits: { dailyMessages: number; dailyTokens: number };
      modelsToday: { id: string; label: string; messages: number }[];
    };
  const { dailyMessages, dailyTokens } = (await mine()).limits;

  await page.goto("/account");
  const usage = page.getByRole("region", { name: "Usage" });
  await expect(usage.getByText("No usage this month yet.")).toBeVisible();
  await expect(usage.getByText(`0 of ${number(dailyMessages)}`, { exact: true })).toBeVisible();
  await expect(usage.getByText(`Tokens: 0 of ${number(dailyTokens)}`)).toBeVisible();
  const accountBar = usage.getByRole("progressbar", { name: "Messages today" });
  await expect(accountBar).toHaveAttribute("aria-valuenow", "0");
  await expect(accountBar).toHaveAttribute("aria-valuemax", String(dailyMessages));
  await expect(accountBar).toHaveAttribute("aria-valuetext", `0 of ${number(dailyMessages)}`);
  for (const model of (await mine()).modelsToday) {
    const row = usage.getByRole("listitem").filter({ hasText: model.label });
    const count = `${model.messages} ${model.messages === 1 ? "message" : "messages"}`;
    await expect(row).toContainText(count);
  }

  await page.goto("/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  // The bar above the composer shows the limit of the model the chat will use.
  const bar = page.getByRole("progressbar").first();
  await expect(bar).toHaveAttribute("aria-valuenow", "0");
  await expect(usageBar(page)).toContainText("0 of ");

  // The modal hides the page behind it from the accessibility tree.
  const picker = page.getByRole("combobox", { name: "Model", includeHidden: true });
  await expect(picker).not.toHaveText("");
  const shown = ((await picker.textContent()) ?? "").trim();
  expect(shown).not.toBe("");
  // The model menu holds models only: the bar is the way to the numbers.
  await picker.click();
  await expect(page.getByRole("option", { name: /Usage/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  await openUsage(page);
  const dialog = page.getByRole("dialog", { name: "Usage" });
  await expect(dialog).toBeVisible();
  const dialogBar = dialog.getByRole("progressbar", { name: "Messages today" });
  await expect(dialogBar).toHaveAttribute("aria-valuenow", "0");
  await expect(dialogBar).toHaveAttribute("aria-valuemax", String(dailyMessages));
  await expect(picker).toHaveText(shown);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  let usageRequests = 0;
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/usage") usageRequests += 1;
  });
  await page.getByRole("textbox", { name: "Message" }).fill("Count me");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator('[data-role="assistant"] [data-text]').last()).toHaveText(
    "Mock response to: Count me",
  );

  // The numbers load again after the answer, in the bar and in the dialog.
  await expect.poll(() => usageRequests).toBeGreaterThan(0);
  await expect(usageBar(page)).toContainText("1 of ");
  await openUsage(page);
  await expect(dialog).toBeVisible();
  await expect(dialogBar).toHaveAttribute("aria-valuenow", "1");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // The answer is counted when it is settled, just after it ends.
  await expect(async () => {
    await page.goto("/account");
    await expect(usage.getByRole("progressbar", { name: "Messages today" })).toHaveAttribute(
      "aria-valuenow",
      "1",
      { timeout: 1000 },
    );
  }).toPass();
  await expect(usage.getByText(`1 of ${number(dailyMessages)}`, { exact: true })).toBeVisible();
  await expect(usage.getByRole("table")).toBeVisible();
  await expect(usage.getByRole("rowheader").first()).not.toBeEmpty();

  await usage.getByText("Every day of the last 30").click();
  await expect(usage.getByRole("table")).toHaveCount(2);
});

test("a model with its own limit has a bar, and one without has only its count", async ({
  page,
}) => {
  const current = await (await page.request.get("/api/usage")).json();
  const [first, second] = current.modelsToday;
  const limited = first.label as string;
  const unlimited = second.label as string;
  await page.route("**/api/usage", async (route) => {
    const response = await route.fetch();
    const usage = await response.json();
    for (const model of usage.modelsToday) {
      if (model.label === limited) {
        model.limit = 2;
        model.messages = 2;
      } else if (model.label === unlimited) {
        model.limit = null;
        model.messages = 3;
      }
    }
    await route.fulfill({ response, json: usage });
  });
  await page.goto("/account");
  const usage = page.getByRole("region", { name: "Usage" });
  const modelBar = usage.getByRole("progressbar", { name: `${limited} messages today` });
  await expect(modelBar).toHaveAttribute("aria-valuenow", "2");
  await expect(modelBar).toHaveAttribute("aria-valuemax", "2");
  await expect(modelBar).toHaveAttribute("aria-valuetext", "2 of 2");
  await expect(usage.getByRole("listitem").filter({ hasText: limited })).toContainText("2 of 2");
  await expect(usage.getByText(/Daily limit reached\. It resets at .+\./)).toBeVisible();
  await expect(usage.getByRole("progressbar", { name: `${unlimited} messages today` })).toHaveCount(
    0,
  );
  await expect(usage.getByRole("listitem").filter({ hasText: unlimited })).toContainText(
    "3 messages",
  );
});

test("at the limit the bar says when it resets", async ({ page }) => {
  await page.route("**/api/usage", async (route) => {
    const response = await route.fetch();
    const usage = await response.json();
    usage.limits.dailyMessages = 5;
    usage.today.messages = 5;
    await route.fulfill({ response, json: usage });
  });
  await page.goto("/account");
  const bar = page.getByRole("progressbar", { name: "Messages today" });
  await expect(bar).toHaveAttribute("aria-valuenow", "5");
  await expect(bar).toHaveAttribute("aria-valuemax", "5");
  await expect(bar).toHaveAttribute("aria-valuetext", "5 of 5");
  await expect(page.getByText("5 of 5", { exact: true })).toBeVisible();
  await expect(page.getByText(/Daily limit reached\. It resets at .+\./)).toBeVisible();
});

test("the bar in the chat follows the chat's own model and that model's limit", async ({
  page,
}) => {
  const current = await (await page.request.get("/api/usage")).json();
  const [first, second] = current.modelsToday as { id: string; label: string }[];
  await page.route("**/api/usage", async (route) => {
    const response = await route.fetch();
    const usage = await response.json();
    usage.today.messages = 9;
    usage.limits.dailyMessages = 50;
    for (const model of usage.modelsToday) {
      if (model.id === first.id) {
        model.limit = 4;
        model.messages = 3;
      } else if (model.id === second.id) {
        model.limit = null;
        model.messages = 6;
      }
    }
    await route.fulfill({ response, json: usage });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  await choose(page, "Model", first.label);
  const modelBar = page.getByRole("progressbar", { name: `${first.label} messages today` });
  await expect(modelBar).toHaveAttribute("aria-valuenow", "3");
  await expect(modelBar).toHaveAttribute("aria-valuemax", "4");
  await expect(modelBar).toHaveAttribute("aria-valuetext", "3 of 4");
  await expect(usageBar(page)).toContainText(first.label);

  // A model without a limit of its own leaves the day's total across every model.
  await choose(page, "Model", second.label);
  const dayBar = page.getByRole("progressbar", { name: "Messages today" });
  await expect(dayBar).toHaveAttribute("aria-valuenow", "9");
  await expect(dayBar).toHaveAttribute("aria-valuemax", "50");
  await expect(
    page.getByRole("progressbar", { name: `${second.label} messages today` }),
  ).toHaveCount(0);
});

test("at a model's limit the bar in the chat says when it resets", async ({ page }) => {
  const current = await (await page.request.get("/api/usage")).json();
  const [first] = current.modelsToday as { id: string; label: string }[];
  await page.route("**/api/usage", async (route) => {
    const response = await route.fetch();
    const usage = await response.json();
    for (const model of usage.modelsToday) {
      if (model.id === first.id) {
        model.limit = 2;
        model.messages = 2;
      }
    }
    await route.fulfill({ response, json: usage });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  await choose(page, "Model", first.label);
  await expect(
    page.getByRole("progressbar", { name: `${first.label} messages today` }),
  ).toHaveAttribute("aria-valuetext", "2 of 2");
  await expect(page.getByText(/Daily limit reached\. It resets at .+\./)).toBeVisible();
});
