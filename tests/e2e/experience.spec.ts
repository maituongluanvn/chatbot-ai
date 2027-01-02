import AxeBuilder from "@axe-core/playwright";
import {
  outlineContrast,
  placeholderContrast,
  ringContrast,
  settle,
  textContrast,
} from "./contrast";
import { choose } from "./select";
import { expect, type Page, test } from "./signed-in";
import { openUsage } from "./usage-bar";

const adminUrl = `http://localhost:${process.env.ADMIN_PORT || 5174}`;

const box = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });
const texts = (page: Page) => page.locator("[data-role] [data-text]");
const startChat = async (page: Page) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await expect(page).toHaveURL(/\/c\//);
  await expect(page.getByRole("heading", { name: "What can I help with?" })).toBeVisible();
};
const ask = async (page: Page, text: string) => {
  const count = await texts(page).count();
  await box(page).fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(texts(page)).toHaveCount(count + 2);
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
};

const sizes = { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } };
for (const [name, viewport] of Object.entries(sizes)) {
  test.describe(`on a ${name}`, () => {
    test.use({ viewport });

    test("sends with Enter, and Shift Enter makes a new line", async ({ page }) => {
      await startChat(page);
      await expect(box(page)).toHaveClass(/field-sizing-content/);
      await box(page).click();
      await page.keyboard.type("one");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("two");
      await page.keyboard.press("Enter");
      await expect(texts(page).first()).toHaveText("one\ntwo", { useInnerText: true });
      await expect(texts(page).last()).toHaveText(/Mock response to: one\s+two/);
      await expect(box(page)).toHaveValue("");
    });

    test("edits a message, and asks before it removes more than one exchange", async ({ page }) => {
      await startChat(page);
      await ask(page, "first");
      await ask(page, "second");

      const edit = async (index: number, text: string) => {
        await page.getByRole("button", { name: "Edit", exact: true }).nth(index).click();
        const draft = page.getByRole("textbox", { name: "Edit message" });
        await expect(draft).toHaveClass(/field-sizing-content/);
        await draft.fill(text);
        await page.getByRole("button", { name: "Save and send" }).click();
      };
      await edit(1, "changed");
      await expect(texts(page)).toHaveText([
        "first",
        "Mock response to: first",
        "changed",
        "Mock response to: changed",
      ]);

      await edit(0, "new start");
      await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
      await expect(texts(page)).toHaveCount(3);
      await page.getByRole("button", { name: "Save and send" }).click();
      await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
      const result = ["new start", "Mock response to: new start"];
      await expect(texts(page)).toHaveText(result);
      await page.reload();
      await expect(texts(page)).toHaveText(result);
    });

    test("regenerates an answer", async ({ page }) => {
      await startChat(page);
      await ask(page, "first");
      await ask(page, "second");
      const regenerate = page.getByRole("button", { name: "Regenerate" });
      await regenerate.last().click();
      await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
      await expect(texts(page)).toHaveCount(4);

      await regenerate.first().click();
      await page.getByRole("dialog").getByRole("button", { name: "Continue" }).click();
      await expect(texts(page)).toHaveText(["first", "Mock response to: first"]);
    });
  });
}

test("renders hostile Markdown as text, and requests nothing from it", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  page.on("dialog", () => expect("a dialog opened").toBe(""));
  await startChat(page);
  await ask(
    page,
    [
      "x",
      "",
      "<script>alert(1)</script>",
      "",
      "<img src=https://evil.example/1.png onerror=alert(1)>",
      "",
      "![a](https://evil.example/2.png)",
      "",
      "[bad](javascript:alert(1)) [good](https://example.com/)",
      "",
      "```js",
      "const a = 1;",
      "```",
    ].join("\n"),
  );
  const answer = texts(page).last();
  await expect(answer.locator("script, img")).toHaveCount(0);
  await expect(answer.getByRole("link")).toHaveText([
    // The raw tag is text, and a web address in text becomes a visible link.
    "https://evil.example/1.png",
    "Image: a",
    "good",
  ]);
  await expect(answer.locator(".hljs-keyword")).toHaveText("const");
  expect(requests.filter((url) => url.includes("evil.example"))).toEqual([]);
});

