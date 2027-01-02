import AxeBuilder from "@axe-core/playwright";
import { textContrast } from "./contrast";
import { choose } from "./select";
import { expect, type Page, test } from "./signed-in";

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

// They change the settings of the whole site, so one after the other.
test.describe.configure({ mode: "serial" });

const setDefault = async (page: Page, defaultModelId: string) => {
  const response = await page.request.patch(`${adminUrl}/api/admin/settings`, {
    headers: { Origin: adminUrl },
    data: { defaultModelId },
  });
  expect(response.ok()).toBe(true);
};

const signInAsAdmin = async (page: Page, password = "adminadmin") => {
  await page.goto(`${adminUrl}/login`);
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
};

const openPage = async (page: Page, name: string) => {
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
};

const answeredBy = async (page: Page) => {
  const id = new URL(page.url()).pathname.split("/").at(-1);
  const response = await page.request.get(`/agents/chat-agent/${id}/get-messages`);
  const messages: { role: string; metadata?: { modelId?: string } }[] = await response.json();
  return messages.filter(({ role }) => role === "assistant").map((m) => m.metadata?.modelId);
};

const ask = async (page: Page, text: string) => {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(`Mock response to: ${text}`)).toBeVisible();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
};

test("the admin site needs a login, and signing out ends it", async ({ page }) => {
  await page.goto(`${adminUrl}/settings`);
  await expect(page).toHaveURL(`${adminUrl}/login`);

  await signInAsAdmin(page, "wrong-password");
  await expect(page.getByRole("alert")).toHaveText("Wrong username or password.");

  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${adminUrl}/login`);
  await page.goto(`${adminUrl}/models`);
  await expect(page).toHaveURL(`${adminUrl}/login`);
});

test("/audit leads to /logs", async ({ page }) => {
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto(`${adminUrl}/audit`);
  await expect(page).toHaveURL(`${adminUrl}/logs`);
  await expect(page.getByRole("heading", { name: "Logs", exact: true, level: 1 })).toBeVisible();
});

test("server logs filter by level, event and request", async ({ page }) => {
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const refused = await page.request.post(`${adminUrl}/api/admin/session`, {
    headers: { Origin: adminUrl },
    data: { username: "nobody", password: "wrong-password" },
  });
  expect(refused.status()).toBe(401);
  const requestId = refused.headers()["x-request-id"];
  expect(requestId).toBeTruthy();

  await openPage(page, "Logs");
  await page.getByRole("tab", { name: "Server logs" }).click();
  await choose(page, "Level", "Warning");
  await page.getByLabel("Event").fill("admin.login.refused");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const row = page.getByRole("listitem").filter({ hasText: "admin.login.refused" });
  await expect(row.first()).toBeVisible();
  await expect(row.first()).toContainText("Warning");

  await page.getByLabel("Request ID").fill(requestId as string);
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(row).toHaveCount(1);

  await page.getByLabel("Request ID").fill("no-such-request");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.getByText("No server logs in this time range")).toBeVisible();
});

test("a new default model answers the next message of an open chat", async ({ page, context }) => {
  const admin = await context.newPage();
  await signInAsAdmin(admin);
  await openPage(admin, "Models");
  await setDefault(admin, "gpt-oss-120b");

  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await ask(page, "first");

  const gemma = admin.getByRole("listitem", { name: "Gemma 4 26B" });
  // Says "Test and set as default" while the model is off or has not passed.
  await gemma.getByRole("button", { name: "More for Gemma 4 26B" }).click();
  await admin.getByRole("menuitem", { name: /set as default/i }).click();
  await expect(gemma.getByText("Default", { exact: true })).toBeVisible();

  await ask(page, "second");
  await expect
    .poll(() => answeredBy(page))
    .toEqual(["mock:@cf/openai/gpt-oss-120b", "mock:@cf/google/gemma-4-26b-a4b-it"]);
  // The menu of the open chat names the new default, without a reload.
  const chosen = page.getByRole("combobox", { name: "Model" });
  await expect(chosen).toHaveText("Default (Gemma 4 26B)");

  await openPage(admin, "Logs");
  await expect(admin.getByText("default_model_id").first()).toBeVisible();
  await setDefault(admin, "gpt-oss-120b");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(chosen).toHaveText("Default (GPT-OSS 120B)");
});

test("a user picks a model for one chat, and it stays after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  const picker = page.getByRole("combobox", { name: "Model" });
  await choose(page, "Model", "Gemma 4 26B");
  await expect(picker).toBeEnabled();
  await page.reload();
  await expect(picker).toHaveText("Gemma 4 26B");

  await ask(page, "hello");
  await expect.poll(() => answeredBy(page)).toEqual(["mock:@cf/google/gemma-4-26b-a4b-it"]);
});

test("a model has a daily message limit for each user, or none", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Models");
  const card = page.getByRole("listitem", { name: "Qwen 3.8 27B" });
  await card.getByRole("button", { name: "Show details for Qwen 3.8 27B" }).click();
  await expect(card).not.toContainText("messages a day per user");

  await card.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit Qwen 3.8 27B" });
  await dialog.getByLabel("Messages a day per user").fill("25");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toContainText("25 messages a day per user");

  await card.getByRole("button", { name: "Edit" }).click();
  const edit = page.getByRole("dialog", { name: "Edit Qwen 3.8 27B" });
  await edit.getByLabel("Messages a day per user").fill("");
  await edit.getByRole("button", { name: "Save" }).click();
  await expect(edit).toBeHidden();
  await expect(card).not.toContainText("messages a day per user");
});

test("the settings page saves the system prompt", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Settings");
  const prompt = page.getByRole("textbox", { name: "System prompt" });
  const text = `Be brief. ${Date.now()}`;
  await prompt.fill(text);
  await page.getByRole("form", { name: "Chat" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(prompt).toHaveValue(text);
});

test("an image stops at a model that cannot read it, which offers one that can", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  const picker = page.getByRole("combobox", { name: "Model" });
  await choose(page, "Model", "GPT-OSS 120B");
  await page.getByLabel("Files", { exact: true }).setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  const notice = page.getByRole("alert").filter({ hasText: "cannot read images." });
  await expect(notice).toBeVisible();
  expect(await textContrast(notice.locator('[data-slot="title"]'))).toBeGreaterThanOrEqual(4.5);
  expect(await textContrast(notice.locator('[data-slot="icon"]'))).toBeGreaterThanOrEqual(3);
  const axe = await new AxeBuilder({ page }).include('[role="alert"]').analyze();
  expect(axe.violations.map(({ id, nodes }) => `${id}: ${nodes[0].html}`)).toEqual([]);
  await page.getByRole("textbox", { name: "Message" }).fill("What is it?");
  const send = page.getByRole("button", { name: "Send" });
  await expect(send).toBeDisabled();

  await page.getByRole("button", { name: "Use Gemma 4 26B" }).click();
  await expect(picker).toHaveText("Gemma 4 26B");
  await send.click();
  await expect(page.getByText("Mock response to: What is it?")).toBeVisible();

  await page.reload();
  const image = page.getByRole("img", { name: "dot.png" });
  await expect(image).toBeVisible();
  await expect
    .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBe(1);
});

const patchUser = async (page: Page, search: string, change: Record<string, unknown>) => {
  const list = await page.request.get(`${adminUrl}/api/admin/users?search=${search}`);
  const [user] = (await list.json()).users;
  const response = await page.request.patch(`${adminUrl}/api/admin/users/${user.id}`, {
    headers: { Origin: adminUrl },
    data: change,
  });
  expect(response.ok()).toBe(true);
};

test("a user at their limit keeps their message, and can send after the limit is raised", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await ask(page, "first");
  const session = await (await page.request.get("/api/auth/get-session")).json();
  const email = session.user.email as string;

  const admin = await context.newPage();
  await signInAsAdmin(admin);
  await openPage(admin, "Users");
  await admin.getByRole("searchbox", { name: "Search users" }).fill(email);
  await admin.getByRole("button", { name: "Search", exact: true }).click();
  const row = admin.getByRole("main").getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row.getByText(/^1 message,/)).toBeVisible();
  await row.getByRole("button", { name: "Limits" }).click();
  await admin.getByLabel("Messages a day").fill("1");
  await admin.getByRole("button", { name: "Save" }).click();
  await expect(row.getByText(/^1 message of 1,/)).toBeVisible();

  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("one too many");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("You have reached your limit for today.")).toBeVisible();
  await expect(composer).toHaveValue("one too many");

  await patchUser(admin, encodeURIComponent(email), { dailyMessages: null, dailyTokens: null });
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Mock response to: one too many")).toBeVisible();
});

test("the usage page shows the messages of today by day, model and user", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Usage");
  await expect(page.getByRole("heading", { name: "By model" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "GPT-OSS 120B" })).toBeVisible();

  const chart = page.getByRole("slider", { name: "Messages, by day" });
  await chart.focus();
  await expect(chart).toHaveAttribute("aria-valuetext", /: [1-9][\d,]* messages?$/);
  await page.getByText("Show every day as a table").click();
  await expect(page.getByRole("row")).toHaveCount(31);
  await choose(page, "Time range", "Last 7 days");
  await expect(page.getByRole("row")).toHaveCount(8);
});

test("the settings page saves a limit", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Settings");
  const limit = page.getByRole("spinbutton", { name: "Messages for each user a day" });
  const next = (await limit.inputValue()) === "101" ? "100" : "101";
  await limit.fill(next);
  await page.getByRole("form", { name: "Limits" }).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible();
  await page.reload();
  await expect(limit).toHaveValue(next);
});

test("sign-ups open and close from the settings page", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Settings");
  const allowsSignUps = async () =>
    (await (await page.request.get("/api/sign-in-options")).json()).allowsSignUps;
  const group = page.getByRole("form", { name: "Accounts" });
  const box = group.getByRole("checkbox", { name: "New people can join" });
  for (const isOpen of [true, false]) {
    await box.setChecked(isOpen);
    expect(await allowsSignUps()).toBe(!isOpen);
    await group.getByRole("button", { name: "Save" }).click();
    await expect(group.getByText("Not saved yet")).toBeHidden();
    expect(await allowsSignUps()).toBe(isOpen);
  }
});

test("leaving the settings with unsaved changes asks first", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Settings");
  await page.getByRole("textbox", { name: "System prompt" }).fill("Not saved");
  await page.getByRole("link", { name: "Logs", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("textbox", { name: "System prompt" })).toHaveValue("Not saved");
  await page.getByRole("link", { name: "Logs", exact: true }).click();
  await dialog.getByRole("button", { name: "Leave" }).click();
  await expect(page.getByRole("heading", { name: "Logs", level: 1 })).toBeVisible();
});

test("the connection form of a deployed site shows every field at first", async ({ page }) => {
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.route("**/api/admin/connection", async (route) => {
    const response = await route.fetch();
    const deployed = { source: "environment", mode: "binding", gatewayId: "own", hasBinding: true };
    await route.fulfill({ response, json: { ...(await response.json()), ...deployed } });
  });
  await openPage(page, "Connection");
  // From the start of the label, because the text of the two choices names these fields too.
  const gatewayId = page.getByLabel(/^Gateway ID/);
  await expect(gatewayId).toHaveValue("");
  await expect(page.getByLabel(/^Account ID/)).toBeEditable();
  await expect(page.locator("input[type=password]")).toHaveCount(2);
  await expect(page.getByLabel(/^Model ID/)).toBeEditable();

  await page.getByRole("radio", { name: "This Cloudflare account" }).check();
  await expect(page.getByLabel(/^Account ID/)).toBeHidden();
  await expect(page.locator("input[type=password]")).toHaveCount(1);
  await expect(gatewayId).toBeEditable();
});

test("a connection and its model, saved in one form, answer the next message of an open chat", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await ask(page, "before");

  const admin = await context.newPage();
  await signInAsAdmin(admin);
  await expect(admin.getByRole("heading", { name: "Overview" })).toBeVisible();
  await setDefault(admin, "gpt-oss-120b");
  await openPage(admin, "Connection");
  const save = admin.getByRole("button", { name: "Test and save" });
  // Account ID 32 zeros reaches the mock, on a local Worker only.
  await admin.getByLabel("Account ID").fill("0".repeat(32));
  await admin.getByLabel("Gateway ID").fill("e2e");
  const modelId = admin.getByLabel("Model ID");
  await expect(modelId).toHaveValue("@cf/openai/gpt-oss-120b");
  await modelId.fill("openai/gpt-6.2-sol");
  await admin.getByLabel("API token", { exact: false }).last().fill("token-of-the-browser-test");
  await admin.getByLabel("Admin password").fill("wrong");
  await save.click();
  await expect(admin.getByRole("alert")).toHaveText("The admin password is wrong.");
  await admin.getByLabel("Admin password").fill("adminadmin");
  await save.click();
  await expect(admin.getByText("GPT-6.2 Sol: answered")).toBeVisible();
  await expect(admin.getByText("Ends in test", { exact: true })).toBeVisible();

  await ask(page, "after");
  await expect
    .poll(() => answeredBy(page))
    .toEqual(["mock:@cf/openai/gpt-oss-120b", "mock:openai/gpt-6.2-sol"]);

  // A model of OpenAI can search the web. Its sources are still there after a reload.
  await ask(page, "the news");
  const source = page.getByRole("list", { name: "Sources" }).getByRole("link");
  await expect(source).toHaveAttribute("href", "https://example.com/news");
  await page.reload();
  await expect(source).toHaveText("Mock news page");

  await setDefault(admin, "gpt-oss-120b");
  const deleted = await admin.request.delete(`${adminUrl}/api/admin/models/openai-gpt-6.2-sol`, {
    headers: { Origin: adminUrl },
  });
  expect(deleted.ok()).toBe(true);
  await openPage(admin, "Connection");
  await admin.getByRole("button", { name: "Remove" }).click();
  const dialog = admin.getByRole("dialog", { name: "Remove the connection?" });
  await dialog.getByLabel("Admin password").fill("adminadmin");
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(admin.getByText("Not connected.")).toBeVisible();
});

test("shows models in two groups with their actions in a menu", async ({ page }) => {
  await signInAsAdmin(page);
  await openPage(page, "Models");
  const { models } = await (await page.request.get(`${adminUrl}/api/admin/models`)).json();
  const inUse = models.find((model: { enabled: boolean }) => model.enabled);
  const off = models.find((model: { enabled: boolean }) => !model.enabled);
  expect(inUse).toBeTruthy();
  expect(off).toBeTruthy();

  const inUseGroup = page.getByRole("region", { name: "In use" });
  const offGroup = page.getByRole("region", { name: "Off" });
  await expect(inUseGroup.getByRole("listitem", { name: inUse.label })).toBeVisible();
  await expect(offGroup.getByRole("listitem", { name: off.label })).toBeVisible();

  const row = offGroup.getByRole("listitem", { name: off.label });
  const more = row.getByRole("button", { name: `More for ${off.label}` });
  await more.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: "Test", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: /set as default/i })).toBeFocused();
  await expect(menu.getByRole("menuitem", { name: "Delete", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();

  await more.click();
  await expect(menu).toBeVisible();
  await page.getByRole("heading", { name: "Models", exact: true }).click();
  await expect(menu).toBeHidden();

  await row.getByRole("button", { name: `Show details for ${off.label}` }).click();
  await expect(row.getByText("Fallback")).toBeVisible();
  await expect(row.getByText("Limits")).toBeVisible();
  await expect(row.getByText(/context, .* output/)).toBeVisible();
});

test("the row menu stays on screen on a small phone, and closes with Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await page.goto(`${adminUrl}/models`);
  await expect(page.getByRole("heading", { name: "Models", exact: true, level: 1 })).toBeVisible();
  const row = page.getByRole("main").getByRole("listitem").last();
  const label = await row.getAttribute("aria-label");
  const more = row.getByRole("button", { name: `More for ${label}` });
  await more.scrollIntoViewIfNeeded();
  await more.click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  const box = await menu.boundingBox();
  expect(box).not.toBeNull();
  if (!box) throw new Error("The menu has no box");
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(844);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(more).toBeFocused();
});

test("a model from Cloudflare's list is added, tested with all others, and deleted", async ({
  page,
}) => {
  await signInAsAdmin(page);
  await openPage(page, "Models");
  const added = page.getByRole("listitem", { name: "gpt-oss-20b" });
  await page.getByRole("button", { name: "Add model" }).click();
  const list = page.getByRole("combobox", { name: "Model from Cloudflare" });
  await expect(list).toBeEnabled();
  await choose(page, "Model from Cloudflare", "openai/gpt-oss-20b");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(added.getByText("Not tested")).toBeVisible();

  await page.getByRole("button", { name: "Test all" }).click();
  await expect(page.getByText("Every model was tested.", { exact: true })).toBeVisible({
    timeout: 20_000,
  });
  await expect(added.getByText(/^Passed in/)).toBeVisible();

  await page.getByRole("searchbox", { name: "Search models" }).fill("oss-20b");
  await expect(page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await added.getByRole("button", { name: "More for gpt-oss-20b" }).click();
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Delete gpt-oss-20b?" });
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("No model matches")).toBeVisible();
});

test("the admin site works on a small phone, with the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  const menu = page.getByRole("button", { name: "Menu" });
  const names = ["Models", "Connection", "Usage", "Users", "Settings", "Logs", "Overview"];
  for (const name of names) {
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("link", { name, exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible();
    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.getByText("Loading...")).toHaveCount(0);
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra, name).toBe(0);
  }
  await menu.click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
});

test("filters guests on the Users page, and offers them no admin role", async ({
  page,
  browser,
}) => {
  const visitor = await browser.newContext();
  const guest = await visitor.newPage();
  await guest.goto("/sign-in");
  await guest.getByRole("button", { name: "Continue as guest" }).click();
  await expect(guest).toHaveURL("/");
  const session = await (await guest.request.get("/api/auth/get-session")).json();
  const email = session.user.email as string;
  await visitor.close();

  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await openPage(page, "Users");
  const show = async (kind: string) => {
    await choose(page, "Show", kind);
    await page.getByRole("searchbox", { name: "Search users" }).fill(email);
    await page.getByRole("button", { name: "Search", exact: true }).click();
  };
  const rows = page.getByRole("main").getByRole("listitem");

  await show("Guests");
  await expect(rows).toHaveCount(1);
  await expect(rows.getByRole("button", { name: "Make admin" })).toHaveCount(0);

  await show("Accounts");
  await expect(page.getByText("No users found")).toBeVisible();

  await show("All");
  await expect(rows).toHaveCount(1);
});

test("the Team tab adds a person, and an old /team bookmark lands on it", async ({ page }) => {
  const username = `e2e.team.${Date.now().toString(36)}`;
  await signInAsAdmin(page);
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();

  await page.goto(`${adminUrl}/team`);
  await expect(page.getByRole("heading", { name: "Users", exact: true, level: 1 })).toBeVisible();
  const team = page.getByRole("tab", { name: "Team" });
  await expect(team).toHaveAttribute("aria-selected", "true");
  await expect(page).toHaveURL(/\?tab=team$/);

  await page.getByRole("button", { name: "Add person" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a person" });
  await dialog.getByLabel("Username").fill(username);
  await choose(dialog, "Role", "Support");
  await dialog.getByLabel("Your password").fill("adminadmin");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await page
    .getByRole("dialog", { name: `Password for ${username}` })
    .getByRole("button", {
      name: "Done",
    })
    .click();
  await expect(page.getByRole("listitem", { name: username })).toBeVisible();

  // The other tab is the chat users, and it keeps its own place in the URL.
  await page.getByRole("tab", { name: "Chat users" }).click();
  await expect(page.getByRole("searchbox", { name: "Search users" })).toBeVisible();
  await expect(page).toHaveURL(`${adminUrl}/users`);
});

test("creates an account and shows its password once", async ({ page }) => {
  const username = `e2e.${Date.now().toString(36)}`;
  await signInAsAdmin(page);
  await openPage(page, "Users");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Username").fill(username);
  await page.getByRole("button", { name: "Create", exact: true }).click();

  const shown = page.getByRole("dialog", { name: `Password for ${username}` });
  const password = (await shown.locator("p.font-mono").innerText()).trim();
  expect(password).toHaveLength(32);
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText(password)).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search users" }).fill(username);
  await page.getByRole("button", { name: "Search" }).click();
  const account = page.getByRole("listitem", { name: username });
  await expect(account.getByRole("button", { name: "New password" })).toBeVisible();
  await expect(page.getByText("@account.invalid")).toHaveCount(0);
});
