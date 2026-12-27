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
