import type { AdminModel, CreateModel, UpdateModel } from "@chatbot-ai/shared/admin";
import { ref } from "vue";
import { fetchModels, messageOf, patchModel, patchSettings, postModel, testModel } from "./api";

export function useModels() {
  const models = ref<AdminModel[]>([]);
  const status = ref<"loading" | "ready" | "error">("loading");
  const error = ref<string | null>(null);
  /** The model with an action in progress, and which action. */
  const busy = ref<{ id: string; action: "test" | "change" } | null>(null);

  async function load() {
    status.value = "loading";
    error.value = null;
    try {
      models.value = await fetchModels();
      status.value = "ready";
    } catch (cause) {
      error.value = messageOf(cause);
      status.value = "error";
    }
  }

  async function run(id: string, action: "test" | "change", change: () => Promise<unknown>) {
    busy.value = { id, action };
    error.value = null;
    try {
      await change();
      models.value = await fetchModels();
    } catch (cause) {
      error.value = messageOf(cause);
    } finally {
      busy.value = null;
    }
  }

  return {
    models,
    status,
    error,
    busy,
    load,
    test: (id: string) => run(id, "test", () => testModel(id)),
    setEnabled: (id: string, enabled: boolean) =>
      run(id, "change", () => patchModel(id, { enabled })),
    setDefault: (id: string) => run(id, "change", () => patchSettings({ defaultModelId: id })),
    /** These two throw, so that the form can stay open and show why. */
    async add(model: CreateModel) {
      await postModel(model);
      models.value = await fetchModels();
    },
    async edit(id: string, change: UpdateModel) {
      await patchModel(id, change);
      models.value = await fetchModels();
    },
  };
}
