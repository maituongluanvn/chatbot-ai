<script setup lang="ts">
import type { AuditPage } from "@chatbot-ai/shared/admin";
import { Button, ErrorNotice, PageHeader } from "@chatbot-ai/ui/components";
import { onMounted, ref } from "vue";
import { fetchAudit, messageOf } from "../lib/api";

const entries = ref<AuditPage["entries"]>([]);
const nextBefore = ref<number | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
const error = ref("");

async function loadMore() {
  status.value = "loading";
  try {
    const page = await fetchAudit(nextBefore.value);
    entries.value.push(...page.entries);
    nextBefore.value = page.nextBefore;
    status.value = "ready";
  } catch (cause) {
    error.value = messageOf(cause);
    status.value = "error";
  }
}
onMounted(loadMore);

const ACTIONS: Record<string, string> = {
  "model.add": "Added model",
  "model.edit": "Edited model",
  "model.enable": "Enabled model",
  "model.disable": "Disabled model",
  "model.test": "Tested model",
  "model.delete": "Deleted model",
  "connection.save": "Saved connection",
  "connection.remove": "Removed connection",
  "setting.edit": "Changed setting",
  "user.ban": "Banned user",
  "user.unban": "Unbanned user",
  "user.role": "Changed role of user",
  "user.quota": "Changed limits of user",
  "team.add": "Added to the team",
  "team.role": "Changed role in the team of",
  "team.password": "Created a new password for",
  "team.remove": "Removed from the team",
  "user.sign-out": "Signed out user",
};

const show = (value: unknown) =>
  typeof value === "string" ? value : value === null ? "None" : JSON.stringify(value, null, 2);
</script>

<template>
  <PageHeader title="Audit" description="Every change on this site, newest first." />
  <p v-if="status === 'ready' && entries.length === 0" class="text-ink-muted">No changes yet</p>

  <ul class="divide-y divide-hairline">
    <li v-for="entry in entries" :key="entry.id" class="py-3 text-sm">
      <p class="text-ink wrap-anywhere">
        <span class="font-medium">{{ ACTIONS[entry.action] ?? entry.action }}</span>
        {{ entry.target }}
      </p>
      <p class="text-ink-muted">{{ entry.actor }}, {{ new Date(entry.at).toLocaleString() }}</p>
      <details class="mt-1">
        <summary class="w-fit cursor-pointer text-link focus-visible:outline-2 focus-visible:outline-focus">
          Details
        </summary>
        <dl class="mt-2 grid gap-4 sm:grid-cols-2">
          <div v-for="part in (['before', 'after'] as const)" :key="part">
            <dt class="text-ink-muted">{{ part === "before" ? "Before" : "After" }}</dt>
            <dd class="whitespace-pre-wrap text-ink wrap-anywhere">{{ show(entry[part]) }}</dd>
          </div>
        </dl>
      </details>
    </li>
  </ul>

  <p v-if="status === 'loading'" role="status" class="mt-4 text-ink-muted">Loading...</p>
  <ErrorNotice
    v-if="status === 'error'"
    :message="error"
    can-retry
    class="mt-4"
    @retry="loadMore"
  />
  <Button
    v-if="status === 'ready' && nextBefore !== null"
    variant="secondary"
    size="sm"
    class="mt-4"
    @click="loadMore"
  >
    Show more
  </Button>
</template>
