import { onScopeDispose, ref } from "vue";

/** Copies text, and says so for two seconds. */
export function useCopy() {
  const label = ref("Copy");
  let timer: ReturnType<typeof setTimeout> | undefined;
  onScopeDispose(() => clearTimeout(timer));

  const copy = async (text: string) => {
    label.value = await navigator.clipboard.writeText(text).then(
      () => "Copied",
      () => "Not copied",
    );
    clearTimeout(timer);
    timer = setTimeout(() => {
      label.value = "Copy";
    }, 2000);
  };
  return { label, copy };
}
