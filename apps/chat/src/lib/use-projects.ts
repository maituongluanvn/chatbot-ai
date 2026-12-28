import type { Project, UpdateProject } from "@chatbot-ai/shared";
import { computed, ref } from "vue";
import { deleteProject, fetchProjects, patchProject, postProject } from "./api";
import { useConversations } from "./use-conversations";

// One list for the whole app. Signing out reloads the page, which clears it.
const byId = ref(new Map<string, Project>());
const status = ref<"idle" | "loading" | "ready" | "error">("idle");

async function load() {
  if (status.value === "loading") return;
  status.value = "loading";
  try {
    byId.value = new Map((await fetchProjects()).map((project) => [project.id, project]));
    status.value = "ready";
  } catch {
    status.value = "error";
  }
}

async function create(name: string): Promise<Project> {
  const project = await postProject(name);
  byId.value.set(project.id, project);
  return project;
}

/** Returns the project with its instructions. */
async function update(id: string, change: UpdateProject) {
  const { instructions, ...project } = await patchProject(id, change);
  byId.value.set(id, project);
  return { ...project, instructions };
}

async function remove(id: string, chats: "move-out" | "delete") {
  await deleteProject(id, chats);
  byId.value.delete(id);
  useConversations().forgetProject(id, chats);
}

const sorted = computed(() =>
  [...byId.value.values()].sort(
    (a, b) => b.updatedAt - a.updatedAt || a.name.localeCompare(b.name),
  ),
);

export const useProjects = () => ({
  /** Not archived. */
  active: computed(() => sorted.value.filter(({ archivedAt }) => archivedAt === null)),
  archived: computed(() => sorted.value.filter(({ archivedAt }) => archivedAt !== null)),
  status,
  find: (id: string | null) => (id ? byId.value.get(id) : undefined),
  /** Loads once, unless asked again. */
  ensure: () => (status.value === "idle" ? load() : Promise.resolve()),
  load,
  create,
  update,
  remove,
});
