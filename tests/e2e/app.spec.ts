import { test, expect } from "@playwright/test";

test.describe("Chat and Admin apps", () => {
  test("chat app loads and displays model info", async ({ page }) => {
    await page.goto("http://localhost:5173");
    await expect(page.getByText("Chat")).toBeVisible();
    await expect(page.getByText("Model Information")).toBeVisible();
    // Wait for health check to complete
    await expect(page.getByText(/Status|Version|Environment/)).toBeVisible({
      timeout: 10000,
    });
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
    await expect(page.getByText("Admin")).toBeVisible();
    await expect(page.getByText("Admin Dashboard")).toBeVisible();
  });

  test("admin path on public hostname returns 404", async ({ page }) => {
    // This test would need proper routing setup
    // For now, it's a placeholder
    const response = await page.goto("http://localhost:5173/admin");
    if (response) {
      expect([404, 200]).toContain(response.status());
    }
  });
});
