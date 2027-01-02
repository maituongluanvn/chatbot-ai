import type { Locator } from "@playwright/test";
import { choose } from "./select";
import { expect, type Page, test } from "./signed-in";

const html = (page: Page) => page.locator("html");

const background = (page: Page) =>
  page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

const hasDark = (page: Page) =>
  html(page).evaluate((element) => element.classList.contains("dark"));

const openSettings = async (page: Page) => {
  await page.getByRole("button", { name: "Settings" }).click();
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  return dialog;
};

test("opens Settings with the keyboard and closes it with Escape", async ({ page }) => {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Settings" });
  await button.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Settings" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
});

test("changes the language in Settings at once", async ({ page }) => {
  await page.goto("/");
  const dialog = await openSettings(page);
  await expect(dialog.getByRole("button", { name: "Close" })).toBeVisible();
  await choose(dialog, "Language", "Tiếng Việt");
  await expect(html(page)).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("dialog").getByRole("button", { name: "Đóng" })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(html(page)).toHaveAttribute("lang", "vi");
});

test("starts and applies the theme when storage is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    // Vue Router's dev tools read their own key without a catch in dev, so block ours alone.
    const blocked = new Set(["theme", "locale"]);
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.getItem = function (this: Storage, key: string) {
      if (blocked.has(key)) throw new Error("blocked");
      return getItem.call(this, key);
    };
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (blocked.has(key)) throw new Error("blocked");
      return setItem.call(this, key, value);
    };
  });
  await page.goto("/");
  const dialog = await openSettings(page);
  await choose(dialog, "Theme", "Dark");
  await expect(html(page)).toHaveAttribute("data-theme", "dark");
  await expect.poll(() => hasDark(page)).toBe(true);
  await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
});

test.describe("on a light device", () => {
  test.use({ colorScheme: "light" });

  test("chooses Dark and keeps it after a reload", async ({ page }) => {
    await page.goto("/");
    await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
    expect(await hasDark(page)).toBe(false);
    const dialog = await openSettings(page);
    const theme = dialog.getByRole("combobox", { name: "Theme" });
    await expect(theme).toHaveText("System");
    expect(await html(page).getAttribute("data-theme")).toBeNull();

    await choose(dialog, "Theme", "Dark");
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => hasDark(page)).toBe(true);
    await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "rgb(15, 23, 42)",
    );
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => hasDark(page)).toBe(true);
    await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
  });

  test("sets the saved theme before the app loads", async ({ page }) => {
    await page.goto("/");
    await page.evaluate(() => localStorage.setItem("theme", "dark"));
    // Stop the app before it starts, so only the head script can set the theme.
    await page.route("**/src/main.ts*", (route) =>
      route.fulfill({ contentType: "text/javascript", body: "" }),
    );
    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(html(page)).toHaveAttribute("data-theme", "dark");
    await expect.poll(() => hasDark(page)).toBe(true);
  });

  test("System follows the device while the page is open", async ({ page }) => {
    await page.goto("/");
    const dialog = await openSettings(page);

    await choose(dialog, "Theme", "Dark");
    await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
    await choose(dialog, "Theme", "System");
    expect(await html(page).getAttribute("data-theme")).toBeNull();
    await expect.poll(() => hasDark(page)).toBe(false);

    await page.emulateMedia({ colorScheme: "dark" });
    await expect.poll(() => hasDark(page)).toBe(true);
    await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "rgb(15, 23, 42)",
    );

    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => hasDark(page)).toBe(false);
    await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
  });
});

test.describe("on a dark device", () => {
  test.use({ colorScheme: "dark" });

  test("sidebar hover, current rows and dividers stand out in dark mode", async ({ page }) => {
    await page.goto("/my-agents");
    await expect.poll(() => hasDark(page)).toBe(true);
    const sidebar = page.getByRole("navigation", { name: "Chats" });
    const current = sidebar.getByRole("link", { name: "Agents", exact: true });
    const projects = sidebar.getByRole("link", { name: "Projects", exact: true });
    await expect(current).toHaveAttribute("aria-current", "page");
    const background = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);
    const borderTop = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).borderTopColor);
    const sidebarBackground = await background(sidebar);
    expect(await background(current)).not.toBe(sidebarBackground);
    await projects.hover();
    await expect.poll(() => background(projects)).not.toBe(sidebarBackground);
    const footer = sidebar.getByRole("link", { name: /^Your account:/ }).locator("..");
    expect(await borderTop(footer)).not.toBe(sidebarBackground);
  });

  test("chooses Light and keeps it after a reload", async ({ page }) => {
    await page.goto("/");
    await expect.poll(() => hasDark(page)).toBe(true);
    await expect.poll(() => background(page)).toBe("rgb(15, 23, 42)");
    const dialog = await openSettings(page);
    await choose(dialog, "Theme", "Light");
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect.poll(() => hasDark(page)).toBe(false);
    await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    await expect.poll(() => hasDark(page)).toBe(false);
    await expect.poll(() => background(page)).toBe("rgb(255, 255, 255)");
  });
});
