<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import {
  type Conversation,
  MAX_MEMORY_LENGTH,
  MAX_PROJECT_INSTRUCTIONS_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  type Memory,
  type ProjectDetail,
} from "@chatbot-ai/shared";
import {
  Button,
  ConfirmDialog,
  Dialog,
  Field,
  Input,
  Tabs,
  Textarea,
} from "@chatbot-ai/ui/components";
import UCheckbox from "@nuxt/ui/components/Checkbox.vue";
import URadioGroup from "@nuxt/ui/components/RadioGroup.vue";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import TopicIcon from "../components/TopicIcon.vue";
import { deleteMemory, fetchMemories, fetchProject, patchMemory } from "../lib/api";
import { titleOf, useConversations } from "../lib/use-conversations";
import { useProjects } from "../lib/use-projects";

const props = defineProps<{ id: string }>();
const { t } = useI18n();
const say = useText();
const router = useRouter();
const conversations = useConversations();
const { update, remove } = useProjects();

const project = ref<ProjectDetail | null>(null);
const chats = ref<Conversation[]>([]);
const memories = ref<Memory[]>([]);
const status = ref<"loading" | "ready" | "missing" | "error">("loading");
const memoryStatus = ref<"loading" | "ready" | "error">("loading");

const load = async () => {
  status.value = "loading";
  memoryStatus.value = "loading";
  try {
    const [detail, list] = await Promise.all([
      fetchProject(props.id),
      conversations.inProject(props.id),
    ]);
    project.value = detail;
    chats.value = list;
    instructions.value = detail.instructions;
    status.value = "ready";
  } catch (error) {
    status.value = error instanceof Error && error.message === "HTTP 404" ? "missing" : "error";
    return;
  }
  await loadMemories();
};
onMounted(load);

/** Kept apart, so that a failure here does not hide the project and its chats. */
const loadMemories = async () => {
  memoryStatus.value = "loading";
  try {
    memories.value = await fetchMemories(props.id);
    memoryStatus.value = "ready";
  } catch {
    memoryStatus.value = "error";
  }
};

const tab = ref("chats");
const tabs = computed(() => [
  { value: "chats", label: t("projects.chats") },
  { value: "instructions", label: t("projects.instructions") },
  { value: "memory", label: t("projects.memory") },
  { value: "settings", label: t("projects.settings") },
]);

const isArchived = computed(() => project.value?.archivedAt != null);
const busy = ref<string | null>(null);
const failure = ref<Text | null>(null);
const saved = ref(false);

/** Runs one change at a time, and says why one failed. */
const run = async (kind: string, action: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = kind;
  failure.value = null;
  saved.value = false;
  try {
    await action();
  } catch (error) {
    failure.value = error instanceof LocalError ? error.text : { key: "projects.saveFailed" };
  } finally {
    busy.value = null;
  }
};

const startChat = () =>
  run("chat", async () => {
    await router.push(`/c/${await conversations.create({ projectId: props.id })}`);
  });

const instructions = ref("");
const saveInstructions = () =>
  run("instructions", async () => {
    project.value = await update(props.id, { instructions: instructions.value });
    instructions.value = project.value.instructions;
    saved.value = true;
  });

const setMemory = (usesMemory: boolean) =>
  run("memory", async () => {
    project.value = await update(props.id, { usesMemory });
  });
/** Flips at once, so the switch follows the click; a failed save puts it back. */
const setUsesMemory = (value: unknown) => {
  const next = value === true;
  const previous = project.value?.usesMemory ?? false;
  if (project.value) project.value = { ...project.value, usesMemory: next };
  void setMemory(next).then(() => {
    if (failure.value && project.value) {
      project.value = { ...project.value, usesMemory: previous };
    }
  });
};

const editingId = ref<string | null>(null);
const editText = ref("");
const startEdit = (memory: Memory) => {
  failure.value = null;
  editingId.value = memory.id;
  editText.value = memory.text;
};
const saveMemory = (id: string) =>
  run("memory-save", async () => {
    const memory = await patchMemory(props.id, id, editText.value);
    memories.value = memories.value.map((each) => (each.id === id ? memory : each));
    editingId.value = null;
  });

const memoryToDelete = ref<Memory | null>(null);
const confirmDeleteMemory = () =>
  run("memory-delete", async () => {
    const memory = memoryToDelete.value;
    if (!memory) return;
    try {
      await deleteMemory(props.id, memory.id);
      memories.value = memories.value.filter((each) => each.id !== memory.id);
      if (editingId.value === memory.id) editingId.value = null;
    } catch {
      memoryToDelete.value = null;
      failure.value = { key: "projects.memoryDeleteFailed" };
      return;
    }
    memoryToDelete.value = null;
  });

const isRenaming = ref(false);
const newName = ref("");
const openRename = () => {
  newName.value = project.value?.name ?? "";
  failure.value = null;
  isRenaming.value = true;
};
const saveName = () =>
  run("rename", async () => {
    project.value = await update(props.id, { name: newName.value.trim() });
    isRenaming.value = false;
  });

