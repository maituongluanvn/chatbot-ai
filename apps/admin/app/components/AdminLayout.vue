<script setup lang="ts">
import type { AdminPermission } from "@chatbot-ai/shared/admin";
import { AppShell, Button, LoadState, Toast } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref, watch } from "vue";
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from "vue-router";
import { messageOf, signOut } from "../lib/api";
import { ROLES } from "../lib/roles";
import { loadMe, may, me } from "../lib/session";
import { say, toast } from "../lib/toast";

const PAGES: { to: string; label: string; permission: AdminPermission }[] = [
  { to: "/overview", label: "Overview", permission: "models.view" },
  { to: "/models", label: "Models", permission: "models.view" },
  { to: "/connection", label: "Connection", permission: "connection.manage" },
  { to: "/usage", label: "Usage", permission: "usage.view" },
  { to: "/users", label: "Users", permission: "users.view" },
  { to: "/team", label: "Team", permission: "team.manage" },
  { to: "/settings", label: "Settings", permission: "settings.view" },
  { to: "/audit", label: "Audit", permission: "audit.view" },
];

const pages = computed(() => PAGES.filter(({ permission }) => may(permission)));

const route = useRoute();
const router = useRouter();
const isAllowed = computed(() => !route.meta.permission || may(route.meta.permission));

const status = ref<"loading" | "ready" | "error">("loading");
const error = ref<string | null>(null);
async function load() {
  status.value = "loading";
  me.value = null; // Someone else may have signed in since.
  try {
    await loadMe();
    status.value = "ready";
  } catch (cause) {
    error.value = messageOf(cause);
    status.value = "error";
  }
}
onMounted(load);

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
      <div class="mt-auto">
        <p v-if="me" class="mb-1 px-3 text-sm text-ink-muted wrap-anywhere">
          {{ me.username }}, {{ ROLES[me.role].label }}
        </p>
        <Button variant="ghost" size="sm" @click="leave">Sign out</Button>
      </div>
    </template>
    <LoadState :status="status" :error="error" @retry="load">
      <RouterView v-if="isAllowed" />
      <p v-else class="text-ink-muted">Your role cannot open this page.</p>
    </LoadState>
  </AppShell>
  <Toast :message="toast" />
</template>
