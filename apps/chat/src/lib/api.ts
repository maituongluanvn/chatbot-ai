import { LocalError } from "@chatbot-ai/i18n";
import {
  type Agent,
  AgentListSchema,
  AgentSchema,
  type Conversation,
  type ConversationPage,
  ConversationPageSchema,
  ConversationSchema,
  type CreateAgent,
  ErrorSchema,
  type FileInfo,
  FileInfoSchema,
  type FileLimits,
  type Memory,
  MemoryListSchema,
  MemorySchema,
  type ModelOption,
  ModelOptionsSchema,
  type Project,
  type ProjectDetail,
  ProjectDetailSchema,
  ProjectListSchema,
  ProjectSchema,
  type SignInOptions,
  SignInOptionsSchema,
  type UpdateAgent,
  type UpdateConversation,
  type UpdateProject,
  type UserUsage,
  UserUsageSchema,
} from "@chatbot-ai/shared";
import { goToSignIn } from "./auth";

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const response = await fetch(`/api${path}`, {
    ...init,
    headers: init.body ? { "Content-Type": "application/json" } : undefined,
  }).catch(() => {
    throw new LocalError({ key: "errors.noAnswer" });
  });
  if (response.status === 401) goToSignIn();
  return response;
}

async function read(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

export async function fetchConversations(
  cursor: string | null,
  q = "",
  projectId?: string,
): Promise<ConversationPage> {
  const params = new URLSearchParams({
    ...(cursor && { cursor }),
    ...(q && { q }),
    ...(projectId && { projectId }),
  });
  const query = params.size > 0 ? `?${params}` : "";
  return ConversationPageSchema.parse(await read(await call(`/conversations${query}`)));
}

export async function fetchConversation(id: string): Promise<Conversation> {
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`)));
}

/** The signed-in user's own usage. */
export async function fetchUsage(): Promise<UserUsage> {
  return UserUsageSchema.parse(await read(await call("/usage")));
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

/** Sends a JSON body and parses the answer. Throws a LocalError when the server refuses. */
async function sendJson<T>(
  schema: { parse: (value: unknown) => T },
  method: string,
  path: string,
  body: unknown,
): Promise<T> {
  const response = await expectOk(await call(path, { method, body: JSON.stringify(body) }));
  return schema.parse(await response.json());
}

/** Another tab may have deleted it already. */
async function deleteIgnoringMissing(path: string): Promise<void> {
  const response = await call(path, { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw new Error(`HTTP ${response.status}`);
}

/** Saves the file through a link, as a click on one would. */
export async function exportData(): Promise<void> {
  const response = await expectOk(await call("/account/export"));
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "my-chat-data.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function deleteAccount(email: string): Promise<void> {
  const init = { method: "DELETE", body: JSON.stringify({ email }) };
  await expectOk(await call("/account", init));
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

/** With an agent or in a project of the user's, or neither. */
export async function postConversation(
  options: { agentId?: string; projectId?: string } = {},
): Promise<Conversation> {
  const body = JSON.stringify(options);
  return ConversationSchema.parse(
    await read(await call("/conversations", { method: "POST", body })),
  );
}

export async function fetchAgents(): Promise<Agent[]> {
  return AgentListSchema.parse(await read(await call("/agents"))).agents;
}

/** Throws a LocalError, which can say why the server refused. */
export function postAgent(agent: CreateAgent): Promise<Agent> {
  return sendJson(AgentSchema, "POST", "/agents", agent);
}

/** Throws a LocalError, which can say why the server refused. */
export function patchAgent(id: string, change: UpdateAgent): Promise<Agent> {
  return sendJson(AgentSchema, "PATCH", `/agents/${id}`, change);
}

export function deleteAgent(id: string): Promise<void> {
  return deleteIgnoringMissing(`/agents/${id}`);
}

export async function patchConversation(
  id: string,
  change: UpdateConversation,
): Promise<Conversation> {
  const init = { method: "PATCH", body: JSON.stringify(change) };
  return ConversationSchema.parse(await read(await call(`/conversations/${id}`, init)));
}

export function deleteConversation(id: string): Promise<void> {
  return deleteIgnoringMissing(`/conversations/${id}`);
}

export async function fetchProjects(): Promise<Project[]> {
  return ProjectListSchema.parse(await read(await call("/projects"))).projects;
}

export async function fetchProject(id: string): Promise<ProjectDetail> {
  return ProjectDetailSchema.parse(await read(await call(`/projects/${id}`)));
}

/** Throws a LocalError, which can say why the server refused. */
export function postProject(name: string): Promise<Project> {
  return sendJson(ProjectSchema, "POST", "/projects", { name });
}

/** Throws a LocalError, which can say why the server refused. */
export function patchProject(id: string, change: UpdateProject): Promise<ProjectDetail> {
  return sendJson(ProjectDetailSchema, "PATCH", `/projects/${id}`, change);
}

/** Its chats move out of it, or are deleted with it. */
export function deleteProject(id: string, chats: "move-out" | "delete"): Promise<void> {
  return deleteIgnoringMissing(`/projects/${id}?chats=${chats}`);
}

export async function fetchMemories(id: string): Promise<Memory[]> {
  return MemoryListSchema.parse(await read(await call(`/projects/${id}/memories`))).memories;
}

/** Throws a LocalError, which can say why the server refused. */
export function patchMemory(id: string, memoryId: string, text: string): Promise<Memory> {
  return sendJson(MemorySchema, "PATCH", `/projects/${id}/memories/${memoryId}`, { text });
}

export function deleteMemory(id: string, memoryId: string): Promise<void> {
  return deleteIgnoringMissing(`/projects/${id}/memories/${memoryId}`);
}
