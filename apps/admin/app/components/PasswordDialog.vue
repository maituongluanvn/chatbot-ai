<script setup lang="ts">
import { Button, Dialog } from "@chatbot-ai/ui/components";
import UIcon from "@nuxt/ui/components/Icon.vue";
import { ref, watch } from "vue";
import { say } from "../lib/toast";

/** Shows a password that the server made. It cannot be shown again. */
const props = defineProps<{ name: string; password: string | null }>();
defineEmits<{ close: [] }>();

const isCopied = ref(false);
watch(
  () => props.password,
  () => {
    isCopied.value = false;
  },
);
async function copy() {
  if (!props.password) return;
  try {
    await navigator.clipboard.writeText(props.password);
    isCopied.value = true;
  } catch {
    say("Could not copy. Select the password instead.");
  }
}
</script>

<template>
  <Dialog :title="`Password for ${name}`" :open="password !== null" @close="$emit('close')">
    <div class="space-y-4">
      <p class="text-toned">
        Copy it now and send it to them in a safe way. It is not shown again.
      </p>
      <p
        class="rounded-lg border border-default bg-muted p-3 font-mono text-sm text-highlighted select-all wrap-anywhere"
      >
        {{ password }}
      </p>
    </div>
    <template #footer>
      <div class="flex w-full flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="$emit('close')">Done</Button>
        <Button type="button" @click="copy">
          <UIcon
            :name="isCopied ? 'i-lucide-check' : 'i-lucide-copy'"
            class="size-4 shrink-0"
            aria-hidden="true"
          />
          {{ isCopied ? "Copied" : "Copy" }}
        </Button>
      </div>
    </template>
  </Dialog>
</template>
