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
  await expect(page.getByRole("heading", { name: "Models", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${adminUrl}/login`);
  await page.goto(`${adminUrl}/models`);
  await expect(page).toHaveURL(`${adminUrl}/login`);
});

test("a new default model answers the next message of an open chat", async ({ page, context }) => {
  const admin = await context.newPage();
  await signInAsAdmin(admin);
  await expect(admin.getByRole("heading", { name: "Models", exact: true })).toBeVisible();
  await setDefault(admin, "gpt-oss-120b");

  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await ask(page, "first");

  const gemma = admin.getByRole("listitem", { name: "Gemma 4 26B" });
  await gemma.getByRole("button", { name: "Test" }).click();
  await expect(gemma.getByText(/^Passed in/)).toBeVisible();
  const enable = gemma.getByRole("button", { name: "Enable" });
  if (await enable.isVisible()) await enable.click();
  await gemma.getByRole("button", { name: "Set as default" }).click();
  await expect(gemma.getByText("Default", { exact: true })).toBeVisible();

  await ask(page, "second");
  await expect
    .poll(() => answeredBy(page))
    .toEqual(["mock:@cf/openai/gpt-oss-120b", "mock:@cf/google/gemma-4-26b-a4b-it"]);

  await admin.getByRole("link", { name: "Audit" }).click();
  await expect(admin.getByText("default_model_id").first()).toBeVisible();
  await setDefault(admin, "gpt-oss-120b");
});

test("a user picks a model for one chat, and it stays after a reload", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  const picker = page.getByRole("combobox", { name: "Model" });
  await picker.selectOption({ label: "Gemma 4 26B" });
  await expect(picker).toBeEnabled();
  await page.reload();
  await expect(picker).toHaveValue("gemma-4-26b-a4b-it");

  await ask(page, "hello");
  await expect.poll(() => answeredBy(page)).toEqual(["mock:@cf/google/gemma-4-26b-a4b-it"]);
});

test("the settings page saves the system prompt", async ({ page }) => {
  await signInAsAdmin(page);
  await page.getByRole("link", { name: "Settings" }).click();
  const prompt = page.getByRole("textbox", { name: "System prompt" });
  const text = `Be brief. ${Date.now()}`;
  await prompt.fill(text);
  await page.getByRole("button", { name: "Save prompt" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(prompt).toHaveValue(text);
});

test("an image stops at a model that cannot read it, which offers one that can", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  const picker = page.getByRole("combobox", { name: "Model" });
  await picker.selectOption({ label: "GPT-OSS 120B" });
  await page.getByLabel("Files", { exact: true }).setInputFiles({
    name: "dot.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByText("GPT-OSS 120B cannot read images.")).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("What is it?");
  const send = page.getByRole("button", { name: "Send" });
  await expect(send).toBeDisabled();

  await page.getByRole("button", { name: "Use Gemma 4 26B" }).click();
  await expect(picker).toHaveValue("gemma-4-26b-a4b-it");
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
  await admin.getByRole("link", { name: "Users" }).click();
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
  await page.getByRole("link", { name: "Usage" }).click();
  await expect(page.getByRole("heading", { name: "By model" })).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: "GPT-OSS 120B" })).toBeVisible();

  const chart = page.getByRole("slider", { name: "Messages, by day" });
  await chart.focus();
  await expect(chart).toHaveAttribute("aria-valuetext", /: [1-9][\d,]* messages?$/);
  await page.getByText("Show every day as a table").click();
  await expect(page.getByRole("row")).toHaveCount(31);
  await page.getByRole("combobox", { name: "Time range" }).selectOption("7");
  await expect(page.getByRole("row")).toHaveCount(8);
});

test("the settings page saves a limit", async ({ page }) => {
  await signInAsAdmin(page);
  await page.getByRole("link", { name: "Settings" }).click();
  const limit = page.getByRole("spinbutton", { name: "Messages for each user a day" });
  const next = (await limit.inputValue()) === "101" ? "100" : "101";
  await limit.fill(next);
  await page.getByRole("button", { name: "Save: Messages for each user a day" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await expect(limit).toHaveValue(next);
});

test("sign-ups open and close from the settings page", async ({ page }) => {
  await signInAsAdmin(page);
  await page.getByRole("link", { name: "Settings" }).click();
  const options = async () => (await page.request.get("/api/sign-in-options")).json();
  await expect(page.getByRole("heading", { name: "New accounts: closed" })).toBeVisible();
  await page.getByRole("button", { name: "Open sign-ups" }).click();
  await expect(page.getByRole("heading", { name: "New accounts: open" })).toBeVisible();
  expect((await options()).allowsSignUps).toBe(true);
  await page.getByRole("button", { name: "Close sign-ups" }).click();
  await expect(page.getByRole("heading", { name: "New accounts: closed" })).toBeVisible();
  expect((await options()).allowsSignUps).toBe(false);
});
