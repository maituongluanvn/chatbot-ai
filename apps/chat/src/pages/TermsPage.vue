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
      <h2 class="mb-2 font-medium">{{ t("terms.service") }}</h2>
      <p>{{ t("terms.serviceText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-medium">{{ t("terms.wrong") }}</h2>
      <p>{{ t("terms.wrongText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-medium">{{ t("terms.forbidden") }}</h2>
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
      <h2 class="mb-2 font-medium">{{ t("terms.content") }}</h2>
      <i18n-t keypath="terms.contentText" tag="p" scope="global">
        <template #privacy>
          <RouterLink to="/privacy" class="text-link underline">{{ t("terms.privacy") }}</RouterLink>
        </template>
      </i18n-t>
    </section>
    <section>
      <h2 class="mb-2 font-medium">{{ t("terms.leaving") }}</h2>
      <p>{{ t("terms.leavingText") }}</p>
    </section>
    <OperatorNote />
    <LanguageSelect class="max-w-40" />
  </TextPage>
</template>
