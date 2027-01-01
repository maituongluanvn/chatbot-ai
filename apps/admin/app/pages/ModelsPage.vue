<script setup lang="ts">
import type { AdminModel, CreateModel } from "@chatbot-ai/shared/admin";
import {
  Button,
  ConfirmDialog,
  Dialog,
  ErrorNotice,
  Input,
  LoadState,
  PageHeader,
  Select,
} from "@chatbot-ai/ui/components";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import ModelForm from "../components/ModelForm.vue";
import ModelRow from "../components/ModelRow.vue";
import { messageOf } from "../lib/api";
import { may } from "../lib/session";
import { useModels } from "../lib/use-models";

const list = useModels();
const { models, status, error, busy, progress } = list;
onMounted(list.load);
onBeforeUnmount(list.stopTests);

const search = ref("");
const state = ref("all");
const STATES: Record<string, { label: string; matches: (model: AdminModel) => boolean }> = {
  all: { label: "All states", matches: () => true },
  enabled: { label: "Enabled", matches: ({ enabled }) => enabled },
  disabled: { label: "Disabled", matches: ({ enabled }) => !enabled },
  failed: { label: "Failed", matches: ({ health }) => health === "failed" },
  untested: { label: "Not tested", matches: ({ health }) => health === "untested" },
};
const states = Object.entries(STATES).map(([value, { label }]) => ({ value, label }));

const shown = computed(() => {
  const text = search.value.trim().toLowerCase();
  return models.value
    .filter(
      (model) =>
        STATES[state.value]?.matches(model) &&
        `${model.label} ${model.providerModelId}`.toLowerCase().includes(text),
    )
    .toSorted((a, b) => Number(b.isDefault) - Number(a.isDefault));
});
const groups = computed(() =>
  [
    { id: "in-use", title: "In use", models: shown.value.filter(({ enabled }) => enabled) },
    { id: "off", title: "Off", models: shown.value.filter(({ enabled }) => !enabled) },
  ].filter(({ models }) => models.length > 0),
);
const empty = computed(() => {
  if (models.value.length === 0) return "No models yet";
  return shown.value.length === 0 ? "No model matches" : undefined;
});

const fallbackOf = ({ fallbackModelId }: AdminModel) => {
  const fallback = models.value.find(({ id }) => id === fallbackModelId);
  if (!fallback) return "None";
  return fallback.enabled ? fallback.label : `${fallback.label} (disabled, not used)`;
};

const isAdding = ref(false);
const editing = ref<AdminModel | null>(null);
const saveEdit = async (values: CreateModel, fallbackModelId: string | null) => {
  if (!editing.value) return;
  const { providerModelId: _, ...change } = values;
  await list.edit(editing.value.id, { ...change, fallbackModelId });
};

const deleting = ref<AdminModel | null>(null);
const deleteError = ref<string | null>(null);
const isDeleting = ref(false);
const askDelete = (model: AdminModel) => {
  deleting.value = model;
  deleteError.value = null;
};
async function confirmDelete() {
  if (!deleting.value) return;
  isDeleting.value = true;
  try {
    await list.remove(deleting.value.id);
    deleting.value = null;
  } catch (cause) {
    deleteError.value = messageOf(cause);
  } finally {
    isDeleting.value = false;
  }
}
async function disableInstead() {
  const model = deleting.value;
  deleting.value = null;
  if (model) await list.setEnabled(model.id, false);
}
</script>

<template>
  <PageHeader title="Models" description="A model must pass a test before chats can use it.">
    <template v-if="may('models.edit')">
      <Button
        v-if="progress"
        variant="secondary"
        size="sm"
        @click="list.stopTests"
      >
        Stop after this test
      </Button>
      <Button
        v-else
        variant="secondary"
        size="sm"
        :disabled="busy !== null || models.length === 0"
        @click="list.testAll"
      >
        Test all
      </Button>
      <Button size="sm" :disabled="status !== 'ready'" @click="isAdding = true">Add model</Button>
    </template>
  </PageHeader>

  <div class="mb-4 flex flex-wrap gap-3">
    <div class="min-w-48 flex-1">
      <Input v-model="search" type="search" placeholder="Name or ID" aria-label="Search models" />
    </div>
    <div class="w-40"><Select v-model="state" :options="states" aria-label="State" /></div>
  </div>


  <ErrorNotice v-if="status === 'ready' && error" :message="error" class="mb-4" />
  <p v-if="progress" role="status" class="mb-4 text-sm text-toned">
    Tested {{ progress.done }} of {{ progress.total }}
  </p>

  <LoadState :status="status" :error="error" :empty="empty" @retry="list.load">
    <div class="space-y-8">
      <section
        v-for="group in groups"
        :key="group.id"
        :aria-labelledby="`models-${group.id}`"
      >
        <h2 :id="`models-${group.id}`" class="mb-2 text-base font-semibold text-highlighted">
          {{ group.title }}
        </h2>
        <ul class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default">
          <ModelRow
            v-for="model in group.models"
            :key="model.id"
            :model="model"
            :editable="may('models.edit')"
            :fallback="fallbackOf(model)"
            :testing="busy?.id === model.id && busy.action === 'test'"
            :busy="busy !== null || progress !== null"
            @test="list.test(model.id)"
            @enable="list.setEnabled(model.id, $event)"
            @default="list.setDefault(model)"
            @edit="editing = model"
            @delete="askDelete(model)"
          />
        </ul>
      </section>
    </div>
  </LoadState>

  <Dialog title="Add model" :open="isAdding" @close="isAdding = false">
    <ModelForm :models="models" :save="list.add" @close="isAdding = false" />
  </Dialog>
  <Dialog :title="`Edit ${editing?.label}`" :open="editing !== null" @close="editing = null">
    <ModelForm
      v-if="editing"
      :model="editing"
      :models="models"
      :save="saveEdit"
      @close="editing = null"
    />
  </Dialog>
  <ConfirmDialog
    :title="`Delete ${deleting?.label}?`"
    :open="deleting !== null"
    confirm-label="Delete"
    :busy="isDeleting || deleteError !== null"
    @close="deleting = null"
    @confirm="confirmDelete"
  >
    <p>Its settings and prices are gone for good. Its past usage stays in the reports.</p>
    <template v-if="deleteError">
      <ErrorNotice :message="deleteError" />
      <Button
        v-if="deleting?.enabled"
        type="button"
        variant="secondary"
        size="sm"
        @click="disableInstead"
      >
        Disable it
      </Button>
    </template>
  </ConfirmDialog>
</template>
