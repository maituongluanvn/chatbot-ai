import type { FileLimits, ModelOption } from "@chatbot-ai/shared";
import { ref } from "vue";
import { fetchModels } from "./api";

const models = ref<ModelOption[]>([]);
/** For early messages only. The server checks the real limits. */
const limits = ref<FileLimits>({ maxFileMb: 10, maxFilesPerMessage: 5 });

/** The enabled models. Load them again when a chat opens, because an admin can change them. */
export const useModels = () => ({
  models,
  limits,
  async load() {
    // Without the list the picker stays hidden, and the server still picks the model.
    const result = await fetchModels().catch(() => null);
    if (!result) return;
    models.value = result.models;
    limits.value = result.files;
  },
});
