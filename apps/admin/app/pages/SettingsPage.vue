<script setup lang="ts">
import {
  type AdminModel,
  type AdminSettings,
  MAX_SYSTEM_PROMPT_LENGTH,
  MIN_DAILY_TOKENS,
  type UpdateSettings,
} from "@chatbot-ai/shared/admin";
import { MAX_FILES } from "@chatbot-ai/shared/schemas";
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  LoadState,
  PageHeader,
  Select,
  Textarea,
} from "@chatbot-ai/ui/components";
import { computed, onBeforeUnmount, onMounted, reactive, ref } from "vue";
import { onBeforeRouteLeave } from "vue-router";
import SettingsGroup from "../components/SettingsGroup.vue";
import { fetchModels, fetchSettings, messageOf, patchSettings, sendTestAlert } from "../lib/api";
import { may } from "../lib/session";
import { say } from "../lib/toast";

const GROUPS = {
  chat: ["titleModelId", "systemPrompt"],
  files: ["maxFileMb", "maxFilesPerMessage"],
  knowledge: ["knowledgeBases", "documentsPerBase", "maxDocumentMb"],
  limits: ["userDailyMessages", "userDailyTokens", "siteDailyCostUsd", "guestMessages"],
  accounts: ["allowsSignUps"],
} as const;
type Group = keyof typeof GROUPS;
type Key = (typeof GROUPS)[Group][number];

const isReadonly = computed(() => !may("settings.edit"));
const settings = ref<AdminSettings | null>(null);
const models = ref<AdminModel[]>([]);
const status = ref<"loading" | "ready" | "error">("loading");
const loadError = ref<string | null>(null);
const saving = ref<Group | "alerts" | null>(null);
const errors = reactive<Partial<Record<Group | "alerts", string>>>({});

/** What the fields hold. Every value is text, except for the switch. */
const form = reactive<Record<Exclude<Key, "allowsSignUps">, string> & { allowsSignUps: boolean }>({
  titleModelId: "",
  systemPrompt: "",
  maxFileMb: "",
  maxFilesPerMessage: "",
  knowledgeBases: "",
  documentsPerBase: "",
  maxDocumentMb: "",
  userDailyMessages: "",
  userDailyTokens: "",
  siteDailyCostUsd: "",
  guestMessages: "",
  allowsSignUps: false,
});

const fill = (key: Key) => {
  if (!settings.value) return;
  if (key === "allowsSignUps") form.allowsSignUps = settings.value.allowsSignUps;
  else form[key] = String(settings.value[key] ?? "");
};

/** The value of a field as the server expects it. */
const valueOfField = (key: Key): string | number | boolean | null => {
  if (key === "allowsSignUps") return form.allowsSignUps;
  if (key === "titleModelId") return form.titleModelId || null;
  if (key === "systemPrompt") return form.systemPrompt.trim();
  return form[key] === "" ? null : Number(form[key]);
};
const isChanged = (key: Key) =>
  settings.value !== null && valueOfField(key) !== settings.value[key];
const hasChanges = (group: Group) => GROUPS[group].some(isChanged);
const isDirty = computed(() => (Object.keys(GROUPS) as Group[]).some(hasChanges));

async function load() {
  status.value = "loading";
  try {
    [settings.value, models.value] = await Promise.all([fetchSettings(), fetchModels()]);
    for (const key of Object.values(GROUPS).flat()) fill(key);
    status.value = "ready";
  } catch (cause) {
    loadError.value = messageOf(cause);
    status.value = "error";
  }
}
onMounted(load);

/** One setting after the other. After a failure, the rest stays in the fields. */
async function save(group: Group) {
  saving.value = group;
  delete errors[group];
  try {
    for (const key of GROUPS[group].filter(isChanged)) {
      settings.value = await patchSettings({ [key]: valueOfField(key) } as UpdateSettings);
      fill(key);
    }
    say("Saved.");
  } catch (cause) {
    errors[group] = messageOf(cause);
  } finally {
    saving.value = null;
  }
}

async function testAlert() {
  saving.value = "alerts";
  delete errors.alerts;
  try {
    await sendTestAlert();
    say("Sent. Check that it arrived.");
  } catch (cause) {
    errors.alerts = messageOf(cause);
  } finally {
    saving.value = null;
  }
}

// Asks before unsaved changes are lost: within the site, and when the tab closes.
const answer = ref<((leaves: boolean) => void) | null>(null);
const reply = (leaves: boolean) => {
  answer.value?.(leaves);
  answer.value = null;
};
onBeforeRouteLeave(() => {
  if (!isDirty.value) return true;
  return new Promise<boolean>((resolve) => {
    answer.value = resolve;
  });
});
const warn = (event: BeforeUnloadEvent) => {
  if (isDirty.value) event.preventDefault();
};
window.addEventListener("beforeunload", warn);
onBeforeUnmount(() => window.removeEventListener("beforeunload", warn));

