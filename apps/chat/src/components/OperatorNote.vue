<script setup lang="ts">
import { OPERATOR } from "../lib/operator";
</script>

<template>
  <section>
    <h2 class="mb-2 font-semibold">Contact</h2>
    <p v-if="OPERATOR.name && OPERATOR.contact">
      {{ OPERATOR.name }} runs this site. Contact: {{ OPERATOR.contact }}
    </p>
    <p v-else class="text-ink-muted">The operator has not added their contact details yet.</p>
  </section>
</template>
