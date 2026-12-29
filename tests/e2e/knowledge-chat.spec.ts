import { expect, type Page, test } from "./signed-in";

const doc = (name: string, content: string) => ({
  name,
  mimeType: "text/markdown",
  buffer: Buffer.from(content),
});

const upload = (page: Page, file: ReturnType<typeof doc>) =>
  page.getByLabel("Upload a document").setInputFiles(file);

const documents = (page: Page) =>
  page.getByRole("list", { name: "Documents" }).getByRole("listitem");

const ask = async (page: Page, question: string) => {
  await page.getByRole("textbox", { name: "Message" }).fill(question);
  await page.getByRole("button", { name: "Send" }).click();
  return page.locator('[data-role="assistant"] [data-text]').last();
};

test("a chat answers from a knowledge base, opens a source, and drops a deleted document", async ({
  page,
}) => {
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "New knowledge base" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Handbook");
  await page.getByRole("button", { name: "Create" }).click();
  await upload(page, doc("refunds.md", "Refunds take 14 days from delivery."));
  await upload(page, doc("shipping.md", "Shipping takes 3 days."));
  await expect(documents(page).getByText("Ready")).toHaveCount(2, { timeout: 15_000 });

  await page.goto("/");
  await page.getByRole("button", { name: "New chat", exact: true }).first().click();
  await page.getByLabel("Knowledge base").selectOption({ label: "Handbook" });
  const answer = await ask(page, "How long do refunds take?");

  // The mock repeats the question with the passage it was given.
  await expect(answer).toContainText("Refunds take 14 days from delivery.");
  const sources = page.getByRole("list", { name: "Sources" });
  const source = sources.getByRole("button", { name: "[1] refunds.md" });
  await expect(source).toBeVisible();
  await expect(sources).not.toContainText("shipping.md");

  await source.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Refunds take 14 days from delivery.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  // Delete the document it cited, then ask again in the same chat.
  const chatUrl = page.url();
  await page.goto("/knowledge");
  await page.getByRole("link", { name: /Handbook/ }).click();
  await page.getByRole("button", { name: "Delete refunds.md" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(documents(page)).toHaveCount(1);

  await page.goto(chatUrl);
  const again = await ask(page, "How long do refunds take?");
  await expect(again).toContainText("Mock response to: How long do refunds take?");
  await expect(again).not.toContainText("refunds.md");
  // The earlier answer keeps its source; the new one has none.
  await expect(
    page.locator('[data-role="assistant"]').last().getByRole("list", { name: "Sources" }),
  ).toHaveCount(0);
});
