import { expect, type Page, test } from "./signed-in";

const answer = (page: Page) => page.locator('[data-role="assistant"] [data-text]').last();
const header = (page: Page) => page.getByRole("banner");

const fillAgent = async (page: Page, name: string, instructions: string) => {
  const dialog = page.getByRole("dialog", { name: /agent$/ });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Instructions").fill(instructions);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
};

test("create an agent, chat with it, edit and delete it, and the old chat still opens", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Agents" }).click();
  await expect(page).toHaveURL(/\/my-agents$/);
  await expect(page.getByText("You have no agents yet.")).toBeVisible();

  await page.getByRole("button", { name: "New agent" }).click();
  await fillAgent(page, "Pirate", "Talk like a pirate.");
  await expect(page.getByRole("heading", { name: "Pirate" })).toBeVisible();

  await page.getByRole("button", { name: "Chat with Pirate" }).click();
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
  const chatUrl = page.url();
  await expect(header(page)).toContainText("Pirate");
  await page.getByRole("textbox", { name: "Message" }).fill("Ahoy");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(answer(page)).toHaveText("Mock response to: Ahoy");

  await page.getByRole("link", { name: "Agents" }).click();
  await page.getByRole("button", { name: "Edit Pirate" }).click();
  await expect(
    page.getByRole("dialog", { name: "Edit agent" }).getByLabel("Instructions"),
  ).toHaveValue("Talk like a pirate.");
  await fillAgent(page, "Captain", "Talk like a captain.");
  await expect(page.getByRole("heading", { name: "Captain" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pirate" })).toBeHidden();

  await page.getByRole("button", { name: "Delete Captain" }).click();
  await page
    .getByRole("dialog", { name: "Delete this agent?" })
    .getByRole("button", { name: "Delete" })
    .click();
  await expect(page.getByText("You have no agents yet.")).toBeVisible();

  await page.goto(chatUrl);
  await expect(page.locator("[data-role]")).toHaveCount(2);
  await expect(answer(page)).toHaveText("Mock response to: Ahoy");
  await expect(header(page)).not.toContainText("Captain");
  await page.getByRole("textbox", { name: "Message" }).fill("Still there?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(answer(page)).toHaveText("Mock response to: Still there?");
});
