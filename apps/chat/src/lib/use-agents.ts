import type { Agent, CreateAgent, UpdateAgent } from "@chatbot-ai/shared";
import { computed, ref } from "vue";
import { deleteAgent, fetchAgents, patchAgent, postAgent } from "./api";

// One list for the whole app. Signing out reloads the page, which clears it.
const byId = ref(new Map<string, Agent>());
const status = ref<"idle" | "loading" | "ready" | "error">("idle");

async function load() {
  if (status.value === "loading") return;
  status.value = "loading";
  try {
    byId.value = new Map((await fetchAgents()).map((agent) => [agent.id, agent]));
    status.value = "ready";
  } catch {
    status.value = "error";
  }
}

async function create(agent: CreateAgent): Promise<Agent> {
  const created = await postAgent(agent);
  byId.value.set(created.id, created);
  return created;
}

async function update(id: string, change: UpdateAgent): Promise<Agent> {
  const updated = await patchAgent(id, change);
  byId.value.set(id, updated);
  return updated;
}

async function remove(id: string) {
  await deleteAgent(id);
  byId.value.delete(id);
}

/** The user's agents. A chat names its agent only while that is not deleted. */
export const useAgents = () => ({
  agents: computed(() =>
    [...byId.value.values()].sort(
      (a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name),
    ),
  ),
  status,
  find: (id: string | null) => (id ? byId.value.get(id) : undefined),
  /** Loads once, unless asked again. */
  ensure: () => (status.value === "idle" ? load() : Promise.resolve()),
  load,
  create,
  update,
  remove,
});
