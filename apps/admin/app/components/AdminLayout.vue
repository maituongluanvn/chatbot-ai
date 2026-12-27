<script setup lang="ts">
import { Button, TopBar } from "@chatbot-ai/ui/components";
import { ref } from "vue";
import { useRouter } from "vue-router";
import { signOut } from "../lib/api";

const pages = [
  { to: "/models", label: "Models" },
  { to: "/usage", label: "Usage" },
  { to: "/users", label: "Users" },
  { to: "/settings", label: "Settings" },
  { to: "/audit", label: "Audit" },
];

const router = useRouter();
const hasFailed = ref(false);

const leave = async () => {
  hasFailed.value = false;
  try {
    await signOut();
    await router.push("/login");
  } catch {
    hasFailed.value = true;
  }
};
</script>

<template>
  <div class="min-h-dvh bg-canvas">
    <TopBar title="Admin">
      <p v-if="hasFailed" role="alert" class="text-sm text-danger">Could not sign out</p>
      <Button variant="ghost" size="sm" @click="leave">Sign out</Button>
    </TopBar>
    <nav aria-label="Admin pages" class="flex gap-1 overflow-x-auto border-b border-hairline px-3 py-2">
      <RouterLink
        v-for="{ to, label } in pages"
        :key="to"
        :to="to"
        class="rounded-full px-3 py-1.5 text-sm text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
        active-class="bg-surface font-medium text-ink!"
      >
        {{ label }}
      </RouterLink>
    </nav>
    <main class="mx-auto max-w-4xl px-4 py-6">
      <RouterView />
    </main>
  </div>
</template>
