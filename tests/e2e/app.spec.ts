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

  test("chat app shows chat entry point", async ({ page }) => {
    await page.goto("http://localhost:5173");
    const button = page.getByRole("button", { name: "Start New Chat" });
    await expect(button).toBeVisible();
    await expect(button).toBeEnabled();
  });

  test("a sent message is answered and survives a reload", async ({ page }) => {
    await page.goto("http://localhost:5173");
    await page.getByRole("button", { name: "Start New Chat" }).click();
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);

    const composer = page.getByRole("textbox", { name: "Message" });
    await composer.fill("Hello there");
    await page.getByRole("button", { name: "Send" }).click();

    const answer = page.getByText("Mock response to: Hello there...");
    await expect(answer).toBeVisible();
    await expect(composer).toHaveValue("");

    await page.reload();
    await expect(page.getByText("Hello there", { exact: true })).toBeVisible();
    await expect(answer).toHaveCount(1);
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
