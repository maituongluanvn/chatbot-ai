import {
  type AdminConnection,
  AdminConnectionSchema,
  AdminErrorSchema,
  type AdminLogin,
  type AdminMe,
  AdminMeSchema,
  type AdminModel,
  AdminModelSchema,
  AdminModelsSchema,
  type AdminSettings,
  AdminSettingsSchema,
  type AdminUser,
  type AdminUserPage,
  AdminUserPageSchema,
  type AdminUserPassword,
  AdminUserPasswordSchema,
  AdminUserSchema,
  type AuditPage,
  AuditPageSchema,
  type CatalogModel,
  CatalogSchema,
  type CreateModel,
  type CreateTeamMember,
  type CreateUser,
  type LogLevel,
  type LogRange,
  type LogsPage,
  LogsPageSchema,
  type SaveConnection,
  type SavedConnection,
  SavedConnectionSchema,
  type TeamMember,
  type TeamMemberPassword,
  TeamMemberPasswordSchema,
  TeamMemberSchema,
  TeamSchema,
  type UpdateModel,
  type UpdateSettings,
  type UpdateTeamMember,
  type UpdateUser,
  type UsageReport,
  UsageReportSchema,
  type UserKind,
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
  // A new page load also clears what the last session left in memory.
  if (response.status === 401 && (path !== "/session" || method === "GET"))
    window.location.assign("/login");
  const failure = AdminErrorSchema.safeParse(data);
  throw new Error(failure.success ? failure.data.error : UNREACHABLE);
}

export const signIn = async (login: AdminLogin): Promise<void> => {
  await call("/session", "POST", login);
};

export const signOut = async (): Promise<void> => {
  await call("/session", "DELETE");
};

export const fetchMe = async (): Promise<AdminMe> => AdminMeSchema.parse(await call("/session"));

export const fetchTeam = async (): Promise<TeamMember[]> =>
  TeamSchema.parse(await call("/team")).members;

export const addMember = async (values: CreateTeamMember): Promise<TeamMemberPassword> =>
  TeamMemberPasswordSchema.parse(await call("/team", "POST", values));

export const changeMemberRole = async (id: string, change: UpdateTeamMember): Promise<TeamMember> =>
  TeamMemberSchema.parse(await call(`/team/${encodeURIComponent(id)}`, "PATCH", change));

export const resetMemberPassword = async (
  id: string,
  password: string,
): Promise<TeamMemberPassword> =>
  TeamMemberPasswordSchema.parse(
    await call(`/team/${encodeURIComponent(id)}/password`, "POST", { password }),
  );

export const removeMember = async (id: string, password: string): Promise<void> => {
  await call(`/team/${encodeURIComponent(id)}`, "DELETE", { password });
};

export const fetchModels = async (): Promise<AdminModel[]> =>
  AdminModelsSchema.parse(await call("/models")).models;

export const postModel = async (model: CreateModel): Promise<AdminModel> =>
  AdminModelSchema.parse(await call("/models", "POST", model));

export const patchModel = async (id: string, change: UpdateModel): Promise<AdminModel> =>
  AdminModelSchema.parse(await call(`/models/${encodeURIComponent(id)}`, "PATCH", change));

export const testModel = async (id: string): Promise<AdminModel> =>
  AdminModelSchema.parse(await call(`/models/${encodeURIComponent(id)}/test`, "POST"));

/** Changes nothing when the model does not pass its test. */
export const testAndSetDefault = async (id: string): Promise<AdminModel> =>
  AdminModelSchema.parse(await call(`/models/${encodeURIComponent(id)}/default`, "POST"));

export const deleteModel = async (id: string): Promise<void> => {
  await call(`/models/${encodeURIComponent(id)}`, "DELETE");
};

export const fetchCatalog = async (): Promise<CatalogModel[]> =>
  CatalogSchema.parse(await call("/catalog")).models;

export const fetchConnection = async (): Promise<AdminConnection> =>
  AdminConnectionSchema.parse(await call("/connection"));

export const saveConnection = async (values: SaveConnection): Promise<SavedConnection> =>
  SavedConnectionSchema.parse(await call("/connection", "PUT", values));

export const removeConnection = async (password: string): Promise<AdminConnection> =>
  AdminConnectionSchema.parse(await call("/connection", "DELETE", { password }));

export const fetchSettings = async (): Promise<AdminSettings> =>
  AdminSettingsSchema.parse(await call("/settings"));

export const patchSettings = async (change: UpdateSettings): Promise<AdminSettings> =>
  AdminSettingsSchema.parse(await call("/settings", "PATCH", change));

export const fetchAudit = async (before: number | null): Promise<AuditPage> =>
  AuditPageSchema.parse(await call(`/audit${before ? `?before=${before}` : ""}`));

export const fetchLogs = async (
  filters: { range: LogRange; level: LogLevel | ""; event: string; request: string },
  before: number | null,
): Promise<LogsPage> => {
  const query = new URLSearchParams({ range: filters.range });
  if (filters.level) query.set("level", filters.level);
  if (filters.event.trim()) query.set("event", filters.event.trim());
  if (filters.request.trim()) query.set("request", filters.request.trim());
  if (before !== null) query.set("before", String(before));
  return LogsPageSchema.parse(await call(`/logs?${query}`));
};

export const sendTestAlert = async (): Promise<void> => {
  await call("/alerts/test", "POST");
};

export const fetchUsage = async (days: number): Promise<UsageReport> =>
  UsageReportSchema.parse(await call(`/usage?days=${days}`));

export const fetchUsers = async (
  search: string,
  after: string | null,
  kind: UserKind = "all",
): Promise<AdminUserPage> => {
  const query = new URLSearchParams({ search, kind, ...(after && { after }) });
  return AdminUserPageSchema.parse(await call(`/users?${query}`));
};

export const patchUser = async (id: string, change: UpdateUser): Promise<AdminUser> =>
  AdminUserSchema.parse(await call(`/users/${encodeURIComponent(id)}`, "PATCH", change));

export const signOutUser = async (id: string): Promise<AdminUser> =>
  AdminUserSchema.parse(await call(`/users/${encodeURIComponent(id)}/sessions`, "DELETE"));

export const messageOf = (error: unknown): string =>
  error instanceof Error && error.name === "Error" ? error.message : "Something went wrong.";

export const createUser = async (values: CreateUser): Promise<AdminUserPassword> =>
  AdminUserPasswordSchema.parse(await call("/users", "POST", values));

export const resetUserPassword = async (id: string): Promise<AdminUserPassword> =>
  AdminUserPasswordSchema.parse(
    await call(`/users/${encodeURIComponent(id)}/password`, "POST", {}),
  );