// The Vite dev servers send no CSP header; launch.spec.ts checks the built apps under their
// _headers. Keep listening here in case a dev policy is added, and check for Iconify requests.
test("loads both apps in development with no Iconify requests", async ({ page }) => {
  const policyErrors: string[] = [];
  const iconRequests: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("Content Security Policy")) policyErrors.push(message.text());
  });
  page.on("request", (request) => {
    const host = new URL(request.url()).hostname;
    if (host === "iconify.design" || host.endsWith(".iconify.design")) {
      iconRequests.push(request.url());
    }
  });

  await page.goto("/");
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.goto(`${adminUrl}/login`);
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Username").fill("admin");
  await page.getByLabel("Password").fill("adminadmin");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Default model" })).toBeVisible();
  await page.goto(`${adminUrl}/models`);
  await expect(page.getByRole("button", { name: "Edit" }).first()).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(policyErrors).toEqual([]);
  expect(iconRequests).toEqual([]);
});

test("hides reasoning until it is opened", async ({ page }) => {
  await startChat(page);
  await ask(page, "think about it");
  const reasoning = page.getByText("Mock reasoning");
  await expect(reasoning).toBeHidden();
  await page.getByText("Reasoning", { exact: true }).click();
  await expect(reasoning).toBeVisible();
});

