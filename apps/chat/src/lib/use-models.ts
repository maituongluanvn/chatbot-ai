import type { ModelOption } from "@chatbot-ai/shared";
import { ref } from "vue";
import { fetchModels } from "./api";

const models = ref<ModelOption[]>([]);

/** The enabled models. Load them again when a chat opens, because an admin can change them. */
export const useModels = () => ({
  models,
  async load() {
    // Without the list the picker stays hidden, and the server still picks the model.
    models.value = await fetchModels().catch(() => models.value);
  },
});
