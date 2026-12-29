<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { type Conversation, MAX_TITLE_LENGTH } from "@chatbot-ai/shared";
import { Button, Dialog, Field, Input, Select } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getUser, isGuest, showsSignIn, signOut } from "../lib/auth";
import { titleOf, useConversations } from "../lib/use-conversations";
import { useProjects } from "../lib/use-projects";
import ShortcutsDialog from "./ShortcutsDialog.vue";
import TopicIcon from "./TopicIcon.vue";

const { t } = useI18n();

const route = useRoute();
const router = useRouter();
const { groups, status, hasMore, find, loadMore, create, rename, move, remove, search } =
  useConversations();
const projects = useProjects();

const userName = ref("");
/** The key of the sentence for the change that failed. */
const failure = ref("");
const dialog = ref<{ kind: "rename" | "move" | "delete"; conversation: Conversation } | null>(null);
const newTitle = ref("");
/** "" moves the chat out of its project. */
const newProject = ref("");
const projectOptions = computed(() => {
  const current = dialog.value?.conversation.projectId;
  return [
    { value: "", label: t("projects.none") },
    // An archived project keeps its chats, but takes no new ones.
    ...projects.active.value
      .concat(projects.archived.value.filter(({ id }) => id === current))
      .map(({ id, name }) => ({ value: id, label: name })),
  ];
});
const isBusy = ref(false);
const isShowingShortcuts = ref(false);

const SEARCH_DELAY_MS = 250;
const nav = useTemplateRef<HTMLElement>("nav");
const query = ref("");
/** Null while no search is shown. */
const results = ref<string[] | null>(null);
const hasSearchFailed = ref(false);

watch(query, (value, _before, onCleanup) => {
  let isStale = false;
  const text = value.trim();
  hasSearchFailed.value = false;
  if (!text) {
    results.value = null;
    return;
  }
  const timer = setTimeout(async () => {
    const ids = await search(text).catch(() => null);
    if (isStale) return;
    hasSearchFailed.value = ids === null;
    results.value = ids ?? [];
  }, SEARCH_DELAY_MS);
  onCleanup(() => {
    isStale = true;
    clearTimeout(timer);
  });
});

/** One list for both views: the groups by date, or what the search found. */
const sections = computed(() => {
  if (!results.value) return groups.value;
  const conversations = results.value.flatMap((id) => find(id) ?? []);
  return conversations.length > 0 ? [{ label: "sidebar.results", conversations }] : [];
});
const isEmpty = computed(() => status.value === "ready" && groups.value.length === 0);