test("names a chat after the first answer, and finds it by title", async ({ page }) => {
  await startChat(page);
  await ask(page, "hello");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mock title");

  await page.keyboard.press("ControlOrMeta+Shift+O");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("New chat");
  await page.keyboard.press("ControlOrMeta+K");
  const search = page.getByRole("searchbox", { name: "Search chats" });
  await expect(search).toBeFocused();
  await expect(search).toHaveClass(/rounded-full/);
  await page.keyboard.type("mock");
  const links = page.getByRole("navigation", { name: "Chats" }).getByRole("list").getByRole("link");
  await expect(links).toHaveText(["Mock title"]);
  await search.fill("nothing like it");
  await expect(page.getByText("No chat has this in its title.")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(links).toHaveCount(2);
  await page.keyboard.press("Shift+Escape");
  await expect(box(page)).toBeFocused();
});

test("says so when the browser is offline", async ({ page, context }) => {
  await startChat(page);
  await context.setOffline(true);
  await expect(page.getByText("You are offline.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("You are offline.")).toBeHidden();
});

test("keeps the place of a user who scrolled up during an answer", async ({ page }) => {
  await startChat(page);
  await box(page).fill(Array.from({ length: 150 }, (_, i) => `line ${i}`).join("\n\n"));
  await page.keyboard.press("Enter");
  const main = page.getByRole("main");
  await expect(texts(page).last()).toContainText("line 20");
  await main.hover();
  await page.mouse.wheel(0, -900);
  await expect(page.getByRole("button", { name: "Go to latest" })).toBeVisible();
  await page.waitForTimeout(200);
  const top = await main.evaluate((element) => element.scrollTop);
  await expect(texts(page).last()).toContainText("line 80", { timeout: 10_000 });
  expect(Math.abs((await main.evaluate((element) => element.scrollTop)) - top)).toBeLessThan(5);

  await page.getByRole("button", { name: "Go to latest" }).click();
  await expect
    .poll(() => main.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight))
    .toBeLessThan(10);
});

for (const colorScheme of ["light", "dark"] as const) {
  test.describe(`accessibility in ${colorScheme}`, () => {
    test.use({ colorScheme });
    const scan = async (page: Page) => {
      // A button that is still fading in has a lower contrast for a moment.
      await page.evaluate(() =>
        Promise.all(document.getAnimations().map(({ finished }) => finished.catch(() => null))),
      );
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.map(
          ({ id, nodes }) =>
            `${id}: ${nodes.map(({ html, failureSummary }) => `${html} ${failureSummary}`).join(" | ")}`,
        ),
      ).toEqual([]);
    };

    test("chat and sidebar", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByText("Your chats will appear here.")).toBeVisible();
      const search = page.getByRole("searchbox", { name: "Search chats" });
      expect(await ringContrast(search)).toBeGreaterThanOrEqual(3);
      expect(await placeholderContrast(search)).toBeGreaterThanOrEqual(4.5);
      expect(
        await ringContrast(page.getByRole("button", { name: "New chat", exact: true })),
      ).toBeGreaterThanOrEqual(3);
      await scan(page);
      // Settings opens in the device's theme, and the other theme has no findings either.
      await page.getByRole("button", { name: "Settings" }).click();
      const settings = page.getByRole("dialog", { name: "Settings" });
      await scan(page);
      // A keyboard focus outline and ring on a Nuxt UI select meet 3:1.
      const theme = settings.getByRole("combobox", { name: "Theme" });
      for (
        let step = 0;
        step < 8 && !(await theme.evaluate((element) => document.activeElement === element));
        step += 1
      ) {
        await page.keyboard.press("Tab");
      }
      await expect(theme).toBeFocused();
      expect(await theme.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
      await settle(page);
      const selectOutline = await outlineContrast(theme);
      expect(selectOutline.style).toBe("solid");
      expect(selectOutline.ratio).toBeGreaterThanOrEqual(3);
      expect(await ringContrast(theme)).toBeGreaterThanOrEqual(3);
      await choose(settings, "Theme", colorScheme === "light" ? "Dark" : "Light");
      await scan(page);
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();
      await scan(page);
      // Back to the device's theme for the rest of the page.
      await page.getByRole("button", { name: "Settings" }).click();
      await choose(settings, "Theme", "System");
      await page.keyboard.press("Escape");
      await expect(settings).toBeHidden();
      await startChat(page);
      await scan(page);
      // A hovered primary button keeps white text at 4.5:1, and its keyboard focus outline is 3:1.
      await box(page).fill("check contrast");
      const send = page.getByRole("button", { name: "Send" });
      await expect(send).toBeEnabled();
      await send.hover();
      await settle(page);
      expect(await textContrast(send)).toBeGreaterThanOrEqual(4.5);
      await page.mouse.move(0, 0);
      await settle(page);
      await box(page).focus();
      for (
        let step = 0;
        step < 6 && !(await send.evaluate((element) => document.activeElement === element));
        step += 1
      ) {
        await page.keyboard.press("Tab");
      }
      expect(await send.evaluate((element) => element.matches(":focus-visible"))).toBe(true);
      await settle(page);
      const buttonOutline = await outlineContrast(send);
      expect(buttonOutline.style).toBe("solid");
      expect(buttonOutline.width).toBe("3px");
      expect(buttonOutline.ratio).toBeGreaterThanOrEqual(3);
      await box(page).fill("");
      await openUsage(page);
      await expect(page.getByRole("dialog", { name: "Usage" })).toBeVisible();
      await scan(page);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Usage" })).toBeHidden();
      await ask(
        page,
        "think\n\n# Title\n\n| a |\n| - |\n| 1 |\n\n```js\nconst a = 'x'; // y 1\n```\n\n[l](https://example.com) `c`",
      );
      await expect(page.locator(".hljs-keyword")).toBeVisible();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mock title");
      await scan(page);
      await page.getByRole("button", { name: "Edit", exact: true }).click();
      await scan(page);
      await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
      await scan(page);
      // A click inside stays open, and one on the background closes it.
      const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
      await shortcuts.getByText("New line").click();
      await expect(shortcuts).toBeVisible();
      await page.mouse.click(5, 5);
      await expect(shortcuts).toBeHidden();

      await page.goto("/account");
      await expect(page.getByRole("progressbar", { name: "Messages today" })).toBeVisible();
      await scan(page);
    });

    test("agents page and form", async ({ page }) => {
      await page.goto("/my-agents");
      await expect(page.getByText("You have no agents yet.")).toBeVisible();
      await scan(page);
      await page.getByRole("button", { name: "New agent" }).click();
      await scan(page);
      const form = page.getByRole("dialog", { name: "New agent" });
      await form.getByLabel("Name").fill("Reviewer");
      await form.getByLabel("Description").fill("Reads code");
      await form.getByRole("button", { name: "Save" }).click();
      await expect(page.getByRole("heading", { name: "Reviewer" })).toBeVisible();
      await scan(page);
    });

    test("projects pages", async ({ page }) => {
      await page.goto("/projects");
      await expect(page.getByText("You have no projects yet.")).toBeVisible();
      await scan(page);
      await page.getByRole("button", { name: "New project" }).click();
      await scan(page);
      const form = page.getByRole("dialog", { name: "New project" });
      await form.getByLabel("Name").fill("Thesis");
      await form.getByRole("button", { name: "Create" }).click();
      await expect(page.getByRole("heading", { name: "Thesis" })).toBeVisible();
      await scan(page);
      for (const tab of ["Instructions", "Memory", "Settings"]) {
        await page.getByRole("tab", { name: tab }).click();
        await scan(page);
      }
      await page.getByRole("button", { name: "Delete project" }).click();
      await scan(page);
    });

    test("admin pages", async ({ page }) => {
      await page.goto(`${adminUrl}/login`);
      await scan(page);
      await page.getByLabel("Username").fill("admin");
      await page.getByLabel("Password").fill("adminadmin");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("heading", { name: "Default model" })).toBeVisible();
      await scan(page);
      await page.getByRole("link", { name: "Models", exact: true }).click();
      await expect(page.getByRole("button", { name: "Edit" }).first()).toBeVisible();
      await scan(page);
      const more = page.getByRole("button", { name: /^More for / }).first();
      await more.click();
      await scan(page);
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toBeHidden();
      await expect(more).toBeFocused();
      await page
        .getByRole("button", { name: /^(Show|Hide) details for / })
        .first()
        .click();
      await scan(page);
      await page.getByRole("button", { name: "Edit" }).first().click();
      await scan(page);
      await page.keyboard.press("Escape");
      for (const [link, ready] of [
        ["Connection", "Test and save"],
        ["Usage", "Show every day as a table"],
        ["Users", "The admin role here does not open this site"],
        ["Settings", "System prompt"],
        ["Logs", "Logs"],
      ]) {
        await page.getByRole("link", { name: link, exact: true }).click();
        await expect(page.getByText(ready).last()).toBeVisible();
        await scan(page);
        // The team is a tab of the Users page (#89), so it is scanned there.
        if (link === "Users") {
          await page.getByRole("tab", { name: "Team" }).click();
          await expect(page.getByText("What each role can do").last()).toBeVisible();
          await scan(page);
        }
      }
      await page.getByRole("tab", { name: "Server logs" }).click();
      await page.getByRole("button", { name: "Filter", exact: true }).waitFor();
      await scan(page);
    });
  });
}

