import type { Locator, Page } from "@playwright/test";

/**
 * Opens a Nuxt UI select (a combobox) by its label and picks an option by the
 * label it shows.
 */
export async function choose(scope: Page | Locator, name: string, optionLabel: string) {
  await scope.getByRole("combobox", { name }).click();
  const page =
    typeof (scope as Locator).page === "function" ? (scope as Locator).page() : (scope as Page);
  await page.getByRole("option", { name: optionLabel, exact: true }).click();
}
