<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import { type KnowledgeBase, MAX_KNOWLEDGE_BASE_NAME } from "@chatbot-ai/shared";
import { Button, Dialog, Field, Input, LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { fetchKnowledgeBases, postKnowledgeBase } from "../lib/api";

const { t } = useI18n();
const say = useText();
const router = useRouter();

const bases = ref<KnowledgeBase[]>([]);
const limit = ref(0);
const status = ref<"loading" | "ready" | "error">("loading");

async function load() {
  status.value = "loading";
  try {
    const list = await fetchKnowledgeBases();
    bases.value = list.knowledgeBases;
    limit.value = list.limits.knowledgeBases;
    status.value = "ready";
  } catch {
    status.value = "error";
  }
}
onMounted(load);

const isCreating = ref(false);
const name = ref("");
const isSaving = ref(false);
const failure = ref<Text | null>(null);

const openDialog = () => {
  name.value = "";
  failure.value = null;
  isCreating.value = true;
};

const submit = async () => {
  if (!name.value.trim() || isSaving.value) return;
  isSaving.value = true;
  failure.value = null;
  try {
    const base = await postKnowledgeBase(name.value.trim());
    isCreating.value = false;
    await router.push(`/knowledge/${base.id}`);
  } catch (error) {
    failure.value = error instanceof LocalError ? error.text : { key: "knowledge.createFailed" };
  } finally {
    isSaving.value = false;
  }
};

const loadStatus = computed(() => (status.value === "loading" ? "loading" : status.value));
</script>

<template>
  <main class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <p class="max-w-prose text-ink-muted">{{ t("knowledge.help") }}</p>
        <Button size="sm" @click="openDialog">{{ t("knowledge.new") }}</Button>
      </div>

      <LoadState
        :status="loadStatus"
        :error="t('knowledge.loadFailed')"
        :empty="bases.length === 0 ? t('knowledge.empty') : undefined"
        @retry="load"
      >
        <p class="text-sm text-ink-muted">
          {{ t("knowledge.count", { count: bases.length, max: limit }) }}
        </p>
        <ul class="divide-y divide-hairline border-y border-hairline">
          <li v-for="base in bases" :key="base.id">
            <RouterLink
              :to="`/knowledge/${base.id}`"
              class="flex items-center gap-3 py-3 text-ink hover:underline focus-visible:outline-2 focus-visible:outline-focus"
            >
              <span class="min-w-0 flex-1 truncate font-medium" :title="base.name">
                {{ base.name }}
              </span>
              <span class="shrink-0 text-sm text-ink-muted">
                {{ t("knowledge.documentsCount", { count: base.documentCount }) }}
              </span>
            </RouterLink>
          </li>
        </ul>
      </LoadState>
    </div>

    <Dialog :open="isCreating" :title="t('knowledge.newTitle')" @close="isCreating = false">
      <form class="space-y-4" @submit.prevent="submit">
        <Field :label="t('knowledge.name')">
          <Input v-model="name" :maxlength="MAX_KNOWLEDGE_BASE_NAME" required autofocus />
        </Field>
        <p v-if="failure" role="alert" class="text-sm text-danger">{{ say(failure) }}</p>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" @click="isCreating = false">
            {{ t("ui.cancel") }}
          </Button>
          <Button type="submit" size="sm" :disabled="!name.trim() || isSaving">
            {{ t("knowledge.create") }}
          </Button>
        </div>
      </form>
    </Dialog>
  </main>
</template>
