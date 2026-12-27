<script setup lang="ts">
import { type FileInfo, isImage, MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Button, Textarea } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { useAttachments } from "../lib/use-attachments";
import AttachmentList from "./AttachmentList.vue";
import ImageModelNotice from "./ImageModelNotice.vue";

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
defineExpose({ add });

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
  add(files);
};

const onPick = () => {
  const input = picker.value;
  if (!input?.files) return;
  add(input.files);
  // So that the same file can be picked again.
  input.value = "";
  focus();
};
</script>

<template>
  <form ref="form" @submit.prevent="submit">
    <ImageModelNotice
      :conversation-id="conversationId"
      :needs-images="needsImageModel"
      @change="canReadImages = $event"
    />
    <p v-if="notice" role="alert" class="mb-2 text-sm text-danger">{{ notice }}</p>
    <AttachmentList :attachments="attachments" @remove="remove" @retry="retry" />
    <div class="flex items-end gap-2">
      <input
        ref="picker"
        type="file"
        multiple
        hidden
        accept="image/png,image/jpeg,image/webp,application/pdf,.txt,.md,.markdown,.csv"
        aria-label="Files"
        @change="onPick"
      />
      <Button
        type="button"
        variant="ghost"
        class="shrink-0 px-2.5!"
        aria-label="Attach files"
        title="Attach files"
        @click="picker?.click()"
      >
        <svg viewBox="0 0 20 20" class="size-6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
          <path d="M10 4v12M4 10h12" />
        </svg>
      </Button>
      <Textarea
        v-model="text"
        placeholder="Type a message..."
        aria-label="Message"
        rows="1"
        :maxlength="MAX_MESSAGE_LENGTH"
        class="field-sizing-content max-h-48 min-w-0 flex-1 resize-none placeholder:text-ink-muted"
        @keydown.enter="onEnter"
        @paste="onPaste"
      />
      <Button v-if="isAnswering" type="button" @click="emit('stop')">Stop</Button>
      <Button v-else type="submit" :disabled="!canSubmit">Send</Button>
    </div>
  </form>
</template>
