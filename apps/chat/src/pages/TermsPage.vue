<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { LanguageSelect } from "@chatbot-ai/ui/components";
import OperatorNote from "../components/OperatorNote.vue";
import TextPage from "../components/TextPage.vue";

const { t } = useI18n();
</script>

<template>
  <TextPage :title="t('terms.title')">
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("terms.service") }}</h2>
      <p>{{ t("terms.serviceText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("terms.wrong") }}</h2>
      <p>{{ t("terms.wrongText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("terms.forbidden") }}</h2>
      <ul class="list-disc space-y-1 pl-6">
        <li>{{ t("terms.law") }}</li>
        <li>{{ t("terms.harass") }}</li>
        <li>{{ t("terms.minors") }}</li>
        <li>{{ t("terms.attack") }}</li>
        <li>{{ t("terms.upload") }}</li>
      </ul>
      <p class="mt-2">{{ t("terms.suspended") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("terms.content") }}</h2>
      <i18n-t keypath="terms.contentText" tag="p" scope="global">
        <template #privacy>
          <RouterLink
            to="/privacy"
            class="text-primary-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
          >
            {{ t("terms.privacy") }}
          </RouterLink>
        </template>
      </i18n-t>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("terms.leaving") }}</h2>
      <p>{{ t("terms.leavingText") }}</p>
    </section>
    <OperatorNote />
    <LanguageSelect class="max-w-40" />
  </TextPage>
</template>
