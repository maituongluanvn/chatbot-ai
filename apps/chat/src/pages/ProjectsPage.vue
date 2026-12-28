<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import { MAX_PROJECT_NAME_LENGTH, type Project } from "@chatbot-ai/shared";
import { Button, Dialog, Field, Input, LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useProjects } from "../lib/use-projects";

const { t } = useI18n();
const say = useText();
const router = useRouter();
const { active, archived, status, load, create } = useProjects();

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
    const project = await create(name.value.trim());
    isCreating.value = false;
    await router.push(`/projects/${project.id}`);
  } catch (error) {
    failure.value = error instanceof LocalError ? error.text : { key: "projects.createFailed" };
  } finally {
    isSaving.value = false;
  }
};

const sections = computed(() =>
  [
    { key: "projects.active", projects: active.value },
    { key: "projects.archived", projects: archived.value },
  ].filter(({ projects }) => projects.length > 0),
);

const dateOf = (project: Project) =>
  new Date(project.updatedAt).toLocaleDateString(undefined, { dateStyle: "medium" });
const loadStatus = computed(() => (status.value === "idle" ? "loading" : status.value));
</script>

<template>
  <main class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <p class="max-w-prose text-ink-muted">{{ t("projects.help") }}</p>
        <Button size="sm" @click="openDialog">{{ t("projects.new") }}</Button>
      </div>

      <LoadState
        :status="loadStatus"
        :error="t('projects.loadFailed')"
        :empty="sections.length === 0 ? t('projects.empty') : undefined"
        @retry="load"
      >
        <section v-for="section in sections" :key="section.key" class="space-y-2" :aria-label="t(section.key)">
          <h2 class="font-medium text-ink-muted">{{ t(section.key) }}</h2>
          <ul class="divide-y divide-hairline border-y border-hairline">
            <li v-for="project in section.projects" :key="project.id">
              <RouterLink
                :to="`/projects/${project.id}`"
                class="flex items-center gap-3 py-3 text-ink hover:underline focus-visible:outline-2 focus-visible:outline-focus"
              >
                <span class="min-w-0 flex-1 truncate font-medium" :title="project.name">{{ project.name }}</span>
                <span class="shrink-0 text-sm text-ink-muted">{{ dateOf(project) }}</span>
              </RouterLink>
            </li>
          </ul>
        </section>
      </LoadState>
    </div>

    <Dialog :open="isCreating" :title="t('projects.newTitle')" @close="isCreating = false">
      <form class="space-y-4" @submit.prevent="submit">
        <Field :label="t('projects.name')">
          <Input v-model="name" :maxlength="MAX_PROJECT_NAME_LENGTH" required autofocus />
        </Field>
        <p v-if="failure" role="alert" class="text-sm text-danger">{{ say(failure) }}</p>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" @click="isCreating = false">{{ t("ui.cancel") }}</Button>
          <Button type="submit" size="sm" :disabled="!name.trim() || isSaving">{{ t("projects.create") }}</Button>
        </div>
      </form>
    </Dialog>
  </main>
</template>
