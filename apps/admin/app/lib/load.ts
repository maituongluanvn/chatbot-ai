import { ref } from "vue";
import { messageOf } from "./api";

/**
 * Loads what a page shows, with the state its LoadState needs. Running it again after a failure
 * is the retry.
 */
export function useLoad(run: () => Promise<void>) {
  const status = ref<"loading" | "ready" | "error">("loading");
  const error = ref<string | null>(null);

  async function load(): Promise<void> {
    status.value = "loading";
    error.value = null;
    try {
      await run();
      status.value = "ready";
    } catch (cause) {
      error.value = messageOf(cause);
      status.value = "error";
    }
  }

  return { status, error, load };
}
