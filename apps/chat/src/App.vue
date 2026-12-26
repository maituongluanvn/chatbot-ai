<script setup lang="ts">
import { Button, Card, TopBar } from "@chatbot-ai/ui/components";
import { onMounted, ref } from "vue";

interface HealthResponse {
  status: string;
  version: string;
  environment: string;
  database: string;
}

const health = ref<HealthResponse | null>(null);
const error = ref<string | null>(null);
const loading = ref(true);

onMounted(async () => {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) throw new Error("Health check failed");
    health.value = await response.json();
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Unknown error";
  } finally {
    loading.value = false;
  }
});
</script>

<template>
  <div class="min-h-screen bg-surface">
    <TopBar title="Chat" />
    <div class="p-4">
      <Card class="mb-4">
        <div class="p-4">
          <h2 class="text-lg font-semibold mb-4 text-ink">Model Information</h2>
          <div v-if="loading" class="text-ink-muted">Loading...</div>
          <div v-else-if="error" class="text-red-600">{{ error }}</div>
          <div v-else-if="health" class="space-y-2 text-sm">
            <p><span class="font-semibold text-ink">Status:</span> {{ health.status }}</p>
            <p><span class="font-semibold text-ink">Version:</span> {{ health.version }}</p>
            <p><span class="font-semibold text-ink">Environment:</span> {{ health.environment }}</p>
            <p><span class="font-semibold text-ink">Database:</span> {{ health.database }}</p>
          </div>
        </div>
      </Card>

      <Card class="p-4">
        <h2 class="text-lg font-semibold mb-4 text-ink">Test Prompt</h2>
        <div class="space-y-3">
          <input
            type="text"
            placeholder="Enter a test prompt..."
            class="w-full px-3 py-2 border rounded-md bg-surface border-border text-ink focus:outline-none focus:ring-2 focus:ring-primary"
          />
          <Button class="w-full">Send</Button>
        </div>
      </Card>
    </div>
  </div>
</template>
