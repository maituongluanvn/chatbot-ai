import { Chat } from "@ai-sdk/vue";
import type { MessageType } from "@cloudflare/ai-chat/types";
import { WebSocketChatTransport } from "agents/chat/transport";
import { AgentClient } from "agents/client";
import { computed, ref } from "vue";
import type { ChatMessage } from "../schemas";

export type ChatStatus =
  "connecting" | "ready" | "thinking" | "streaming" | "error" | "not-found" | "signed-out";

const LOAD_RETRY_MS = 2000;
const NOT_DELIVERED = "The connection was lost before your message was delivered. Send it again.";

// The enum's own module needs Node, so only its type is used. The compiler still
// rejects a frame name that the package does not define.
type ResponseFrame = {
  type: `${MessageType.CF_AGENT_USE_CHAT_RESPONSE}`;
  id: string;
  body?: string;
  done?: boolean;
  error?: boolean;
};
type ServerFrame =
  | ResponseFrame
  | { type: `${MessageType.CF_AGENT_CHAT_MESSAGES}`; messages: ChatMessage[] }
  | { type: `${MessageType.CF_AGENT_STREAM_RESUMING}`; id: string }
  | { type: `${MessageType.CF_AGENT_STREAM_RESUME_NONE}`; probeId?: string }
  | { type: `${MessageType.CF_AGENT_STREAM_PENDING}`; id?: string };

/**
 * One open conversation: one AgentClient, one WebSocketChatTransport and one Chat.
 *
 * The server keeps every chunk of a running answer. After a reload, a lost connection
 * or a message sent in another tab, the session asks for that answer and gets it from
 * its first chunk. Chat rebuilds the message by its ID, so no text is lost or repeated.
 */
