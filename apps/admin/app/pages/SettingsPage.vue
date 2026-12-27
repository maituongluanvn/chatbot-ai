<script setup lang="ts">
import {
  type AdminModel,
  type AdminSettings,
  MAX_SYSTEM_PROMPT_LENGTH,
  type UpdateSettings,
} from "@chatbot-ai/shared/admin";
import { MAX_FILES } from "@chatbot-ai/shared/schemas";
import { Button, Field, Select, Textarea } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { fetchModels, fetchSettings, messageOf, patchSettings } from "../lib/api";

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

async function save(change: UpdateSettings) {
  isSaving.value = true;
  error.value = null;
  notice.value = "";
  try {
    settings.value = await patchSettings(change);
    if ("systemPrompt" in change) systemPrompt.value = settings.value.systemPrompt;
    notice.value = "Saved. It applies to the next message.";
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
    <p role="status" class="text-sm text-ink-muted">{{ notice }}</p>
  </div>
</template>
