<script setup lang="ts">
import { PageHeader, Tabs } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import ChatUsers from "../components/ChatUsers.vue";
import TeamMembers from "../components/TeamMembers.vue";
import { may } from "../lib/session";

const route = useRoute();
const router = useRouter();

/** The team is a tab here, and only for a role that may manage it. */
const hasTeam = computed(() => may("team.manage"));
const TABS = [
  { value: "users", label: "Chat users" },
  { value: "team", label: "Team" },
];

const tab = ref(hasTeam.value && route.query.tab === "team" ? "team" : "users");
// The team is fetched on its first visit, so the chat users alone cost one request.
const hasOpenedTeam = ref(tab.value === "team");
watch(tab, (next) => {
  if (next === "team") hasOpenedTeam.value = true;
  void router.replace({ query: next === "team" ? { tab: "team" } : {} });
});
</script>

<template>
  <PageHeader title="Users" description="The people who chat, and the team of this admin site." />

  <Tabs v-if="hasTeam" v-model="tab" :tabs="TABS" label="Users" id-prefix="users" />

  <section
    v-show="tab === 'users'"
    id="users-users"
    role="tabpanel"
    aria-labelledby="users-tab-users"
    class="mt-4"
  >
    <ChatUsers />
  </section>
  <section
    v-if="hasTeam && hasOpenedTeam"
    v-show="tab === 'team'"
    id="users-team"
    role="tabpanel"
    aria-labelledby="users-tab-team"
    class="mt-4"
  >
    <TeamMembers />
  </section>
</template>
