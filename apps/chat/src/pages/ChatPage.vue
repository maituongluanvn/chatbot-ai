<script setup lang="ts">
import { type ChatMessage, isImage, useConversation } from "@chatbot-ai/shared";
import { Button, Dialog } from "@chatbot-ai/ui/components";
import { computed, ref, useTemplateRef, watch } from "vue";
import MessageComposer from "../components/MessageComposer.vue";
import MessageItem from "../components/MessageItem.vue";
import { goToSignIn } from "../lib/auth";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";
import { useOnline } from "../lib/use-online";
import { useStickToBottom } from "../lib/use-stick-to-bottom";

const props = defineProps<{ id: string }>();
const {
  messages,
  status,
  error,
  isReconnecting,
  unsent,
  title,
  icon,
  send,
  edit,
  regenerate,
  stop,
} = useConversation(() => props.id);
const { touch, applyTitle } = useConversations();
const isOnline = useOnline();
const { load: loadModels } = useModels();

const scroller = useTemplateRef<HTMLElement>("scroller");
const content = useTemplateRef<HTMLElement>("content");
const { isAtBottom, toBottom } = useStickToBottom(scroller, content);

const isAnswering = computed(() => status.value === "thinking" || status.value === "streaming");
const canSend = computed(() => status.value === "ready" || status.value === "error");
const lastQuestion = computed(() => messages.value.findLast(({ role }) => role === "user"));

const hasImages = computed(() =>
  messages.value.some(({ parts }) =>
    parts.some((part) => part.type === "data-file" && isImage(part.data.mime)),
  ),
);

const composer = useTemplateRef("composer");
const isDragging = ref(false);
const onDrag = (event: DragEvent) => {
  // Dragged text belongs to the text box.
  if (!event.dataTransfer?.types.includes("Files")) return;
  event.preventDefault();
  isDragging.value = true;
};
const onDrop = (event: DragEvent) => {
  isDragging.value = false;
  const files = event.dataTransfer?.files;
  if (!files?.length) return;
  event.preventDefault();
  composer.value?.add(files);
};

const announcement = ref("");
watch(status, (value, before) => {
  if (value === "signed-out") goToSignIn();
  if (value === "ready" && before === "streaming") announcement.value = "The answer is complete.";
  else if (value !== "ready") announcement.value = "";
  // The answer may have come from a new default, which the model menu should name.
  if (before === "thinking" || before === "streaming") loadModels();
});
watch(title, (value) => value && applyTitle(props.id, value, icon.value));

const progress = computed(() => {
  if (!isOnline.value) return "You are offline. The chat continues when you are back.";
  if (isReconnecting.value) return "Reconnecting...";
  if (status.value === "connecting") return "Loading...";
  if (status.value === "thinking") return "Thinking...";
  if (status.value === "streaming") return "Answering...";
  return "";
});

const sent = (isSent: boolean) => {
  if (isSent) {
    touch(props.id);
    toBottom();
  }
  return isSent;
};

/** A change that waits for a yes, because it removes more than one exchange. */
const pending = ref<{ removed: number; run: () => void } | null>(null);
const change = (removed: number, allowed: number, run: () => void) => {
  if (removed > allowed) pending.value = { removed, run };
  else run();
};
const confirm = () => {
  pending.value?.run();
  pending.value = null;
};

// An edit normally removes the message and its answer, and a regenerate only the answer.
const editMessage = (index: number, { id }: ChatMessage, text: string) =>
  change(messages.value.length - index, 2, () => sent(edit(id, text)));
const regenerateAnswer = (index: number, { id }: ChatMessage) =>
  change(messages.value.length - index, 1, () => sent(regenerate(id)));
const tryAgain = () => {
  if (lastQuestion.value) sent(regenerate(lastQuestion.value.id));
};

const isEmpty = computed(() => messages.value.length === 0 && status.value === "ready");
</script>

<template>
  <div
    :class="['relative flex min-h-0 flex-1 flex-col', isEmpty && 'sky justify-center pb-[14vh]']"
    @dragover="onDrag"
    @dragleave.self="isDragging = false"
    @drop="onDrop"
  >
    <div
      v-if="isDragging"
      class="absolute inset-2 z-10 flex items-center justify-center rounded-card border-2 border-dashed border-focus bg-canvas text-ink"
      @dragleave="isDragging = false"
    >
      Drop the files to attach them
    </div>
    <main ref="scroller" :class="['overflow-y-auto', !isEmpty && 'flex-1']" tabindex="-1">
      <div ref="content" class="mx-auto max-w-3xl space-y-6 px-4 py-6 text-base leading-[1.6]">
        <div v-if="status === 'not-found'" class="py-12 text-center">
          <p class="mb-2 text-ink">Conversation not found</p>
          <RouterLink to="/" class="text-link">Back to start</RouterLink>
        </div>

        <div v-else-if="isEmpty" class="text-center">
          <h2 class="headline">
            What can I help with?
          </h2>
          <p class="mt-2 text-ink-muted">Type a message below to start.</p>
        </div>

        <MessageItem
          v-for="(message, index) in messages"
          :key="message.id"
          :message="message"
          :is-writing="isAnswering && index === messages.length - 1"
          :can-change="canSend"
          @edit="editMessage(index, message, $event)"
          @regenerate="regenerateAnswer(index, message)"
        />

        <p role="status" class="text-sm text-ink-muted">
          {{ progress }}<span class="sr-only">{{ announcement }}</span>
        </p>

        <div v-if="error" role="alert" class="rounded-card border border-danger p-4">
          <p class="text-danger">{{ error }}</p>
          <Button v-if="lastQuestion" variant="secondary" size="sm" class="mt-3" @click="tryAgain">
            Try again
          </Button>
        </div>
      </div>
    </main>

    <footer v-if="status !== 'not-found'" class="relative">
      <Button
        v-if="!isAtBottom"
        variant="secondary"
        size="sm"
        class="absolute -top-12 left-1/2 -translate-x-1/2"
        @click="toBottom"
      >
        Go to latest
      </Button>
      <div class="mx-auto max-w-3xl px-4 pt-1 pb-4">
        <MessageComposer
          ref="composer"
          :conversation-id="id"
          :has-images="hasImages"
          :is-answering="isAnswering"
          :can-send="canSend"
          :unsent="unsent"
          :send="(text, files) => sent(send(text, files))"
          @stop="stop"
        />
      </div>
    </footer>

    <Dialog title="Remove later messages?" :open="pending !== null" @close="pending = null">
      <p class="text-ink-muted">
        This replaces {{ pending?.removed }} messages, up to the end of the chat. You cannot undo this.
      </p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" autofocus @click="pending = null">Cancel</Button>
        <Button type="button" size="sm" @click="confirm">Continue</Button>
      </div>
    </Dialog>
  </div>
</template>
