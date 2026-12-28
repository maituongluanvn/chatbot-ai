import { LocalError } from "@chatbot-ai/i18n";
import {
  type Conversation,
  type ConversationPage,
  ConversationPageSchema,
  ConversationSchema,
  ErrorSchema,
  type FileInfo,
  FileInfoSchema,
  type FileLimits,
  type ModelOption,
  ModelOptionsSchema,
  type SignInOptions,
  SignInOptionsSchema,
  type UpdateConversation,
} from "@chatbot-ai/shared";
import { goToSignIn } from "./auth";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
  });
  if (response.status === 401) goToSignIn();
  return response;
}

async function read(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function fetchConversations(cursor: string | null, q = ""): Promise<ConversationPage> {
  const params = new URLSearchParams({ ...(cursor && { cursor }), ...(q && { q }) });
  const query = params.size > 0 ? `?${params}` : "";
  return ConversationPageSchema.parse(await read(await call(`/conversations${query}`)));
}

export async function fetchConversation(id: string): Promise<Conversation> {
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`)));
}

export async function fetchSignInOptions(): Promise<SignInOptions> {
  return SignInOptionsSchema.parse(await read(await call("/sign-in-options")));
}

/** Throws a LocalError, whose sentence can be shown to the user. */
async function expectOk(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = ErrorSchema.safeParse(await response.json().catch(() => undefined));
  throw new LocalError(body.success ? { raw: body.data.error } : { key: "errors.generic" });
}

const offline = () => {
  throw new LocalError({ key: "errors.noAnswer" });
};

/** Saves the file through a link, as a click on one would. */
export async function exportData(): Promise<void> {
  const response = await expectOk(await call("/account/export").catch(offline));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "my-chat-data.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function deleteAccount(email: string): Promise<void> {
  const init = { method: "DELETE", body: JSON.stringify({ email }) };
  await expectOk(await call("/account", init).catch(offline));
}

export async function fetchModels(): Promise<{ models: ModelOption[]; files: FileLimits }> {
  return ModelOptionsSchema.parse(await read(await call("/models")));
}

export const fileUrl = (id: string): string => `/api/files/${encodeURIComponent(id)}`;

/** Uses XMLHttpRequest, because fetch does not report the progress of an upload. */
export function uploadFile(
  conversationId: string,
  file: File,
  { signal, onProgress }: { signal: AbortSignal; onProgress: (part: number) => void },
): Promise<FileInfo> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = (message?: string) =>
      reject(new LocalError(message ? { raw: message } : { key: "errors.uploadFailed" }));
    request.open(
      "POST",
      `/api/conversations/${conversationId}/files?name=${encodeURIComponent(file.name)}`,
    );
    request.responseType = "json";
    request.setRequestHeader("Content-Type", "application/octet-stream");
    request.upload.onprogress = ({ loaded, total }) => onProgress(total ? loaded / total : 0);
    request.onerror = () => fail();
    request.onabort = () => fail();
    request.onload = () => {
      if (request.status === 401) goToSignIn();
      const info = FileInfoSchema.safeParse(request.response);
      if (request.status === 201 && info.success) return resolve(info.data);
      const refusal = ErrorSchema.safeParse(request.response);
      const isExplained = request.status >= 400 && request.status < 500 && request.status !== 404;
      fail(isExplained && refusal.success ? refusal.data.error : undefined);
    };
    signal.addEventListener("abort", () => request.abort());
    if (signal.aborted) return fail();
    request.send(file);
  });
}

export async function deleteFile(id: string): Promise<void> {
  await call(`/files/${id}`, { method: "DELETE" });
}

export async function postConversation(): Promise<Conversation> {
  return ConversationSchema.parse(
    await read(await call("/conversations", { method: "POST", body: "{}" })),
  );
}

export async function patchConversation(
  id: string,
  change: UpdateConversation,
): Promise<Conversation> {
  const init = { method: "PATCH", body: JSON.stringify(change) };
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`, init)));
}

export async function deleteConversation(id: string): Promise<void> {
  const response = await call(`/conversations/${id}`, { method: "DELETE" });
  // Another tab may have deleted it already.
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
}
