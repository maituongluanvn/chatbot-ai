<script setup lang="ts">
import { LocalError, type Text, useI18n, useText } from "@chatbot-ai/i18n";
import {
  type KnowledgeBaseDetail,
  type KnowledgeDocument,
  MAX_KNOWLEDGE_BASE_NAME,
} from "@chatbot-ai/shared";
import { Button, ConfirmDialog, Dialog, Field, Input, LoadState } from "@chatbot-ai/ui/components";
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import {
  deleteDocument,
  deleteKnowledgeBase,
  fetchKnowledgeBase,
  patchKnowledgeBase,
  retryDocument,
  uploadDocument,
} from "../lib/api";

const props = defineProps<{ id: string }>();
const { t } = useI18n();
const say = useText();
const router = useRouter();

const base = ref<KnowledgeBaseDetail | null>(null);
const status = ref<"loading" | "ready" | "error">("loading");
const failure = ref<Text | null>(null);

async function load() {
  status.value = "loading";
  try {
    base.value = await fetchKnowledgeBase(props.id);
    status.value = "ready";
    schedulePoll();
  } catch {
    status.value = "error";
  }
}

/** While a document is waiting or indexing, ask again every two seconds. */
let timer: ReturnType<typeof setInterval> | null = null;
const isIndexing = (document: KnowledgeDocument) =>
  document.status === "waiting" || document.status === "indexing";

function stopPoll() {
  if (timer) clearInterval(timer);
  timer = null;
}

function schedulePoll() {
  const busy = base.value?.documents.some(isIndexing) ?? false;
  if (!busy) return stopPoll();
  if (timer) return;
  timer = setInterval(async () => {
    try {
      base.value = await fetchKnowledgeBase(props.id);
      if (!(base.value.documents.some(isIndexing) ?? false)) stopPoll();
    } catch {
      stopPoll();
    }
  }, 2_000);
}

onMounted(load);
onUnmounted(stopPoll);

const busy = ref<string | null>(null);

const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const uploadFailure = ref<Text | null>(null);

const pickFile = () => fileInput.value?.click();

const upload = async (event: Event) => {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  uploading.value = true;
  uploadFailure.value = null;
  try {
    const document = await uploadDocument(props.id, file);
    base.value?.documents.push(document);
    schedulePoll();
  } catch (error) {
    uploadFailure.value =
      error instanceof LocalError ? error.text : { key: "knowledge.uploadFailed" };
  } finally {
    uploading.value = false;
    input.value = "";
  }
};

const isRenaming = ref(false);
const name = ref("");
const renameFailure = ref<Text | null>(null);

const openRename = () => {
  name.value = base.value?.name ?? "";
  renameFailure.value = null;
  isRenaming.value = true;
};

const rename = async () => {
  if (!name.value.trim() || busy.value) return;
  busy.value = "rename";
  renameFailure.value = null;
  try {
    await patchKnowledgeBase(props.id, name.value.trim());
    await load();
    isRenaming.value = false;
  } catch (error) {
    renameFailure.value =
      error instanceof LocalError ? error.text : { key: "knowledge.saveFailed" };
  } finally {
    busy.value = null;
  }
};

const isDeleting = ref(false);
const deleteFailure = ref<Text | null>(null);

const confirmDeleteBase = async () => {
  busy.value = "delete";
  deleteFailure.value = null;
  try {
    await deleteKnowledgeBase(props.id);
    isDeleting.value = false;
    await router.push("/knowledge");
  } catch (error) {
    deleteFailure.value =
      error instanceof LocalError ? error.text : { key: "knowledge.deleteFailed" };
  } finally {
    busy.value = null;
  }
};

const deletingDocument = ref<KnowledgeDocument | null>(null);
const documentFailure = ref<Text | null>(null);

const confirmDeleteDocument = async () => {
  const document = deletingDocument.value;
  if (!document) return;
  busy.value = document.id;
  documentFailure.value = null;
  try {
    await deleteDocument(props.id, document.id);
    if (base.value) {
      base.value.documents = base.value.documents.filter(({ id }) => id !== document.id);
    }
    deletingDocument.value = null;
  } catch (error) {
    documentFailure.value =
      error instanceof LocalError ? error.text : { key: "knowledge.deleteDocumentFailed" };
  } finally {
    busy.value = null;
  }
};

const retry = async (document: KnowledgeDocument) => {
  busy.value = document.id;
  documentFailure.value = null;
  try {
    const waiting = await retryDocument(props.id, document.id);
    if (base.value) {
      base.value.documents = base.value.documents.map((row) =>
        row.id === document.id ? waiting : row,
      );
    }
    schedulePoll();
  } catch (error) {
    documentFailure.value =
      error instanceof LocalError ? error.text : { key: "knowledge.retryFailed" };
  } finally {
    busy.value = null;
  }
};

