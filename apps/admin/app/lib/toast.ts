import { ref } from "vue";

const SHOWN_MS = 6000;

/** The message at the bottom of every page. */
export const toast = ref("");

let timer: ReturnType<typeof setTimeout> | undefined;

export function say(message: string) {
  clearTimeout(timer);
  toast.value = message;
  timer = setTimeout(() => {
    toast.value = "";
  }, SHOWN_MS);
}
