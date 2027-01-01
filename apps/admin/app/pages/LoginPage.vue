<script setup lang="ts">
import { Button, Card, Field, Input } from "@chatbot-ai/ui/components";
import { ref } from "vue";
import { useRouter } from "vue-router";
import { messageOf, signIn } from "../lib/api";

const router = useRouter();
const username = ref("");
const password = ref("");
const error = ref("");
const isSigningIn = ref(false);
// Built out of the deployed app, whose server refuses this password.
const localHint = import.meta.env.DEV ? "On this computer: admin / adminadmin" : "";

const submit = async () => {
  isSigningIn.value = true;
  error.value = "";
  try {
    await signIn({ username: username.value.trim(), password: password.value });
    await router.replace("/overview");
  } catch (cause) {
    error.value = messageOf(cause);
    password.value = "";
  } finally {
    isSigningIn.value = false;
  }
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-default p-6 text-default">
    <h1 class="text-2xl font-bold text-highlighted sm:text-3xl">Sign in to admin</h1>
    <Card class="w-full max-w-sm">
      <form class="space-y-4" @submit.prevent="submit">
        <Field label="Username">
          <Input v-model="username" name="username" autocomplete="username" autocapitalize="none" />
        </Field>
        <Field label="Password">
          <Input
            v-model="password"
            type="password"
            name="password"
            autocomplete="current-password"
          />
        </Field>
        <p
          v-if="error"
          role="alert"
          class="text-sm text-error-700 wrap-anywhere dark:text-error-400"
        >
          {{ error }}
        </p>
        <Button
          type="submit"
          class="w-full justify-center"
          :disabled="isSigningIn || !username.trim() || !password"
        >
          {{ isSigningIn ? "Signing in..." : "Sign in" }}
        </Button>
        <p v-if="localHint" class="text-center text-sm text-toned">{{ localHint }}</p>
      </form>
    </Card>
  </main>
</template>
