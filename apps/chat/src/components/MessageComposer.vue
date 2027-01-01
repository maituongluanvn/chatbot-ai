<script setup lang="ts">
import { useI18n, useText } from "@chatbot-ai/i18n";
import { type FileInfo, isImage, MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Textarea } from "@chatbot-ai/ui/components";
import UButton from "@nuxt/ui/components/Button.vue";
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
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
}>();
const emit = defineEmits<{ stop: [] }>();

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

/** Nuxt UI's primary fill, darkened so white text keeps 4.5:1 in the light theme. */
const SEND =
  "bg-primary-700 text-inverted hover:bg-primary-800 active:bg-primary-800 disabled:bg-primary-700 dark:bg-primary dark:hover:bg-primary/75 dark:active:bg-primary/75 dark:disabled:bg-primary";
</script>

<template>
  <form ref="form" @submit.prevent="submit">
    <ImageModelNotice
      :conversation-id="conversationId"
      :needs-images="needsImageModel"
      @change="canReadImages = $event"
    />
    <p v-if="notice" role="alert" class="mb-2 text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ say(notice) }}</p>
    <AttachmentList :attachments="attachments" @remove="remove" @retry="retry" />
    <div
      class="rounded-lg bg-default p-2 ring ring-default has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-primary-600 dark:has-[textarea:focus-visible]:outline-primary-400"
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
        class="field-sizing-content max-h-48 min-h-12 resize-none placeholder:text-muted!"
        @keydown.enter="onEnter"
        @paste="onPaste"
      />
      <div class="flex items-center justify-between">
        <span v-if="isGuest" />
        <UButton
          v-else
          type="button"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-paperclip"
          class="rounded-full"
          @click="picker?.click()"
        >
          {{ t("composer.attach") }}
        </UButton>
        <UButton
          v-if="isAnswering"
          type="button"
          color="neutral"
          variant="solid"
          size="md"
          icon="i-lucide-square"
          square
          class="size-10 rounded-full"
          :aria-label="t('composer.stop')"
          :title="t('composer.stop')"
          @click="emit('stop')"
        />
        <UButton
          v-else
          type="submit"
          color="primary"
          variant="solid"
          size="md"
          icon="i-lucide-arrow-up"
          square
          class="size-10 rounded-full"
          :class="SEND"
          :aria-label="t('composer.send')"
          :title="t('composer.send')"
          :disabled="!canSubmit"
        />
      </div>
    </div>
  </form>
</template>
