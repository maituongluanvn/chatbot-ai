<script setup lang="ts">
import type { SignInOptions } from "@chatbot-ai/shared";
import { Button } from "@chatbot-ai/ui/components";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef } from "vue";
import { useRoute } from "vue-router";
import { fetchSignInOptions } from "../lib/api";
import { type Provider, signIn } from "../lib/auth";
import { showTurnstile } from "../lib/turnstile";

const route = useRoute();
const providers: { id: Provider; name: string }[] = [
  { id: "google", name: "Google" },
  { id: "github", name: "GitHub" },
];

const options = ref<SignInOptions | null>(null);
const isLoading = ref(true);
const token = ref<string | null>(null);
const isStarting = ref(false);
const failure = ref("");
const box = useTemplateRef("box");
let check: Awaited<ReturnType<typeof showTurnstile>> | undefined;

onMounted(async () => {
  // Without an answer the buttons still work, and the server decides.
  options.value = await fetchSignInOptions().catch(() => null);
  isLoading.value = false;
  const siteKey = options.value?.turnstileSiteKey;
  if (!siteKey || !box.value) return;
  try {
    check = await showTurnstile(box.value, siteKey, (value) => {
      token.value = value;
    });
  } catch {
    failure.value = "The security check did not load. Turn off your ad blocker, then reload.";
  }
});
onBeforeUnmount(() => check?.remove());

const isWaiting = computed(() => Boolean(options.value?.turnstileSiteKey) && token.value === null);

// Better Auth comes back here with ?error=... when a provider refused or the user is banned.
const message = computed(() => {
  if (failure.value) return failure.value;
  if (route.query.error === "banned") return "This account is suspended.";
  if (route.query.error === "signup_disabled") return "New accounts are closed at the moment.";
  return route.query.error ? "Sign-in did not finish. Please try again." : "";
});

const start = async (provider: Provider) => {
  isStarting.value = true;
  const { next } = route.query;
  // Only a path on this site. "//host" would leave it.
  const returnTo = typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
  failure.value =
    (await signIn(provider, returnTo, token.value).catch(() => "Could not reach the server.")) ??
    "";
  if (!failure.value) return;
  isStarting.value = false;
  // A token works only once.
  token.value = null;
  check?.reset();
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas p-6 text-center">
    <h1 class="text-[28px] font-semibold text-ink md:text-[40px]">Sign in to chat</h1>
    <p v-if="route.query.deleted !== undefined" role="status" class="text-ink">
      Your account is deleted.
    </p>
    <div class="flex w-full max-w-xs flex-col gap-3">
      <Button
        v-for="{ id, name } in providers"
        :key="id"
        variant="secondary"
        class="border border-control"
        :disabled="isLoading || isStarting || isWaiting"
        @click="start(id)"
      >
        Continue with {{ name }}
      </Button>
    </div>
    <div ref="box" />
    <p v-if="message" role="alert" class="text-danger">{{ message }}</p>
    <p v-else-if="options && !options.allowsSignUps" class="text-ink-muted">
      New accounts are closed at the moment. You can sign in if you already have one.
    </p>
    <p class="text-sm text-ink-muted">
      By continuing you accept the
      <RouterLink to="/terms" class="text-link underline">terms</RouterLink>
      and the
      <RouterLink to="/privacy" class="text-link underline">privacy page</RouterLink>.
    </p>
  </main>
</template>
