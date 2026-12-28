import {
  computed,
  type MaybeRefOrGetter,
  onScopeDispose,
  type ShallowRef,
  shallowRef,
  toValue,
  watch,
} from "vue";
import type { FileInfo } from "../schemas";
import { createChatSession } from "./chat-session";

type ChatSession = ReturnType<typeof createChatSession>;

/** The chat of one conversation. Changing the ID closes its socket and opens another. */
export function useConversation(
  conversationId: MaybeRefOrGetter<string>,
  { host = window.location.host }: { host?: string } = {},
) {
  const session = shallowRef() as ShallowRef<ChatSession>;

  watch(
    () => toValue(conversationId),
    (id) => {
      session.value?.dispose();
      session.value = createChatSession(id, host);
    },
    { immediate: true, flush: "sync" },
  );
  onScopeDispose(() => session.value.dispose());

  return {
    messages: computed(() => session.value.messages.value),
    status: computed(() => session.value.status.value),
    error: computed(() => session.value.error.value),
    isReconnecting: computed(() => session.value.isReconnecting.value),
    unsent: computed(() => session.value.unsent.value),
    title: computed(() => session.value.title.value),
    icon: computed(() => session.value.icon.value),
    memoryUpdates: computed(() => session.value.memoryUpdates.value),
    send: (text: string, files?: FileInfo[]) => session.value.send(text, files),
    edit: (messageId: string, text: string) => session.value.edit(messageId, text),
    regenerate: (messageId: string) => session.value.regenerate(messageId),
    stop: () => session.value.stop(),
  };
}
