<script setup lang="ts">
import type { AdminPermission } from "@chatbot-ai/shared/admin";
import { AppShell, Button, LoadState, Toast } from "@chatbot-ai/ui/components";
import UIcon from "@nuxt/ui/components/Icon.vue";
import { computed, onMounted, ref, watch } from "vue";
import { isNavigationFailure, NavigationFailureType, useRoute, useRouter } from "vue-router";
import { signOut } from "../lib/api";
import { useLoad } from "../lib/load";
import { ROLES } from "../lib/roles";
import { loadMe, may, me } from "../lib/session";
import { say, toast } from "../lib/toast";

const PAGES: { to: string; label: string; icon: string; permission: AdminPermission }[] = [
  {
    to: "/overview",
    label: "Overview",
    icon: "i-lucide-layout-dashboard",
    permission: "models.view",
  },
  { to: "/models", label: "Models", icon: "i-lucide-cpu", permission: "models.view" },
  {
    to: "/connection",
    label: "Connection",
    icon: "i-lucide-plug",
    permission: "connection.manage",
  },
  { to: "/usage", label: "Usage", icon: "i-lucide-chart-column", permission: "usage.view" },
  { to: "/users", label: "Users", icon: "i-lucide-users", permission: "users.view" },
  { to: "/team", label: "Team", icon: "i-lucide-shield-user", permission: "team.manage" },
  { to: "/settings", label: "Settings", icon: "i-lucide-settings", permission: "settings.view" },
  { to: "/logs", label: "Logs", icon: "i-lucide-scroll-text", permission: "audit.view" },
];

const linkFocus =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400";

const pages = computed(() => PAGES.filter(({ permission }) => may(permission)));

const route = useRoute();
const router = useRouter();
const isAllowed = computed(() => !route.meta.permission || may(route.meta.permission));

const { status, error, load } = useLoad(async () => {
  me.value = null; // Someone else may have signed in since.
  await loadMe();
});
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
          v-for="{ to, label, icon } in pages"
          :key="to"
          :to="to"
          :class="[
            'flex items-center gap-2 rounded-md px-3 py-2 text-sm text-toned hover:bg-accented hover:text-highlighted aria-[current=page]:bg-accented aria-[current=page]:font-medium aria-[current=page]:text-highlighted',
            linkFocus,
          ]"
        >
          <UIcon :name="icon" class="size-4 shrink-0" aria-hidden="true" />
          {{ label }}
        </RouterLink>
      </nav>
      <div class="mt-auto space-y-1 border-t border-default pt-3">
        <p v-if="me" class="px-3 text-sm text-toned wrap-anywhere">
          {{ me.username }}, {{ ROLES[me.role].label }}
        </p>
        <Button variant="ghost" size="sm" class="w-full justify-start" @click="leave">
          <UIcon name="i-lucide-log-out" class="size-4 shrink-0" aria-hidden="true" />
          Sign out
        </Button>
      </div>
    </template>
    <LoadState :status="status" :error="error" @retry="load">
      <RouterView v-if="isAllowed" />
      <p v-else class="text-toned">Your role cannot open this page.</p>
    </LoadState>
  </AppShell>
  <Toast :message="toast" />
</template>
