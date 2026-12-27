<script setup lang="ts">
import { computed } from "vue";
import { createBlockParser } from "../lib/markdown";
import MarkdownBlock from "./MarkdownBlock";

const props = defineProps<{ text: string }>();
const parse = createBlockParser();
const blocks = computed(() => parse(props.text));
</script>

<template>
  <div class="space-y-4 wrap-anywhere">
    <MarkdownBlock v-for="block in blocks" :key="block.start" :node="block.node" />
  </div>
</template>
