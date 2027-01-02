import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { textContrast } from "./contrast";
import { openUsage, usageBar } from "./usage-bar";

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Chats" });

/** The admin's limit for guests. It is the whole site's, so these tests run one after another. */
async function setGuestMessages(page: Page, guestMessages: number) {
  const login = await page.request.post(`${adminUrl}/api/admin/session`, {
    headers: { Origin: adminUrl },
    data: { username: "admin", password: "adminadmin" },
  });
  expect(login.ok()).toBe(true);
  const response = await page.request.patch(`${adminUrl}/api/admin/settings`, {
    headers: { Origin: adminUrl },
    data: { guestMessages },
  });
  expect(response.ok()).toBe(true);
}

const send = async (page: Page, text: string) => {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};

/** What a visitor does on the sign-in page, where they land. */
const continueAsGuest = async (page: Page) => {
  await page.goto("/");
  await expect(page).toHaveURL("/sign-in");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page).toHaveURL("/");
};

test.describe.configure({ mode: "serial" });

test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await setGuestMessages(page, 20);
  await page.close();
});

test("a visitor chooses to chat as a guest, with only what a guest can use", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL("/sign-in");
  await expect(page.getByText("Up to 20 messages without an account.")).toBeVisible();
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page).toHaveURL("/");
  await expect(sidebar(page).getByText(/You are chatting as a guest/)).toBeVisible();
  await expect(sidebar(page).getByRole("link", { name: "Agents" })).toBeHidden();
  await expect(sidebar(page).getByRole("link", { name: "Projects" })).toBeHidden();
  await expect(sidebar(page).getByRole("button", { name: "Sign out" })).toBeHidden();

  // A guest has Settings too, with the mouse and with the keyboard.
  const settings = sidebar(page).getByRole("button", { name: "Settings" });
  await settings.click();
  const settingsDialog = page.getByRole("dialog", { name: "Settings" });
  await expect(settingsDialog.getByLabel("Theme")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toBeHidden();
  await settings.focus();
  await page.keyboard.press("Enter");
  await expect(settingsDialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settingsDialog).toBeHidden();

  await page.getByRole("button", { name: "Start New Chat" }).click();
  await expect(page.getByRole("button", { name: "Attach files" })).toBeHidden();
  await send(page, "Hello as a guest");
  await expect(page.getByText("Mock response to: Hello as a guest")).toBeVisible();

  // A guest sees the messages of every day against their total limit, from the bar.
  await expect(usageBar(page)).toContainText("1 of 20");
  await openUsage(page);
  const usageDialog = page.getByRole("dialog", { name: "Usage" });
  const guestBar = usageDialog.getByRole("progressbar", { name: "Messages as a guest" });
  await expect(guestBar).toHaveAttribute("aria-valuenow", "1");
  await expect(guestBar).toHaveAttribute("aria-valuemax", "20");
  await expect(guestBar).toHaveAttribute("aria-valuetext", "1 of 20");
  await expect(usageDialog.getByText("1 of 20", { exact: true })).toBeVisible();
  await expect(usageDialog.getByRole("listitem").first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(usageDialog).toBeHidden();

  // A page that needs an account asks to sign in, and the way back is the chat.
  await page.goto("/my-agents");
  await expect(page).toHaveURL(/\/sign-in\?next=\/my-agents/);
  await expect(
    page.getByText("The chats you started as a guest move into your account."),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue as guest" })).toBeHidden();
  await page.getByRole("link", { name: "Back to the chat" }).click();
  await expect(page).toHaveURL("/");
  await expect(sidebar(page).getByRole("list").getByRole("link")).toHaveCount(1);
});

test("a guest who used all their messages is asked to sign in, and keeps the chat", async ({
  page,
}) => {
  await setGuestMessages(page, 1);
  await continueAsGuest(page);
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await send(page, "First");
  await expect(page.getByText("Mock response to: First")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

  await send(page, "Second");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("You have used all the messages of a guest.");
  await expect(page.getByText("Mock response to: Second")).toBeHidden();
  expect(await textContrast(alert.locator('[data-slot="title"]'))).toBeGreaterThanOrEqual(4.5);
  expect(await textContrast(alert.locator('[data-slot="description"]'))).toBeGreaterThanOrEqual(
    4.5,
  );
  expect(await textContrast(alert.getByRole("link", { name: "Sign in" }))).toBeGreaterThanOrEqual(
    4.5,
  );
  const axe = await new AxeBuilder({ page }).include('[role="alert"]').analyze();
  expect(axe.violations.map(({ id, nodes }) => `${id}: ${nodes[0].html}`)).toEqual([]);

  await expect(page.getByText("Guest limit reached. It does not reset.").first()).toBeVisible();
  await openUsage(page);
  const usageDialog = page.getByRole("dialog", { name: "Usage" });
  const guestBar = usageDialog.getByRole("progressbar", { name: "Messages as a guest" });
  await expect(guestBar).toHaveAttribute("aria-valuenow", "1");
  await expect(guestBar).toHaveAttribute("aria-valuemax", "1");
  await expect(usageDialog.getByText("Guest limit reached. It does not reset.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(usageDialog).toBeHidden();

  const chat = new URL(page.url()).pathname;
  await alert.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`/sign-in?next=${chat}`);
  await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
});

// The server's side is in guests.test.ts. Changing it here would reach other files' tests.
test("there is no guest button while an admin has turned guests off", async ({ page }) => {
  await page.route("**/api/sign-in-options", (route) =>
    route.fulfill({
      json: { allowsSignUps: false, turnstileSiteKey: null, guestMessages: 0, showsSignIn: true },
    }),
  );
  await page.goto("/");
  await expect(page).toHaveURL("/sign-in");
  await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Continue as guest" })).toBeHidden();
});

test("a refused guest start says why, and stays on the sign-in page", async ({ page }) => {
  await page.route("**/api/auth/sign-in/anonymous", (route) =>
    route.fulfill({ status: 429, json: { error: "Too many" } }),
  );
  await page.goto("/c/00000000-0000-4000-8000-000000000000");
  await page.getByRole("button", { name: "Continue as guest" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Too many guests from your network today. Please sign in.",
  );
  await expect(page).toHaveURL(/\/sign-in\?next=/);
});

// A request that hideSignIn still holds would otherwise fail a test that has already passed.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

/** The deployed site's switch (#61): the same server, with the sign-in buttons hidden. */
const hideSignIn = (page: Page) =>
  page.route("**/api/sign-in-options", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), showsSignIn: false } });
  });

test("while sign-in is hidden, a visitor chats at once and is never offered to sign in", async ({
  page,
}) => {
  await hideSignIn(page);
  await page.goto("/");
  await expect(page).toHaveURL("/");
  await expect(sidebar(page).getByText("You are chatting as a guest.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeHidden();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeHidden();

  await page.getByRole("button", { name: "Start New Chat" }).click();
  await send(page, "Hello unseen");
  await expect(page.getByText("Mock response to: Hello unseen")).toBeVisible();

  // A page that needs an account leads back to the chat, not to sign in.
  await page.goto("/my-agents");
  await expect(page).toHaveURL("/");
  // Typed in, the page still works, so that accounts can sign in.
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
});

test("while sign-in is hidden, the guest limit offers no sign-in", async ({ page }) => {
  await hideSignIn(page);
  await setGuestMessages(page, 1);
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await send(page, "First");
  await expect(page.getByText("Mock response to: First")).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await send(page, "Second");
  const alert = page.getByRole("alert");
  await expect(alert).toContainText("You have used all the messages of a guest.");
  await expect(alert).toContainText("You can still read your chats.");
  await expect(alert.getByRole("link", { name: "Sign in" })).toBeHidden();
  await setGuestMessages(page, 20);
});
