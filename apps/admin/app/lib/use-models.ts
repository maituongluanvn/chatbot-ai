import type { AdminModel, CreateModel, UpdateModel } from "@chatbot-ai/shared/admin";
import { ref } from "vue";
import {
  deleteModel,
  fetchModels,
  messageOf,
  patchModel,
  patchSettings,
  postModel,
  testAndSetDefault,
  testModel,
} from "./api";
import { isReady } from "./model-text";
import { say } from "./toast";

export function useModels() {
  const models = ref<AdminModel[]>([]);
  const status = ref<"loading" | "ready" | "error">("loading");
  const error = ref<string | null>(null);
  /** The model with an action in progress, and which action. */
  const busy = ref<{ id: string; action: "test" | "change" } | null>(null);
  /** How far "Test all" is, while it runs. */
  const progress = ref<{ done: number; total: number } | null>(null);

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

  /** Returns whether it worked. The list is read again either way: a failed test changes it. */
  async function run(id: string, action: "test" | "change", change: () => Promise<unknown>) {
    busy.value = { id, action };
    error.value = null;
    try {
      await change();
    } catch (cause) {
      error.value = messageOf(cause);
    }
    try {
      models.value = await fetchModels();
    } catch (cause) {
      error.value ??= messageOf(cause);
    }
    busy.value = null;
    return error.value === null;
  }

  const test = (id: string) => run(id, "test", () => testModel(id));

  /** One after the other, because some models allow few requests a minute. */
  async function testAll() {
    const ids = models.value.map(({ id }) => id);
    progress.value = { done: 0, total: ids.length };
    for (const id of ids) {
      if (!progress.value) return;
      if (!(await test(id))) break;
      if (progress.value) progress.value.done += 1;
    }
    if (progress.value && !error.value) say("Every model was tested.");
    progress.value = null;
  }
  const stopTests = () => {
    progress.value = null;
  };

  async function setDefault(model: AdminModel) {
    const { id, label } = model;
    const isDone = isReady(model)
      ? await run(id, "change", () => patchSettings({ defaultModelId: id }))
      : await run(id, "test", () => testAndSetDefault(id));
    if (isDone) say(`${label} is the default now. It answers the next message.`);
  }

  return {
    models,
    status,
    error,
    busy,
    progress,
    load,
    test,
    testAll,
    stopTests,
    setDefault,
    async setEnabled(id: string, enabled: boolean) {
      const isDone = await run(id, "change", () => patchModel(id, { enabled }));
      if (isDone) say(enabled ? "Enabled." : "Disabled.");
      return isDone;
    },
    /** These throw, so that their dialog can stay open and show why. */
    async add(model: CreateModel) {
      await postModel(model);
      models.value = await fetchModels();
      say(`${model.label} was added. Test it next.`);
    },
    async edit(id: string, change: UpdateModel) {
      await patchModel(id, change);
      models.value = await fetchModels();
      say("Saved.");
    },
    async remove(id: string) {
      await deleteModel(id);
      models.value = await fetchModels();
      say("Deleted.");
    },
  };
}