const titleModels = computed(() => [
  { value: "", label: "Same as the default model" },
  ...models.value
    .filter(({ id, enabled }) => enabled || id === settings.value?.titleModelId)
    .map(({ id, label, enabled }) => ({
      value: id,
      label: enabled ? label : `${label} (disabled)`,
    })),
]);
const sizes = [1, 2, 5, 10, 15, 20].map((mb) => ({ value: String(mb), label: `${mb} MB` }));
const counts = Array.from({ length: MAX_FILES }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1),
}));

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
  {
    key: "guestMessages",
    label: "Messages for each guest, in total",
    hint: "People can chat this much without signing in. 0 lets no new guest start.",
    min: 0,
    step: 1,
  },
] as const;
</script>

<template>
  <PageHeader
    title="Settings"
    :description="isReadonly ? 'Your role can see these but not change them.' : 'Changes apply to the next message.'"
  />
  <LoadState :status="status" :error="loadError" @retry="load">
    <div v-if="settings" class="max-w-2xl space-y-4">
      <SettingsGroup
        title="Chat"
        :changed="hasChanges('chat')"
        :saving="saving !== null"
        :readonly="isReadonly"
        :error="errors.chat"
        @save="save('chat')"
      >
        <Field label="Title model" hint="Names new chats after the first answer.">
          <Select v-model="form.titleModelId" :options="titleModels" />
        </Field>
        <Field label="System prompt" hint="Sent to the model before every conversation.">
          <Textarea v-model="form.systemPrompt" rows="8" :maxlength="MAX_SYSTEM_PROMPT_LENGTH" />
        </Field>
      </SettingsGroup>

      <SettingsGroup
        title="Files"
        :changed="hasChanges('files')"
        :saving="saving !== null"
        :readonly="isReadonly"
        :error="errors.files"
        @save="save('files')"
      >
        <Field label="Largest file" hint="For each file that a user attaches.">
          <Select v-model="form.maxFileMb" :options="sizes" />
        </Field>
        <Field label="Files in a message">
          <Select v-model="form.maxFilesPerMessage" :options="counts" />
        </Field>
      </SettingsGroup>

      <SettingsGroup
        title="Knowledge"
        :changed="hasChanges('knowledge')"
        :saving="saving !== null"
        :readonly="isReadonly"
        :error="errors.knowledge"
        @save="save('knowledge')"
      >
        <Field label="Knowledge bases for each user">
          <Input v-model="form.knowledgeBases" type="number" inputmode="numeric" required min="0" step="1" />
        </Field>
        <Field label="Documents in a knowledge base">
          <Input v-model="form.documentsPerBase" type="number" inputmode="numeric" required min="0" step="1" />
        </Field>
        <Field label="Largest document" hint="For each file uploaded to a knowledge base.">
          <Input v-model="form.maxDocumentMb" type="number" inputmode="numeric" required min="1" max="20" step="1" />
        </Field>
      </SettingsGroup>

      <SettingsGroup
        title="Limits"
        :changed="hasChanges('limits')"
        :saving="saving !== null"
        :readonly="isReadonly"
        :error="errors.limits"
        @save="save('limits')"
      >
        <Field v-for="{ key, label, hint, min, step } in LIMITS" :key="key" :label="label" :hint="hint">
          <Input
            v-model="form[key]"
            type="number"
            inputmode="decimal"
            required
            :min="min"
            :step="step"
          />
        </Field>
      </SettingsGroup>

      <SettingsGroup
        title="Accounts"
        :changed="hasChanges('accounts')"
        :saving="saving !== null"
        :readonly="isReadonly"
        :error="errors.accounts"
        @save="save('accounts')"
      >
        <label class="flex items-start gap-3 text-ink">
          <input v-model="form.allowsSignUps" type="checkbox" class="mt-1 size-4" />
          <span>
            New people can join
            <span class="block text-sm text-ink-muted">
              With a Google or GitHub account. People who already have an account can always sign in.
            </span>
          </span>
        </label>
      </SettingsGroup>

      <Card class="p-5">
        <h2 class="font-medium text-ink">Alerts</h2>
        <p class="mt-1 text-sm text-ink-muted">
          {{
            settings.hasAlertWebhook
              ? "Sent to your webhook when a model fails, the connection changes or the site reaches its cost limit."
              : "Only in the logs. Set ALERT_WEBHOOK_URL on the server to receive them."
          }}
        </p>
        <p v-if="errors.alerts" role="alert" class="mt-3 text-sm text-danger">{{ errors.alerts }}</p>
        <Button
          v-if="settings.hasAlertWebhook && !isReadonly"
          variant="secondary"
          size="sm"
          class="mt-3"
          :disabled="saving !== null"
          @click="testAlert"
        >
          Send a test alert
        </Button>
      </Card>
    </div>
  </LoadState>

  <ConfirmDialog
    title="Leave without saving?"
    :open="answer !== null"
    confirm-label="Leave"
    @close="reply(false)"
    @confirm="reply(true)"
  >
    <p>Your changes to the settings are lost.</p>
  </ConfirmDialog>
</template>