const sizeOf = (bytes: number) => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString()} KB`;
const loadStatus = computed(() => status.value);
</script>

<template>
  <main class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-6 px-4 py-6">
      <RouterLink
        to="/knowledge"
        class="text-sm text-link hover:underline focus-visible:outline-2 focus-visible:outline-focus"
      >
        {{ t("knowledge.back") }}
      </RouterLink>

      <LoadState :status="loadStatus" :error="t('knowledge.loadOneFailed')" @retry="load">
        <template v-if="base">
          <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div class="min-w-0">
              <h1 class="text-xl font-semibold text-ink wrap-anywhere">{{ base.name }}</h1>
              <p class="text-sm text-ink-muted">
                {{ t("knowledge.documentsCount", { count: base.documents.length }) }}
              </p>
            </div>
            <div class="flex gap-1">
              <Button variant="ghost" size="sm" :disabled="busy !== null" @click="openRename">
                {{ t("knowledge.rename") }}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                :disabled="busy !== null"
                @click="deleteFailure = null; isDeleting = true"
              >
                {{ t("knowledge.delete") }}
              </Button>
            </div>
          </div>

          <section aria-labelledby="documents-heading" class="space-y-3">
            <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
              <div>
                <h2 id="documents-heading" class="font-medium text-ink">
                  {{ t("knowledge.documents") }}
                </h2>
                <p class="text-sm text-ink-muted">{{ t("knowledge.uploadHint") }}</p>
              </div>
              <div>
                <input
                  ref="fileInput"
                  type="file"
                  class="sr-only"
                  accept=".pdf,.docx,.xlsx,.md,.txt,.csv"
                  :aria-label="t('knowledge.upload')"
                  @change="upload"
                />
                <Button size="sm" :disabled="uploading" @click="pickFile">
                  {{ uploading ? t("knowledge.uploading") : t("knowledge.upload") }}
                </Button>
              </div>
            </div>

            <p v-if="uploadFailure" role="alert" class="text-sm text-danger">{{ say(uploadFailure) }}</p>
            <p v-if="documentFailure" role="alert" class="text-sm text-danger">{{ say(documentFailure) }}</p>

            <p v-if="base.documents.length === 0" class="text-sm text-ink-muted">
              {{ t("knowledge.noDocuments") }}
            </p>
            <ul
              v-else
              class="divide-y divide-hairline border-y border-hairline"
              :aria-label="t('knowledge.documents')"
            >
              <li
                v-for="document in base.documents"
                :key="document.id"
                class="flex flex-wrap items-center gap-x-3 gap-y-2 py-3"
              >
                <div class="min-w-0 flex-1 basis-56">
                  <h3 class="truncate font-medium text-ink" :title="document.name">
                    {{ document.name }}
                  </h3>
                  <p class="text-sm text-ink-muted">
                    {{ sizeOf(document.size) }} · {{ t(`knowledge.status.${document.status}`) }}
                    <template v-if="document.status === 'ready'">
                      · {{ t("knowledge.passages", { count: document.chunks }) }}
                    </template>
                  </p>
                  <p v-if="document.error" role="alert" class="text-sm text-danger">
                    {{ document.error }}
                  </p>
                </div>
                <div class="flex gap-1">
                  <Button
                    v-if="document.status === 'failed'"
                    variant="secondary"
                    size="sm"
                    :disabled="busy !== null"
                    :aria-label="t('knowledge.retryNamed', { name: document.name })"
                    @click="retry(document)"
                  >
                    {{ t("knowledge.retry") }}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    :disabled="busy !== null"
                    :aria-label="t('knowledge.deleteNamed', { name: document.name })"
                    @click="documentFailure = null; deletingDocument = document"
                  >
                    {{ t("knowledge.delete") }}
                  </Button>
                </div>
              </li>
            </ul>
          </section>
        </template>
      </LoadState>
    </div>

    <Dialog :open="isRenaming" :title="t('knowledge.renameTitle')" @close="isRenaming = false">
      <form class="space-y-4" @submit.prevent="rename">
        <Field :label="t('knowledge.name')">
          <Input v-model="name" :maxlength="MAX_KNOWLEDGE_BASE_NAME" required autofocus />
        </Field>
        <p v-if="renameFailure" role="alert" class="text-sm text-danger">{{ say(renameFailure) }}</p>
        <div class="flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" @click="isRenaming = false">
            {{ t("ui.cancel") }}
          </Button>
          <Button type="submit" size="sm" :disabled="!name.trim() || busy !== null">
            {{ t("knowledge.save") }}
          </Button>
        </div>
      </form>
    </Dialog>

    <ConfirmDialog
      :open="isDeleting"
      :title="t('knowledge.deleteTitle')"
      :confirm-label="t('knowledge.delete')"
      :busy="busy !== null"
      @close="isDeleting = false"
      @confirm="confirmDeleteBase"
    >
      <p class="wrap-anywhere">
        {{ t("knowledge.deleteWarning", { name: base?.name ?? "" }) }}
      </p>
      <p v-if="deleteFailure" role="alert" class="text-sm text-danger">{{ say(deleteFailure) }}</p>
    </ConfirmDialog>

    <ConfirmDialog
      :open="deletingDocument !== null"
      :title="t('knowledge.deleteDocumentTitle')"
      :confirm-label="t('knowledge.delete')"
      :busy="busy !== null"
      @close="deletingDocument = null"
      @confirm="confirmDeleteDocument"
    >
      <p class="wrap-anywhere">
        {{ t("knowledge.deleteDocumentWarning", { name: deletingDocument?.name ?? "" }) }}
      </p>
      <p v-if="documentFailure" role="alert" class="text-sm text-danger">{{ say(documentFailure) }}</p>
    </ConfirmDialog>
  </main>
</template>
