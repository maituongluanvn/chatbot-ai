<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import type { Root } from "hast";
import { h, onScopeDispose, shallowRef, type VNodeChild, watch } from "vue";
import { useCopy } from "../lib/copy-text";

const { t } = useI18n();

const props = defineProps<{ code: string; language: string }>();

const MAX_LENGTH = 50_000;
const PAUSE_MS = 150;

const { label, copy } = useCopy();
const highlighted = shallowRef<{ code: string; tree: Root } | null>(null);

// Colors come once the code stops growing. Doing it for every chunk would be slow.
let timer: ReturnType<typeof setTimeout> | undefined;
watch(
  () => [props.code, props.language],
  () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { code, language } = props;
      if (!language || code.length > MAX_LENGTH) return;
      const { highlight } = await import("../lib/highlight").catch(() => ({ highlight: null }));
      const tree = highlight?.(language, code);
      if (tree && code === props.code) highlighted.value = { code, tree };
    }, PAUSE_MS);
  },
  { immediate: true },
);
onScopeDispose(() => clearTimeout(timer));

const toVNodes = (nodes: Root["children"]): VNodeChild[] =>
  nodes.map((node) => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    return h("span", { class: node.properties.className }, toVNodes(node.children));
  });

const Content = () => {
  const result = highlighted.value;
  return result?.code === props.code ? toVNodes(result.tree.children) : props.code;
};
</script>

<template>
  <div class="overflow-hidden rounded-lg bg-code-surface text-code-ink">
    <div class="flex items-center justify-between border-b border-code-line px-3 py-1 text-sm">
      <span class="text-code-comment">{{ language || t("code.text") }}</span>
      <button
        type="button"
        :aria-label="t('copy.code')"
        class="rounded-md px-2 py-1 text-code-ink hover:bg-code-line focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-400"
        @click="copy(code)"
      >
        <span aria-live="polite">{{ label }}</span>
      </button>
    </div>
    <pre
      tabindex="0"
      role="region"
      :aria-label="t('code.label')"
      class="overflow-x-auto p-3 text-sm leading-relaxed focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary-400"
    ><code><Content /></code></pre>
  </div>
</template>

<style scoped>
pre :deep(:is(.hljs-keyword, .hljs-tag, .hljs-name, .hljs-selector-tag, .hljs-literal)) {
  color: var(--code-keyword);
}
pre :deep(:is(.hljs-string, .hljs-regexp, .hljs-addition, .hljs-attribute)) {
  color: var(--code-string);
}
pre :deep(:is(.hljs-number, .hljs-title, .hljs-attr, .hljs-built_in, .hljs-type, .hljs-symbol)) {
  color: var(--code-value);
}
pre :deep(:is(.hljs-comment, .hljs-quote, .hljs-meta, .hljs-deletion)) {
  color: var(--code-comment);
}
</style>
