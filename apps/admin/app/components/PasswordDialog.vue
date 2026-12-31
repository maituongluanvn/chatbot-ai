<script setup lang="ts">
import { Button, Dialog } from "@chatbot-ai/ui/components";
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
      <p class="text-ink-muted">
        Copy it now and send it to them in a safe way. It is not shown again.
      </p>
      <p class="rounded-lg bg-surface p-3 font-mono text-sm text-ink select-all wrap-anywhere">
        {{ password }}
      </p>
      <div class="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" @click="$emit('close')">Done</Button>
        <Button type="button" @click="copy">{{ isCopied ? "Copied" : "Copy" }}</Button>
      </div>
    </div>
  </Dialog>
</template>
