<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import {
  CHAT_ERRORS,
  type ChatMessage,
  GUEST_LIMIT,
  isImage,
  useConversation,
} from "@chatbot-ai/shared";
import { Button, Dialog, Toast } from "@chatbot-ai/ui/components";
import { computed, ref, useTemplateRef, watch } from "vue";
import MessageComposer from "../components/MessageComposer.vue";
import MessageItem from "../components/MessageItem.vue";
import { deleteMemory } from "../lib/api";
import { goToSignIn, isGuest, showsSignIn } from "../lib/auth";
import { useAgents } from "../lib/use-agents";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";
import { useOnline } from "../lib/use-online";
import { useStickToBottom } from "../lib/use-stick-to-bottom";

const { t } = useI18n();

const props = defineProps<{ id: string }>();
const {
  messages,
  status,
  error,
  isReconnecting,
  unsent,
  title,
  icon,
  memoryUpdates,
  send,
  edit,
  regenerate,
  stop,
} = useConversation(() => props.id);
const { touch, applyTitle, find, setKnowledgeBase } = useConversations();
const conversation = computed(() => find(props.id));
const baseAttempt = ref(0);
const baseFailed = ref(false);
const pickBase = async (knowledgeBaseId: string | null) => {
  baseFailed.value = false;
  try {
    await setKnowledgeBase(props.id, knowledgeBaseId);
  } catch {
    baseFailed.value = true;
    baseAttempt.value += 1;
  }
};
const agents = useAgents();
void agents.ensure();
/** Starters of the chat's agent, while it still exists. */
const starters = computed(() => agents.find(find(props.id)?.agentId ?? null)?.starters ?? []);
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
  // Dragged text belongs to the text box, and files need an account.
  if (!event.dataTransfer?.types.includes("Files") || isGuest.value) return;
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

const isComplete = ref(false);
// The chat session's own errors are codes. The server's are sentences.
/** A guest who has sent all they may. Signing in keeps this chat. */
const needsSignIn = computed(() => error.value === GUEST_LIMIT);
const errorText = computed(() => {
  if (needsSignIn.value) return t("chat.guestLimit");
  if (error.value === CHAT_ERRORS.notDelivered) return t("errors.notDelivered");
  if (error.value === CHAT_ERRORS.answerFailed) return t("errors.answerFailed");
  return error.value;
});
watch(status, (value, before) => {
  if (value === "signed-out") goToSignIn();
  if (value === "ready" && before === "streaming") isComplete.value = true;
  else if (value !== "ready") isComplete.value = false;
  // The answer may have come from a new default, which the model menu should name.
  if (before === "thinking" || before === "streaming") loadModels();
});
watch(title, (value) => value && applyTitle(props.id, value, icon.value));

/** Facts that the server saved after the last answer. The notice offers to undo them. */
const savedMemory = ref<{ projectId: string; memories: { id: string; text: string }[] } | null>(
  null,
);
let memoryTimer: ReturnType<typeof setTimeout> | undefined;
watch(memoryUpdates, (value) => {
  if (!value) return;
  savedMemory.value = value;
  clearTimeout(memoryTimer);
  memoryTimer = setTimeout(() => (savedMemory.value = null), 8000);
});
const undoSavedMemory = async () => {
  const update = savedMemory.value;
  if (!update) return;
  savedMemory.value = null;
  clearTimeout(memoryTimer);
  await Promise.all(update.memories.map(({ id }) => deleteMemory(update.projectId, id))).catch(
    () => {},
  );
};

const progress = computed(() => {
  if (!isOnline.value) return t("chat.offline");
  if (isReconnecting.value) return t("chat.reconnecting");
  if (status.value === "connecting") return t("ui.loading");
  if (status.value === "thinking") return t("chat.thinking");
  if (status.value === "streaming") return t("chat.answering");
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
      {{ t("chat.dropFiles") }}
    </div>
    <main ref="scroller" :class="['overflow-y-auto', !isEmpty && 'flex-1']" tabindex="-1">
      <div ref="content" class="mx-auto max-w-3xl space-y-6 px-4 py-6 text-base leading-[1.6]">
        <div v-if="status === 'not-found'" class="py-12 text-center">
          <p class="mb-2 text-ink">{{ t("chat.notFound") }}</p>
          <RouterLink to="/" class="text-link">{{ t("chat.backToStart") }}</RouterLink>
        </div>

        <div v-else-if="isEmpty" class="text-center">
          <h2 class="headline">
            {{ t("home.heading") }}
          </h2>
          <p class="mt-2 text-ink-muted">{{ t("chat.hint") }}</p>
          <ul
            v-if="starters.length > 0"
            :aria-label="t('agents.starterList')"
            class="mt-6 flex flex-wrap justify-center gap-2"
          >
            <li v-for="starter in starters" :key="starter" class="max-w-full">
              <Button
                variant="secondary"
                size="sm"
                class="max-w-full text-left wrap-anywhere"
                :disabled="!canSend"
                @click="sent(send(starter))"
              >
                {{ starter }}
              </Button>
            </li>
          </ul>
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
          {{ progress }}<span class="sr-only">{{ isComplete ? t("chat.complete") : "" }}</span>
        </p>

        <div v-if="needsSignIn" role="alert" class="rounded-card border border-hairline bg-raised p-4">
          <p class="font-medium text-ink">{{ errorText }}</p>
          <p class="mt-1 text-ink-muted">
            {{ showsSignIn ? t("chat.guestLimitHelp") : t("chat.guestLimitNoSignIn") }}
          </p>
          <RouterLink
            v-if="showsSignIn"
            :to="{ path: '/sign-in', query: { next: `/c/${id}` } }"
            class="mt-3 inline-flex items-center justify-center rounded-full bg-action px-3 py-1.5 text-sm font-medium text-on-action hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {{ t("sidebar.signIn") }}
          </RouterLink>
        </div>
        <div v-else-if="error" role="alert" class="rounded-card border border-danger p-4">
          <p class="text-danger">{{ errorText }}</p>
          <Button v-if="lastQuestion" variant="secondary" size="sm" class="mt-3" @click="tryAgain">
            {{ t("ui.tryAgain") }}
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
        {{ t("chat.latest") }}
      </Button>
      <div class="mx-auto max-w-3xl px-4 pt-1 pb-4">
        <MessageComposer
          ref="composer"
          :conversation-id="id"
          :has-images="hasImages"
          :is-answering="isAnswering"
          :can-send="canSend"
          :unsent="unsent"
          :knowledge-base-id="conversation?.knowledgeBaseId ?? null"
          :knowledge-base-attempt="baseAttempt"
          :knowledge-base-failed="baseFailed"
          :send="(text, files) => sent(send(text, files))"
          @stop="stop"
          @knowledge-base="pickBase"
        />
      </div>
    </footer>

    <Dialog :title="t('chat.removeLater')" :open="pending !== null" @close="pending = null">
      <p class="text-ink-muted">
        {{
          t("chat.removeLaterHelp", { count: pending?.removed ?? 0 }, { plural: pending?.removed ?? 0 })
        }}
      </p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" autofocus @click="pending = null">{{ t("ui.cancel") }}</Button>
        <Button type="button" size="sm" @click="confirm">{{ t("chat.continue") }}</Button>
      </div>
    </Dialog>

    <Toast :message="savedMemory ? t('projects.memoryUpdated') : ''">
      <button
        type="button"
        class="underline underline-offset-2 hover:opacity-80 focus-visible:outline-2 focus-visible:outline-focus"
        @click="undoSavedMemory"
      >
        {{ t("projects.memoryUndo") }}
      </button>
    </Toast>
  </div>
</template>
