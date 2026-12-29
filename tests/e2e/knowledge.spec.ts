import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "./signed-in";

const document = (name: string, content: string, mimeType = "text/markdown") => ({
  name,
  mimeType,
  buffer: Buffer.from(content),
});

const upload = (page: Page, ...files: ReturnType<typeof document>[]) =>
  page.getByLabel("Upload a document").setInputFiles(files);

const documents = (page: Page) =>
  page.getByRole("list", { name: "Documents" }).getByRole("listitem");

test("a knowledge base takes documents, indexes them, renames and deletes", async ({ page }) => {
  await page.goto("/knowledge");
  await expect(page.getByText("You have no knowledge bases yet.")).toBeVisible();

  await page.getByRole("button", { name: "New knowledge base" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Handbook");
  await page.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { name: "Handbook" })).toBeVisible();
  await expect(page.getByText("No documents yet.")).toBeVisible();

  await upload(page, document("notes.md", "# Refunds\n\nRefunds take 14 days."));
  await expect(documents(page).getByText("notes.md")).toBeVisible();
  await expect(documents(page).getByText("Ready")).toBeVisible({ timeout: 15_000 });
  await expect(documents(page).getByText(/\d+ passages/)).toBeVisible();

  // A PDF is read by the mock, which names it back.
  await upload(page, document("guide.pdf", "%PDF-1.7 body", "application/pdf"));
  await expect(documents(page)).toHaveCount(2);
  await expect(documents(page).getByText("Ready")).toHaveCount(2, { timeout: 15_000 });

  // A picture is refused, with the server's sentence.
  await upload(page, document("picture.png", "x", "image/png"));
  await expect(page.getByText("Only PDF, Word, Excel, TXT, MD and CSV files work.")).toBeVisible();
  await expect(documents(page)).toHaveCount(2);

  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].html}`)).toEqual([]);

  await page.getByRole("button", { name: "Delete notes.md" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(documents(page)).toHaveCount(1);

  await page.getByRole("button", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Policies");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("heading", { name: "Policies" })).toBeVisible();

  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("You have no knowledge bases yet.")).toBeVisible();
});

test("the knowledge list counts the documents of each base", async ({ page }) => {
  await page.goto("/knowledge");
  await page.getByRole("button", { name: "New knowledge base" }).click();
  await page.getByRole("textbox", { name: "Name" }).fill("Recipes");
  await page.getByRole("button", { name: "Create" }).click();
  await upload(page, document("soup.md", "Simmer for an hour."));
  await expect(documents(page).getByText("Ready")).toBeVisible({ timeout: 15_000 });

  await page.goto("/knowledge");
  await expect(page.getByText("1 of 5")).toBeVisible();
  await page.getByRole("link", { name: /Recipes/ }).click();
  await expect(page.getByRole("heading", { name: "Recipes" })).toBeVisible();
});
