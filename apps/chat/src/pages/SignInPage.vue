<script setup lang="ts">
import { type Text, useI18n, useText } from "@chatbot-ai/i18n";
import type { SignInOptions } from "@chatbot-ai/shared";
import { Button, LanguageSelect } from "@chatbot-ai/ui/components";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useRoute } from "vue-router";
import { fetchSignInOptions } from "../lib/api";
import { isGuest, type Provider, signIn } from "../lib/auth";
import { showTurnstile } from "../lib/turnstile";

const { t, locale } = useI18n();
const say = useText();

const route = useRoute();
const providers: { id: Provider; name: string }[] = [
  { id: "google", name: "Google" },
  { id: "github", name: "GitHub" },
];

const options = ref<SignInOptions | null>(null);
const isLoading = ref(true);
const token = ref<string | null>(null);
const isStarting = ref(false);
const failure = ref<Text | null>(null);
const box = useTemplateRef("box");
let check: Awaited<ReturnType<typeof showTurnstile>> | undefined;

async function showCheck() {
  const siteKey = options.value?.turnstileSiteKey;
  if (!siteKey || !box.value) return;
  try {
    check = await showTurnstile(box.value, siteKey, locale.value, (value) => {
      token.value = value;
    });
  } catch {
    failure.value = { key: "signIn.checkDidNotLoad" };
  }
}
onMounted(async () => {
  // Without an answer the buttons still work, and the server decides.
  options.value = await fetchSignInOptions().catch(() => null);
  isLoading.value = false;
  await showCheck();
});
// The check has its own texts, so it is drawn again in the new language.
watch(locale, async () => {
  if (!check) return;
  check.remove();
  check = undefined;
  token.value = null;
  await showCheck();
});
onBeforeUnmount(() => check?.remove());

/** Where a guest goes back to without signing in: the chat they came from, else the start. */
const backTo = computed(() => {
  const { next } = route.query;
  return isGuest.value && typeof next === "string" && /^\/c\/[\w-]+$/.test(next) ? next : "/";
});

const isWaiting = computed(() => Boolean(options.value?.turnstileSiteKey) && token.value === null);

// Better Auth comes back here with ?error=... when a provider refused or the user is banned.
const message = computed(() => {
  if (failure.value) return say(failure.value);
  if (route.query.error === "banned") return t("signIn.suspended");
  if (route.query.error === "signup_disabled") return t("signIn.signUpsClosed");
  return route.query.error ? t("signIn.notFinished") : "";
});

const start = async (provider: Provider) => {
  isStarting.value = true;
  const { next } = route.query;
  // Only a path on this site. "//host" would leave it.
  const returnTo = typeof next === "string" && /^\/(?![/\\])/.test(next) ? next : "/";
  failure.value = await signIn(provider, returnTo, token.value).catch(
    (): Text => ({ key: "signIn.unreachable" }),
  );
  if (!failure.value) return;
  isStarting.value = false;
  // A token works only once.
  token.value = null;
  check?.reset();
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 sky p-6 text-center">
    <h1 class="headline">{{ t("signIn.heading") }}</h1>
    <p v-if="route.query.deleted !== undefined" role="status" class="text-ink">
      {{ t("signIn.deleted") }}
    </p>
    <p v-if="isGuest" class="max-w-sm text-ink-muted">{{ t("signIn.keepsGuestChats") }}</p>
    <div class="flex w-full max-w-xs flex-col gap-3">
      <Button
        v-for="{ id, name } in providers"
        :key="id"
        variant="secondary"
        :disabled="isLoading || isStarting || isWaiting"
        @click="start(id)"
      >
        {{ t("signIn.continueWith", { name }) }}
      </Button>
    </div>
    <div ref="box" />
    <p v-if="message" role="alert" class="text-danger">{{ message }}</p>
    <p v-else-if="options && !options.allowsSignUps" class="text-ink-muted">
      {{ t("signIn.closed") }}
    </p>
    <RouterLink
      v-if="options && options.guestMessages > 0"
      :to="backTo"
      class="text-link underline"
    >
      {{ isGuest ? t("signIn.backAsGuest") : t("signIn.asGuest") }}
    </RouterLink>
    <i18n-t keypath="signIn.accept" tag="p" scope="global" class="text-sm text-ink-muted">
      <template #terms>
        <RouterLink to="/terms" class="text-link underline">{{ t("signIn.terms") }}</RouterLink>
      </template>
      <template #privacy>
        <RouterLink to="/privacy" class="text-link underline">{{ t("signIn.privacy") }}</RouterLink>
      </template>
    </i18n-t>
    <LanguageSelect class="w-full max-w-40" />
  </main>
</template>
