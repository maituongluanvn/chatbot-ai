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
    await expect(page.getByRole("heading", { name: "Sign in to admin" })).toBeVisible();
  });

  test("both apps have a tab icon and a home screen icon", async ({ page, request }) => {
    for (const url of ["/", adminUrl]) {
      await page.goto(url);
      for (const rel of ["icon", "apple-touch-icon"]) {
        const href = await page.locator(`link[rel="${rel}"]`).getAttribute("href");
        // A missing file is not a 404: the server answers with the page itself.
        const icon = await request.get(new URL(href ?? "", page.url()).href);
        expect(icon.headers()["content-type"]).toMatch(/^image\//);
      }
    }
  });

  test("admin paths on the public hostname return 404", async ({ request }) => {
    for (const path of ["/api/admin/models", "/api/admin/settings", "/api/auth/admin/list-users"]) {
      expect((await request.get(path)).status()).toBe(404);
    }
  });
});
