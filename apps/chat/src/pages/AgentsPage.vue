<script setup lang="ts">
import { useI18n } from "@chatbot-ai/i18n";
import { type Agent, type CreateAgent, MAX_AGENT_NAME_LENGTH } from "@chatbot-ai/shared";
import { Button, Card, ConfirmDialog, LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import AgentDialog from "../components/AgentDialog.vue";
import TopicIcon from "../components/TopicIcon.vue";
import { AGENT_TEMPLATES, fromTemplate } from "../lib/agent-templates";
import { useAgents } from "../lib/use-agents";
import { useConversations } from "../lib/use-conversations";
import { useModels } from "../lib/use-models";

const { t } = useI18n();
const router = useRouter();
const { agents, status, load, create, update, remove } = useAgents();
const { create: createChat } = useConversations();
const { models, load: loadModels } = useModels();

onMounted(() => {
  void load();
  void loadModels();
});

/** Null while closed. An agent of null makes a new one, from `initial` if given. */
const editing = ref<{ agent: Agent | null; initial?: CreateAgent } | null>(null);
const deleting = ref<Agent | null>(null);
const busy = ref<string | null>(null);
/** The key of the sentence for the change that failed. */
const failure = ref("");

const modelOf = (agent: Agent) =>
  agent.modelId ? models.value.find(({ id }) => id === agent.modelId)?.label : undefined;

const save = (input: CreateAgent) => {
  const agent = editing.value?.agent;
  return agent ? update(agent.id, input) : create(input);
};

const templates = computed(() =>
  AGENT_TEMPLATES.map((template) => ({ id: template.id, agent: fromTemplate(template, t) })),
);

/** A new agent with the same fields. A model that is no longer offered falls back to the default. */
const duplicate = async (agent: Agent) => {
  busy.value = agent.id;
  failure.value = "";
  try {
    const isOffered = models.value.some(({ id }) => id === agent.modelId);
    await create({
      name: t("agents.copyName", { name: agent.name }).slice(0, MAX_AGENT_NAME_LENGTH),
      icon: agent.icon,
      description: agent.description,
      instructions: agent.instructions,
      starters: agent.starters,
      modelId: isOffered ? agent.modelId : null,
    });
  } catch {
    failure.value = "agents.duplicateFailed";
  } finally {
    busy.value = null;
  }
};

const startChat = async (agent: Agent) => {
  busy.value = agent.id;
  failure.value = "";
  try {
    await router.push(`/c/${await createChat({ agentId: agent.id })}`);
  } catch {
    failure.value = "agents.startFailed";
  } finally {
    busy.value = null;
  }
};

const confirmDelete = async () => {
  const agent = deleting.value;
  if (!agent) return;
  busy.value = agent.id;
  failure.value = "";
  try {
    await remove(agent.id);
    deleting.value = null;
  } catch {
    failure.value = "agents.deleteFailed";
  } finally {
    busy.value = null;
  }
};

const loadStatus = computed(() => (status.value === "idle" ? "loading" : status.value));
</script>

<template>
  <main class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <p class="max-w-prose text-toned">{{ t("agents.help") }}</p>
        <Button size="sm" @click="editing = { agent: null }">{{ t("agents.new") }}</Button>
      </div>

      <p v-if="failure && !deleting" role="alert" class="text-sm text-error-700 wrap-anywhere dark:text-error-400">{{ t(failure) }}</p>

      <LoadState
        :status="loadStatus"
        :error="t('agents.loadFailed')"
        :empty="agents.length === 0 ? t('agents.empty') : undefined"
        @retry="load"
      >
        <ul class="divide-y divide-default overflow-hidden rounded-lg border border-default bg-default">
          <li v-for="agent in agents" :key="agent.id" class="flex flex-wrap items-center gap-x-3 gap-y-2 p-3">
            <TopicIcon :topic="agent.icon" />
            <div class="min-w-0 flex-1 basis-56">
              <h2 class="truncate font-medium text-highlighted" :title="agent.name">{{ agent.name }}</h2>
              <p v-if="agent.description" class="truncate text-sm text-toned" :title="agent.description">
                {{ agent.description }}
              </p>
              <p v-if="modelOf(agent)" class="text-sm text-toned">
                {{ t("agents.usesModel", { model: modelOf(agent) ?? "" }) }}
              </p>
            </div>
            <div class="flex flex-wrap gap-1">
              <Button
                variant="secondary"
                size="sm"
                :disabled="busy !== null"
                :aria-label="t('agents.chatNamed', { name: agent.name })"
                @click="startChat(agent)"
              >
                {{ t("agents.chat") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :aria-label="t('agents.editNamed', { name: agent.name })"
                @click="editing = { agent }"
              >
                {{ t("agents.edit") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :disabled="busy !== null"
                :aria-label="t('agents.duplicateNamed', { name: agent.name })"
                @click="duplicate(agent)"
              >
                {{ t("agents.duplicate") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :aria-label="t('agents.deleteNamed', { name: agent.name })"
                @click="failure = ''; deleting = agent"
              >
                {{ t("agents.delete") }}
              </Button>
            </div>
          </li>
        </ul>
      </LoadState>

      <section aria-labelledby="agent-templates" class="space-y-3">
        <div>
          <h2 id="agent-templates" class="font-semibold text-highlighted">{{ t("agents.templates") }}</h2>
          <p class="text-sm text-toned">{{ t("agents.templatesHelp") }}</p>
        </div>
        <ul class="grid gap-3 sm:grid-cols-2">
          <li v-for="template in templates" :key="template.id" class="h-full">
            <Card class="h-full">
              <div class="flex items-start gap-3">
                <TopicIcon :topic="template.agent.icon" />
                <div class="min-w-0 flex-1">
                  <h3 class="font-medium text-highlighted">{{ template.agent.name }}</h3>
                  <p class="text-sm text-toned">{{ template.agent.description }}</p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  class="shrink-0"
                  :aria-label="t('agents.useTemplateNamed', { name: template.agent.name })"
                  @click="editing = { agent: null, initial: template.agent }"
                >
                  {{ t("agents.useTemplate") }}
                </Button>
              </div>
            </Card>
          </li>
        </ul>
      </section>
    </div>

    <AgentDialog
      :open="editing !== null"
      :agent="editing?.agent ?? null"
      :initial="editing?.initial ?? null"
      :save="save"
      @close="editing = null"
    />

    <ConfirmDialog
      :open="deleting !== null"
      :title="t('agents.deleteTitle')"
      :confirm-label="t('agents.delete')"
      :busy="busy !== null"
      @close="deleting = null"
      @confirm="confirmDelete"
    >
      <p class="wrap-anywhere">{{ t("agents.deleteWarning", { name: deleting?.name ?? "" }) }}</p>
      <p v-if="failure" role="alert" class="text-sm text-error-700 dark:text-error-400">{{ t(failure) }}</p>
    </ConfirmDialog>
  </main>
</template>
