<script setup lang="ts">
import {
  type AdminModel,
  type AdminSettings,
  MAX_SYSTEM_PROMPT_LENGTH,
  MIN_DAILY_TOKENS,
  type UpdateSettings,
} from "@chatbot-ai/shared/admin";
import { MAX_FILES } from "@chatbot-ai/shared/schemas";
import { Button, Field, Input, Select, Textarea } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { fetchModels, fetchSettings, messageOf, patchSettings, sendTestAlert } from "../lib/api";

const settings = ref<AdminSettings | null>(null);
const models = ref<AdminModel[]>([]);
const systemPrompt = ref("");
const error = ref<string | null>(null);
const notice = ref("");
const isSaving = ref(false);

async function load() {
  error.value = null;
  try {
    [settings.value, models.value] = await Promise.all([fetchSettings(), fetchModels()]);
    systemPrompt.value = settings.value.systemPrompt;
    readLimits();
  } catch (cause) {
    error.value = messageOf(cause);
  }
}
onMounted(load);

const titleModels = computed(() => {
  const chosen = settings.value?.titleModelId;
  return [
    { value: "", label: "Same as the default model" },
    ...models.value
      .filter(({ id, enabled }) => enabled || id === chosen)
      .map(({ id, label, enabled }) => ({
        value: id,
        label: enabled ? label : `${label} (disabled)`,
      })),
  ];
});

const sizes = [1, 2, 5, 10, 15, 20].map((mb) => ({ value: String(mb), label: `${mb} MB` }));
const counts = Array.from({ length: MAX_FILES }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1),
}));

const isPromptChanged = computed(() => systemPrompt.value.trim() !== settings.value?.systemPrompt);

const LIMITS = [
  {
    key: "userDailyMessages",
    label: "Messages for each user a day",
    hint: "0 stops all chats. Days start at midnight UTC.",
    min: 0,
    step: 1,
  },
  {
    key: "userDailyTokens",
    label: "Tokens for each user a day",
    hint: `At least ${MIN_DAILY_TOKENS.toLocaleString("en-US")}. One answer can need 40,000.`,
    min: MIN_DAILY_TOKENS,
    step: 1,
  },
  {
    key: "siteDailyCostUsd",
    label: "Cost of the whole site a day, in US dollars",
    hint: "An estimate from the prices of the models. New messages wait when it is reached.",
    min: 0,
    step: 0.01,
  },
] as const;
const limits = ref<Record<string, string>>({});

const readLimits = () => {
  for (const { key } of LIMITS) limits.value[key] = String(settings.value?.[key] ?? "");
};

const isLimitChanged = (key: (typeof LIMITS)[number]["key"]) =>
  limits.value[key] !== "" && Number(limits.value[key]) !== settings.value?.[key];

async function saveLimit(key: (typeof LIMITS)[number]["key"]) {
  await save({ [key]: Number(limits.value[key]) } as UpdateSettings);
  if (!error.value) limits.value[key] = String(settings.value?.[key] ?? "");
}

async function testAlert() {
  isSaving.value = true;
  error.value = null;
  notice.value = "";
  try {
    await sendTestAlert();
    notice.value = "Sent. Check that it arrived.";
  } catch (cause) {
    error.value = messageOf(cause);
  } finally {
    isSaving.value = false;
  }
}

async function save(change: UpdateSettings) {
  isSaving.value = true;
  error.value = null;
  notice.value = "";
  try {
    settings.value = await patchSettings(change);
    if ("systemPrompt" in change) systemPrompt.value = settings.value.systemPrompt;
    notice.value = "allowsSignUps" in change ? "Saved." : "Saved. It applies to the next message.";
  } catch (cause) {
    error.value = messageOf(cause);
  } finally {
    isSaving.value = false;
  }
}
</script>

