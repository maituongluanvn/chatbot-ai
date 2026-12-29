<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Button, Textarea } from "@chatbot-ai/ui/components";
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { useCopy } from "../lib/copy-text";
import MarkdownText from "./MarkdownText.vue";
import MessageFiles from "./MessageFiles.vue";

const { t } = useI18n();

const props = defineProps<{ message: ChatMessage; isWriting: boolean; canChange: boolean }>();
const emit = defineEmits<{ edit: [text: string]; regenerate: [] }>();

const { label: copyLabel, copy } = useCopy();
const isUser = computed(() => props.message.role === "user");

const join = (type: "text" | "reasoning") =>
  props.message.parts.map((part) => (part.type === type ? part.text : "")).join("");
const text = computed(() => join("text"));
const reasoning = computed(() => join("reasoning").trim());

/** The last part while a web search runs, before its result and the answer. */
const isSearching = computed(() => {
  const last = props.message.parts.at(-1);
  return props.isWriting && last?.type === "tool-web_search" && last.state !== "output-available";
});
/** The pages that the answer cites, each once. Only web addresses become links. */
const sources = computed(() => {
  const pages = new Map<string, { url: string; title: string; host: string }>();
  for (const part of props.message.parts) {
    if (part.type !== "source-url" || !/^https?:\/\//i.test(part.url)) continue;
    const address = URL.parse(part.url);
    if (!address || pages.has(address.href)) continue;
    const host = address.hostname.replace(/^www\./, "");
    pages.set(address.href, { url: address.href, title: part.title?.trim() || host, host });
  }
  return [...pages.values()];
});

const files = computed(() =>
  props.message.parts.flatMap((part) => (part.type === "data-file" ? [part.data] : [])),
);

const draft = ref<string | null>(null);
const editor = useTemplateRef<HTMLFormElement>("editor");
const editButton = useTemplateRef<HTMLButtonElement>("editButton");

const startEdit = async () => {
  draft.value = text.value;
  await nextTick();
  editor.value?.querySelector("textarea")?.focus();
};
const cancelEdit = async () => {
  draft.value = null;
  await nextTick();
  editButton.value?.focus();
};
const saveEdit = () => {
  if (draft.value?.trim() && props.canChange) emit("edit", draft.value);
};

const ACTION =
  "rounded-lg px-2 py-1 text-sm text-ink-muted enabled:hover:text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-focus";
</script>

<template>
  <article
    :data-role="message.role"
    :aria-label="isUser ? t('message.you') : t('message.assistant')"
    :class="['message', isUser && 'flex flex-col items-end']"
  >
    <form v-if="draft !== null" ref="editor" class="w-full space-y-2" @submit.prevent="saveEdit">
      <Textarea
        v-model="draft"
        :aria-label="t('message.editLabel')"
        rows="3"
        :maxlength="MAX_MESSAGE_LENGTH"
        class="field-sizing-content max-h-80"
        @keydown.esc.exact.stop="cancelEdit"
      />
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="cancelEdit">{{ t("ui.cancel") }}</Button>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          :disabled="!draft.trim() || !canChange"
        >
          {{ t("message.saveAndSend") }}
        </Button>
      </div>
    </form>

    <template v-else>
      <MessageFiles v-if="files.length > 0" :files="files" />
      <p
        v-if="isUser && text"
        data-text
        class="max-w-[85%] rounded-bubble bg-surface px-4 py-2.5 text-ink whitespace-pre-wrap wrap-anywhere"
      >{{ text }}</p>
      <template v-if="!isUser">
        <details v-if="reasoning" class="mb-3 text-sm">
          <summary
            class="w-fit cursor-pointer rounded-lg text-ink-muted focus-visible:outline-2 focus-visible:outline-focus"
          >
            {{ isWriting && !text ? t("message.reasoningNow") : t("message.reasoning") }}
          </summary>
          <p class="mt-2 border-l-2 border-hairline pl-4 text-ink-muted whitespace-pre-wrap wrap-anywhere">{{ reasoning }}</p>
        </details>
        <p v-if="isSearching" role="status" class="mb-3 text-sm text-ink-muted">
          {{ t("message.searching") }}
        </p>
        <MarkdownText data-text :text="text" class="text-ink" />
        <section v-if="sources.length > 0 && !isWriting" class="mt-3 text-sm">
          <h3 :id="`${message.id}-sources`" class="text-ink-muted">{{ t("message.sources") }}</h3>
          <ul :aria-labelledby="`${message.id}-sources`" class="mt-1 space-y-1">
            <li v-for="{ url, title, host } in sources" :key="url" class="wrap-anywhere">
              <a
                :href="url"
                target="_blank"
                rel="noopener noreferrer nofollow"
                class="text-link underline focus-visible:outline-2 focus-visible:outline-focus"
                >{{ title }}</a
              >
              <span v-if="title !== host" class="ml-2 text-ink-muted">{{ host }}</span>
            </li>
          </ul>
        </section>
        <p v-if="message.metadata?.unavailableModel" class="mt-2 text-sm text-ink-muted">
          {{ t("message.unavailableModel", { model: message.metadata.unavailableModel }) }}
        </p>
        <p v-if="message.metadata?.cutFiles?.length" class="mt-2 text-sm text-ink-muted">
          {{ t("message.cutFiles", { files: message.metadata.cutFiles.join(", ") }) }}
        </p>
      </template>

      <div v-if="!isWriting" class="-mx-2 mt-1 flex">
        <button v-if="text" type="button" :class="ACTION" @click="copy(text)">
          <span aria-live="polite">{{ copyLabel }}</span>
        </button>
        <button
          v-if="isUser"
          ref="editButton"
          type="button"
          :class="ACTION"
          :disabled="!canChange"
          @click="startEdit"
        >
          {{ t("message.edit") }}
        </button>
        <button
          v-else
          type="button"
          :class="ACTION"
          :disabled="!canChange"
          @click="emit('regenerate')"
        >
          {{ t("message.regenerate") }}
        </button>
      </div>
    </template>
  </article>
</template>

<style scoped>
/* The browser skips messages that are off the screen, which keeps long chats smooth. */
.message {
  content-visibility: auto;
  contain-intrinsic-size: auto 8rem;
}
</style>
