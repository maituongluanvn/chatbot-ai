import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { choose } from "./select";

test.use({ locale: "vi-VN" });

test("a Vietnamese browser starts in Vietnamese, and the choice is kept", async ({ page }) => {
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: "Đăng nhập để trò chuyện" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page).toHaveTitle("Trò chuyện");

  await choose(page, "Ngôn ngữ", "English");
  await expect(page.getByRole("heading", { name: "Sign in to chat" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expect(page).toHaveTitle("Chat");

  await page.reload();
  await expect(page.getByRole("heading", { name: "Sign in to chat" })).toBeVisible();
});

test("the public pages fit a phone in Vietnamese and have no axe findings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/sign-in", "/terms", "/privacy"]) {
    await page.goto(path);
    await expect(page.locator("h1")).toBeVisible();
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(390);
    expect((await new AxeBuilder({ page }).analyze()).violations, path).toEqual([]);
  }
});
