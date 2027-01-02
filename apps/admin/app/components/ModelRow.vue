<script setup lang="ts">
import type { AdminModel } from "@chatbot-ai/shared/admin";
import { Button } from "@chatbot-ai/ui/components";
import UBadge from "@nuxt/ui/components/Badge.vue";
import UIcon from "@nuxt/ui/components/Icon.vue";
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
const stateColor = computed<"primary" | "success" | "neutral">(() => {
  const { isDefault, enabled } = props.model;
  return isDefault ? "primary" : enabled ? "success" : "neutral";
});
// The default success and primary subtle badges are too light for 4.5:1 in the light theme.
const stateClass = computed(() => {
  const { isDefault, enabled } = props.model;
  if (isDefault) return "text-primary-700 dark:text-primary-400";
  if (enabled) return "text-success-700 dark:text-success-400";
  return undefined;
});
const needsTest = computed(() => !props.model.enabled && props.model.health !== "ok");
const usd = (price: number) =>
  price.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 });

const isOpen = ref(false);
const detailId = useId();
const itemClass =
  "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm text-highlighted hover:bg-elevated focus:bg-elevated focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";
</script>

<template>
  <li :aria-label="model.label" class="p-4">
    <div class="flex items-start gap-3">
      <button
        type="button"
        class="min-w-0 flex-1 rounded-md text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400"
        :aria-expanded="isOpen"
        :aria-controls="detailId"
        @click="isOpen = !isOpen"
      >
        <span class="sr-only">{{ isOpen ? "Hide" : "Show" }} details for {{ model.label }}: </span>
        <span class="flex items-start gap-2">
          <span class="min-w-0 flex-1">
            <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span class="font-medium text-highlighted wrap-anywhere">{{ model.label }}</span>
              <UBadge :color="stateColor" variant="subtle" :label="state" :class="stateClass" />
            </span>
            <span class="block text-sm text-toned wrap-anywhere">{{ model.providerModelId }}</span>
            <span class="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span
                :class="
                  model.health === 'failed' && !testing
                    ? 'text-error-700 dark:text-error-400'
                    : 'text-default'
                "
              >
                <span role="status">{{ testing ? "Testing..." : testResult(model) }}</span>
              </span>
              <span class="text-toned">
                {{ usd(model.inputPrice) }} in, {{ usd(model.outputPrice) }} out per 1M tokens
              </span>
            </span>
          </span>
          <UIcon
            name="i-lucide-chevron-down"
            class="mt-1 size-4 shrink-0 text-toned transition-transform motion-reduce:transition-none"
            :class="isOpen && 'rotate-180'"
            aria-hidden="true"
          />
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
            <UIcon name="i-lucide-play" class="size-4 shrink-0" aria-hidden="true" />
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
              <UIcon name="i-lucide-star" class="size-4 shrink-0" aria-hidden="true" />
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
              <UIcon name="i-lucide-power" class="size-4 shrink-0" aria-hidden="true" />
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
              <UIcon name="i-lucide-trash-2" class="size-4 shrink-0" aria-hidden="true" />
              Delete
            </button>
          </template>
        </RowMenu>
      </div>
    </div>
    <dl
      v-if="isOpen"
      :id="detailId"
      class="mt-3 grid gap-x-6 gap-y-2 border-t border-default pt-3 text-sm sm:grid-cols-2"
    >
      <div>
        <dt class="text-toned">Fallback</dt>
        <dd class="text-default">{{ fallback }}</dd>
      </div>
      <div>
        <dt class="text-toned">Limits</dt>
        <dd class="text-default">
          {{ model.contextTokens.toLocaleString() }} context,
          {{ model.maxOutputTokens.toLocaleString() }} output<template v-if="model.dailyMessages !== null">,
            {{ model.dailyMessages.toLocaleString() }} messages a day per user</template>
        </dd>
      </div>
    </dl>
  </li>
</template>
