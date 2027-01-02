<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import {
  type Agent,
  type CreateAgent,
  MAX_AGENT_DESCRIPTION_LENGTH,
  MAX_AGENT_INSTRUCTIONS_LENGTH,
  MAX_AGENT_NAME_LENGTH,
  MAX_STARTER_LENGTH,
  MAX_STARTERS,
  TOPICS,
  type Topic,
} from "@chatbot-ai/shared";
import { Button, Dialog, Field, Input, Select, Textarea } from "@chatbot-ai/ui/components";
import { computed, ref, watch } from "vue";
import { useModels } from "../lib/use-models";

const { t } = useI18n();
const say = useText();

/** Null makes a new agent, filled in from `initial` when there is one, such as a template. */
const props = defineProps<{
  open: boolean;
  agent: Agent | null;
  initial?: CreateAgent | null;
  save: (agent: CreateAgent) => Promise<unknown>;
}>();
const emit = defineEmits<{ close: [] }>();

const { models, load } = useModels();

const name = ref("");
const icon = ref("");
const description = ref("");
const instructions = ref("");
const starters = ref<string[]>([]);
const modelId = ref("");
const isSaving = ref(false);
const failure = ref<Text | null>(null);

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return;
    void load();
    const agent = props.agent ?? props.initial;
    name.value = agent?.name ?? "";
    icon.value = agent?.icon ?? "";
    description.value = agent?.description ?? "";
    instructions.value = agent?.instructions ?? "";
    starters.value = Array.from(
      { length: MAX_STARTERS },
      (_, index) => agent?.starters[index] ?? "",
    );
    modelId.value = agent?.modelId ?? "";
    failure.value = null;
  },
  { immediate: true },
);

const iconOptions = computed(() => [
  { value: "", label: t("agents.noIcon") },
  ...TOPICS.map((topic) => ({ value: topic, label: t(`topics.${topic}`) })),
]);

const modelOptions = computed(() => {
  const standard = models.value.find(({ isDefault }) => isDefault);
  const current = props.agent?.modelId;
  const isGone = current && !models.value.some(({ id }) => id === current);
  return [
    {
      value: "",
      label: standard ? t("models.defaultNamed", { model: standard.label }) : t("models.default"),
    },
    ...models.value.map(({ id, label }) => ({ value: id, label })),
    ...(isGone ? [{ value: current, label: t("models.gone"), disabled: true }] : []),
  ];
});

const canSave = computed(() => name.value.trim().length > 0 && !isSaving.value);

const submit = async () => {
  if (!canSave.value) return;
  isSaving.value = true;
  failure.value = null;
  try {
    await props.save({
      name: name.value.trim(),
      icon: (icon.value || null) as Topic | null,
      description: description.value.trim(),
      instructions: instructions.value.trim(),
      starters: starters.value.map((text) => text.trim()).filter(Boolean),
      modelId: modelId.value || null,
    });
    emit("close");
  } catch (error) {
    failure.value = error instanceof LocalError ? error.text : { key: "agents.saveFailed" };
  } finally {
    isSaving.value = false;
  }
};
</script>

<template>
  <Dialog :open="open" :title="agent ? t('agents.editTitle') : t('agents.newTitle')" wide @close="emit('close')">
    <form class="space-y-4" @submit.prevent="submit">
      <Field :label="t('agents.name')">
        <Input v-model="name" :maxlength="MAX_AGENT_NAME_LENGTH" required autofocus />
      </Field>
      <div class="grid gap-4 sm:grid-cols-2">
        <Field :label="t('agents.icon')">
          <Select v-model="icon" :options="iconOptions" />
        </Field>
        <Field :label="t('models.label')" :hint="t('agents.modelHint')">
          <Select v-model="modelId" :options="modelOptions" />
        </Field>
      </div>
      <Field :label="t('agents.description')">
        <Input v-model="description" :maxlength="MAX_AGENT_DESCRIPTION_LENGTH" />
      </Field>
      <Field
        :label="t('agents.instructions')"
        :hint="t('agents.instructionsHint', { count: instructions.length, max: MAX_AGENT_INSTRUCTIONS_LENGTH })"
      >
        <Textarea v-model="instructions" rows="8" :maxlength="MAX_AGENT_INSTRUCTIONS_LENGTH" class="resize-y" />
      </Field>
      <fieldset>
        <legend class="mb-1 text-sm font-medium text-highlighted">{{ t("agents.starters") }}</legend>
        <p class="mb-2 text-sm text-toned">{{ t("agents.startersHint") }}</p>
        <div class="space-y-2">
          <Input
            v-for="(_, index) in starters"
            :key="index"
            v-model="starters[index]"
            :aria-label="t('agents.starterNumber', { number: index + 1 })"
            :maxlength="MAX_STARTER_LENGTH"
          />
        </div>
      </fieldset>
      <p v-if="failure" role="alert" class="text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ say(failure) }}</p>
      <div class="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="emit('close')">{{ t("ui.cancel") }}</Button>
        <Button type="submit" size="sm" :disabled="!canSave">{{ t("agents.save") }}</Button>
      </div>
    </form>
  </Dialog>
</template>