export function createChatSession(id: string, host: string) {
  const messagesUrl = `/agents/chat-agent/${encodeURIComponent(id)}/get-messages`;
  const listeners = new AbortController();
  const ownRequestIds = new Set<string>();

  const isSynced = ref(false);
  const isProbing = ref(false);
  const refusal = ref<"not-found" | "signed-out" | null>(null);
  const pendingTurnId = ref<string | null>(null);
  const failure = ref<string | null>(null);

  let hasOpened = false;
  let syncRun = 0;
  let undeliveredId: string | null = null;

  const client = new AgentClient({ agent: "chat-agent", name: id, host });
  const transport = new WebSocketChatTransport<ChatMessage>({
    agent: client,
    activeRequestIds: ownRequestIds,
    // The server has the history and accepts only the new message.
    prepareBody: async ({ messages }) => ({ messages: messages.slice(-1) }),
    onPendingServerTurnChange: (requestId) => {
      pendingTurnId.value = requestId;
    },
  });
  const chat = new Chat<ChatMessage>({ id, transport });

  const isAnswering = () => chat.status === "submitted" || chat.status === "streaming";

  const status = computed<ChatStatus>(() => {
    if (refusal.value) return refusal.value;
    if (!isSynced.value) return "connecting";
    if (chat.status === "streaming") return "streaming";
    if (chat.status === "submitted" || pendingTurnId.value) return "thinking";
    if (isProbing.value) return "connecting";
    return failure.value || chat.status === "error" ? "error" : "ready";
  });

  const error = computed(() =>
    status.value === "error" ? (failure.value ?? chat.error?.message ?? null) : null,
  );

  const showMessages = (messages: ChatMessage[]) => {
    if (messages.some((message) => message.id === undeliveredId)) undeliveredId = null;

    // The server lists an answer once it is complete, so keep the one still streaming.
    const answer = chat.status === "streaming" ? chat.lastMessage : undefined;
    chat.messages =
      answer?.role === "assistant"
        ? [...messages.filter((message) => message.id !== answer.id), answer]
        : messages;
  };

  /** Resolves to null, and sets the refusal, when trying again cannot help. */
  const loadMessages = async (): Promise<ChatMessage[] | null> => {
    const response = await fetch(messagesUrl, { signal: listeners.signal });
    if (response.status === 404) refusal.value = "not-found";
    if (response.status === 401 || response.status === 403) refusal.value = "signed-out";
    if (refusal.value) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  };

  /** Attach to the answer the server is streaming, if there is one. */
  const resume = async () => {
    if (transport.isAwaitingResume() || isAnswering()) return;
    isProbing.value = true;
    try {
      await chat.resumeStream();
    } finally {
      isProbing.value = false;
    }
  };

  /** Catch up with the server, each time the socket opens. */
  const sync = async () => {
    syncRun += 1;
    const run = syncRun;
    const isStale = () => run !== syncRun || listeners.signal.aborted;

    try {
      const messages = await loadMessages();
      if (isStale()) return;
      if (!messages) return client.close();

      const sentId = undeliveredId;
      showMessages(messages);
      failure.value = null;
      isSynced.value = true;
      await resume();

      // The answer may have ended after the messages were loaded and before the resume.
      if (isStale() || isAnswering() || chat.lastMessage?.role !== "user") return;
      const latest = await loadMessages();
      if (isStale() || isAnswering() || !latest) return;
      showMessages(latest);
      if (sentId && undeliveredId === sentId) {
        undeliveredId = null;
        failure.value = NOT_DELIVERED;
      }
    } catch {
      if (isStale()) return;
      setTimeout(() => {
        if (!isStale()) void sync();
      }, LOAD_RETRY_MS);
    }
  };

  const onResponse = (frame: ResponseFrame) => {
    if (undeliveredId && ownRequestIds.has(frame.id)) undeliveredId = null;

    if (frame.done || frame.error) {
      // An answer that failed while this tab was away has no stream here to report it.
      if (frame.error && frame.id === transport.activeServerTurnId && !isAnswering()) {
        failure.value = frame.body || "The answer failed.";
      }
      if (!ownRequestIds.has(frame.id)) transport.handleServerTurnCompleted(frame.id);
      return;
    }
    // Another tab's answer: join it through the same replay as after a reload.
    if (isSynced.value && !ownRequestIds.has(frame.id)) void resume();
  };

  const onFrame = (event: MessageEvent) => {
    if (typeof event.data !== "string") return;
    let frame: ServerFrame;
    try {
      frame = JSON.parse(event.data);
    } catch {
      return;
    }

    switch (frame.type) {
      case "cf_agent_chat_messages":
        showMessages(frame.messages);
        break;
      case "cf_agent_stream_resuming":
        if (transport.handleStreamResuming(frame)) isProbing.value = false;
        break;
      case "cf_agent_stream_resume_none":
        transport.handleStreamResumeNone(frame);
        break;
      case "cf_agent_stream_pending":
        transport.handleStreamPending(frame);
        break;
      case "cf_agent_use_chat_response":
        onResponse(frame);
        break;
    }
  };

  const onOpen = () => {
    hasOpened = true;
    void sync();
  };

  const onClose = async () => {
    syncRun += 1;
    isSynced.value = false;
    transport.cancelPendingResume();
    if (hasOpened) return;

    // A refused upgrade does not say why, so ask over HTTP before the next attempt.
    const messages = await loadMessages().catch(() => []);
    if (messages === null && !listeners.signal.aborted) client.close();
  };

  // Before the transport adds its own, so ownRequestIds still holds an ending request.
  client.addEventListener("message", onFrame, { signal: listeners.signal });
  client.addEventListener("open", onOpen, { signal: listeners.signal });
  client.addEventListener("close", onClose, { signal: listeners.signal });

  return {
    messages: computed(() => chat.messages),
    status,
    error,

    /** Returns false, and sends nothing, unless the conversation is ready. */
    send(text: string): boolean {
      if (!text.trim() || (status.value !== "ready" && status.value !== "error")) return false;
      failure.value = null;
      undeliveredId = crypto.randomUUID();
      void chat.sendMessage({
        id: undeliveredId,
        role: "user",
        parts: [{ type: "text", text }],
      });
      return true;
    },

    /** Cancels the answer on the server. Aborting only here would leave it running. */
    async stop() {
      transport.cancelActiveServerTurn();
      await chat.stop();
    },

    /** Leave the conversation. A running answer goes on, and is there on return. */
    dispose() {
      listeners.abort();
      transport.resetResumeState();
      void chat.stop();
      client.close();
    },
  };
}
