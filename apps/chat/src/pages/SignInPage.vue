<script setup lang="ts">
import { Button } from "@chatbot-ai/ui/components";
import { computed, ref } from "vue";
import { useRoute } from "vue-router";
import { type Provider, signIn } from "../lib/auth";

const route = useRoute();
const providers: { id: Provider; name: string }[] = [
  { id: "google", name: "Google" },
  { id: "github", name: "GitHub" },
];

const isStarting = ref(false);
const failure = ref("");

// Better Auth comes back here with ?error=... when a provider refused or the user is banned.
const message = computed(() => {
  if (failure.value) return failure.value;
  if (route.query.error === "banned") return "This account is suspended.";
  return route.query.error ? "Sign-in did not finish. Please try again." : "";
});

const start = async (provider: Provider) => {
  isStarting.value = true;
  const { next } = route.query;
  // Only a path on this site. "//host" would leave it.
  const returnTo = typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
  failure.value =
    (await signIn(provider, returnTo).catch(() => "Could not reach the server.")) ?? "";
  if (failure.value) isStarting.value = false;
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas p-6 text-center">
    <h1 class="text-[28px] font-semibold text-ink md:text-[40px]">Sign in to chat</h1>
    <div class="flex w-full max-w-xs flex-col gap-3">
      <Button
        v-for="{ id, name } in providers"
        :key="id"
        variant="secondary"
        class="border border-control"
        :disabled="isStarting"
        @click="start(id)"
      >
        Continue with {{ name }}
      </Button>
    </div>
    <p v-if="message" role="alert" class="text-danger">{{ message }}</p>
  </main>
</template>
