<script setup lang="ts">
import {
  type AdminModel,
  type CatalogModel,
  type CreateModel,
  CreateModelSchema,
  REASONING_EFFORTS,
  suggestOutputLimit,
} from "@chatbot-ai/shared/admin";
import { Button, ErrorNotice, Field, Input, Select } from "@chatbot-ai/ui/components";
import { computed, onMounted, reactive, ref } from "vue";
import { fetchCatalog, messageOf } from "../lib/api";

const props = defineProps<{
  /** Missing for a new model. */
  model?: AdminModel;
  models: AdminModel[];
  save: (values: CreateModel, fallbackModelId: string | null) => Promise<void>;
}>();
const emit = defineEmits<{ close: [] }>();

const { model } = props;
const form = reactive({
  providerModelId: model?.providerModelId ?? "",
  label: model?.label ?? "",
  description: model?.description ?? "",
  contextTokens: String(model?.contextTokens ?? 128000),
  maxOutputTokens: String(model?.maxOutputTokens ?? 8192),
  reasoningEffort: model?.reasoningEffort ?? "",
  inputPrice: String(model?.inputPrice ?? ""),
  outputPrice: String(model?.outputPrice ?? ""),
  dailyMessages: model?.dailyMessages == null ? "" : String(model.dailyMessages),
  supportsTools: model?.supportsTools ?? false,
  supportsImages: model?.supportsImages ?? false,
  fallbackModelId: model?.fallbackModelId ?? "",
});

/** Cloudflare's own list. Without it, the form still works by hand. */
const catalog = ref<CatalogModel[]>([]);
const catalogHint = ref("Loading the list...");
const chosen = ref("");
const choices = computed(() => [
  { value: "", label: "Fill in by hand" },
  ...catalog.value.map(({ providerModelId }) => ({
    value: providerModelId,
    label: providerModelId.replace("@cf/", ""),
  })),
]);
onMounted(async () => {
  if (model) return;
  try {
    catalog.value = await fetchCatalog();
    catalogHint.value = "Fills in what Cloudflare says. Check the values before you save.";
  } catch (cause) {
    catalogHint.value = messageOf(cause);
  }
});
const choose = (id: string) => {
  chosen.value = id;
  const found = catalog.value.find(({ providerModelId }) => providerModelId === id);
  if (!found) return;
  const context = found.contextTokens;
  Object.assign(form, {
    providerModelId: id,
    label: found.label,
    description: found.description,
    contextTokens: String(context ?? ""),
    maxOutputTokens: String(suggestOutputLimit(context)),
    inputPrice: String(found.inputPrice ?? ""),
    outputPrice: String(found.outputPrice ?? ""),
    supportsTools: found.supportsTools,
    supportsImages: found.supportsImages,
  });
};

const error = ref<string | null>(null);
const isSaving = ref(false);

const EFFORT_LABELS = { none: "Off", low: "Low", medium: "Medium", high: "High" };
const efforts = [
  { value: "", label: "Model's own default" },
  ...REASONING_EFFORTS.map((value) => ({ value, label: EFFORT_LABELS[value] })),
];
const fallbacks = computed(() => [
  { value: "", label: "None" },
  ...props.models
    .filter(({ id }) => id !== model?.id)
    .map(({ id, label, enabled }) => ({
      value: id,
      label: enabled ? label : `${label} (disabled)`,
    })),
]);

const FIELD_NAMES: Record<string, string> = {
  providerModelId: "Model ID (it must look like @cf/author/name or author/name)",
  label: "Name",
  description: "Description",
  contextTokens: "Context size",
  maxOutputTokens: "Output limit",
  inputPrice: "Input price",
  outputPrice: "Output price",
  dailyMessages: "Messages a day per user",
};

const toNumber = (value: string) => (value.trim() ? Number(value) : Number.NaN);

const submit = async () => {
  const { fallbackModelId, ...fields } = form;
  const parsed = CreateModelSchema.safeParse({
    ...fields,
    contextTokens: toNumber(form.contextTokens),
    maxOutputTokens: toNumber(form.maxOutputTokens),
    inputPrice: toNumber(form.inputPrice),
    outputPrice: toNumber(form.outputPrice),
    reasoningEffort: form.reasoningEffort || null,
    dailyMessages: form.dailyMessages.trim() ? Number(form.dailyMessages) : null,
  });
  if (!parsed.success) {
    const field = String(parsed.error.issues[0]?.path[0]);
    error.value = `Check this field: ${FIELD_NAMES[field] ?? field}.`;
    return;
  }
  isSaving.value = true;
  error.value = null;
  try {
    await props.save(parsed.data, fallbackModelId || null);
    emit("close");
  } catch (cause) {
    error.value = messageOf(cause);
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <form class="space-y-4" novalidate @submit.prevent="submit">
    <Field v-if="!model" label="Model from Cloudflare" :hint="catalogHint">
      <Select
        :model-value="chosen"
        :options="choices"
        :disabled="catalog.length === 0"
        @update:model-value="choose"
      />
    </Field>
    <Field v-if="!model" label="Model ID" hint="From the model's page in the Cloudflare docs, such as openai/gpt-6.2-sol">
      <Input v-model="form.providerModelId" placeholder="@cf/author/name" />
    </Field>
    <Field label="Name"><Input v-model="form.label" /></Field>
    <Field label="Description"><Input v-model="form.description" /></Field>
    <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <Field label="Context size"><Input v-model="form.contextTokens" inputmode="numeric" /></Field>
      <Field label="Output limit">
        <Input v-model="form.maxOutputTokens" inputmode="numeric" />
      </Field>
      <Field label="Input price" hint="USD per 1M tokens">
        <Input v-model="form.inputPrice" inputmode="decimal" />
      </Field>
      <Field label="Output price" hint="USD per 1M tokens">
        <Input v-model="form.outputPrice" inputmode="decimal" />
      </Field>
    </div>
    <Field label="Reasoning effort" :hint="model ? 'After a change, test the model again.' : undefined">
      <Select v-model="form.reasoningEffort" :options="efforts" />
    </Field>
    <Field label="Messages a day per user" hint="Leave empty for no limit of its own.">
      <Input v-model="form.dailyMessages" inputmode="numeric" />
    </Field>
    <Field v-if="model" label="Fallback" hint="Answers when this model fails to start.">
      <Select v-model="form.fallbackModelId" :options="fallbacks" />
    </Field>
    <div class="flex flex-wrap gap-x-6 gap-y-2 text-default">
      <label class="flex items-center gap-2">
        <input
          v-model="form.supportsTools"
          type="checkbox"
          class="size-4 accent-primary-600 dark:accent-primary-400"
        />
        Uses tools, such as web search
      </label>
      <label class="flex items-center gap-2">
        <input
          v-model="form.supportsImages"
          type="checkbox"
          class="size-4 accent-primary-600 dark:accent-primary-400"
        />
        Reads images
      </label>
    </div>
    <ErrorNotice v-if="error" :message="error" />
    <div class="flex flex-wrap justify-end gap-2">
      <Button type="button" variant="ghost" @click="emit('close')">Cancel</Button>
      <Button type="submit" :disabled="isSaving">{{ isSaving ? "Saving..." : "Save" }}</Button>
    </div>
  </form>
</template>
