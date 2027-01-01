<script setup lang="ts">
import type { AdminModel } from "@chatbot-ai/shared/admin";
import { Button } from "@chatbot-ai/ui/components";
import { computed } from "vue";
import { isReady, testResult } from "../lib/model-text";

const props = defineProps<{
  model: AdminModel;
  /** Without it, the card has no actions. */
  editable: boolean;
  fallback: string;
  testing: boolean;
  busy: boolean;
}>();
const emit = defineEmits<{
  test: [];
  enable: [enabled: boolean];
  default: [];
  edit: [];
  delete: [];
}>();

const state = computed(() => {
  const { isDefault, enabled } = props.model;
  return isDefault ? "Default" : enabled ? "Enabled" : "Disabled";
});
const needsTest = computed(() => !props.model.enabled && props.model.health !== "ok");

const usd = (price: number) =>
  price.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });
</script>

<template>
  <li :aria-label="model.label" class="rounded-card border border-hairline bg-raised p-4">
    <div class="flex flex-wrap items-baseline justify-between gap-x-4">
      <h2 class="font-medium text-ink wrap-anywhere">{{ model.label }}</h2>
      <span class="text-sm text-ink" :class="model.enabled && 'font-medium'">{{ state }}</span>
    </div>
    <p class="text-sm text-ink-muted wrap-anywhere">{{ model.providerModelId }}</p>

    <dl class="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      <div>
        <dt class="text-ink-muted">Latest test</dt>
        <dd
          class="wrap-anywhere"
          :class="model.health === 'failed' && !testing ? 'text-danger' : 'text-ink'"
        >
          <span role="status">{{ testing ? "Testing..." : testResult(model) }}</span>
        </dd>
      </div>
      <div>
        <dt class="text-ink-muted">Fallback</dt>
        <dd class="text-ink">{{ fallback }}</dd>
      </div>
      <div>
        <dt class="text-ink-muted">Price per 1M tokens</dt>
        <dd class="text-ink">{{ usd(model.inputPrice) }} in, {{ usd(model.outputPrice) }} out</dd>
      </div>
      <div>
        <dt class="text-ink-muted">Limits</dt>
        <dd class="text-ink">
          {{ model.contextTokens.toLocaleString() }} context,
          {{ model.maxOutputTokens.toLocaleString() }} output<template v-if="model.dailyMessages !== null">,
            {{ model.dailyMessages.toLocaleString() }} messages a day per user</template>
        </dd>
      </div>
    </dl>

    <div v-if="editable" class="-ml-3 mt-3 flex flex-wrap gap-1">
      <Button variant="ghost" size="sm" :disabled="busy" @click="emit('test')">Test</Button>
      <template v-if="!model.isDefault">
        <Button variant="ghost" size="sm" :disabled="busy" @click="emit('default')">
          {{ isReady(model) ? "Set as default" : "Test and set as default" }}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          :disabled="busy || needsTest"
          :title="needsTest ? 'It must pass a test first' : undefined"
          @click="emit('enable', !model.enabled)"
        >
          {{ model.enabled ? "Disable" : "Enable" }}
        </Button>
      </template>
      <Button variant="ghost" size="sm" :disabled="busy" @click="emit('edit')">Edit</Button>
      <Button
        v-if="!model.isDefault"
        variant="ghost"
        size="sm"
        :disabled="busy"
        @click="emit('delete')"
      >
        Delete
      </Button>
    </div>
  </li>
</template>
