<script setup lang="ts">
import { MAX_MESSAGE_LENGTH } from "@chatbot-ai/shared";
import { Button, Textarea } from "@chatbot-ai/ui/components";
import { onMounted, ref, useTemplateRef } from "vue";

const props = defineProps<{
  isAnswering: boolean;
  canSend: boolean;
  send: (text: string) => boolean;
}>();
const emit = defineEmits<{ stop: [] }>();

const text = ref("");
const form = useTemplateRef<HTMLFormElement>("form");
const focus = () => form.value?.querySelector("textarea")?.focus();
defineExpose({ focus });

// On a phone, focus opens the keyboard over the page, and Enter is the only way to a new line.
const isTouch = window.matchMedia("(pointer: coarse)").matches;
onMounted(() => {
  if (!isTouch) focus();
});

const submit = () => {
  if (props.isAnswering) return;
  if (props.send(text.value)) text.value = "";
};

const onEnter = (event: KeyboardEvent) => {
  // While an input method is composing, as for Vietnamese or Japanese, Enter accepts the word.
  if (event.shiftKey || event.isComposing || event.keyCode === 229 || isTouch) return;
  event.preventDefault();
  submit();
};
</script>

<template>
  <form ref="form" class="flex items-end gap-2" @submit.prevent="submit">
    <Textarea
      v-model="text"
      placeholder="Type a message..."
      aria-label="Message"
      rows="1"
      :maxlength="MAX_MESSAGE_LENGTH"
      class="field-sizing-content max-h-48 min-w-0 flex-1 resize-none placeholder:text-ink-muted"
      @keydown.enter="onEnter"
    />
    <Button v-if="isAnswering" type="button" @click="emit('stop')">Stop</Button>
    <Button v-else type="submit" :disabled="!canSend || !text.trim()">Send</Button>
  </form>
</template>
