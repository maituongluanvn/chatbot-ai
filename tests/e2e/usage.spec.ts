import { expect, test } from "./signed-in";

test("the account page shows the user's own usage after a chat", async ({ page }) => {
  await page.goto("/account");
  const usage = page.getByRole("region", { name: "Usage" });
  await expect(usage.getByText("No usage this month yet.")).toBeVisible();
  await expect(usage.getByText("Messages: 0 of 100")).toBeVisible();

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
    await expect(usage.getByText("Messages: 1 of 100")).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(usage.getByRole("table")).toBeVisible();
  await expect(usage.getByRole("rowheader").first()).not.toBeEmpty();

  await usage.getByText("Every day of the last 30").click();
  await expect(usage.getByRole("table")).toHaveCount(2);
});
