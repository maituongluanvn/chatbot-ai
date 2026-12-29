import { i18n } from "@chatbot-ai/i18n";
import type { Conversation } from "@chatbot-ai/shared";
import { computed, ref } from "vue";
import {
  deleteConversation,
  fetchConversation,
  fetchConversations,
  patchConversation,
  postConversation,
} from "./api";
import { groupByDate } from "./group-by-date";

// One list for the whole app. Signing out reloads the page, which clears it.
const byId = ref(new Map<string, Conversation>());
const status = ref<"idle" | "loading" | "ready" | "error">("idle");
const nextCursor = ref<string | null>(null);

async function loadMore() {
  if (status.value === "loading") return;
  status.value = "loading";
  try {
    const page = await fetchConversations(nextCursor.value);
    // By ID, because a conversation can move between pages while they load.
    for (const conversation of page.conversations) byId.value.set(conversation.id, conversation);
    nextCursor.value = page.nextCursor;
    status.value = "ready";
  } catch {
    status.value = "error";
  }
}

async function create(options: { agentId?: string; projectId?: string } = {}): Promise<string> {
  const conversation = await postConversation(options);
  byId.value.set(conversation.id, conversation);
  return conversation.id;
}

async function rename(id: string, title: string) {
  byId.value.set(id, await patchConversation(id, { title }));
}

/** Null follows the default model. */
async function setModel(id: string, modelId: string | null) {
  byId.value.set(id, await patchConversation(id, { modelId }));
}

/** Null moves it out of its project. */
async function move(id: string, projectId: string | null) {
  byId.value.set(id, await patchConversation(id, { projectId }));
}

/** Null asks no documents. */
async function setKnowledgeBase(id: string, knowledgeBaseId: string | null) {
  byId.value.set(id, await patchConversation(id, { knowledgeBaseId }));
}

/** The chats of one project, newest first. Also keeps them in the list. */
async function inProject(projectId: string): Promise<Conversation[]> {
  const { conversations } = await fetchConversations(null, "", projectId);
  for (const conversation of conversations) byId.value.set(conversation.id, conversation);
  return conversations;
}

/** After a project is deleted: its chats moved out, or are gone. */
function forgetProject(projectId: string, chats: "move-out" | "delete") {
  for (const conversation of [...byId.value.values()]) {
    if (conversation.projectId !== projectId) continue;
    if (chats === "delete") byId.value.delete(conversation.id);
    else byId.value.set(conversation.id, { ...conversation, projectId: null });
  }
}

/** The server names a chat after its first answer. */
function applyTitle(id: string, title: string, icon: Conversation["icon"]) {
  const conversation = byId.value.get(id);
  if (conversation) byId.value.set(id, { ...conversation, title, icon });
}

/** The newest chats with this text in their title. */
async function search(text: string): Promise<string[]> {
  const { conversations } = await fetchConversations(null, text);
  for (const conversation of conversations) byId.value.set(conversation.id, conversation);
  return conversations.map(({ id }) => id);
}

/** For a conversation opened by its address, which may be on a later page of the list. */
async function open(id: string) {
  if (byId.value.has(id)) return;
  // ChatPage says so when the conversation does not exist.
  const conversation = await fetchConversation(id).catch(() => null);
  if (conversation) byId.value.set(id, conversation);
}

async function remove(id: string) {
  await deleteConversation(id);
  byId.value.delete(id);
}

/** The server moves a conversation to the top when a message is sent. Show that at once. */
function touch(id: string) {
  const conversation = byId.value.get(id);
  if (conversation) byId.value.set(id, { ...conversation, updatedAt: Date.now() });
}

export const titleOf = (conversation?: Conversation) =>
  conversation?.title ?? i18n.global.t("sidebar.newChat");

export const useConversations = () => ({
  groups: computed(() => groupByDate([...byId.value.values()])),
  status,
  hasMore: computed(() => nextCursor.value !== null),
  find: (id: string) => byId.value.get(id),
  loadMore,
  create,
  open,
  search,
  applyTitle,
  rename,
  setModel,
  move,
  setKnowledgeBase,
  inProject,
  forgetProject,
  remove,
  touch,
});
