<script setup lang="ts">
import { type Conversation, MAX_TITLE_LENGTH } from "@chatbot-ai/shared";
import { Button, Dialog, Input } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getUser, signOut } from "../lib/auth";
import { titleOf, useConversations } from "../lib/use-conversations";

const route = useRoute();
const router = useRouter();
const { groups, status, hasMore, loadMore, create, rename, remove } = useConversations();

const userName = ref("");
const failure = ref("");
const dialog = ref<{ kind: "rename" | "delete"; conversation: Conversation } | null>(null);
const newTitle = ref("");
const isBusy = ref(false);
const isEmpty = computed(() => status.value === "ready" && groups.value.length === 0);

onMounted(async () => {
  if (status.value === "idle") void loadMore();
  userName.value = (await getUser())?.name ?? "";
});

/** Runs one change at a time. Returns false, and says so, when it failed. */
const attempt = async (change: () => Promise<unknown>, message: string): Promise<boolean> => {
  if (isBusy.value) return false;
  isBusy.value = true;
  failure.value = "";
  try {
    await change();
    return true;
  } catch {
    failure.value = message;
    return false;
  } finally {
    isBusy.value = false;
  }
};

const startChat = () =>
  attempt(async () => router.push(`/c/${await create()}`), "Could not start a chat. Try again.");

const open = (kind: "rename" | "delete", conversation: Conversation) => {
  failure.value = "";
  newTitle.value = conversation.title ?? "";
  dialog.value = { kind, conversation };
};

const saveTitle = async () => {
  const id = dialog.value?.conversation.id;
  const title = newTitle.value.trim();
  if (!id || !title) return;
  if (await attempt(() => rename(id, title), "Could not rename the chat. Try again.")) {
    dialog.value = null;
  }
};

const confirmDelete = async () => {
  const id = dialog.value?.conversation.id;
  if (!id) return;
  if (await attempt(() => remove(id), "Could not delete the chat. Try again.")) {
    dialog.value = null;
    if (route.params.id === id) await router.push("/");
  }
};
</script>

<template>
  <nav aria-label="Chats" class="flex h-full flex-col bg-surface text-sm">
    <div class="p-3">
      <Button variant="ghost" size="sm" class="w-full border border-control" :disabled="isBusy" @click="startChat">
        New chat
      </Button>
    </div>

    <p v-if="failure && !dialog" role="alert" class="px-4 pb-2 text-danger">{{ failure }}</p>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      <p v-if="isEmpty" class="px-2 py-3 text-ink-muted">Your chats will appear here.</p>

      <section v-for="group in groups" :key="group.label" class="mb-3" :aria-label="group.label">
        <h2 class="px-2 py-1 font-semibold text-ink-muted">{{ group.label }}</h2>
        <ul>
          <li
            v-for="conversation in group.conversations"
            :key="conversation.id"
            :class="[
              'group flex items-center rounded-lg pr-1 hover:bg-canvas focus-within:bg-canvas',
              route.params.id === conversation.id && 'bg-canvas',
            ]"
          >
            <RouterLink
              :to="`/c/${conversation.id}`"
              :title="titleOf(conversation)"
              class="min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-ink aria-[current=page]:font-semibold focus-visible:outline-2 focus-visible:outline-focus"
            >
              {{ titleOf(conversation) }}
            </RouterLink>
            <button
              v-for="action in (['rename', 'delete'] as const)"
              :key="action"
              type="button"
              :aria-label="`${action === 'rename' ? 'Rename' : 'Delete'} ${titleOf(conversation)}`"
              :class="[
                'rounded-lg p-1.5 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus',
                route.params.id !== conversation.id &&
                  'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100',
              ]"
              @click="open(action, conversation)"
            >
              <svg viewBox="0 0 20 20" class="size-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path v-if="action === 'rename'" d="M4 16l.8-3.2L13.6 4 16 6.4 7.2 15.2 4 16z" />
                <path v-else d="M4 6h12M8 6V4h4v2M6 6l.6 10h6.8L14 6" />
              </svg>
            </button>
          </li>
        </ul>
      </section>

      <p v-if="status === 'loading'" role="status" class="px-2 py-2 text-ink-muted">Loading...</p>
      <div v-else-if="status === 'error'" role="alert" class="px-2 py-2">
        <p class="mb-1 text-danger">Could not load your chats.</p>
        <Button variant="ghost" size="sm" @click="loadMore">Try again</Button>
      </div>
      <Button v-else-if="hasMore" variant="ghost" size="sm" @click="loadMore">Show older chats</Button>
    </div>

    <div class="flex items-center gap-2 border-t border-hairline px-4 py-3">
      <span class="min-w-0 flex-1 truncate text-ink" :title="userName">{{ userName }}</span>
      <Button
        variant="ghost"
        size="sm"
        @click="attempt(signOut, 'Could not sign out. Try again.')"
      >
        Sign out
      </Button>
    </div>
  </nav>

  <Dialog :open="dialog?.kind === 'rename'" title="Rename chat" @close="dialog = null">
    <form @submit.prevent="saveTitle">
      <Input v-model="newTitle" aria-label="Title" :maxlength="MAX_TITLE_LENGTH" autofocus />
      <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ failure }}</p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="dialog = null">Cancel</Button>
        <Button type="submit" size="sm" :disabled="isBusy || !newTitle.trim()">Save</Button>
      </div>
    </form>
  </Dialog>

  <Dialog :open="dialog?.kind === 'delete'" title="Delete this chat?" @close="dialog = null">
    <p class="text-ink-muted wrap-anywhere">
      "{{ titleOf(dialog?.conversation) }}" and all its messages will be deleted. You cannot undo this.
    </p>
    <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ failure }}</p>
    <div class="mt-4 flex justify-end gap-2">
      <Button type="button" variant="ghost" size="sm" autofocus @click="dialog = null">Cancel</Button>
      <Button type="button" size="sm" :disabled="isBusy" @click="confirmDelete">Delete</Button>
    </div>
  </Dialog>
</template>
