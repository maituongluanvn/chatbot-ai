import { onScopeDispose, ref } from "vue";

export function useOnline() {
  const isOnline = ref(navigator.onLine);
  const listeners = new AbortController();
  for (const type of ["online", "offline"]) {
    window.addEventListener(
      type,
      () => {
        isOnline.value = navigator.onLine;
      },
      { signal: listeners.signal },
    );
  }
  onScopeDispose(() => listeners.abort());
  return isOnline;
}
