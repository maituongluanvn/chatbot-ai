<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import { Button, Dialog, Field, Input, LanguageSelect } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import TextPage from "../components/TextPage.vue";
import UsageSection from "../components/UsageSection.vue";
import { deleteAccount, exportData } from "../lib/api";
import { getUser, type User } from "../lib/auth";

const { t } = useI18n();
const say = useText();

const user = ref<User | null>(null);
onMounted(async () => {
  user.value = await getUser();
});

const busy = ref<"export" | "delete" | null>(null);
const failure = ref<Text | null>(null);
const isAsking = ref(false);
const typed = ref("");
/** What the person knows the account by, and types to delete it. */
const knownAs = computed(() => user.value?.username ?? user.value?.email ?? "");
const isConfirmed = computed(
  () => typed.value.trim().toLowerCase() === knownAs.value.toLowerCase(),
);

const run = async (kind: "export" | "delete", action: () => Promise<void>) => {
  busy.value = kind;
  failure.value = null;
  try {
    await action();
  } catch (error) {
    failure.value = error instanceof LocalError ? error.text : { key: "ui.failed" };
  } finally {
    busy.value = null;
  }
};

const openDialog = () => {
  failure.value = null;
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
  <TextPage :title="t('account.title')">
    <dl v-if="user" class="space-y-1">
      <template v-if="user.username">
        <dt class="text-sm text-toned">{{ t("account.username") }}</dt>
        <dd class="wrap-anywhere font-medium text-highlighted">{{ user.username }}</dd>
      </template>
      <template v-else>
        <dt class="text-sm text-toned">{{ t("account.name") }}</dt>
        <dd class="mb-3 wrap-anywhere font-medium text-highlighted">{{ user.name }}</dd>
        <dt class="text-sm text-toned">{{ t("account.email") }}</dt>
        <dd class="wrap-anywhere font-medium text-highlighted">{{ user.email }}</dd>
      </template>
    </dl>
    <p v-if="failure && !isAsking" role="alert" class="text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ say(failure) }}</p>

    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("ui.language") }}</h2>
      <LanguageSelect class="max-w-40" />
    </section>

    <UsageSection />

    <section>
      <h2 class="mb-1 font-semibold text-highlighted">{{ t("account.download") }}</h2>
      <p class="mb-3 text-toned">
        {{ t("account.downloadHelp") }}
      </p>
      <Button variant="secondary" :disabled="busy !== null" @click="run('export', exportData)">
        {{ busy === "export" ? t("account.preparing") : t("account.downloadButton") }}
      </Button>
    </section>

    <section>
      <h2 class="mb-1 font-semibold text-highlighted">{{ t("account.delete") }}</h2>
      <p class="mb-3 text-toned">
        {{ t("account.deleteHelp") }}
      </p>
      <Button variant="secondary" :disabled="busy !== null || !user" @click="openDialog">
        {{ t("account.deleteButton") }}
      </Button>
    </section>

    <Dialog :open="isAsking" :title="t('account.deleteTitle')" @close="isAsking = false">
      <form @submit.prevent="remove">
        <p class="mb-4 text-toned">{{ t("account.deleteWarning") }}</p>
        <Field :label="t('account.typeToConfirm', { name: knownAs })">
          <Input v-model="typed" type="text" autocomplete="off" autofocus />
        </Field>
        <p v-if="failure" role="alert" class="mt-2 text-sm text-error-700 dark:text-error-400">{{ say(failure) }}</p>
        <div class="mt-4 flex justify-end gap-2">
          <Button type="button" variant="ghost" @click="isAsking = false">{{ t("ui.cancel") }}</Button>
          <Button type="submit" :disabled="!isConfirmed || busy !== null">{{ t("account.deleteButton") }}</Button>
        </div>
      </form>
    </Dialog>
  </TextPage>
</template>
