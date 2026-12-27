<script setup lang="ts">
import { TopBar } from "@chatbot-ai/ui/components";

const pages = [
  { to: "/models", label: "Models" },
  { to: "/settings", label: "Settings" },
  { to: "/audit", label: "Audit" },
];
</script>

<template>
  <div class="min-h-dvh bg-canvas">
    <TopBar title="Admin" />
    <nav aria-label="Admin pages" class="flex gap-5 border-b border-hairline px-4">
      <RouterLink
        v-for="{ to, label } in pages"
        :key="to"
        :to="to"
        class="border-b-2 border-transparent py-3 text-sm text-link focus-visible:outline-2 focus-visible:outline-focus"
        active-class="border-ink! font-semibold text-ink!"
      >
        {{ label }}
      </RouterLink>
    </nav>
    <main class="mx-auto max-w-4xl px-4 py-6">
      <RouterView />
    </main>
  </div>
</template>