<template>
  <h2 class="mb-4 text-lg font-semibold text-ink">Settings</h2>

  <div v-if="error" role="alert" class="mb-4 rounded-card border border-danger p-4">
    <p class="text-danger">{{ error }}</p>
    <Button v-if="!settings" variant="secondary" size="sm" class="mt-3" @click="load">
      Try again
    </Button>
  </div>
  <p v-if="!settings && !error" role="status" class="text-ink-muted">Loading...</p>

  <div v-if="settings" class="max-w-2xl space-y-6">
    <Field label="Title model" hint="Names new chats after the first answer.">
      <Select
        :key="String(settings.titleModelId)"
        :model-value="settings.titleModelId ?? ''"
        :options="titleModels"
        :disabled="isSaving"
        @update:model-value="save({ titleModelId: $event || null })"
      />
    </Field>
    <Field label="Largest file" hint="For each file that a user attaches.">
      <Select
        :model-value="String(settings.maxFileMb)"
        :options="sizes"
        :disabled="isSaving"
        @update:model-value="save({ maxFileMb: Number($event) })"
      />
    </Field>
    <Field label="Files in a message">
      <Select
        :model-value="String(settings.maxFilesPerMessage)"
        :options="counts"
        :disabled="isSaving"
        @update:model-value="save({ maxFilesPerMessage: Number($event) })"
      />
    </Field>
    <form class="space-y-3" @submit.prevent="save({ systemPrompt })">
      <Field label="System prompt" hint="Sent to the model before every conversation.">
        <Textarea
          v-model="systemPrompt"
          rows="10"
          :maxlength="MAX_SYSTEM_PROMPT_LENGTH"
          :disabled="isSaving"
        />
      </Field>
      <Button type="submit" :disabled="isSaving || !isPromptChanged">Save prompt</Button>
    </form>
    <form
      v-for="{ key, label, hint, min, step } in LIMITS"
      :key="key"
      class="flex items-start gap-3"
      @submit.prevent="saveLimit(key)"
    >
      <Field :label="label" :hint="hint" class="flex-1">
        <Input
          v-model="limits[key]"
          type="number"
          inputmode="decimal"
          required
          :min="min"
          :step="step"
          :disabled="isSaving"
        />
      </Field>
      <Button
        type="submit"
        variant="secondary"
        class="mt-6"
        :aria-label="`Save: ${label}`"
        :disabled="isSaving || !isLimitChanged(key)"
      >
        Save
      </Button>
    </form>

    <section aria-labelledby="sign-ups">
      <h3 id="sign-ups" class="text-sm font-semibold text-ink">
        New accounts: {{ settings.allowsSignUps ? "open" : "closed" }}
      </h3>
      <p class="mt-1 text-sm text-ink-muted">
        {{
          settings.allowsSignUps
            ? "Anyone with a Google or GitHub account can join."
            : "Only people who already have an account can sign in."
        }}
      </p>
      <Button
        variant="secondary"
        size="sm"
        class="mt-3"
        :disabled="isSaving"
        @click="save({ allowsSignUps: !settings.allowsSignUps })"
      >
        {{ settings.allowsSignUps ? "Close sign-ups" : "Open sign-ups" }}
      </Button>
    </section>

    <section aria-labelledby="alerts">
      <h3 id="alerts" class="text-sm font-semibold text-ink">Alerts</h3>
      <p class="mt-1 text-sm text-ink-muted">
        {{
          settings.hasAlertWebhook
            ? "Sent to your webhook when a model fails or the site reaches its cost limit."
            : "Only in the logs. Set ALERT_WEBHOOK_URL on the server to receive them."
        }}
      </p>
      <Button
        v-if="settings.hasAlertWebhook"
        variant="secondary"
        size="sm"
        class="mt-3"
        :disabled="isSaving"
        @click="testAlert"
      >
        Send a test alert
      </Button>
    </section>
    <p role="status" class="text-sm text-ink-muted">{{ notice }}</p>
  </div>
</template>
