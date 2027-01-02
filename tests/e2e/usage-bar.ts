import type { Page } from "@playwright/test";

/**
 * The bar above the composer, which is the way into the usage dialog from a chat. Its
 * name starts with "Usage" and then says what it counts, so a prefix match finds it
 * whatever limit it shows.
 */
export const usageBar = (page: Page) => page.getByRole("button", { name: /^Usage\b/ });

export async function openUsage(page: Page) {
  await usageBar(page).click();
}
