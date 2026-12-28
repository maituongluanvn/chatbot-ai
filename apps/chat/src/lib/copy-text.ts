import { useI18n } from "@chatbot-ai/i18n";
import { computed, onScopeDispose, ref } from "vue";

/** Copies text, and says so for two seconds. */
export function useCopy() {
  const { t } = useI18n();
  const state = ref<"copy" | "copied" | "failed">("copy");
  let timer: ReturnType<typeof setTimeout> | undefined;
  onScopeDispose(() => clearTimeout(timer));

  const copy = async (text: string) => {
    state.value = await navigator.clipboard.writeText(text).then(
      () => "copied" as const,
      () => "failed" as const,
    );
    clearTimeout(timer);
    timer = setTimeout(() => {
      state.value = "copy";
    }, 2000);
  };
  return { label: computed(() => t(`copy.${state.value}`)), copy };
}
