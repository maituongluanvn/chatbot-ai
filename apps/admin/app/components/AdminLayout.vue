<script setup lang="ts">
import { AppShell, Button, Toast } from "@chatbot-ai/ui/components";
import { ref, watch } from "vue";
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from "vue-router";
import { signOut } from "../lib/api";
import { say, toast } from "../lib/toast";

const pages = [
  { to: "/overview", label: "Overview" },
  { to: "/models", label: "Models" },
  { to: "/connection", label: "Connection" },
  { to: "/usage", label: "Usage" },
  { to: "/users", label: "Users" },
  { to: "/settings", label: "Settings" },
  { to: "/audit", label: "Audit" },
];

const route = useRoute();
const router = useRouter();
const isMenuOpen = ref(false);
watch(
  () => route.path,
  () => {
    isMenuOpen.value = false;
  },
);

const leave = async () => {
  // Leave the page first: it may ask about unsaved changes, and the admin may stay.
  const failure = await router.push("/overview");
  if (isNavigationFailure(failure, NavigationFailureType.aborted)) return;
  try {
    await signOut();
    await router.push("/login");
  } catch {
    say("Could not sign out. Try again.");
  }
};
</script>

<template>
  <AppShell v-model:menu-open="isMenuOpen" title="Admin">
    <template #nav>
      <nav aria-label="Admin pages" class="flex flex-col gap-1">
        <RouterLink
          v-for="{ to, label } in pages"
          :key="to"
          :to="to"
          class="rounded-lg px-3 py-2 text-sm text-ink-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"
          active-class="bg-surface font-medium text-ink!"
        >
          {{ label }}
        </RouterLink>
      </nav>
      <Button variant="ghost" size="sm" class="mt-auto self-start" @click="leave">Sign out</Button>
    </template>
    <RouterView />
  </AppShell>
  <Toast :message="toast" />
</template>
