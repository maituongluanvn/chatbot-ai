<script setup lang="ts">
import { useFormat, useI18n } from "@chatbot-ai/i18n";
import {
  CHAT_ERRORS,
  type ChatMessage,
  GUEST_LIMIT,
  isImage,
  USER_LIMIT,
  useConversation,
} from "@chatbot-ai/shared";
import { Button, Dialog, PRIMARY_BUTTON_CLASS, Toast } from "@chatbot-ai/ui/components";
import UAlert from "@nuxt/ui/components/Alert.vue";
import { computed, ref, useTemplateRef, watch } from "vue";
import MessageComposer from "../components/MessageComposer.vue";
import MessageItem from "../components/MessageItem.vue";
import ModelLimitBar from "../components/ModelLimitBar.vue";
import { deleteMemory } from "../lib/api";
import { goToSignIn, isGuest, showsSignIn } from "../lib/auth";
import { useAgents } from "../lib/use-agents";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";
import { useOnline } from "../lib/use-online";
import { useStickToBottom } from "../lib/use-stick-to-bottom";
import { refreshUsage } from "../lib/use-usage";

const { t } = useI18n();
const format = useFormat();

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
const { touch, applyTitle, find } = useConversations();
const agents = useAgents();
void agents.ensure();
/** The chat's agent, while it still exists. */
const agent = computed(() => agents.find(find(props.id)?.agentId ?? null));
/** Starters of the chat's agent, while it still exists. */
const starters = computed(() => agent.value?.starters ?? []);
/** Which model the limit bar follows: the chat's own pick, else the agent's. */
const modelId = computed(() => find(props.id)?.modelId ?? null);
const agentModelId = computed(() => agent.value?.modelId ?? null);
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
const nextMidnightUtc = () => {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
};
const errorText = computed(() => {
  if (needsSignIn.value) return t("chat.guestLimit");
  if (error.value === USER_LIMIT) {
    return t("chat.userLimit", { time: format.time(nextMidnightUtc()) });
  }
  if (error.value === CHAT_ERRORS.notDelivered) return t("errors.notDelivered");
  if (error.value === CHAT_ERRORS.answerFailed) return t("errors.answerFailed");
  return error.value ?? "";
});
watch(status, (value, before) => {
  if (value === "signed-out") goToSignIn();
  if (value === "ready" && before === "streaming") isComplete.value = true;
  else if (value !== "ready") isComplete.value = false;
  // The answer may have come from a new default, which the model menu should name.
  if (before === "thinking" || before === "streaming") {
    loadModels();
    void refreshUsage();
  }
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

const LINK =
  "text-primary-700 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
/** Matches the shared primary Button, for the one link that starts sign-in. */
const PRIMARY_BUTTON = `inline-flex items-center justify-center rounded-md px-2.5 py-1.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400 ${PRIMARY_BUTTON_CLASS}`;
</script>

<template>
  <div
    :class="['relative flex min-h-0 flex-1 flex-col', isEmpty && 'justify-center pb-[14vh]']"
    @dragover="onDrag"
    @dragleave.self="isDragging = false"
    @drop="onDrop"
  >
    <div
      v-if="isDragging"
      class="absolute inset-2 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary-700 bg-default text-highlighted dark:border-primary-400"
      @dragleave="isDragging = false"
    >
      {{ t("chat.dropFiles") }}
    </div>
    <main ref="scroller" :class="['overflow-y-auto', !isEmpty && 'flex-1']" tabindex="-1">
      <div ref="content" class="mx-auto max-w-3xl space-y-6 px-4 py-6 text-base leading-[1.6]">
        <div v-if="status === 'not-found'" class="py-12 text-center">
          <p class="mb-2 text-highlighted">{{ t("chat.notFound") }}</p>
          <RouterLink to="/" :class="LINK">{{ t("chat.backToStart") }}</RouterLink>
        </div>

        <div v-else-if="isEmpty" class="text-center">
          <h2 class="text-2xl font-semibold tracking-tight text-highlighted sm:text-3xl">
            {{ t("home.heading") }}
          </h2>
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

        <p role="status" class="text-sm text-toned">
          {{ progress }}<span class="sr-only">{{ isComplete ? t("chat.complete") : "" }}</span>
        </p>

        <UAlert
          v-if="needsSignIn"
          role="alert"
          color="primary"
          variant="subtle"
          orientation="vertical"
          :title="errorText"
          class="text-highlighted!"
        >
          <template #description>
            {{ showsSignIn ? t("chat.guestLimitHelp") : t("chat.guestLimitNoSignIn") }}
          </template>
          <template v-if="showsSignIn" #actions>
            <RouterLink
              :to="{ path: '/sign-in', query: { next: `/c/${id}` } }"
              :class="PRIMARY_BUTTON"
            >
              {{ t("sidebar.signIn") }}
            </RouterLink>
          </template>
        </UAlert>
        <UAlert
          v-else-if="error"
          role="alert"
          color="error"
          variant="subtle"
          orientation="vertical"
          :title="errorText"
          class="text-highlighted!"
          :ui="{ title: 'text-error-700 dark:text-error-400' }"
        >
          <template v-if="lastQuestion" #actions>
            <Button variant="secondary" size="sm" @click="tryAgain">
              {{ t("ui.tryAgain") }}
            </Button>
          </template>
        </UAlert>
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
        <ModelLimitBar :model-id="modelId" :agent-model-id="agentModelId" />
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

    <Dialog :title="t('chat.removeLater')" :open="pending !== null" @close="pending = null">
      <p class="text-toned">
        {{
          t("chat.removeLaterHelp", { count: pending?.removed ?? 0 }, { plural: pending?.removed ?? 0 })
        }}
      </p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" autofocus @click="pending = null">{{ t("ui.cancel") }}</Button>
        <Button type="button" size="sm" @click="confirm">{{ t("chat.continue") }}</Button>
      </div>
    </Dialog>

    <Toast
      :message="savedMemory ? t('projects.memoryUpdated') : ''"
      :action-label="savedMemory ? t('projects.memoryUndo') : undefined"
      @action="undoSavedMemory"
    />
  </div>
</template>
