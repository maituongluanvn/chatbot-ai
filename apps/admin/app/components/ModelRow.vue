<script setup lang="ts">
import type { AdminModel } from "@chatbot-ai/shared/admin";
import { Button } from "@chatbot-ai/ui/components";
import { computed, ref, useId } from "vue";
import { isReady, testResult } from "../lib/model-text";
import RowMenu from "./RowMenu.vue";

const props = defineProps<{
  model: AdminModel;
  /** Without it, the row has no actions. */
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

const isOpen = ref(false);
const detailId = useId();
const itemClass =
  "w-full rounded-lg px-3 py-2 text-left text-sm text-ink hover:bg-surface disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
</script>

<template>
  <li :aria-label="model.label" class="p-4">
    <div class="flex items-start gap-3">
      <button
        type="button"
        class="min-w-0 flex-1 rounded-lg text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        :aria-expanded="isOpen"
        :aria-controls="detailId"
        @click="isOpen = !isOpen"
      >
        <span class="sr-only">{{ isOpen ? "Hide" : "Show" }} details for {{ model.label }}: </span>
        <span class="flex flex-wrap items-baseline gap-x-2">
          <span class="font-medium text-ink wrap-anywhere">{{ model.label }}</span>
          <span class="text-sm text-ink" :class="model.enabled && 'font-medium'">{{ state }}</span>
          <svg
            viewBox="0 0 24 24"
            class="ml-auto size-4 shrink-0 self-center text-ink-muted transition-transform motion-reduce:transition-none"
            :class="isOpen && 'rotate-180'"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
        <span class="block text-sm text-ink-muted wrap-anywhere">{{ model.providerModelId }}</span>
        <span class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span :class="model.health === 'failed' && !testing ? 'text-danger' : 'text-ink'">
            <span role="status">{{ testing ? "Testing..." : testResult(model) }}</span>
          </span>
          <span class="text-ink-muted">
            {{ usd(model.inputPrice) }} in, {{ usd(model.outputPrice) }} out per 1M tokens
          </span>
        </span>
      </button>
      <div v-if="editable" class="flex shrink-0 items-center gap-1">
        <Button variant="ghost" size="sm" :disabled="busy" @click="emit('edit')">Edit</Button>
        <RowMenu :label="model.label" :disabled="busy">
          <button
            type="button"
            role="menuitem"
            tabindex="-1"
            :disabled="busy"
            :class="itemClass"
            @click="emit('test')"
          >
            Test
          </button>
          <template v-if="!model.isDefault">
            <button
              type="button"
              role="menuitem"
              tabindex="-1"
              :disabled="busy"
              :class="itemClass"
              @click="emit('default')"
            >
              {{ isReady(model) ? "Set as default" : "Test and set as default" }}
            </button>
            <button
              type="button"
              role="menuitem"
              tabindex="-1"
              :disabled="busy || needsTest"
              :title="needsTest ? 'It must pass a test first' : undefined"
              :class="itemClass"
              @click="emit('enable', !model.enabled)"
            >
              {{ model.enabled ? "Disable" : "Enable" }}
            </button>
            <button
              type="button"
              role="menuitem"
              tabindex="-1"
              :disabled="busy"
              :class="itemClass"
              @click="emit('delete')"
            >
              Delete
            </button>
          </template>
        </RowMenu>
      </div>
    </div>
    <dl
      v-if="isOpen"
      :id="detailId"
      class="mt-3 grid gap-x-6 gap-y-2 border-t border-hairline pt-3 text-sm sm:grid-cols-2"
    >
      <div>
        <dt class="text-ink-muted">Fallback</dt>
        <dd class="text-ink">{{ fallback }}</dd>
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
  </li>
</template>
