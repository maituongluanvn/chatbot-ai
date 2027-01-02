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
import UBadge from "@nuxt/ui/components/Badge.vue";
import { computed, onMounted, ref } from "vue";
import { fetchConnection, fetchUsage } from "../lib/api";
import { number, usd } from "../lib/format";
import { useLoad } from "../lib/load";
import { isReady, testResult } from "../lib/model-text";
import { may } from "../lib/session";
import { useModels } from "../lib/use-models";

const list = useModels();
const { models, error: modelError, busy } = list;
const connection = ref<AdminConnection | null>(null);
const usage = ref<UsageReport | null>(null);
const chosenId = ref("");

const current = computed(() => models.value.find(({ isDefault }) => isDefault));

const { status, error, load } = useLoad(async () => {
  [connection.value, usage.value] = await Promise.all([
    may("connection.manage") ? fetchConnection() : null,
    fetchUsage(7),
    list.load(),
  ]);
  if (modelError.value) throw new Error(modelError.value);
  chosenId.value = current.value?.id ?? "";
});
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

const LINK =
  "text-primary-700 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400";
</script>

<template>
  <PageHeader title="Overview" />
  <LoadState :status="status" :error="error" @retry="load">
    <div class="space-y-4">
      <Card v-if="steps.length > 0">
        <h2 class="font-semibold text-highlighted">Finish the setup</h2>
        <ol class="mt-3 space-y-2 text-sm">
          <li v-for="{ isDone, to, label } in steps" :key="label" class="flex items-start gap-3">
            <UBadge
              :color="isDone ? 'success' : 'neutral'"
              variant="subtle"
              :label="isDone ? 'Done' : 'To do'"
              :class="[
                'w-14 shrink-0 justify-center',
                isDone && 'text-success-700 dark:text-success-400',
              ]"
            />
            <span v-if="isDone" class="pt-0.5 text-toned">{{ label }}</span>
            <RouterLink v-else :to="to" :class="['pt-0.5', LINK]">
              {{ label }}
            </RouterLink>
          </li>
        </ol>
      </Card>

      <Card>
        <h2 class="font-semibold text-highlighted">Default model</h2>
        <p class="mt-1 text-sm text-toned">
          Answers every chat that has no model of its own, from the next message on.
        </p>
        <form
          v-if="may('models.edit')"
          class="mt-3 flex flex-wrap items-end gap-3"
          @submit.prevent="switchDefault"
        >
          <Field label="Model" class="min-w-0 flex-1 basis-56">
            <Select v-model="chosenId" :options="options" :disabled="busy !== null" />
          </Field>
          <Button type="submit" :disabled="busy !== null || !chosen || chosen.isDefault">
            {{ busy ? "Working..." : "Set as default" }}
          </Button>
        </form>
        <p v-if="current" class="mt-2 text-sm text-toned wrap-anywhere">
          {{ current.label }}: {{ testResult(current) }}
        </p>
        <ErrorNotice v-if="modelError" :message="modelError" class="mt-3" />
      </Card>

      <div class="grid gap-4 sm:grid-cols-2">
        <Card v-if="connection">
          <h2 class="font-semibold text-highlighted">Connection</h2>
          <p
            class="mt-2 text-sm wrap-anywhere"
            :class="connection.problem ? 'text-error-700 dark:text-error-400' : 'text-default'"
          >
            {{ connection.problem ?? SOURCES[connection.source] }}
          </p>
          <p v-if="connection.gatewayId" class="text-sm text-toned wrap-anywhere">
            Gateway {{ connection.gatewayId }}
          </p>
          <RouterLink to="/connection" :class="['mt-3 inline-block text-sm', LINK]">
            Open Connection
          </RouterLink>
        </Card>

        <Card v-if="usage">
          <h2 class="font-semibold text-highlighted">Today</h2>
          <p class="mt-2 text-sm text-default">{{ number(today?.messages ?? 0) }} messages</p>
          <p class="text-sm text-default">
            {{ usd(usage.today.costUsd) }} of {{ usd(usage.today.limitUsd) }} allowed
          </p>
          <RouterLink to="/usage" :class="['mt-3 inline-block text-sm', LINK]">
            Open Usage
          </RouterLink>
        </Card>
      </div>

      <Card>
        <h2 class="font-semibold text-highlighted">Models that failed</h2>
        <p v-if="failed.length === 0" class="mt-2 text-sm text-toned">None</p>
        <ul v-else class="mt-2 divide-y divide-default text-sm">
          <li v-for="model in failed" :key="model.id" class="py-2 wrap-anywhere">
            <span class="text-default">{{ model.label }}</span>
            <span class="block text-error-700 dark:text-error-400">{{ testResult(model) }}</span>
          </li>
        </ul>
      </Card>
    </div>
  </LoadState>
</template>
