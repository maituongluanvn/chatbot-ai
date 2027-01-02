import { choose } from "./select";
import { expect, type Page, test } from "./signed-in";

const roleLabel = (role: string) => role.charAt(0).toUpperCase() + role.slice(1);

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

const signIn = async (page: Page, username: string, password: string) => {
  await page.goto(`${adminUrl}/login`);
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Overview", level: 1 })).toBeVisible();
};

const openPage = async (page: Page, name: string) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
};

/** The team lives on the Users page now, behind its own tab (#89). */
const openTeam = async (page: Page) => {
  await openPage(page, "Users");
  await page.getByRole("tab", { name: "Team" }).click();
  await expect(page.getByRole("button", { name: "Add person" })).toBeVisible();
};

/** Adds someone on the Team tab and returns the password that it shows once. */
const addPerson = async (page: Page, username: string, role: string, ownPassword: string) => {
  await page.getByRole("button", { name: "Add person" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  await dialog.getByLabel("Username").fill(username);
  await choose(dialog, "Role", roleLabel(role));
  await dialog.getByLabel("Your password").fill(ownPassword);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  const shown = page.getByRole("dialog", { name: `Password for ${username}` });
  const password = await shown.locator("p.font-mono").innerText();
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("listitem", { name: username })).toBeVisible();
  return password;
};

const remove = async (page: Page, username: string, ownPassword: string) => {
  await page
    .getByRole("listitem", { name: username })
    .getByRole("button", { name: "Remove" })
    .click();
  const dialog = page.getByRole("dialog", { name: `Remove ${username}?` });
  await dialog.getByLabel("Your password").fill(ownPassword);
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("listitem", { name: username })).toHaveCount(0);
};

const PAGES: Record<string, string[]> = {
  owner: ["Overview", "Models", "Connection", "Usage", "Users", "Settings", "Logs"],
  admin: ["Overview", "Models", "Usage", "Users", "Settings", "Logs"],
  support: ["Overview", "Models", "Usage", "Users", "Settings"],
  viewer: ["Overview", "Models", "Usage", "Settings"],
};

for (const [role, pages] of Object.entries(PAGES)) {
  test(`${role} sees only the pages of this role`, async ({ page, browser }) => {
    const username = `${role}-${crypto.randomUUID().slice(0, 8)}`;
    await signIn(page, "admin", "adminadmin");
    await openTeam(page);
    const password = await addPerson(page, username, role, "adminadmin");

    const context = await browser.newContext();
    const theirs = await context.newPage();
    const refused: string[] = [];
    theirs.on("response", (response) => {
      if (response.status() === 403) refused.push(response.url());
    });
    await signIn(theirs, username, password);
    const nav = theirs.getByRole("navigation", { name: "Admin pages" });
    await expect(nav.getByRole("link")).toHaveText(pages);
    for (const name of pages) {
      await openPage(theirs, name);
      await expect(theirs.getByText("Loading...")).toHaveCount(0);
      await expect(theirs.getByRole("alert")).toHaveCount(0);
    }
    // The pages ask the server only for what this role may read.
    expect(refused).toEqual([]);

    for (const name of PAGES.owner.filter((other) => !pages.includes(other))) {
      await theirs.goto(`${adminUrl}/${name.toLowerCase()}`);
      await expect(theirs.getByText("Your role cannot open this page.")).toBeVisible();
    }

    await remove(page, username, "adminadmin");
    await theirs.goto(`${adminUrl}/overview`);
    await expect(theirs).toHaveURL(`${adminUrl}/login`);
    await context.close();
  });
}

