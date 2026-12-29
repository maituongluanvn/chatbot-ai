<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import {
  type ChatMessage,
  MAX_MESSAGE_LENGTH,
  type Passage,
  type Source,
} from "@chatbot-ai/shared";
import { Button, Dialog, Textarea } from "@chatbot-ai/ui/components";
import { computed, nextTick, ref, useTemplateRef } from "vue";
import { fetchPassage } from "../lib/api";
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

const files = computed(() =>
  props.message.parts.flatMap((part) => (part.type === "data-file" ? [part.data] : [])),
);

/** The passages the answer was given, as the server numbered them. Never one the model made up. */
const sources = computed(() => props.message.metadata?.sources ?? []);
const isSourceOpen = ref(false);
const passage = ref<Passage | null>(null);
const sourceName = ref("");
const isSourceLoading = ref(false);
const hasSourceFailed = ref(false);

const openSource = async (source: Source) => {
  const baseId = props.message.metadata?.knowledgeBaseId;
  if (!baseId) return;
  sourceName.value = source.name;
  passage.value = null;
  hasSourceFailed.value = false;
  isSourceLoading.value = true;
  isSourceOpen.value = true;
  try {
    passage.value = await fetchPassage(baseId, source.documentId, source.position);
  } catch {
    hasSourceFailed.value = true;
  } finally {
    isSourceLoading.value = false;
  }
};

const closeSource = () => {
  isSourceOpen.value = false;
  passage.value = null;
};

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
        <MarkdownText data-text :text="text" class="text-ink" />
        <p v-if="message.metadata?.unavailableModel" class="mt-2 text-sm text-ink-muted">
          {{ t("message.unavailableModel", { model: message.metadata.unavailableModel }) }}
        </p>
        <p v-if="message.metadata?.cutFiles?.length" class="mt-2 text-sm text-ink-muted">
          {{ t("message.cutFiles", { files: message.metadata.cutFiles.join(", ") }) }}
        </p>
        <div v-if="sources.length > 0" class="mt-3">
          <p class="text-sm text-ink-muted">{{ t("knowledge.sources") }}</p>
          <ol class="mt-1 flex flex-wrap gap-1.5" :aria-label="t('knowledge.sources')">
            <li v-for="source in sources" :key="source.number">
              <button
                type="button"
                class="rounded-full border border-control px-2.5 py-1 text-sm text-ink hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                @click="openSource(source)"
              >
                [{{ source.number }}] {{ source.name }}
              </button>
            </li>
          </ol>
        </div>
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

    <Dialog
      :open="isSourceOpen"
      :title="t('knowledge.passageTitle', { name: sourceName })"
      @close="closeSource"
    >
      <p v-if="isSourceLoading" class="text-ink-muted">{{ t("knowledge.passageLoading") }}</p>
      <p v-else-if="hasSourceFailed" role="alert" class="text-danger">
        {{ t("knowledge.passageFailed") }}
      </p>
      <p v-else-if="passage" class="whitespace-pre-wrap wrap-anywhere text-ink">{{ passage.text }}</p>
    </Dialog>
  </article>
</template>

<style scoped>
/* The browser skips messages that are off the screen, which keeps long chats smooth. */
.message {
  content-visibility: auto;
  contain-intrinsic-size: auto 8rem;
}
</style>
