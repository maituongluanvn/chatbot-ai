<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import { isUnavailable } from "./lib/auth";

const reload = () => window.location.reload();
</script>

<template>
  <main
    v-if="isUnavailable"
    class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas p-6 text-center"
  >
    <h1 class="text-[28px] font-semibold text-ink md:text-[40px]">Chat is not available</h1>
    <p role="alert" class="text-ink-muted">
      We could not check who is signed in. Check your connection, then try again.
    </p>
    <Button @click="reload">Try again</Button>
  </main>
  <RouterView v-else />
</template>
