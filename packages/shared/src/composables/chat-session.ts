import { Chat } from "@ai-sdk/vue";
import type { MessageType } from "@cloudflare/ai-chat/types";
import { WebSocketChatTransport } from "agents/chat/transport";
import { AgentClient } from "agents/client";
import { computed, ref } from "vue";
import {
  type ChatMessage,
  type FileInfo,
  type MEMORY_FRAME,
  MemoryFrameSchema,
  type TITLE_FRAME,
  TitleFrameSchema,
  type Topic,
} from "../schemas";

export type ChatStatus =
  "connecting" | "ready" | "thinking" | "streaming" | "error" | "not-found" | "signed-out";

const LOAD_RETRY_MS = 2000;
/** The errors of the session itself. The app has a sentence for each. */
export const CHAT_ERRORS = {
  notDelivered: "chat:not-delivered",
  answerFailed: "chat:answer-failed",
} as const;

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
  | { type: `${MessageType.CF_AGENT_STREAM_PENDING}`; id?: string }
  | { type: typeof TITLE_FRAME }
  | { type: typeof MEMORY_FRAME };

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
  const isReconnecting = ref(false);
  const title = ref<string | null>(null);
  const icon = ref<Topic | null>(null);
  /** Facts that the server just saved, for the notice with undo. */
  const memoryUpdates = ref<{ projectId: string; memories: { id: string; text: string }[] } | null>(
    null,
  );

  let hasOpened = false;
  let syncRun = 0;
  let undeliveredId: string | null = null;
  /** Set while this tab shows a change that the server has not accepted yet. */
  let isUnconfirmed = false;
  /** The new message that this tab sent last. */
  let submitted: { id: string; text: string; files: FileInfo[] } | null = null;
  const unsent = ref<{ text: string; files: FileInfo[] } | null>(null);

  const client = new AgentClient({ agent: "chat-agent", name: id, host });
  const transport = new WebSocketChatTransport<ChatMessage>({
    agent: client,
    activeRequestIds: ownRequestIds,
    // The server has the history and accepts only the new message.
    prepareBody: async ({ messages, trigger, messageId }) =>
      trigger === "regenerate-message"
        ? { messages: undefined, messageId }
        : { messages: messages.slice(-1) },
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

  /** Offers a message that the server does not have, so that its text is not lost. */
  const giveBack = (saved: ChatMessage[]) => {
    if (submitted && !saved.some(({ id }) => id === submitted?.id)) {
      unsent.value = { text: submitted.text, files: submitted.files };
    }
    submitted = null;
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
      isReconnecting.value = false;
      await resume();

      // The answer may have ended after the messages were loaded and before the resume.
      if (isStale() || isAnswering() || chat.lastMessage?.role !== "user") return;
      const latest = await loadMessages();
      if (isStale() || isAnswering() || !latest) return;
      showMessages(latest);
      if (sentId && undeliveredId === sentId) {
        undeliveredId = null;
        failure.value = CHAT_ERRORS.notDelivered;
        giveBack(latest);
      }
    } catch {
      if (isStale()) return;
      setTimeout(() => {
        if (!isStale()) void sync();
      }, LOAD_RETRY_MS);
    }
  };

  const restore = async () => {
    const messages = await loadMessages().catch(() => null);
    if (!messages || listeners.signal.aborted || isAnswering()) return;
    showMessages(messages);
    giveBack(messages);
  };

  const onResponse = (frame: ResponseFrame) => {
    if (undeliveredId && ownRequestIds.has(frame.id)) undeliveredId = null;

    // An error with no output before it can be a refusal, so show what the server has.
    if (isUnconfirmed && ownRequestIds.has(frame.id)) {
      isUnconfirmed = false;
      if (frame.error) void restore();
    }

    if (frame.done || frame.error) {
      // An answer that failed while this tab was away has no stream here to report it.
      if (frame.error && frame.id === transport.activeServerTurnId && !isAnswering()) {
        failure.value = frame.body || CHAT_ERRORS.answerFailed;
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
      case "chatbot_title": {
        const parsed = TitleFrameSchema.safeParse(frame);
        if (parsed.success) {
          icon.value = parsed.data.icon;
          title.value = parsed.data.title;
        }
        break;
      }
      case "chatbot_memory": {
        const parsed = MemoryFrameSchema.safeParse(frame);
        if (parsed.success) {
          memoryUpdates.value = {
            projectId: parsed.data.projectId,
            memories: parsed.data.memories,
          };
        }
        break;
      }
    }
  };

  const onOpen = () => {
    hasOpened = true;
    void sync();
  };

  const onClose = async () => {
    syncRun += 1;
    isSynced.value = false;
    isReconnecting.value = hasOpened;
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

  const canSend = () => status.value === "ready" || status.value === "error";

  const submit = (text: string, files: FileInfo[], body?: { replaces: string }) => {
    failure.value = null;
    isUnconfirmed = true;
    undeliveredId = crypto.randomUUID();
    unsent.value = null;
    // After a refused edit, the message is still there as it was.
    submitted = body ? null : { id: undeliveredId, text, files };
    void chat.sendMessage(
      {
        id: undeliveredId,
        role: "user",
        parts: [
          ...files.map((data) => ({ type: "data-file", data }) as const),
          ...(text.trim() ? [{ type: "text", text } as const] : []),
        ],
      },
      { body },
    );
  };

  return {
    messages: computed(() => chat.messages),
    status,
    error,
    /** The connection was lost, and is being opened again. */
    isReconnecting,
    /** The last message, when the server did not take it. */
    unsent,
    /** The title that the server gave the conversation while it was open here. */
    title,
    icon,
    /** Facts that the server saved after the last answer, for the notice with undo. */
    memoryUpdates,

    /** Returns false, and sends nothing, unless the conversation is ready. */
    send(text: string, files: FileInfo[] = []): boolean {
      if ((!text.trim() && files.length === 0) || !canSend()) return false;
      submit(text, files);
      return true;
    },

    /** Replaces the text of a user message, keeps its files, and removes every message after it. */
    edit(messageId: string, text: string): boolean {
      const index = chat.messages.findIndex(({ id }) => id === messageId);
      if (index === -1 || !text.trim() || !canSend()) return false;
      const files = chat.messages[index].parts.flatMap((part) =>
        part.type === "data-file" ? [part.data] : [],
      );
      chat.messages = chat.messages.slice(0, index);
      submit(text, files, { replaces: messageId });
      return true;
    },

    /** Writes an answer again, or the missing answer to a user message. Removes what follows. */
    regenerate(messageId: string): boolean {
      if (!chat.messages.some(({ id }) => id === messageId) || !canSend()) return false;
      failure.value = null;
      isUnconfirmed = true;
      submitted = null;
      void chat.regenerate({ messageId });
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
