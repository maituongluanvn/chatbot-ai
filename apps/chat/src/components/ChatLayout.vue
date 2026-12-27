<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { titleOf, useConversations } from "../lib/use-conversations";
import ConversationSidebar from "./ConversationSidebar.vue";

const route = useRoute();
const { find } = useConversations();

/** Only on narrow screens: the sidebar covers the chat until something is picked. */
const isMenuOpen = ref(false);
watch(
  () => route.fullPath,
  () => {
    isMenuOpen.value = false;
  },
);

const title = computed(() => {
  const id = route.params.id;
  return typeof id === "string" ? titleOf(find(id)) : "Chat";
});
</script>

<template>
  <div class="flex h-dvh bg-canvas" @keydown.esc="isMenuOpen = false">
    <aside
      id="sidebar"
      :class="[
        'w-full shrink-0 border-r border-hairline pt-14 md:block md:w-64 md:pt-0',
        'max-md:absolute max-md:inset-0 max-md:z-10',
        !isMenuOpen && 'max-md:hidden',
      ]"
    >
      <ConversationSidebar />
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="flex h-14 shrink-0 items-center gap-2 border-b border-hairline px-4">
        <Button
          variant="ghost"
          size="sm"
          class="z-20 -ml-2 md:hidden"
          aria-controls="sidebar"
          :aria-expanded="isMenuOpen"
          @click="isMenuOpen = !isMenuOpen"
        >
          {{ isMenuOpen ? "Close" : "Chats" }}
        </Button>
        <h1 class="min-w-0 truncate text-lg font-semibold text-ink">{{ title }}</h1>
      </header>
      <RouterView v-slot="{ Component }">
        <component :is="Component" :key="String(route.params.id)" />
      </RouterView>
    </div>
  </div>
</template>
