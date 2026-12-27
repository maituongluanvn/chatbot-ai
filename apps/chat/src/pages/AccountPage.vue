<script setup lang="ts">
import { Button, Dialog, Field, Input } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import TextPage from "../components/TextPage.vue";
import { deleteAccount, exportData } from "../lib/api";
import { getUser, type User } from "../lib/auth";

const user = ref<User | null>(null);
onMounted(async () => {
  user.value = await getUser();
});

const busy = ref<"export" | "delete" | null>(null);
const failure = ref("");
const isAsking = ref(false);
const typed = ref("");
const isConfirmed = computed(
  () => typed.value.trim().toLowerCase() === user.value?.email.toLowerCase(),
);

const run = async (kind: "export" | "delete", action: () => Promise<void>) => {
  busy.value = kind;
  failure.value = "";
  try {
    await action();
  } catch (error) {
    failure.value = error instanceof Error ? error.message : "Something went wrong.";
  } finally {
    busy.value = null;
  }
};

const openDialog = () => {
  failure.value = "";
  typed.value = "";
  isAsking.value = true;
};

const remove = () =>
  run("delete", async () => {
    await deleteAccount(typed.value);
    // A full page load, so nothing of this user stays in memory.
    window.location.assign("/sign-in?deleted");
  });
</script>

<template>
  <TextPage title="Your account">
    <dl v-if="user">
      <dt class="text-sm text-ink-muted">Name</dt>
      <dd class="mb-3 wrap-anywhere">{{ user.name }}</dd>
      <dt class="text-sm text-ink-muted">Email</dt>
      <dd class="wrap-anywhere">{{ user.email }}</dd>
    </dl>
    <p v-if="failure && !isAsking" role="alert" class="text-danger">{{ failure }}</p>

    <section>
      <h2 class="mb-1 font-semibold">Download your data</h2>
      <p class="mb-3 text-ink-muted">
        One JSON file with your profile, chats and usage. It lists your files; open the chats to
        download them.
      </p>
      <Button variant="secondary" :disabled="busy !== null" @click="run('export', exportData)">
        {{ busy === "export" ? "Preparing..." : "Download" }}
      </Button>
    </section>

    <section>
      <h2 class="mb-1 font-semibold">Delete your account</h2>
      <p class="mb-3 text-ink-muted">
        This deletes your account with all chats and files. You cannot undo it.
      </p>
      <Button variant="secondary" :disabled="busy !== null || !user" @click="openDialog">
        Delete account
      </Button>
    </section>

    <Dialog :open="isAsking" title="Delete your account?" @close="isAsking = false">
      <form @submit.prevent="remove">
        <p class="mb-4 text-ink-muted">All your chats and files will be deleted for good.</p>
        <Field :label="`Type ${user?.email} to confirm`">
          <Input v-model="typed" type="text" autocomplete="off" autofocus />
        </Field>
        <p v-if="failure" role="alert" class="mt-2 text-sm text-danger">{{ failure }}</p>
        <div class="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" @click="isAsking = false">Cancel</Button>
          <Button type="submit" :disabled="!isConfirmed || busy !== null">Delete account</Button>
        </div>
      </form>
    </Dialog>
  </TextPage>
</template>
