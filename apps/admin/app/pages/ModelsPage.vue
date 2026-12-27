<script setup lang="ts">
import type { AdminModel, CreateModel } from "@chatbot-ai/shared/admin";
import { Button, Dialog } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import ModelForm from "../components/ModelForm.vue";
import { useModels } from "../lib/use-models";

const { models, status, error, busy, load, test, setEnabled, setDefault, add, edit } = useModels();
onMounted(load);

const isAdding = ref(false);
const editingId = ref<string | null>(null);
const editing = computed(() => models.value.find(({ id }) => id === editingId.value));

const saveEdit = async (values: CreateModel, fallbackModelId: string | null) => {
  if (!editing.value) return;
  const { providerModelId: _, ...change } = values;
  await edit(editing.value.id, { ...change, fallbackModelId });
};

const labelOf = (id: string) => models.value.find((model) => model.id === id)?.label ?? id;

const fallbackOf = ({ fallbackModelId }: AdminModel) => {
  const fallback = models.value.find(({ id }) => id === fallbackModelId);
  if (!fallback) return "None";
  return fallback.enabled ? fallback.label : `${fallback.label} (disabled, not used)`;
};

const testResult = ({ health, lastLatencyMs, lastError, lastTestedAt }: AdminModel) => {
  if (health === "untested") return "Not tested";
  const at = lastTestedAt ? `, ${new Date(lastTestedAt).toLocaleString()}` : "";
  if (health === "failed") return `Failed: ${lastError ?? "unknown error"}${at}`;
  return lastLatencyMs === null
    ? "Passed"
    : `Passed in ${(lastLatencyMs / 1000).toFixed(1)} s${at}`;
};

const usd = (price: number) =>
  price.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

const stateOf = ({ isDefault, enabled }: AdminModel) =>
  isDefault ? "Default" : enabled ? "Enabled" : "Disabled";

const isTesting = (id: string) => busy.value?.id === id && busy.value.action === "test";
</script>

<template>
  <div class="mb-4 flex items-center justify-between gap-4">
    <h2 class="text-lg font-medium text-ink">Models</h2>
    <Button size="sm" :disabled="status !== 'ready'" @click="isAdding = true">Add model</Button>
  </div>

  <div v-if="error" role="alert" class="mb-4 rounded-card border border-danger p-4">
    <p class="text-danger">{{ error }}</p>
    <Button v-if="status === 'error'" variant="secondary" size="sm" class="mt-3" @click="load">
      Try again
    </Button>
  </div>
  <p v-if="status === 'loading'" role="status" class="text-ink-muted">Loading...</p>
  <p v-else-if="status === 'ready' && models.length === 0" class="text-ink-muted">No models yet</p>

  <ul class="space-y-4">
    <li
      v-for="model in models"
      :key="model.id"
      :aria-label="model.label"
      class="rounded-card border border-hairline bg-raised p-4"
    >
      <div class="flex flex-wrap items-baseline justify-between gap-x-4">
        <h3 class="font-medium text-ink wrap-anywhere">{{ model.label }}</h3>
        <span class="text-sm text-ink" :class="model.enabled && 'font-medium'">
          {{ stateOf(model) }}
        </span>
      </div>
      <p class="text-sm text-ink-muted wrap-anywhere">{{ model.providerModelId }}</p>

      <dl class="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt class="text-ink-muted">Latest test</dt>
          <dd
            class="wrap-anywhere"
            :class="model.health === 'failed' && !isTesting(model.id) ? 'text-danger' : 'text-ink'"
          >
            <span role="status">{{ isTesting(model.id) ? "Testing..." : testResult(model) }}</span>
          </dd>
        </div>
        <div>
          <dt class="text-ink-muted">Fallback</dt>
          <dd class="text-ink">{{ fallbackOf(model) }}</dd>
        </div>
        <div>
          <dt class="text-ink-muted">Price per 1M tokens</dt>
          <dd class="text-ink">{{ usd(model.inputPrice) }} in, {{ usd(model.outputPrice) }} out</dd>
        </div>
        <div>
          <dt class="text-ink-muted">Limits</dt>
          <dd class="text-ink">
            {{ model.contextTokens.toLocaleString() }} context,
            {{ model.maxOutputTokens.toLocaleString() }} output
          </dd>
        </div>
      </dl>

      <div class="-ml-3 mt-3 flex flex-wrap gap-1">
        <Button variant="ghost" size="sm" :disabled="busy !== null" @click="test(model.id)">
          Test
        </Button>
        <Button
          v-if="!model.isDefault"
          variant="ghost"
          size="sm"
          :disabled="busy !== null || (!model.enabled && model.health !== 'ok')"
          :title="!model.enabled && model.health !== 'ok' ? 'It must pass a test first' : undefined"
          @click="setEnabled(model.id, !model.enabled)"
        >
          {{ model.enabled ? "Disable" : "Enable" }}
        </Button>
        <Button
          v-if="model.enabled && !model.isDefault"
          variant="ghost"
          size="sm"
          :disabled="busy !== null"
          @click="setDefault(model.id)"
        >
          Set as default
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="busy !== null"
          @click="editingId = model.id"
        >
          Edit
        </Button>
      </div>
    </li>
  </ul>

  <Dialog title="Add model" :open="isAdding" @close="isAdding = false">
    <ModelForm :models="models" :save="add" @close="isAdding = false" />
  </Dialog>
  <Dialog
    :title="editingId ? `Edit ${labelOf(editingId)}` : 'Edit'"
    :open="editing !== undefined"
    @close="editingId = null"
  >
    <ModelForm
      v-if="editing"
      :model="editing"
      :models="models"
      :save="saveEdit"
      @close="editingId = null"
    />
  </Dialog>
</template>
