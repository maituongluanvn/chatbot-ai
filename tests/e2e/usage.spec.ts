import { expect, test } from "./signed-in";

/** The same formatting as the page: `format.number` follows the browser's locale, en-US here. */
const number = (value: number) => new Intl.NumberFormat("en-US").format(value);

test("the account page shows the user's own usage after a chat", async ({ page }) => {
  // The limits are admin settings and the admin tests change them, so read them here.
  const mine = async () =>
    (await (await page.request.get("/api/usage")).json()) as {
      limits: { dailyMessages: number; dailyTokens: number };
    };
  const { dailyMessages, dailyTokens } = (await mine()).limits;

  await page.goto("/account");
  const usage = page.getByRole("region", { name: "Usage" });
  await expect(usage.getByText("No usage this month yet.")).toBeVisible();
  await expect(usage.getByText(`Messages: 0 of ${number(dailyMessages)}`)).toBeVisible();
  await expect(usage.getByText(`Tokens: 0 of ${number(dailyTokens)}`)).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  await page.getByRole("textbox", { name: "Message" }).fill("Count me");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.locator('[data-role="assistant"] [data-text]').last()).toHaveText(
    "Mock response to: Count me",
  );

  // The answer is counted when it is settled, just after it ends.
  await expect(async () => {
    await page.goto("/account");
    await expect(usage.getByText(`Messages: 1 of ${number(dailyMessages)}`)).toBeVisible({
      timeout: 1000,
    });
  }).toPass();
  await expect(usage.getByRole("table")).toBeVisible();
  await expect(usage.getByRole("rowheader").first()).not.toBeEmpty();

  await usage.getByText("Every day of the last 30").click();
  await expect(usage.getByRole("table")).toHaveCount(2);
});
