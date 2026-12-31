import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "./signed-in";

const text = (name: string, content: string) => ({
  name,
  mimeType: "text/plain",
  buffer: Buffer.from(content),
});
const attach = (page: Page, ...files: ReturnType<typeof text>[]) =>
  page.getByLabel("Files", { exact: true }).setInputFiles(files);
const attached = (page: Page) =>
  page.getByRole("list", { name: "Attached files" }).getByRole("listitem");
const send = (page: Page) => page.getByRole("button", { name: "Send" });

/** Drops or pastes a file, as a browser does. */
const give = (page: Page, event: "drop" | "paste", name: string) =>
  page.getByRole("textbox", { name: "Message" }).evaluate(
    (element, [type, fileName]) => {
      const data = new DataTransfer();
      data.items.add(new File(["some notes"], fileName, { type: "text/plain" }));
      const init = { bubbles: true, cancelable: true };
      element.dispatchEvent(
        type === "drop"
          ? new DragEvent("drop", { ...init, dataTransfer: data })
          : new ClipboardEvent("paste", { ...init, clipboardData: data }),
      );
    },
    [event, name],
  );

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.getByRole("heading", { name: "What can I help with?" })).toBeVisible();
});

test("the model gets the text of a file, and the chat shows it after a reload", async ({
  page,
}) => {
  await attach(page, text("notes.txt", "The code word is heron."));
  await expect(attached(page).getByText("Attached")).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("What is the code word?");
  await send(page).click();
  // The mock repeats all that it was sent.
  await expect(page.getByText("The code word is heron.")).toBeVisible();
  await expect(attached(page)).toHaveCount(0);

  await page.reload();
  const file = page.getByRole("link", { name: /notes\.txt/ });
  const download = await page.request.get((await file.getAttribute("href")) ?? "");
  expect(await download.text()).toBe("The code word is heron.");
  expect(download.headers()["content-disposition"]).toContain("attachment");
});

test("files can be dropped, pasted and removed", async ({ page }) => {
  await give(page, "drop", "dropped.md");
  await give(page, "paste", "pasted.csv");
  await expect(attached(page)).toHaveCount(2);
  await expect(attached(page).getByText("Attached")).toHaveCount(2);
  await expect(send(page)).toBeEnabled();
  await page.getByRole("button", { name: "Remove dropped.md" }).click();
  await expect(attached(page)).toHaveCount(1);
  await expect(attached(page)).toContainText("pasted.csv");
});

test("a failed upload can be tried again, and a refused one says why", async ({ page }) => {
  await page.route("**/files?name=a.txt", (route) => route.abort());
  await attach(page, text("a.txt", "a"));
  await expect(page.getByText("The upload failed.")).toBeVisible();
  await page.getByRole("textbox", { name: "Message" }).fill("Hello");
  await expect(send(page)).toBeDisabled();
  await page.unroute("**/files?name=a.txt");
  await page.getByRole("button", { name: "Try again: a.txt" }).click();
  await expect(attached(page).getByText("Attached")).toBeVisible();
  await expect(send(page)).toBeEnabled();

  await attach(page, text("setup.png", "MZ\0\0"));
  await expect(page.getByText("Only PNG, JPEG, WebP, PDF, TXT, MD and CSV")).toBeVisible();
});

test("too many files are refused before they are uploaded", async ({ page }) => {
  await attach(page, ...Array.from({ length: 6 }, (_, index) => text(`${index}.txt`, "x")));
  await expect(page.getByRole("alert")).toHaveText("A message can have 5 files at most.");
  await expect(attached(page)).toHaveCount(5);
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`attached and sent files pass axe in ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    const scan = async () => {
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map(({ finished }) => finished.catch(() => null))),
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes[0].html}`)).toEqual([]);
    };
    await attach(page, text("a.txt", "a"), text("bad.png", "x"));
    await expect(attached(page).getByText("Attached")).toBeVisible();
    await expect(attached(page).getByText("Only PNG")).toBeVisible();
    await scan();
    await page.getByRole("button", { name: "Remove bad.png" }).click();
    await send(page).click();
    await expect(page.getByRole("link", { name: /a\.txt/ })).toBeVisible();
    await expect(send(page)).toBeVisible();
    await scan();
  });
}
