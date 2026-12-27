<script setup lang="ts">
import { Button, Field, Input } from "@chatbot-ai/ui/components";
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
    await router.replace("/models");
  } catch (cause) {
    error.value = messageOf(cause);
    password.value = "";
  } finally {
    isSigningIn.value = false;
  }
};
</script>

<template>
  <main class="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas p-6">
    <h1 class="text-[28px] font-semibold text-ink md:text-[40px]">Sign in to admin</h1>
    <form class="w-full max-w-xs space-y-4" @submit.prevent="submit">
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
      <p v-if="error" role="alert" class="text-sm text-danger">{{ error }}</p>
      <Button
        type="submit"
        class="w-full"
        :disabled="isSigningIn || !username.trim() || !password"
      >
        {{ isSigningIn ? "Signing in..." : "Sign in" }}
      </Button>
      <p v-if="localHint" class="text-center text-sm text-ink-muted">{{ localHint }}</p>
    </form>
  </main>
</template>
