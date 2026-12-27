import { expect, type Page, test } from "./signed-in";

// Fonts differ between systems, so other browsers than the Linux one would always fail.
test.skip(
  !process.env.CI && !process.env.SCREENSHOTS,
  "Run scripts/update-screenshots.sh, which uses the Linux browser",
);

const QUESTION = "Compare the two plans, with an example.";
const ANSWER = [
  "## Two plans",
  "The **first** plan is `simple`. See [the guide](https://example.com/).",
  "- Quick to start\n- Easy to change",
  "| Plan | Days |\n| --- | ---: |\n| First | 3 |\n| Second | 12 |",
  "```js\n// Adds the days\nconst total = days.reduce((sum, day) => sum + day, 0);\n```",
].join("\n\n");

const saved = [
  {
    id: "u1",
    role: "user",
    parts: [
      {
        type: "data-file",
        data: { id: crypto.randomUUID(), name: "plans.pdf", mime: "application/pdf", size: 48_000 },
      },
      { type: "text", text: QUESTION },
    ],
  },
  {
    id: "a1",
    role: "assistant",
    parts: [
      { type: "reasoning", text: "The user wants a table." },
      { type: "text", text: ANSWER },
    ],
  },
];

const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
for (const colorScheme of ["light", "dark"] as const) {
  for (const [size, viewport] of Object.entries(sizes)) {
    test.describe(`${size} ${colorScheme}`, () => {
      test.use({ colorScheme, viewport });

      const shoot = (page: Page, name: string) =>
        expect(page).toHaveScreenshot(`${name}-${size}-${colorScheme}.png`, {
          // The name of the test user changes.
          mask: [page.getByRole("navigation", { name: "Chats" }).locator("span[title]")],
        });

      test("main screens", async ({ page }) => {
        test.setTimeout(60_000); // The first page of a run loads slowly.
        await page.route("**/get-messages", (route) => route.fulfill({ json: [] }));
        await page.goto("/");
        await page.getByRole("button", { name: "Start New Chat" }).click();
        await expect(page.getByText("Type a message below to start.")).toBeVisible({
          timeout: 15_000,
        });
        await shoot(page, "empty");

        await page.route("**/get-messages", (route) => route.fulfill({ json: saved }));
        await page.reload();
        await expect(page.locator(".hljs-keyword")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
        await shoot(page, "chat");

        if (size === "phone") {
          await page.getByRole("button", { name: "Chats" }).click();
          await shoot(page, "sidebar");
        }
        await page.context().clearCookies();
        await page.goto("/sign-in");
        await expect(page.getByText("New accounts are closed at the moment.")).toBeVisible();
        const button = page.getByRole("button", { name: "Continue with Google" });
        await expect(button).toHaveCSS("opacity", "1");
        await shoot(page, "sign-in");
      });
    });
  }
}