test("support opens an old /team link and sees the chat users, with no Team tab", async ({
  page,
  browser,
}) => {
  const username = `support-${crypto.randomUUID().slice(0, 8)}`;
  await signIn(page, "admin", "adminadmin");
  await openTeam(page);
  const password = await addPerson(page, username, "support", "adminadmin");

  const context = await browser.newContext();
  const theirs = await context.newPage();
  const teamCalls: string[] = [];
  theirs.on("request", (request) => {
    if (request.url().includes("/api/admin/team")) teamCalls.push(request.url());
  });
  await signIn(theirs, username, password);
  await theirs.goto(`${adminUrl}/team`);
  await expect(theirs.getByRole("heading", { name: "Users", exact: true, level: 1 })).toBeVisible();
  await expect(theirs.getByRole("searchbox", { name: "Search users" })).toBeVisible();
  await expect(theirs.getByRole("tab")).toHaveCount(0);
  await expect(theirs.getByRole("button", { name: "Add person" })).toHaveCount(0);
  expect(teamCalls).toEqual([]);

  await context.close();
  await remove(page, username, "adminadmin");
});

test("a viewer has no buttons that change something", async ({ page, browser }) => {
  const username = `viewer-${crypto.randomUUID().slice(0, 8)}`;
  await signIn(page, "admin", "adminadmin");
  await openTeam(page);
  const password = await addPerson(page, username, "viewer", "adminadmin");

  const context = await browser.newContext();
  const theirs = await context.newPage();
  await signIn(theirs, username, password);
  await expect(theirs.getByRole("button", { name: "Set as default" })).toHaveCount(0);
  await openPage(theirs, "Models");
  await expect(theirs.getByRole("listitem", { name: "GPT-OSS 120B" })).toBeVisible();
  await expect(theirs.getByRole("main").getByRole("button", { name: "Edit" })).toHaveCount(0);
  await expect(theirs.getByRole("button", { name: /^More for / })).toHaveCount(0);
  await openPage(theirs, "Settings");
  await expect(theirs.getByRole("textbox", { name: "System prompt" })).toBeDisabled();
  await expect(theirs.getByRole("main").getByRole("button")).toHaveCount(0);
  await openPage(theirs, "Usage");
  await expect(theirs.getByRole("heading", { name: "By user" })).toHaveCount(0);
  await context.close();
  await remove(page, username, "adminadmin");
});

test("an admin adds people and changes their role, but cannot touch an owner", async ({
  page,
  browser,
}) => {
  const id = crypto.randomUUID().slice(0, 8);
  await signIn(page, "admin", "adminadmin");
  await openTeam(page);
  const password = await addPerson(page, `ada-${id}`, "admin", "adminadmin");

  const context = await browser.newContext();
  const theirs = await context.newPage();
  await signIn(theirs, `ada-${id}`, password);
  await openTeam(theirs);
  const owner = theirs.getByRole("listitem", { name: "admin", exact: true });
  await expect(owner.getByText("Owner")).toBeVisible();
  await expect(owner.getByRole("button")).toHaveCount(0);

  await theirs.getByRole("button", { name: "Add person" }).click();
  const addDialog = theirs.getByRole("dialog", { name: "Add a person" });
  const role = addDialog.getByRole("combobox", { name: "Role" });
  await role.click();
  await expect(theirs.getByRole("option")).toHaveText(["Admin", "Support", "Viewer"]);
  // Escape closes the open list first, then the dialog.
  await theirs.keyboard.press("Escape");
  await expect(theirs.getByRole("option")).toHaveCount(0);
  await expect(addDialog).toBeVisible();
  await theirs.keyboard.press("Escape");
  await expect(addDialog).toBeHidden();

  await addPerson(theirs, `sam-${id}`, "viewer", password);
  const sam = theirs.getByRole("listitem", { name: `sam-${id}` });
  await sam.getByRole("button", { name: "Change role" }).click();
  const dialog = theirs.getByRole("dialog", { name: `Change the role of sam-${id}` });
  await choose(dialog, "Role", "Support");
  await dialog.getByLabel("Your password").fill("wrong");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("The admin password is wrong.");
  await dialog.getByLabel("Your password").fill(password);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(sam.getByText("Support", { exact: true })).toBeVisible();

  await remove(theirs, `sam-${id}`, password);
  await context.close();
  await remove(page, `ada-${id}`, "adminadmin");
});
