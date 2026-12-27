import {
  AdminErrorSchema,
  type AdminModel,
  AdminModelSchema,
  AdminModelsSchema,
  type AdminSettings,
  AdminSettingsSchema,
  type AuditPage,
  AuditPageSchema,
  type CreateModel,
  type UpdateModel,
  type UpdateSettings,
} from "@chatbot-ai/shared/admin";

const UNREACHABLE = "The server did not answer. Check your connection and try again.";

/** Throws an Error whose message can be shown to the admin. */
async function call(path: string, method = "GET", body?: unknown): Promise<unknown> {
  const response = await fetch(`/api/admin${path}`, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => {
    throw new Error(UNREACHABLE);
  });
  const data: unknown = await response.json().catch(() => undefined);
  if (response.ok) return data;
  const failure = AdminErrorSchema.safeParse(data);
  throw new Error(failure.success ? failure.data.error : UNREACHABLE);
}

export const fetchModels = async (): Promise<AdminModel[]> =>
  AdminModelsSchema.parse(await call("/models")).models;

export const postModel = async (model: CreateModel): Promise<AdminModel> =>
  AdminModelSchema.parse(await call("/models", "POST", model));

export const patchModel = async (id: string, change: UpdateModel): Promise<AdminModel> =>
  AdminModelSchema.parse(await call(`/models/${encodeURIComponent(id)}`, "PATCH", change));

export const testModel = async (id: string): Promise<AdminModel> =>
  AdminModelSchema.parse(await call(`/models/${encodeURIComponent(id)}/test`, "POST"));

export const fetchSettings = async (): Promise<AdminSettings> =>
  AdminSettingsSchema.parse(await call("/settings"));

export const patchSettings = async (change: UpdateSettings): Promise<AdminSettings> =>
  AdminSettingsSchema.parse(await call("/settings", "PATCH", change));

export const fetchAudit = async (before: number | null): Promise<AuditPage> =>
  AuditPageSchema.parse(await call(`/audit${before ? `?before=${before}` : ""}`));

export const messageOf = (error: unknown): string =>
  error instanceof Error && error.name === "Error" ? error.message : "Something went wrong.";
