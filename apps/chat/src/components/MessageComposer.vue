<script setup lang="ts">
import { useI18n, useText } from "@chatbot-ai/i18n";
import { type FileInfo, isImage, type KnowledgeBase, MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Select, Textarea } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { fetchKnowledgeBases } from "../lib/api";
import { isGuest } from "../lib/auth";
import { useAttachments } from "../lib/use-attachments";
import AttachmentList from "./AttachmentList.vue";
import ImageModelNotice from "./ImageModelNotice.vue";

const { t } = useI18n();
const say = useText();

const props = defineProps<{
  conversationId: string;
  /** Whether the chat already holds an image, which every later answer needs to read. */
  hasImages: boolean;
  isAnswering: boolean;
  canSend: boolean;
  /** A message that the server did not take. */
  unsent: { text: string; files: FileInfo[] } | null;
  send: (text: string, files: FileInfo[]) => boolean;
  /** The knowledge base this chat answers from, or null. */
  knowledgeBaseId: string | null;
  /** Grows when a refused change must snap the picker back. */
  knowledgeBaseAttempt: number;
  knowledgeBaseFailed: boolean;
}>();
const emit = defineEmits<{ stop: []; "knowledge-base": [id: string | null] }>();

const text = ref("");
const form = useTemplateRef<HTMLFormElement>("form");
const picker = useTemplateRef<HTMLInputElement>("picker");
const focus = () => form.value?.querySelector("textarea")?.focus();

const { attachments, notice, add, remove, retry, giveBack, clear, ready, isReady } = useAttachments(
  props.conversationId,
);
/** Files need an account, so a guest's paste or drop adds nothing. */
const addFiles: typeof add = (files) => (isGuest.value ? undefined : add(files));
defineExpose({ add: addFiles });

/** The knowledge bases the picker offers. A failure hides the picker. */
const bases = ref<KnowledgeBase[]>([]);
onMounted(async () => {
  if (isGuest.value) return;
  try {
    bases.value = (await fetchKnowledgeBases()).knowledgeBases;
  } catch {
    bases.value = [];
  }
});

const baseOptions = computed(() => {
  const gone = props.knowledgeBaseId && !bases.value.some(({ id }) => id === props.knowledgeBaseId);
  return [
    { value: "", label: t("knowledge.pickerNone") },
    ...bases.value.map(({ id, name }) => ({ value: id, label: name })),
    ...(gone
      ? [
          {
            value: props.knowledgeBaseId as string,
            label: t("knowledge.pickerGone"),
            disabled: true,
          },
        ]
      : []),
  ];
});

const pickBase = (value: string) => emit("knowledge-base", value || null);

watch(
  () => props.unsent,
  (message) => {
    // Something new may be in the box by now.
    if (!message || text.value || attachments.value.length > 0) return;
    text.value = message.text;
    giveBack(message.files);
  },
);

// On a phone, focus opens the keyboard over the page, and Enter is the only way to a new line.
const isTouch = window.matchMedia("(pointer: coarse)").matches;
onMounted(() => {
  if (!isTouch) focus();
});

const needsImageModel = computed(
  () => props.hasImages || ready.value.some(({ mime }) => isImage(mime)),
);
const canReadImages = ref(true);
const canSubmit = computed(
  () =>
    props.canSend &&
    isReady.value &&
    canReadImages.value &&
    (text.value.trim() !== "" || ready.value.length > 0),
);

const submit = () => {
  if (props.isAnswering || !canSubmit.value) return;
  if (!props.send(text.value, ready.value)) return;
  text.value = "";
  clear();
};

const onEnter = (event: KeyboardEvent) => {
  // While an input method is composing, as for Vietnamese or Japanese, Enter accepts the word.
  if (event.shiftKey || event.isComposing || event.keyCode === 229 || isTouch) return;
  event.preventDefault();
  submit();
};

const onPaste = (event: ClipboardEvent) => {
  const { files = [], types = [] } = event.clipboardData ?? {};
  // Office programs put a picture of the text next to the text itself.
  if (files.length === 0 || types.includes("text/plain")) return;
  event.preventDefault();
  addFiles(files);
};

const onPick = () => {
  const input = picker.value;
  if (!input?.files) return;
  add(input.files);
  // So that the same file can be picked again.
  input.value = "";
  focus();
};

/** The only cobalt fill in the app. */
const ROUND =
  "inline-flex size-10 items-center justify-center rounded-full bg-accent text-white transition enabled:active:scale-95 motion-reduce:enabled:active:scale-100 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
</script>

<template>
  <form ref="form" @submit.prevent="submit">
    <ImageModelNotice
      :conversation-id="conversationId"
      :needs-images="needsImageModel"
      @change="canReadImages = $event"
    />
    <p v-if="notice" role="alert" class="mb-2 text-sm text-danger">{{ say(notice) }}</p>
    <p v-if="knowledgeBaseFailed" role="alert" class="mb-2 text-sm text-danger">
      {{ t("knowledge.pickFailed") }}
    </p>
    <AttachmentList :attachments="attachments" @remove="remove" @retry="retry" />
    <div
      class="glass rounded-composer border border-control p-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-focus"
    >
      <input
        ref="picker"
        type="file"
        multiple
        hidden
        accept="image/png,image/jpeg,image/webp,application/pdf,.txt,.md,.markdown,.csv"
        :aria-label="t('files.label')"
        @change="onPick"
      />
      <Textarea
        v-model="text"
        bare
        :placeholder="t('composer.placeholder')"
        :aria-label="t('composer.message')"
        data-message-box
        rows="1"
        :maxlength="MAX_MESSAGE_LENGTH"
        class="field-sizing-content max-h-48 min-h-12 resize-none placeholder:text-ink-muted"
        @keydown.enter="onEnter"
        @paste="onPaste"
      />
      <div class="flex items-center justify-between gap-2">
        <span v-if="isGuest" />
        <div v-else class="flex min-w-0 items-center gap-2">
          <button
            type="button"
            class="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-control px-3 text-sm font-medium text-ink hover:bg-raised focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            @click="picker?.click()"
          >
            <svg viewBox="0 0 20 20" class="size-4" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
              <path d="M10 4v12M4 10h12" />
            </svg>
            {{ t("composer.attach") }}
          </button>
          <Select
            v-if="bases.length > 0"
            :key="knowledgeBaseAttempt"
            :aria-label="t('knowledge.picker')"
            class="h-9 max-w-44 py-1.5 text-sm"
            :model-value="knowledgeBaseId ?? ''"
            :options="baseOptions"
            :disabled="isAnswering"
            @update:model-value="pickBase"
          />
        </div>
        <button
          v-if="isAnswering"
          type="button"
          :aria-label="t('composer.stop')"
          :title="t('composer.stop')"
          :class="ROUND"
          @click="emit('stop')"
        >
          <svg viewBox="0 0 20 20" class="size-5" fill="currentColor" aria-hidden="true">
            <rect x="5.5" y="5.5" width="9" height="9" rx="1.5" />
          </svg>
        </button>
        <button v-else type="submit" :aria-label="t('composer.send')" :title="t('composer.send')" :disabled="!canSubmit" :class="ROUND">
          <svg viewBox="0 0 20 20" class="size-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M10 16V4M5 9l5-5 5 5" />
          </svg>
        </button>
      </div>
    </div>
  </form>
</template>
