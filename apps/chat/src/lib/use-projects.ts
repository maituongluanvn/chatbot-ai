import type { Project, UpdateProject } from "@chatbot-ai/shared";
import { computed } from "vue";
import { deleteProject, fetchProjects, patchProject, postProject } from "./api";
import { createCollection } from "./collection";
import { useConversations } from "./use-conversations";

const collection = createCollection<Project>(fetchProjects);

async function create(name: string): Promise<Project> {
  const project = await postProject(name);
  collection.byId.value.set(project.id, project);
  return project;
}

/** Returns the project with its instructions. */
async function update(id: string, change: UpdateProject) {
  const { instructions, ...project } = await patchProject(id, change);
  collection.byId.value.set(id, project);
  return { ...project, instructions };
}

async function remove(id: string, chats: "move-out" | "delete") {
  await deleteProject(id, chats);
  collection.byId.value.delete(id);
  useConversations().forgetProject(id, chats);
}

export const useProjects = () => ({
  /** Not archived. */
  active: computed(() => collection.sorted.value.filter(({ archivedAt }) => archivedAt === null)),
  archived: computed(() => collection.sorted.value.filter(({ archivedAt }) => archivedAt !== null)),
  status: collection.status,
  find: collection.find,
  ensure: collection.ensure,
  load: collection.load,
  create,
  update,
  remove,
});
