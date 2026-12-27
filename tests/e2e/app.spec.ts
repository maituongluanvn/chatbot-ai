import { expect, test } from "./signed-in";

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

test.describe("Chat and Admin apps", () => {
  test("the API is healthy", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(await response.json()).toMatchObject({ status: "ok", database: "connected" });
  });

  test("chat app shows chat entry point", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: "Start New Chat" })).toBeEnabled();
  });

  test("admin app loads", async ({ page }) => {
    await page.goto(adminUrl);
    await expect(page.getByRole("heading", { name: "Admin", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Models", exact: true })).toBeVisible();
  });

  test("admin paths on the public hostname return 404", async ({ request }) => {
    for (const path of ["/api/admin/models", "/api/admin/settings", "/api/auth/admin/list-users"]) {
      expect((await request.get(path)).status()).toBe(404);
    }
  });
});
