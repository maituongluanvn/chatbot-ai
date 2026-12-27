import { expect, type Page, test } from "./signed-in";

// The mock model repeats the prompt at about 20 ms a word, so this takes a few seconds.
const LONG_TEXT = Array.from({ length: 200 }, (_, index) => `word${index}`).join(" ");
const LONG_ANSWER = `Mock response to: ${LONG_TEXT}`;

const answer = (page: Page) => page.locator('[data-role="assistant"] [data-text]').last();
const send = async (page: Page, text: string) => {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
};

test.describe("Streaming chat", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: "Start New Chat" }).click();
    await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("textbox", { name: "Message" })).toBeEnabled();
  });

  test("a sent message is answered and survives a reload", async ({ page }) => {
    await send(page, "Hello there");
    await expect(answer(page)).toHaveText("Mock response to: Hello there");
    await expect(page.getByRole("textbox", { name: "Message" })).toHaveValue("");

    await page.reload();
    await expect(page.locator("[data-role]")).toHaveCount(2);
    await expect(answer(page)).toHaveText("Mock response to: Hello there");
  });

  test("reloading during a long answer continues it with no lost or repeated text", async ({
    page,
  }) => {
    await send(page, LONG_TEXT);
    await expect(answer(page)).toContainText("word20");
    await page.reload();

    // Still being written, so this is the resumed stream and not the saved message.
    await expect(answer(page)).toContainText("word20");
    await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
    await expect(answer(page)).toHaveText(LONG_ANSWER, { timeout: 15_000 });
    await expect(page.locator("[data-role]")).toHaveCount(2);

    await page.reload();
    await expect(answer(page)).toHaveText(LONG_ANSWER);
  });

  test("a second tab shows the same answer while it is written", async ({ page, context }) => {
    const other = await context.newPage();
    await other.goto(page.url());
    await expect(other.getByRole("textbox", { name: "Message" })).toBeEnabled();

    await send(page, LONG_TEXT);
    await expect(answer(other)).toContainText("word20");
    await expect(other.getByRole("button", { name: "Stop" })).toBeVisible();

    for (const tab of [page, other]) {
      await expect(answer(tab)).toHaveText(LONG_ANSWER, { timeout: 15_000 });
      await expect(tab.locator("[data-role]")).toHaveCount(2);
    }
  });

  test("Stop ends the answer on the server and keeps the partial text", async ({ page }) => {
    await send(page, LONG_TEXT);
    await expect(answer(page)).toContainText("word20");
    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("button", { name: "Send" })).toBeVisible();

    await page.reload();
    await expect(answer(page)).toContainText("word20");
    await expect(page.getByRole("textbox", { name: "Message" })).toBeEnabled();
    await expect(answer(page)).not.toContainText("word199");

    await send(page, "Next question");
    await expect(page.getByText("Mock response to: Next question")).toBeVisible();
  });

  test("an unknown conversation shows a not-found page", async ({ page }) => {
    await page.goto(`/c/${crypto.randomUUID()}`);
    await expect(page.getByText("Conversation not found")).toBeVisible();
  });
});

test("a lost connection during an answer recovers by itself", async ({ page }) => {
  const sockets: { close: () => Promise<void> }[] = [];
  await page.routeWebSocket(/\/agents\//, (socket) => {
    socket.connectToServer();
    sockets.push(socket);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeEnabled();

  await send(page, LONG_TEXT);
  await expect(answer(page)).toContainText("word20");
  await sockets[0].close();

  await expect(page.getByText("Reconnecting...")).toBeVisible();
  await expect(answer(page)).toHaveText(LONG_ANSWER, { timeout: 20_000 });
  await expect(page.locator("[data-role]")).toHaveCount(2);
  expect(sockets).toHaveLength(2);
});
