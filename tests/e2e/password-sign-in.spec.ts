import { type APIRequestContext, expect, type Page, test } from "@playwright/test";

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;
const headers = { Origin: adminUrl };

/** What an admin does on the Users page, without the page. */
async function makeAccount(request: APIRequestContext) {
  const login = await request.post(`${adminUrl}/api/admin/session`, {
    headers,
    data: { username: "admin", password: "adminadmin" },
  });
  expect(login.ok()).toBe(true);
  const username = `chat.${Date.now().toString(36)}.${Math.floor(Math.random() * 1000)}`;
  const made = await request.post(`${adminUrl}/api/admin/users`, { headers, data: { username } });
  expect(made.status()).toBe(201);
  const { user, password } = (await made.json()) as { user: { id: string }; password: string };
  return { id: user.id, username, password };
}

const signIn = async (page: Page, username: string, password: string) => {
  await page.goto("/sign-in");
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
};

test("an account that an admin made signs in, and sees its username", async ({ page, request }) => {
  const { username, password } = await makeAccount(request);
  await signIn(page, username, "x".repeat(32));
  await expect(page.getByRole("alert")).toHaveText("Wrong username or password.");

  await signIn(page, username, password);
  await expect(page.getByRole("button", { name: "Start New Chat" })).toBeVisible();

  await page.goto("/account");
  await expect(page.getByRole("main").getByText(username).first()).toBeVisible();
  await expect(page.getByText("@account.invalid")).toHaveCount(0);
  await page.getByRole("button", { name: "Delete account" }).click();
  await page.getByLabel(`Type ${username} to confirm`).fill(username);
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Delete account" }),
  ).toBeEnabled();
});

test("a suspended account is told so", async ({ page, request }) => {
  const { id, username, password } = await makeAccount(request);
  const banned = await request.patch(`${adminUrl}/api/admin/users/${id}`, {
    headers,
    data: { isBanned: true },
  });
  expect(banned.ok()).toBe(true);
  await signIn(page, username, password);
  await expect(page.getByRole("alert")).toHaveText("This account is suspended.");
});
