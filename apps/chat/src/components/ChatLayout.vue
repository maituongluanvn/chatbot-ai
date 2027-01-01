<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { Button } from "@chatbot-ai/ui/components";
import { computed, nextTick, onScopeDispose, ref, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { useAgents } from "../lib/use-agents";
import { titleOf, useConversations } from "../lib/use-conversations";
import ConversationSidebar from "./ConversationSidebar.vue";
import ModelPicker from "./ModelPicker.vue";
import TopicIcon from "./TopicIcon.vue";

const { t } = useI18n();

const route = useRoute();
const { find, open } = useConversations();
const agents = useAgents();
void agents.ensure();

const sidebar = useTemplateRef("sidebar");

/** Only on narrow screens: the sidebar covers the chat until something is picked. */
const isMenuOpen = ref(false);
watch(
  () => route.fullPath,
  () => {
    isMenuOpen.value = false;
  },
);

const listeners = new AbortController();
onScopeDispose(() => listeners.abort());
window.addEventListener(
  "keydown",
  async (event) => {
    // An open dialog or select list keeps the keyboard to itself.
    const overlay = document.querySelector(
      '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="listbox"][data-state="open"]',
    );
    if (event.isComposing || overlay) return;
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && !event.shiftKey && !event.altKey && key === "k") {
      event.preventDefault();
      isMenuOpen.value = true;
      await nextTick();
      sidebar.value?.focusSearch();
    } else if (mod && event.shiftKey && key === "o") {
      event.preventDefault();
      void sidebar.value?.startChat();
    } else if (event.shiftKey && key === "escape") {
      event.preventDefault();
      document.querySelector<HTMLElement>("textarea[data-message-box]")?.focus();
    }
  },
  { signal: listeners.signal },
);

/** Only on a chat's page: a project's page has an ID of its own. */
const id = computed(() =>
  route.path.startsWith("/c/") && typeof route.params.id === "string" ? route.params.id : null,
);
watch(id, (value) => value && open(value), { immediate: true });

const conversation = computed(() => (id.value ? find(id.value) : undefined));
/** Undefined for a chat without an agent, or with one that was deleted since. */
const agent = computed(() => agents.find(conversation.value?.agentId ?? null));
const title = computed(() => {
  if (id.value) return titleOf(conversation.value);
  if (route.path === "/my-agents") return t("agents.title");
  if (route.path.startsWith("/projects")) return t("projects.title");
  return t("layout.chat");
});
</script>

<template>
  <div class="flex h-dvh bg-default text-default" @keydown.esc="isMenuOpen = false">
    <aside
      id="sidebar"
      :class="[
        'w-full shrink-0 border-e border-default bg-muted pt-14 md:block md:w-64 md:pt-0',
        'max-md:absolute max-md:inset-0 max-md:z-10',
        !isMenuOpen && 'max-md:hidden',
      ]"
    >
      <ConversationSidebar ref="sidebar" />
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex h-14 shrink-0 items-center gap-2 border-b border-default px-4">
        <Button
          variant="ghost"
          size="sm"
          class="z-20 -ml-2 md:hidden"
          aria-controls="sidebar"
          :aria-expanded="isMenuOpen"
          @click="isMenuOpen = !isMenuOpen"
        >
          {{ isMenuOpen ? t("ui.close") : t("layout.chats") }}
        </Button>
        <TopicIcon v-if="conversation" :topic="conversation.icon" />
        <div class="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
          <h1 class="min-w-0 truncate text-lg leading-tight font-semibold text-highlighted">{{ title }}</h1>
          <p v-if="agent" class="min-w-0 truncate text-xs text-toned sm:text-sm" :title="agent.name">
            <span class="sr-only">{{ t("agents.answering") }} </span>{{ agent.name }}
          </p>
        </div>
        <ModelPicker
          v-if="conversation"
          :key="conversation.id"
          :conversation="conversation"
          :agent-model-id="agent?.modelId ?? null"
          class="ml-auto"
        />
      </header>
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="String(route.params.id)" />
      </RouterView>
    </div>
  </div>
</template>
