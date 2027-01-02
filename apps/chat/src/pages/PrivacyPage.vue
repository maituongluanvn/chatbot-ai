<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { LanguageSelect } from "@chatbot-ai/ui/components";
import OperatorNote from "../components/OperatorNote.vue";
import TextPage from "../components/TextPage.vue";

const { t } = useI18n();
</script>

<template>
  <TextPage :title="t('privacy.title')">
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("privacy.stored") }}</h2>
      <ul class="list-disc space-y-1 pl-6">
        <li>{{ t("privacy.fromProvider") }}</li>
        <li>{{ t("privacy.fromAdmin") }}</li>
        <li>{{ t("privacy.chats") }}</li>
        <li>{{ t("privacy.usage") }}</li>
        <li>{{ t("privacy.signIns") }}</li>
        <li>{{ t("privacy.language") }}</li>
      </ul>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("privacy.receivers") }}</h2>
      <p>{{ t("privacy.receiversText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("privacy.readers") }}</h2>
      <p>{{ t("privacy.readersText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("privacy.cookies") }}</h2>
      <p>{{ t("privacy.cookiesText") }}</p>
    </section>
    <section>
      <h2 class="mb-2 font-semibold text-highlighted">{{ t("privacy.data") }}</h2>
      <p>{{ t("privacy.dataText") }}</p>
    </section>
    <OperatorNote />
    <LanguageSelect class="max-w-40" />
  </TextPage>
</template>
