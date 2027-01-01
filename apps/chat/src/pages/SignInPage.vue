<script setup lang="ts">
import { type Text, useI18n, useText } from "@chatbot-ai/i18n";
import type { SignInOptions } from "@chatbot-ai/shared";
import { Button, Card, Field, Input, LanguageSelect } from "@chatbot-ai/ui/components";
import USeparator from "@nuxt/ui/components/Separator.vue";
import { computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { fetchSignInOptions } from "../lib/api";
import { isGuest, type Provider, signIn, signInWithPassword, startGuest } from "../lib/auth";
import { pathOnThisSite } from "../lib/return-to";
import { showTurnstile } from "../lib/turnstile";

const { t, locale } = useI18n();
const say = useText();

const route = useRoute();
const router = useRouter();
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

const returnTo = () => pathOnThisSite(route.query.next, window.location.origin);

/** Shown only while the server lets guests start. Someone who is a guest already goes back. */
const canStartGuest = computed(
  () => !isGuest.value && options.value !== null && options.value.guestMessages > 0,
);

const startAsGuest = async () => {
  isStarting.value = true;
  failure.value = await startGuest().catch((): Text => ({ key: "signIn.unreachable" }));
  if (!failure.value) {
    // A page that needs an account would only send the guest back here.
    const next = returnTo();
    await router.push(/^\/c\/[\w-]+$/.test(next) ? next : "/");
  }
  isStarting.value = false;
};

const username = ref("");
const password = ref("");
const startWithPassword = async () => {
  isStarting.value = true;
  failure.value = await signInWithPassword(username.value, password.value).catch(
    (): Text => ({ key: "signIn.unreachable" }),
  );
  // A full page load, so nothing of a guest stays in memory.
  if (!failure.value) return window.location.assign(returnTo());
  isStarting.value = false;
  password.value = "";
};

const start = async (provider: Provider) => {
  isStarting.value = true;
  failure.value = await signIn(provider, returnTo(), token.value).catch(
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
  <main class="flex min-h-dvh flex-col items-center justify-center gap-5 bg-default p-6 text-center text-default">
    <h1 class="text-2xl font-bold text-highlighted sm:text-3xl">{{ t("signIn.heading") }}</h1>
    <p v-if="route.query.deleted !== undefined" role="status" class="text-default">
      {{ t("signIn.deleted") }}
    </p>
    <p v-if="isGuest" class="max-w-sm text-sm text-toned">{{ t("signIn.keepsGuestChats") }}</p>
    <Card class="w-full max-w-sm">
      <div class="flex flex-col gap-3">
        <Button
          v-for="{ id, name } in providers"
          :key="id"
          variant="secondary"
          :disabled="isLoading || isStarting || isWaiting"
          @click="start(id)"
        >
          {{ t("signIn.continueWith", { name }) }}
        </Button>
        <USeparator :label="t('signIn.or')" />
        <form class="flex flex-col gap-3 text-left" @submit.prevent="startWithPassword">
          <Field :label="t('signIn.username')">
            <Input
              v-model="username"
              autocomplete="username"
              autocapitalize="none"
              spellcheck="false"
              required
            />
          </Field>
          <Field :label="t('signIn.password')">
            <Input v-model="password" type="password" autocomplete="current-password" required />
          </Field>
          <Button type="submit" :disabled="isStarting">{{ t("signIn.submit") }}</Button>
        </form>
        <template v-if="canStartGuest">
          <USeparator :label="t('signIn.or')" />
          <Button variant="secondary" :disabled="isLoading || isStarting" @click="startAsGuest">
            {{ t("signIn.asGuest") }}
          </Button>
          <p class="-mt-1 text-sm text-toned">
            {{ t("signIn.guestHelp", { count: options?.guestMessages ?? 0 }) }}
          </p>
        </template>
      </div>
    </Card>
    <div ref="box" />
    <p v-if="message" role="alert" class="max-w-sm text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ message }}</p>
    <p v-else-if="options && !options.allowsSignUps" class="max-w-sm text-sm text-toned">
      {{ t("signIn.closed") }}
    </p>
    <RouterLink
      v-if="isGuest"
      :to="backTo"
      class="text-sm text-primary-700 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
    >
      {{ t("signIn.backAsGuest") }}
    </RouterLink>
    <i18n-t keypath="signIn.accept" tag="p" scope="global" class="max-w-sm text-sm text-toned">
      <template #terms>
        <RouterLink
          to="/terms"
          class="text-primary-700 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
        >
          {{ t("signIn.terms") }}
        </RouterLink>
      </template>
      <template #privacy>
        <RouterLink
          to="/privacy"
          class="text-primary-700 underline hover:no-underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
        >
          {{ t("signIn.privacy") }}
        </RouterLink>
      </template>
    </i18n-t>
    <LanguageSelect class="w-full max-w-40" />
  </main>
</template>
