import { test as anonymous } from "@playwright/test";
import { expect, type Page, test } from "./signed-in";

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Chats" });
const chats = (page: Page) => sidebar(page).getByRole("list").getByRole("link");

const startChat = async (page: Page) => {
  const before = page.url();
  await sidebar(page).getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page).not.toHaveURL(before);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEnabled();
};

const rename = async (page: Page, from: string, to: string) => {
  await sidebar(page)
    .getByRole("button", { name: `Rename ${from}`, exact: true })
    .click();
  await page.getByRole("dialog").getByRole("textbox", { name: "Title" }).fill(to);
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
};

test.describe("Chat list", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await expect(page.getByText("Your chats will appear here.")).toBeVisible();
    await startChat(page);
  });

  test("a new chat can be renamed, and keeps its name", async ({ page }) => {
    await expect(page.getByRole("heading", { name: "Today" })).toBeVisible();
    await rename(page, "New chat", "Trip plans");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Trip plans");

    await page.reload();
    await expect(chats(page)).toHaveText(["Trip plans"]);
  });

  test("a message moves its chat to the top", async ({ page }) => {
    await rename(page, "New chat", "First");
    await startChat(page);
    await expect(chats(page)).toHaveText(["New chat", "First"]);

    await chats(page).filter({ hasText: "First" }).click();
    await page.getByRole("textbox", { name: "Message" }).fill("Hello");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.getByText("Mock response to: Hello")).toBeVisible();
    await expect(chats(page)).toHaveText(["First", "New chat"]);
    await page.reload();
    await expect(chats(page)).toHaveText(["First", "New chat"]);
  });

  test("deleting asks first, then removes the chat for good", async ({ page }) => {
    const url = page.url();
    const remove = sidebar(page).getByRole("button", { name: "Delete New chat" });
    await remove.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(remove).toBeFocused();
    await expect(chats(page)).toHaveCount(1);

    await remove.click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(page).toHaveURL("/");
    await expect(chats(page)).toHaveCount(0);

    await page.goto(url);
    await expect(page.getByText("Conversation not found")).toBeVisible();
  });

  test("another user cannot see or open it", async ({
    page,
    browser,
    baseURL,
    signInAsNewUser,
  }) => {
    const context = await browser.newContext({ baseURL });
    await signInAsNewUser(context);
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.getByText("Conversation not found")).toBeVisible();
    await expect(chats(other)).toHaveCount(0);
    await context.close();
  });

  test("signing out ends the session on the server", async ({ page, context }) => {
    const cookies = await context.cookies();
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL("/sign-in");

    await context.addCookies(cookies);
    expect((await context.request.get("/api/conversations")).status()).toBe(401);
  });

  test("works on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(sidebar(page)).toBeHidden();
    await page.getByRole("button", { name: "Chats" }).click();
    await chats(page).first().click();
    await page.getByRole("button", { name: "Close" }).click();
    await expect(sidebar(page)).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
  });
});

anonymous("a visitor is sent to sign in, and told when a provider is missing", async ({ page }) => {
  await page.goto("/account");
  await expect(page).toHaveURL(/\/sign-in\?next=\/account/);
  await page.getByRole("button", { name: "Continue with GitHub" }).click();
  await expect(page.getByRole("alert")).toHaveText("This sign-in option is not set up here.");
});

anonymous("a failed session check says so, and can be tried again", async ({ page }) => {
  await page.route("**/api/auth/get-session", (route) => route.fulfill({ status: 500 }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("could not check who is signed in");
  await expect(page.getByRole("button", { name: "Start New Chat" })).toBeHidden();

  await page.unroute("**/api/auth/get-session");
  await page.getByRole("button", { name: "Try again" }).click();
  // Now the server answers, and the visitor chats as a guest.
  await expect(page.getByRole("button", { name: "Start New Chat" })).toBeVisible();
});
