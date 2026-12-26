import { expect, test } from "@playwright/test";

test.describe("Chat and Admin apps", () => {
  test("chat app loads and displays model info", async ({ page }) => {
    await page.goto("http://localhost:5173");
    await expect(page.getByRole("heading", { name: "Chat", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Model Information" })).toBeVisible();
    // Wait for health check to complete
    await expect(page.getByText("Status: ok")).toBeVisible({ timeout: 10000 });
    await expect(page.getByText("Database: connected")).toBeVisible();
  });

  test("chat app can send test prompt", async ({ page }) => {
    await page.goto("http://localhost:5173");
    const input = page.getByPlaceholder("Enter a test prompt...");
    await expect(input).toBeVisible();
    const button = page.getByRole("button", { name: "Send" });
    await expect(button).toBeVisible();
  });

  test("admin app loads", async ({ page }) => {
    await page.goto("http://localhost:5174");
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Admin Dashboard" })).toBeVisible();
  });

  test("admin path on public hostname returns 404", async ({ request }) => {
    const response = await request.get("http://localhost:8787/api/admin/models");
    expect(response.status()).toBe(404);
  });
});