onMounted(async () => {
  if (status.value === "idle") void loadMore();
  void projects.ensure();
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

/** A guest comes back to where they were, now with an account. */
const signInHere = () => router.push({ path: "/sign-in", query: { next: route.fullPath } });

const startChat = () =>
  attempt(async () => router.push(`/c/${await create()}`), "sidebar.startFailed");

defineExpose({
  startChat,
  focusSearch: () => nav.value?.querySelector<HTMLInputElement>("input[type=search]")?.focus(),
});

const open = (kind: "rename" | "move" | "delete", conversation: Conversation) => {
  failure.value = "";
  newTitle.value = conversation.title ?? "";
  newProject.value = conversation.projectId ?? "";
  dialog.value = { kind, conversation };
};

const saveTitle = async () => {
  const id = dialog.value?.conversation.id;
  const title = newTitle.value.trim();
  if (!id || !title) return;
  if (await attempt(() => rename(id, title), "sidebar.renameFailed")) {
    dialog.value = null;
  }
};

const saveProject = async () => {
  const id = dialog.value?.conversation.id;
  if (!id) return;
  if (await attempt(() => move(id, newProject.value || null), "sidebar.moveFailed")) {
    dialog.value = null;
  }
};

const confirmDelete = async () => {
  const id = dialog.value?.conversation.id;
  if (!id) return;
  if (await attempt(() => remove(id), "sidebar.deleteFailed")) {
    dialog.value = null;
    if (route.params.id === id) await router.push("/");
  }
};
</script>

<template>
  <nav ref="nav" :aria-label="t('sidebar.label')" class="flex h-full flex-col bg-surface text-sm">
    <div class="space-y-2 p-3">
      <Button variant="ghost" size="sm" class="w-full border border-control" :disabled="isBusy" @click="startChat">
        {{ t("sidebar.newChat") }}
      </Button>
      <template v-if="!isGuest">
      <RouterLink
        to="/my-agents"
        class="flex items-center gap-2 rounded-lg px-2 py-2 text-ink hover:bg-canvas aria-[current=page]:bg-canvas aria-[current=page]:font-medium focus-visible:outline-2 focus-visible:outline-focus"
      >
        <svg viewBox="0 0 20 20" class="size-4 shrink-0 text-ink-muted" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M7 8a3 3 0 1 0 6 0 3 3 0 1 0-6 0M4 17c.5-3 3-5 6-5s5.5 2 6 5" />
        </svg>
        {{ t("sidebar.agents") }}
      </RouterLink>
      <RouterLink
        to="/projects"
        class="flex items-center gap-2 rounded-lg px-2 py-2 text-ink hover:bg-canvas aria-[current=page]:bg-canvas aria-[current=page]:font-medium focus-visible:outline-2 focus-visible:outline-focus"
      >
        <svg viewBox="0 0 20 20" class="size-4 shrink-0 text-ink-muted" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3 6.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-6L8.5 5H4a1 1 0 0 0-1 1.5z" />
        </svg>
        {{ t("sidebar.projects") }}
      </RouterLink>
      <RouterLink
        to="/knowledge"
        class="flex items-center gap-2 rounded-lg px-2 py-2 text-ink hover:bg-canvas aria-[current=page]:bg-canvas aria-[current=page]:font-medium focus-visible:outline-2 focus-visible:outline-focus"
      >
        <svg viewBox="0 0 20 20" class="size-4 shrink-0 text-ink-muted" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M4 4.5h5.5a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 0-1.5-1.5H4zM16 4.5h-5.5A1.5 1.5 0 0 0 9 6v10a1.5 1.5 0 0 1 1.5-1.5H16z" />
        </svg>
        {{ t("sidebar.knowledge") }}
      </RouterLink>
      <ul v-if="projects.active.value.length > 0" :aria-label="t('sidebar.projects')" class="ml-6">
        <li v-for="project in projects.active.value" :key="project.id">
          <RouterLink
            :to="`/projects/${project.id}`"
            :title="project.name"
            class="block truncate rounded-lg px-2 py-1.5 text-ink hover:bg-canvas aria-[current=page]:bg-canvas aria-[current=page]:font-medium focus-visible:outline-2 focus-visible:outline-focus"
          >
            {{ project.name }}
          </RouterLink>
        </li>
      </ul>
      </template>
      <Input
        v-model="query"
        type="search"
        :aria-label="t('sidebar.search')"
        :placeholder="t('sidebar.search')"
        class="rounded-full! text-base"
        @keydown.esc.exact.stop="query = ''"
      />
    </div>

    <p v-if="failure && !dialog" role="alert" class="px-4 pb-2 text-danger">{{ t(failure) }}</p>

    <div class="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
      <p v-if="results && hasSearchFailed" role="alert" class="px-2 py-3 text-danger">
        {{ t("sidebar.searchFailed") }}
      </p>
      <p v-else-if="results?.length === 0" role="status" class="px-2 py-3 text-ink-muted">
        {{ t("sidebar.noMatch") }}
      </p>
      <p v-else-if="isEmpty" class="px-2 py-3 text-ink-muted">{{ t("sidebar.empty") }}</p>

      <section v-for="group in sections" :key="group.label" class="mb-3" :aria-label="t(group.label)">
        <h2 class="px-2 py-1 font-medium text-ink-muted">{{ t(group.label) }}</h2>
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
              class="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-ink aria-[current=page]:font-medium focus-visible:outline-2 focus-visible:outline-focus"
            >
              <TopicIcon :topic="conversation.icon" />
              <span class="truncate">{{ titleOf(conversation) }}</span>
            </RouterLink>
            <button
              v-for="action in (isGuest ? (['rename', 'delete'] as const) : (['rename', 'move', 'delete'] as const))"
              :key="action"
              type="button"
              :aria-label="t(`sidebar.${action}Named`, { title: titleOf(conversation) })"
              :class="[
                'rounded-lg p-1.5 text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus',
                route.params.id !== conversation.id &&
                  'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 pointer-coarse:opacity-100',
              ]"
              @click="open(action, conversation)"
            >
              <svg viewBox="0 0 20 20" class="size-4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path v-if="action === 'rename'" d="M4 16l.8-3.2L13.6 4 16 6.4 7.2 15.2 4 16z" />
                <path v-else-if="action === 'move'" d="M3 6.5V15a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8a1 1 0 0 0-1-1h-6L8.5 5H4a1 1 0 0 0-1 1.5zM8 11.5h5M11 9.5l2 2-2 2" />
                <path v-else d="M4 6h12M8 6V4h4v2M6 6l.6 10h6.8L14 6" />
              </svg>
            </button>
          </li>
        </ul>
      </section>

      <template v-if="!results">
      <p v-if="status === 'loading'" role="status" class="px-2 py-2 text-ink-muted">{{ t("ui.loading") }}</p>
      <div v-else-if="status === 'error'" role="alert" class="px-2 py-2">
        <p class="mb-1 text-danger">{{ t("sidebar.loadFailed") }}</p>
        <Button variant="ghost" size="sm" @click="loadMore">{{ t("ui.tryAgain") }}</Button>
      </div>
      <Button v-else-if="hasMore" variant="ghost" size="sm" @click="loadMore">{{ t("sidebar.older") }}</Button>
      </template>
    </div>

    <div v-if="isGuest" class="space-y-2 border-t border-hairline px-4 py-3">
      <p class="text-ink-muted">{{ showsSignIn ? t("sidebar.guestHelp") : t("sidebar.guestOnly") }}</p>
      <Button v-if="showsSignIn" variant="secondary" size="sm" class="w-full" @click="signInHere">
        {{ t("sidebar.signIn") }}
      </Button>
    </div>
    <div v-else class="flex items-center gap-2 border-t border-hairline px-4 py-3">
      <RouterLink
        to="/account"
        class="min-w-0 flex-1 rounded-lg text-ink hover:underline focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span class="sr-only">{{ t("sidebar.yourAccount") }} </span><span class="block truncate" :title="userName">{{ userName || t("sidebar.account") }}</span>
      </RouterLink>
      <Button
        variant="ghost"
        size="sm"
        @click="attempt(signOut, 'sidebar.signOutFailed')"
      >
        {{ t("sidebar.signOut") }}
      </Button>
    </div>
    <div class="px-1 pb-2 max-md:hidden">
      <Button variant="ghost" size="sm" @click="isShowingShortcuts = true">{{ t("sidebar.shortcuts") }}</Button>
    </div>
  </nav>
  <ShortcutsDialog :open="isShowingShortcuts" @close="isShowingShortcuts = false" />

  <Dialog :open="dialog?.kind === 'rename'" :title="t('sidebar.renameTitle')" @close="dialog = null">
    <form @submit.prevent="saveTitle">
      <Input v-model="newTitle" :aria-label="t('sidebar.titleField')" :maxlength="MAX_TITLE_LENGTH" autofocus />
      <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ t(failure) }}</p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="dialog = null">{{ t("ui.cancel") }}</Button>
        <Button type="submit" size="sm" :disabled="isBusy || !newTitle.trim()">{{ t("sidebar.save") }}</Button>
      </div>
    </form>
  </Dialog>

  <Dialog :open="dialog?.kind === 'move'" :title="t('sidebar.moveTitle')" @close="dialog = null">
    <form @submit.prevent="saveProject">
      <Field :label="t('sidebar.projectField')">
        <Select v-model="newProject" :options="projectOptions" />
      </Field>
      <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ t(failure) }}</p>
      <div class="mt-4 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="dialog = null">{{ t("ui.cancel") }}</Button>
        <Button
          type="submit"
          size="sm"
          :disabled="isBusy || newProject === (dialog?.conversation.projectId ?? '')"
        >
          {{ t("sidebar.move") }}
        </Button>
      </div>
    </form>
  </Dialog>

  <Dialog :open="dialog?.kind === 'delete'" :title="t('sidebar.deleteTitle')" @close="dialog = null">
    <p class="text-ink-muted wrap-anywhere">
      {{ t("sidebar.deleteWarning", { title: titleOf(dialog?.conversation) }) }}
    </p>
    <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ t(failure) }}</p>
    <div class="mt-4 flex justify-end gap-2">
      <Button type="button" variant="ghost" size="sm" autofocus @click="dialog = null">{{ t("ui.cancel") }}</Button>
      <Button type="button" size="sm" :disabled="isBusy" @click="confirmDelete">{{ t("sidebar.delete") }}</Button>
    </div>
  </Dialog>
</template>
