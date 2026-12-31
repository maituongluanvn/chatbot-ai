import type { Agent, CreateAgent, UpdateAgent } from "@chatbot-ai/shared";
import { deleteAgent, fetchAgents, patchAgent, postAgent } from "./api";
import { createCollection } from "./collection";

const collection = createCollection<Agent>(fetchAgents);

async function create(agent: CreateAgent): Promise<Agent> {
  const created = await postAgent(agent);
  collection.byId.value.set(created.id, created);
  return created;
}

async function update(id: string, change: UpdateAgent): Promise<Agent> {
  const updated = await patchAgent(id, change);
  collection.byId.value.set(id, updated);
  return updated;
}

async function remove(id: string) {
  await deleteAgent(id);
  collection.byId.value.delete(id);
}

/** The user's agents. A chat names its agent only while that still exists. */
export const useAgents = () => ({
  agents: collection.sorted,
  status: collection.status,
  find: collection.find,
  ensure: collection.ensure,
  load: collection.load,
  create,
  update,
  remove,
});
