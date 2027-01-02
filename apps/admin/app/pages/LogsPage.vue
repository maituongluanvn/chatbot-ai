<script setup lang="ts">
import type { AuditPage, LogLevel, LogRange, LogsPage } from "@chatbot-ai/shared/admin";
import {
  Button,
  ErrorNotice,
  Field,
  Input,
  PageHeader,
  Select,
  Tabs,
} from "@chatbot-ai/ui/components";
import UBadge from "@nuxt/ui/components/Badge.vue";
import { onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { fetchAudit, fetchLogs, messageOf } from "../lib/api";

type LogEntry = LogsPage["entries"][number];

const TABS = [
  { value: "changes", label: "Changes" },
  { value: "server", label: "Server logs" },
];

const RANGES = [
  { value: "1h", label: "Last hour" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
];

const LEVELS = [
  { value: "", label: "All levels" },
  { value: "error", label: "Error" },
  { value: "warn", label: "Warning" },
  { value: "info", label: "Info" },
];

const LEVEL_LABELS: Record<LogLevel, string> = { info: "Info", warn: "Warning", error: "Error" };
const LEVEL_TONES: Record<
  LogLevel,
  { color: "error" | "warning" | "neutral"; class: string | undefined }
> = {
  info: { color: "neutral", class: undefined },
  // The default warning subtle badge is too light for 4.5:1 in the light theme.
  warn: { color: "warning", class: "text-warning-800 dark:text-warning-400" },
  error: { color: "error", class: "text-error-700 dark:text-error-400" },
};
const SUMMARY =
  "w-fit cursor-pointer rounded-sm text-sm font-medium text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";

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

const route = useRoute();
const router = useRouter();
const tab = ref(route.query.tab === "server" ? "server" : "changes");

const entries = ref<AuditPage["entries"]>([]);
const nextBefore = ref<number | null>(null);
const status = ref<"idle" | "loading" | "ready" | "error">("idle");
const error = ref("");
let auditRun = 0;

async function loadAudit(after: number | null = null): Promise<void> {
  const run = ++auditRun;
  status.value = "loading";
  error.value = "";
  try {
    const page = await fetchAudit(after);
    if (run !== auditRun) return;
    entries.value = after === null ? page.entries : [...entries.value, ...page.entries];
    nextBefore.value = page.nextBefore;
    status.value = "ready";
  } catch (caught) {
    if (run !== auditRun) return;
    error.value = messageOf(caught);
    status.value = "error";
  }
}

const logs = ref<LogEntry[]>([]);
const nextLogBefore = ref<number | null>(null);
const logStatus = ref<"idle" | "loading" | "ready" | "error">("idle");
const logError = ref("");
const range = ref("24h");
const level = ref("");
const event = ref("");
const request = ref("");
let logsRun = 0;

async function loadLogs(after: number | null = null): Promise<void> {
  const run = ++logsRun;
  logStatus.value = "loading";
  logError.value = "";
  try {
    const page = await fetchLogs(
      {
        range: range.value as LogRange,
        level: level.value as LogLevel | "",
        event: event.value,
        request: request.value,
      },
      after,
    );
    if (run !== logsRun) return;
    logs.value = after === null ? page.entries : [...logs.value, ...page.entries];
    nextLogBefore.value = page.nextBefore;
    logStatus.value = "ready";
  } catch (caught) {
    if (run !== logsRun) return;
    logError.value = messageOf(caught);
    logStatus.value = "error";
  }
}

watch([range, level], () => loadLogs());

watch(tab, (next) => {
  void router.replace({ query: next === "server" ? { tab: "server" } : {} });
  if (next === "server") void loadLogs();
  else void loadAudit();
});

onMounted(() => {
  if (tab.value === "server") void loadLogs();
  else void loadAudit();
});

const summary = (entry: LogEntry): string => {
  const fields = entry.fields;
  const parts: string[] = [];
  if (typeof fields.modelId === "string") parts.push(fields.modelId);
  if (typeof fields.inputTokens === "number" || typeof fields.outputTokens === "number") {
    parts.push(`${fields.inputTokens ?? 0} in, ${fields.outputTokens ?? 0} out`);
  }
  if (typeof fields.latencyMs === "number") parts.push(`${fields.latencyMs} ms`);
  if (typeof fields.status === "string") parts.push(fields.status);
  if (typeof fields.path === "string") parts.push(fields.path);
  if (typeof fields.job === "string") parts.push(fields.job);
  if (typeof fields.error === "string") parts.push(fields.error);
  if (typeof fields.text === "string") parts.push(fields.text);
  return parts.join(" · ");
};
</script>

<template>
  <PageHeader
    title="Logs"
    description="Changes on this site and the server's logs, newest first."
  />
  <Tabs v-model="tab" :tabs="TABS" label="Logs" id-prefix="logs" />

  <section
    v-show="tab === 'changes'"
    id="logs-changes"
    role="tabpanel"
    aria-labelledby="logs-tab-changes"
    class="mt-4"
  >
    <p v-if="status === 'ready' && entries.length === 0" class="text-toned">No changes yet</p>
    <ul
      v-if="entries.length > 0"
      class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default"
    >
      <li v-for="entry in entries" :key="entry.id" class="p-4 text-sm">
        <p class="text-default wrap-anywhere">
          <span class="font-medium text-highlighted">{{ ACTIONS[entry.action] ?? entry.action }}</span>
          {{ entry.target }}
        </p>
        <p class="text-toned">{{ entry.actor }}, {{ new Date(entry.at).toLocaleString() }}</p>
        <details class="mt-1">
          <summary :class="SUMMARY">Details</summary>
          <dl class="mt-2 grid gap-4 sm:grid-cols-2">
            <div v-for="part in (['before', 'after'] as const)" :key="part">
              <dt class="text-toned">{{ part === "before" ? "Before" : "After" }}</dt>
              <dd class="whitespace-pre-wrap text-default wrap-anywhere">{{ show(entry[part]) }}</dd>
            </div>
          </dl>
        </details>
      </li>
    </ul>
    <p v-if="status === 'loading'" role="status" class="mt-4 text-toned">Loading...</p>
    <ErrorNotice
      v-if="status === 'error'"
      :message="error"
      can-retry
      class="mt-4"
      @retry="loadAudit()"
    />
    <Button
      v-if="status === 'ready' && nextBefore !== null"
      variant="secondary"
      size="sm"
      class="mt-4"
      @click="loadAudit(nextBefore)"
    >
      Show more
    </Button>
  </section>

  <section
    v-show="tab === 'server'"
    id="logs-server"
    role="tabpanel"
    aria-labelledby="logs-tab-server"
    class="mt-4"
  >
    <form
      role="search"
      class="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      @submit.prevent="loadLogs()"
    >
      <Field label="Time range">
        <Select v-model="range" :options="RANGES" />
      </Field>
      <Field label="Level">
        <Select v-model="level" :options="LEVELS" />
      </Field>
      <Field label="Event">
        <Input v-model="event" placeholder="chat.turn.failed" />
      </Field>
      <Field label="Request ID">
        <Input v-model="request" placeholder="Request ID" />
      </Field>
      <div class="sm:col-span-2 lg:col-span-4">
        <Button type="submit" variant="secondary" size="sm">Filter</Button>
      </div>
    </form>

    <p v-if="logStatus === 'ready' && logs.length === 0" class="text-toned">
      No server logs in this time range
    </p>
    <ul
      v-if="logs.length > 0"
      class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default"
    >
      <li v-for="entry in logs" :key="entry.id" class="p-4 text-sm">
        <p class="flex flex-wrap items-center gap-x-2 gap-y-1 text-default wrap-anywhere">
          <span class="font-medium text-highlighted">{{ entry.event }}</span>
          <UBadge
            :color="LEVEL_TONES[entry.level].color"
            variant="subtle"
            :label="LEVEL_LABELS[entry.level]"
            :class="LEVEL_TONES[entry.level].class"
          />
        </p>
        <p class="text-toned wrap-anywhere">
          {{ new Date(entry.at).toLocaleString() }}
          <template v-if="entry.requestId"> · request {{ entry.requestId }}</template>
        </p>
        <p v-if="summary(entry)" class="text-toned wrap-anywhere">{{ summary(entry) }}</p>
        <details class="mt-1">
          <summary :class="SUMMARY">Details</summary>
          <dl class="mt-2 grid gap-4 sm:grid-cols-2">
            <div v-if="entry.requestId">
              <dt class="text-toned">Request ID</dt>
              <dd class="text-default wrap-anywhere">{{ entry.requestId }}</dd>
            </div>
            <div v-for="(value, key) in entry.fields" :key="key">
              <dt class="text-toned">{{ key }}</dt>
              <dd class="whitespace-pre-wrap text-default wrap-anywhere">{{ show(value) }}</dd>
            </div>
          </dl>
        </details>
      </li>
    </ul>
    <p v-if="logStatus === 'loading'" role="status" class="mt-4 text-toned">Loading...</p>
    <ErrorNotice
      v-if="logStatus === 'error'"
      :message="logError"
      can-retry
      class="mt-4"
      @retry="loadLogs()"
    />
    <Button
      v-if="logStatus === 'ready' && nextLogBefore !== null"
      variant="secondary"
      size="sm"
      class="mt-4"
      @click="loadLogs(nextLogBefore)"
    >
      Show more
    </Button>
  </section>
</template>
