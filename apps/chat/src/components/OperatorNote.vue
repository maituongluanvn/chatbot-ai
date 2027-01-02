<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { OPERATOR } from "../lib/operator";

const { t } = useI18n();
</script>

<template>
  <section>
    <h2 class="mb-2 font-semibold text-highlighted">{{ t("page.contact") }}</h2>
    <p v-if="OPERATOR.name && OPERATOR.contact">
      {{ t("page.operator", { name: OPERATOR.name, contact: OPERATOR.contact }) }}
    </p>
    <p v-else class="text-toned">{{ t("page.noOperator") }}</p>
  </section>
</template>