const setArchived = (archived: boolean) =>
  run("archive", async () => {
    project.value = await update(props.id, { archived });
  });

const isDeleting = ref(false);
const deleteChats = ref<"move-out" | "delete">("move-out");
const deleteChatOptions = computed(() => [
  { value: "move-out", label: t("projects.moveOut") },
  { value: "delete", label: t("projects.deleteChats") },
]);
const pickDeleteChats = (value: unknown) => {
  if (value === "move-out" || value === "delete") deleteChats.value = value;
};
const openDelete = () => {
  deleteChats.value = "move-out";
  failure.value = null;
  isDeleting.value = true;
};
const confirmDelete = () =>
  run("delete", async () => {
    await remove(props.id, deleteChats.value);
    isDeleting.value = false;
    await router.push("/projects");
  });

const dateOf = (conversation: Conversation) =>
  new Date(conversation.updatedAt).toLocaleDateString(undefined, { dateStyle: "medium" });
</script>

<template>
  <main class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <p v-if="status === 'loading'" role="status" class="text-toned">{{ t("ui.loading") }}</p>
      <div v-else-if="status === 'missing'" class="space-y-3">
        <p>{{ t("projects.notFound") }}</p>
        <RouterLink
          to="/projects"
          class="inline-block text-primary-700 underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:text-primary-400 dark:focus-visible:outline-primary-400"
        >
          {{ t("projects.back") }}
        </RouterLink>
      </div>
      <div v-else-if="status === 'error'" role="alert" class="space-y-2">
        <p class="text-sm text-error-700 dark:text-error-400">{{ t("projects.loadOneFailed") }}</p>
        <Button variant="ghost" size="sm" @click="load">{{ t("ui.tryAgain") }}</Button>
      </div>

      <template v-else-if="project">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="min-w-0 text-2xl font-bold text-highlighted wrap-anywhere">{{ project.name }}</h2>
          <Button v-if="!isArchived" size="sm" :disabled="busy !== null" @click="startChat">
            {{ t("projects.newChat") }}
          </Button>
        </div>
        <p v-if="isArchived" role="status" class="text-toned">{{ t("projects.isArchived") }}</p>
        <p v-if="failure && !isRenaming && !isDeleting" role="alert" class="text-sm text-error-700 wrap-anywhere dark:text-error-400">
          {{ say(failure) }}
        </p>

        <Tabs v-model="tab" :tabs="tabs" :label="t('projects.sections')" id-prefix="project" />

        <section v-if="tab === 'chats'" id="project-chats" role="tabpanel" aria-labelledby="project-tab-chats">
          <p v-if="chats.length === 0" class="text-toned">{{ t("projects.noChats") }}</p>
          <ul v-else class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default">
            <li v-for="item in chats" :key="item.id">
              <RouterLink
                :to="`/c/${item.id}`"
                class="flex items-center gap-2 px-3 py-3 text-default hover:bg-elevated hover:text-highlighted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-600 dark:focus-visible:outline-primary-400"
              >
                <TopicIcon :topic="item.icon" />
                <span class="min-w-0 flex-1 truncate">{{ titleOf(item) }}</span>
                <span class="shrink-0 text-sm text-toned">{{ dateOf(item) }}</span>
              </RouterLink>
            </li>
          </ul>
        </section>

        <section
          v-else-if="tab === 'instructions'"
          id="project-instructions"
          role="tabpanel"
          aria-labelledby="project-tab-instructions"
        >
          <form class="space-y-3" @submit.prevent="saveInstructions">
            <Field
              :label="t('projects.instructions')"
              :hint="t('projects.instructionsHint', { count: instructions.length, max: MAX_PROJECT_INSTRUCTIONS_LENGTH })"
            >
              <Textarea
                v-model="instructions"
                rows="10"
                :maxlength="MAX_PROJECT_INSTRUCTIONS_LENGTH"
                class="resize-y"
                @input="saved = false"
              />
            </Field>
            <div class="flex items-center justify-end gap-3">
              <p v-if="saved" role="status" class="text-sm text-toned">{{ t("projects.saved") }}</p>
              <Button
                type="submit"
                size="sm"
                :disabled="busy !== null || instructions.trim() === project.instructions"
              >
                {{ t("projects.saveInstructions") }}
              </Button>
            </div>
          </form>
        </section>

        <section
          v-else-if="tab === 'memory'"
          id="project-memory"
          role="tabpanel"
          aria-labelledby="project-tab-memory"
          class="space-y-4"
        >
          <UCheckbox
            :model-value="project.usesMemory"
            :label="t('projects.usesMemory')"
            :description="t('projects.usesMemoryHelp')"
            :disabled="busy !== null"
            @update:model-value="setUsesMemory"
          />
          <p v-if="!project.usesMemory" role="status" class="text-toned">
            {{ t("projects.usesMemoryOff") }}
          </p>

          <p v-if="memoryStatus === 'loading'" role="status" class="text-toned">
            {{ t("ui.loading") }}
          </p>
          <div v-else-if="memoryStatus === 'error'" role="alert" class="space-y-2">
            <p class="text-sm text-error-700 dark:text-error-400">{{ t("projects.memoryLoadFailed") }}</p>
            <Button variant="ghost" size="sm" @click="loadMemories">{{ t("ui.tryAgain") }}</Button>
          </div>
          <p v-else-if="memories.length === 0" class="text-toned">{{ t("projects.memoryEmpty") }}</p>
          <ul v-else class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default">
            <li v-for="memory in memories" :key="memory.id" class="p-3">
              <form v-if="editingId === memory.id" class="space-y-2" @submit.prevent="saveMemory(memory.id)">
                <Textarea
                  v-model="editText"
                  :aria-label="t('projects.memoryEdit')"
                  rows="2"
                  :maxlength="MAX_MEMORY_LENGTH"
                  class="resize-y"
                />
                <div class="flex justify-end gap-2">
                  <Button type="button" variant="ghost" size="sm" @click="editingId = null">
                    {{ t("ui.cancel") }}
                  </Button>
                  <Button type="submit" size="sm" :disabled="busy !== null || !editText.trim()">
                    {{ t("projects.memorySave") }}
                  </Button>
                </div>
              </form>
              <template v-else>
                <p class="wrap-anywhere">{{ memory.text }}</p>
                <div class="mt-2 flex gap-2">
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="busy !== null"
                    @click="startEdit(memory)"
                  >
                    {{ t("projects.memoryEdit") }}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="busy !== null"
                    @click="memoryToDelete = memory"
                  >
                    {{ t("projects.memoryDelete") }}
                  </Button>
                </div>
              </template>
            </li>
          </ul>
        </section>

        <section v-else id="project-settings" role="tabpanel" aria-labelledby="project-tab-settings" class="space-y-6">
          <div>
            <h3 class="mb-1 font-semibold text-highlighted">{{ t("projects.rename") }}</h3>
            <Button variant="secondary" size="sm" :disabled="busy !== null" @click="openRename">
              {{ t("projects.rename") }}
            </Button>
          </div>
          <div>
            <h3 class="mb-1 font-semibold text-highlighted">{{ isArchived ? t("projects.restore") : t("projects.archive") }}</h3>
            <p class="mb-3 text-toned">{{ isArchived ? t("projects.restoreHelp") : t("projects.archiveHelp") }}</p>
            <Button variant="secondary" size="sm" :disabled="busy !== null" @click="setArchived(!isArchived)">
              {{ isArchived ? t("projects.restore") : t("projects.archive") }}
            </Button>
          </div>
          <div>
            <h3 class="mb-1 font-semibold text-highlighted">{{ t("projects.delete") }}</h3>
            <p class="mb-3 text-toned">{{ t("projects.deleteHelp") }}</p>
            <Button variant="secondary" size="sm" :disabled="busy !== null" @click="openDelete">
              {{ t("projects.delete") }}
            </Button>
          </div>
        </section>
      </template>
    </div>

    <Dialog :open="isRenaming" :title="t('projects.renameTitle')" @close="isRenaming = false">
      <form class="space-y-4" @submit.prevent="saveName">
        <Field :label="t('projects.name')">
          <Input v-model="newName" :maxlength="MAX_PROJECT_NAME_LENGTH" required autofocus />
        </Field>
        <p v-if="failure" role="alert" class="text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ say(failure) }}</p>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" @click="isRenaming = false">{{ t("ui.cancel") }}</Button>
          <Button type="submit" size="sm" :disabled="!newName.trim() || busy !== null">{{ t("projects.save") }}</Button>
        </div>
      </form>
    </Dialog>

    <ConfirmDialog
      :open="memoryToDelete !== null"
      :title="t('projects.memoryDeleteTitle')"
      :confirm-label="t('projects.memoryDelete')"
      :busy="busy !== null"
      @close="memoryToDelete = null"
      @confirm="confirmDeleteMemory"
    >
      <p class="wrap-anywhere">{{ t("projects.memoryDeleteWarning") }}</p>
      <p class="mt-2 wrap-anywhere text-toned">{{ memoryToDelete?.text ?? "" }}</p>
    </ConfirmDialog>

    <ConfirmDialog
      :open="isDeleting"
      :title="t('projects.deleteTitle')"
      :confirm-label="t('projects.delete')"
      :busy="busy !== null"
      @close="isDeleting = false"
      @confirm="confirmDelete"
    >
      <p class="wrap-anywhere">{{ t("projects.deleteWarning", { name: project?.name ?? "" }) }}</p>
      <URadioGroup
        :model-value="deleteChats"
        :legend="t('projects.itsChats')"
        :items="deleteChatOptions"
        @update:model-value="pickDeleteChats"
      />
      <p v-if="failure" role="alert" class="text-sm text-error-700 dark:text-error-400">{{ say(failure) }}</p>
    </ConfirmDialog>
  </main>
</template>