test("a chat with 200 messages scrolls and types smoothly", async ({ page }) => {
  const answer =
    "## Part\n\nSome **bold** text with `code` and a [link](https://example.com).\n\n- one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```js\nconst value = compute(1, 2);\n```\n\nA closing paragraph that is a little longer than the others are.";
  const messages = Array.from({ length: 200 }, (_, index) => ({
    id: `m${index}`,
    role: index % 2 ? "assistant" : "user",
    parts: [{ type: "text", text: index % 2 ? answer : `Question ${index}` }],
  }));
  await page.route("**/get-messages", (route) => route.fulfill({ json: messages }));
  await page.goto("/");
  await page.getByRole("button", { name: "Start New Chat" }).click();
  await expect(page.locator("[data-role]")).toHaveCount(200);
  await expect(page.locator("[data-role]").last()).toBeInViewport();
  await page.waitForTimeout(1000);

  const longestTask = await page.evaluateHandle(() => {
    const seen = { longest: 0 };
    new PerformanceObserver((list) => {
      for (const { duration } of list.getEntries()) seen.longest = Math.max(seen.longest, duration);
    }).observe({ type: "longtask" });
    return seen;
  });
  const frames = await page.getByRole("main").evaluate(async (element) => {
    const gaps: number[] = [];
    let last = await new Promise<number>(requestAnimationFrame);
    for (let count = 0; count < 90; count += 1) {
      element.scrollTop -= 250;
      const now = await new Promise<number>(requestAnimationFrame);
      gaps.push(now - last);
      last = now;
    }
    return gaps.sort((a, b) => a - b);
  });
  await box(page).click();
  await page.keyboard.type("typing in a long chat should feel the same as in a new one");

  const longest = await longestTask.evaluate((seen) => seen.longest);
  const p90 = frames[Math.floor(frames.length * 0.9)];
  test.info().annotations.push({
    type: "performance",
    description: `p90 frame ${p90.toFixed(1)} ms, longest task ${longest} ms`,
  });
  console.log(`200 messages: p90 frame ${p90.toFixed(1)} ms, longest task ${longest} ms`);
  // Below what a person notices, with room for a slow CI machine.
  expect(p90).toBeLessThan(50);
  expect(longest).toBeLessThan(200);
});
