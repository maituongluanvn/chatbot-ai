import { expect, test } from "./signed-in";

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
  const picker = page.getByRole("combobox", { name: "Model" });
  await picker.selectOption({ label: "Usage…" });
  const dialog = page.getByRole("dialog", { name: "Usage" });
  await expect(dialog).toBeVisible();
  const dialogBar = dialog.getByRole("progressbar", { name: "Messages today" });
  await expect(dialogBar).toHaveAttribute("aria-valuenow", "0");
  await expect(dialogBar).toHaveAttribute("aria-valuemax", String(dailyMessages));
  await expect(picker).toHaveValue("");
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

  // The numbers load again after the answer.
  await expect.poll(() => usageRequests).toBeGreaterThan(0);
  await picker.selectOption({ label: "Usage…" });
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
