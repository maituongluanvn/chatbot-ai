import { expect, type Page, test } from "./signed-in";

const answer = (page: Page) => page.locator('[data-role="assistant"] [data-text]').last();
const sidebar = (page: Page) => page.getByRole("navigation", { name: "Chats" });

const send = async (page: Page, text: string) => {
  await page.getByRole("textbox", { name: "Message" }).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(answer(page)).toHaveText(`Mock response to: ${text}`);
};

test("create a project, set instructions, chat in it, move a chat in and out, and delete it", async ({
  page,
}) => {
  await page.goto("/");
  await sidebar(page).getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByText("You have no projects yet.")).toBeVisible();

  await page.getByRole("button", { name: "New project" }).click();
  const create = page.getByRole("dialog", { name: "New project" });
  await create.getByLabel("Name").fill("Thesis");
  await create.getByRole("button", { name: "Create" }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
  const projectUrl = page.url();
  await expect(page.getByRole("heading", { name: "Thesis" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Projects");
  await expect(sidebar(page).getByRole("link", { name: "Thesis" })).toBeVisible();

  await page.getByRole("tab", { name: "Instructions" }).click();
  await page.getByRole("textbox", { name: "Instructions" }).fill("Cite sources.");
  await page.getByRole("button", { name: "Save instructions" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Instructions" }).click();
  await expect(page.getByRole("textbox", { name: "Instructions" })).toHaveValue("Cite sources.");

  await page.getByRole("button", { name: "New chat in project" }).click();
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
  await send(page, "First");

  // A chat from outside moves in.
  const firstChat = page.url();
  await page.keyboard.press("ControlOrMeta+Shift+O");
  await expect(page).not.toHaveURL(firstChat);
  await expect(page).toHaveURL(/\/c\/[0-9a-f-]{36}$/);
  await send(page, "Second");
  await sidebar(page)
    .getByRole("button", { name: /^Move .* to a project$/ })
    .first()
    .click();
  const move = page.getByRole("dialog", { name: "Move to a project" });
  await move.getByLabel("Project").selectOption({ label: "Thesis" });
  await move.getByRole("button", { name: "Move" }).click();
  await expect(move).toBeHidden();

  await page.goto(projectUrl);
  await expect(page.getByRole("tabpanel").getByRole("link")).toHaveCount(2);

  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Archive" }).click();
  await expect(page.getByText("This project is archived.")).toBeVisible();
  await expect(page.getByRole("button", { name: "New chat in project" })).toBeHidden();
  await expect(sidebar(page).getByRole("link", { name: "Thesis" })).toBeHidden();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(page.getByRole("button", { name: "New chat in project" })).toBeVisible();

  await page.getByRole("button", { name: "Delete project" }).click();
  const remove = page.getByRole("dialog", { name: "Delete this project?" });
  await expect(remove.getByLabel("Keep them, outside any project")).toBeChecked();
  await remove.getByRole("button", { name: "Delete project" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.getByText("You have no projects yet.")).toBeVisible();

  // Both chats stayed, outside any project.
  await expect(sidebar(page).getByRole("list").last().getByRole("link")).toHaveCount(2);
  await page.goto(projectUrl);
  await expect(page.getByText("This project does not exist, or it was deleted.")).toBeVisible();
});
