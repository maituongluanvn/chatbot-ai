import type { UserUsage } from "@chatbot-ai/shared";
import { ref } from "vue";
import { fetchUsage } from "./api";

const usage = ref<UserUsage | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
let latest = 0;

/** Loads the signed-in user's own usage, also for a guest. Older answers are ignored. */
export async function loadUsage() {
  const id = ++latest;
  if (!usage.value) status.value = "loading";
  try {
    const next = await fetchUsage();
    if (id !== latest) return;
    usage.value = next;
    status.value = "ready";
  } catch {
    if (id !== latest) return;
    status.value = "error";
  }
}

/** The numbers again after an answer, when a screen already holds them. */
export async function refreshUsage() {
  if (usage.value) await loadUsage();
}

export const useUsage = () => ({ usage, status, load: loadUsage });
