<script setup lang="ts">
import type { AdminConnection, AdminModel, UsageReport } from "@chatbot-ai/shared/admin";
import {
  Button,
  Card,
  ErrorNotice,
  Field,
  LoadState,
  PageHeader,
  Select,
} from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { fetchConnection, fetchUsage, messageOf } from "../lib/api";
import { number, usd } from "../lib/format";
import { isReady, testResult } from "../lib/model-text";
import { may } from "../lib/session";
import { useModels } from "../lib/use-models";

const list = useModels();
const { models, error: modelError, busy } = list;
const connection = ref<AdminConnection | null>(null);
const usage = ref<UsageReport | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
const error = ref<string | null>(null);
const chosenId = ref("");

const current = computed(() => models.value.find(({ isDefault }) => isDefault));

async function load() {
  status.value = "loading";
  try {
    [connection.value, usage.value] = await Promise.all([
      may("connection.manage") ? fetchConnection() : null,
      fetchUsage(7),
      list.load(),
    ]);
    if (modelError.value) throw new Error(modelError.value);
    chosenId.value = current.value?.id ?? "";
    status.value = "ready";
  } catch (cause) {
    error.value = messageOf(cause);
    status.value = "error";
  }
}
onMounted(load);

const options = computed(() =>
  models.value.map((model) => ({
    value: model.id,
    label: model.isDefault || isReady(model) ? model.label : `${model.label} (tested first)`,
  })),
);
const chosen = computed(() => models.value.find(({ id }) => id === chosenId.value));
const switchDefault = async () => {
  if (chosen.value) await list.setDefault(chosen.value);
};

const failed = computed(() => models.value.filter(({ health }) => health === "failed"));

const SOURCES = {
  saved: "Saved on this site",
  environment: "From the deployment",
  mock: "Not connected. A mock model answers on this computer.",
};
const today = computed(() => usage.value?.days.at(-1));

const steps = computed(() => {
  if (!may("models.edit")) return [];
  const all = [
    {
      isDone: connection.value?.source !== "mock" && !connection.value?.problem,
      to: "/connection",
      label: "Connect an AI Gateway",
      isHidden: !may("connection.manage"),
    },
    {
      isDone: models.value.some(({ health }: AdminModel) => health === "ok"),
      to: "/models",
      label: "Test a model",
    },
    {
      isDone: current.value?.health === "ok",
      to: "/models",
      label: "Set a model that passed as the default",
    },
  ].filter(({ isHidden }) => !isHidden);
  return all.every(({ isDone }) => isDone) ? [] : all;
});
</script>

<template>
  <PageHeader title="Overview" />
  <LoadState :status="status" :error="error" @retry="load">
    <div class="space-y-4">
      <Card v-if="steps.length > 0" class="p-5">
        <h2 class="font-medium text-ink">Finish the setup</h2>
        <ol class="mt-3 space-y-2 text-sm">
          <li v-for="{ isDone, to, label } in steps" :key="label" class="flex gap-3">
            <span class="w-12 shrink-0 text-ink-muted">{{ isDone ? "Done" : "To do" }}</span>
            <span v-if="isDone" class="text-ink-muted">{{ label }}</span>
            <RouterLink
              v-else
              :to="to"
              class="text-link underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              {{ label }}
            </RouterLink>
          </li>
        </ol>
      </Card>

      <Card class="p-5">
        <h2 class="font-medium text-ink">Default model</h2>
        <p class="mt-1 text-sm text-ink-muted">
          Answers every chat that has no model of its own, from the next message on.
        </p>
        <form v-if="may('models.edit')" class="mt-3 flex flex-wrap items-end gap-3" @submit.prevent="switchDefault">
          <Field label="Model" class="min-w-0 flex-1 basis-56">
            <Select v-model="chosenId" :options="options" :disabled="busy !== null" />
          </Field>
          <Button type="submit" :disabled="busy !== null || !chosen || chosen.isDefault">
            {{ busy ? "Working..." : "Set as default" }}
          </Button>
        </form>
        <p v-if="current" class="mt-2 text-sm text-ink-muted wrap-anywhere">
          {{ current.label }}: {{ testResult(current) }}
        </p>
        <ErrorNotice v-if="modelError" :message="modelError" class="mt-3" />
      </Card>

      <div class="grid gap-4 sm:grid-cols-2">
        <Card v-if="connection" class="p-5">
          <h2 class="font-medium text-ink">Connection</h2>
          <p class="mt-2 text-sm" :class="connection.problem ? 'text-danger' : 'text-ink'">
            {{ connection.problem ?? SOURCES[connection.source] }}
          </p>
          <p v-if="connection.gatewayId" class="text-sm text-ink-muted wrap-anywhere">
            Gateway {{ connection.gatewayId }}
          </p>
          <RouterLink
            to="/connection"
            class="mt-3 inline-block text-sm text-link underline focus-visible:outline-2 focus-visible:outline-focus"
          >
            Open Connection
          </RouterLink>
        </Card>

        <Card v-if="usage" class="p-5">
          <h2 class="font-medium text-ink">Today</h2>
          <p class="mt-2 text-sm text-ink">{{ number(today?.messages ?? 0) }} messages</p>
          <p class="text-sm text-ink">
            {{ usd(usage.today.costUsd) }} of {{ usd(usage.today.limitUsd) }} allowed
          </p>
          <RouterLink
            to="/usage"
            class="mt-3 inline-block text-sm text-link underline focus-visible:outline-2 focus-visible:outline-focus"
          >
            Open Usage
          </RouterLink>
        </Card>
      </div>

      <Card class="p-5">
        <h2 class="font-medium text-ink">Models that failed</h2>
        <p v-if="failed.length === 0" class="mt-2 text-sm text-ink-muted">None</p>
        <ul v-else class="mt-2 divide-y divide-hairline text-sm">
          <li v-for="model in failed" :key="model.id" class="py-2 wrap-anywhere">
            <span class="text-ink">{{ model.label }}</span>
            <span class="block text-danger">{{ testResult(model) }}</span>
          </li>
        </ul>
      </Card>
    </div>
  </LoadState>
</template>
