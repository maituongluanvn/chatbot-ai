<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { type ChatMessage, MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Button, Textarea } from "@chatbot-ai/ui/components";
import UButton from "@nuxt/ui/components/Button.vue";
import { type ComponentPublicInstance, computed, nextTick, ref, useTemplateRef } from "vue";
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
const editButton = useTemplateRef<ComponentPublicInstance>("editButton");

const startEdit = async () => {
  draft.value = text.value;
  await nextTick();
  editor.value?.querySelector("textarea")?.focus();
};
const cancelEdit = async () => {
  draft.value = null;
  await nextTick();
  (editButton.value?.$el as HTMLElement | null | undefined)?.focus();
};
const saveEdit = () => {
  if (draft.value?.trim() && props.canChange) emit("edit", draft.value);
};

/** Links in answers keep the primary colour readable and have a focus ring in both themes. */
const LINK =
  "text-primary-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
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
        class="max-w-[85%] rounded-2xl bg-elevated px-4 py-2.5 text-highlighted whitespace-pre-wrap wrap-anywhere"
      >{{ text }}</p>
      <template v-if="!isUser">
        <details v-if="reasoning" class="mb-3 text-sm">
          <summary
            class="w-fit cursor-pointer rounded-sm text-toned hover:text-highlighted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400"
          >
            {{ isWriting && !text ? t("message.reasoningNow") : t("message.reasoning") }}
          </summary>
          <p class="mt-2 border-l-2 border-default pl-4 text-toned whitespace-pre-wrap wrap-anywhere">{{ reasoning }}</p>
        </details>
        <p v-if="isSearching" role="status" class="mb-3 text-sm text-toned">
          {{ t("message.searching") }}
        </p>
        <MarkdownText data-text :text="text" class="text-default" />
        <section v-if="sources.length > 0 && !isWriting" class="mt-3 text-sm">
          <h3 :id="`${message.id}-sources`" class="text-toned">{{ t("message.sources") }}</h3>
          <ul :aria-labelledby="`${message.id}-sources`" class="mt-1 space-y-1">
            <li v-for="{ url, title, host } in sources" :key="url" class="wrap-anywhere">
              <a :href="url" target="_blank" rel="noopener noreferrer nofollow" :class="LINK">{{ title }}</a>
              <span v-if="title !== host" class="ml-2 text-toned">{{ host }}</span>
            </li>
          </ul>
        </section>
        <p v-if="message.metadata?.unavailableModel" class="mt-2 text-sm text-toned">
          {{ t("message.unavailableModel", { model: message.metadata.unavailableModel }) }}
        </p>
        <p v-if="message.metadata?.cutFiles?.length" class="mt-2 text-sm text-toned">
          {{ t("message.cutFiles", { files: message.metadata.cutFiles.join(", ") }) }}
        </p>
      </template>

      <div v-if="!isWriting" class="-ms-2.5 mt-1 flex items-center">
        <UButton v-if="text" type="button" color="neutral" variant="ghost" size="md" @click="copy(text)">
          <span aria-live="polite">{{ copyLabel }}</span>
        </UButton>
        <UButton
          v-if="isUser"
          ref="editButton"
          type="button"
          color="neutral"
          variant="ghost"
          size="md"
          :disabled="!canChange"
          @click="startEdit"
        >
          {{ t("message.edit") }}
        </UButton>
        <UButton
          v-else
          type="button"
          color="neutral"
          variant="ghost"
          size="md"
          :disabled="!canChange"
          @click="emit('regenerate')"
        >
          {{ t("message.regenerate") }}
        </UButton>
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
