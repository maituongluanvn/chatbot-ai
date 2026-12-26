import {
  computed,
  type MaybeRefOrGetter,
  onScopeDispose,
  type ShallowRef,
  shallowRef,
  toValue,
  watch,
} from "vue";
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
    send: (text: string) => session.value.send(text),
    stop: () => session.value.stop(),
  };
}
