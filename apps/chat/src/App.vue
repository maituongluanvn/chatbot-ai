<script setup lang="ts">
import { Button, Card, TopBar } from "@chatbot-ai/ui/components";
import { onMounted, ref } from "vue";
import { useRoute, useRouter } from "vue-router";

const router = useRouter();
const route = useRoute();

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

const startNewChat = async () => {
  try {
    const response = await fetch("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    if (!response.ok) throw new Error("Failed to create conversation");
    const { id } = await response.json();
    router.push(`/c/${id}`);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "Unknown error";
  }
};
</script>

<template>
  <div v-if="route.path === '/' && !route.params.id" class="min-h-screen bg-surface">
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
        <h2 class="text-lg font-semibold mb-4 text-ink">Start Chat</h2>
        <div class="space-y-3">
          <p class="text-sm text-ink-muted">Click below to start a new conversation</p>
          <Button @click="startNewChat" class="w-full">Start New Chat</Button>
        </div>
      </Card>
    </div>
  </div>
  <div v-else>
    <router-view :key="String(route.fullPath)" />
  </div>
</template>
