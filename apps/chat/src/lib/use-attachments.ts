import { LocalError, type Text } from "@chatbot-ai/i18n";
import { type FileInfo, isImage } from "@chatbot-ai/shared";
import { computed, onScopeDispose, reactive, ref } from "vue";
import { deleteFile, uploadFile } from "./api";
import { useModels } from "./use-models";

export interface Attachment {
  key: number;
  name: string;
  status: "uploading" | "ready" | "failed";
  /** From 0 to 1. The server still reads the file after 1. */
  progress: number;
  error: Text | null;
  info?: FileInfo;
  /** A local address, only for images. */
  preview?: string;
}

let nextKey = 0;

/** The files of the message that is being written. Each is uploaded as soon as it is added. */
export function useAttachments(conversationId: string) {
  const { limits } = useModels();
  const attachments = ref<Attachment[]>([]);
  const notice = ref<Text | null>(null);
  const sources = new Map<number, { file: File; abort: AbortController }>();
  // One at a time, because the Worker holds each upload in memory.
  let queue: Promise<void> = Promise.resolve();

  const upload = async (item: Attachment) => {
    const source = sources.get(item.key);
    if (!source) return;
    try {
      item.info = await uploadFile(conversationId, source.file, {
        signal: source.abort.signal,
        onProgress: (part) => {
          item.progress = part;
        },
      });
      item.status = "ready";
      // Removed after the server had stored it.
      if (source.abort.signal.aborted) await deleteFile(item.info.id).catch(() => undefined);
    } catch (error) {
      item.status = "failed";
      item.error = error instanceof LocalError ? error.text : { key: "errors.uploadFailed" };
    }
  };

  const start = (item: Attachment) => {
    Object.assign(item, { status: "uploading", progress: 0, error: null });
    queue = queue.then(() => upload(item));
  };

  const forget = (item: Attachment) => {
    if (item.preview) URL.revokeObjectURL(item.preview);
    sources.get(item.key)?.abort.abort();
    sources.delete(item.key);
  };

  const add = (files: Iterable<File>) => {
    notice.value = null;
    const { maxFileMb, maxFilesPerMessage } = limits.value;
    for (const file of files) {
      if (attachments.value.length >= maxFilesPerMessage) {
        notice.value = { key: "files.tooMany", params: { count: maxFilesPerMessage } };
        return;
      }
      if (file.size > maxFileMb * 1024 * 1024) {
        notice.value = { key: "files.tooLarge", params: { name: file.name, size: maxFileMb } };
        continue;
      }
      nextKey += 1;
      const item = reactive<Attachment>({
        key: nextKey,
        name: file.name,
        status: "uploading",
        progress: 0,
        error: null,
        preview: isImage(file.type) ? URL.createObjectURL(file) : undefined,
      });
      sources.set(item.key, { file, abort: new AbortController() });
      attachments.value.push(item);
      start(item);
    }
  };

  const remove = (item: Attachment) => {
    forget(item);
    attachments.value = attachments.value.filter(({ key }) => key !== item.key);
    notice.value = null;
    // If this fails, the daily job removes the file.
    if (item.info) void deleteFile(item.info.id).catch(() => undefined);
  };

  /** Files that are on the server already, of a message that it did not take. */
  const giveBack = (files: FileInfo[]) => {
    for (const info of files) {
      nextKey += 1;
      attachments.value.push({
        key: nextKey,
        name: info.name,
        status: "ready",
        progress: 1,
        error: null,
        info,
        preview: isImage(info.mime) ? `/api/files/${info.id}` : undefined,
      });
    }
  };

  /** After sending: the files belong to the message now. */
  const clear = () => {
    attachments.value.forEach(forget);
    attachments.value = [];
    notice.value = null;
  };
  onScopeDispose(clear);

  return {
    attachments,
    notice,
    add,
    remove,
    giveBack,
    retry: start,
    clear,
    ready: computed(() => attachments.value.flatMap(({ info }) => info ?? [])),
    isReady: computed(() => attachments.value.every(({ status }) => status === "ready")),
  };
}
