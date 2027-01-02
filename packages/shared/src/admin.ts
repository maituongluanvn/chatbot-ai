import { z } from "zod";
import { MAX_FILES } from "./schemas";

/** What AdminApi and the admin app send each other. */

export const AdminLoginSchema = z
  .object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) })
  .strict();

export type AdminLogin = z.infer<typeof AdminLoginSchema>;

/** From the most rights to the fewest. */
export const ADMIN_ROLES = ["owner", "admin", "support", "viewer"] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

/**
 * What each role may do. AdminApi checks it on every request; the admin app reads it only to hide
 * what would be refused.
 */
const PERMISSIONS = {
  "usage.view": ["owner", "admin", "support", "viewer"],
  "models.view": ["owner", "admin", "support", "viewer"],
  "models.edit": ["owner", "admin"],
  "settings.view": ["owner", "admin", "support", "viewer"],
  "settings.edit": ["owner", "admin"],
  "users.view": ["owner", "admin", "support"],
  /** Ban, unban and sign out. */
  "users.suspend": ["owner", "admin", "support"],
  /** The limits and the role of a chat user, and suspending one who has the admin role. */
  "users.edit": ["owner", "admin"],
  "audit.view": ["owner", "admin"],
  "team.manage": ["owner", "admin"],
  /** Accounts of owners, and making someone an owner. */
  "team.owners": ["owner"],
  "connection.manage": ["owner"],
} as const satisfies Record<string, readonly AdminRole[]>;

export type AdminPermission = keyof typeof PERMISSIONS;

export const can = (role: AdminRole, permission: AdminPermission): boolean =>
  (PERMISSIONS[permission] as readonly AdminRole[]).includes(role);

/** Who is signed in to the admin site. */
export const AdminMeSchema = z.object({ username: z.string(), role: z.enum(ADMIN_ROLES) });

export type AdminMe = z.infer<typeof AdminMeSchema>;

/** The password of the signed-in admin, asked again for what a stolen session must not allow. */
const confirmation = z.string().min(1).max(200);

export const ConfirmSchema = z.object({ password: confirmation }).strict();

export const CreateTeamMemberSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9][a-z0-9._-]{2,31}$/),
    role: z.enum(ADMIN_ROLES),
    password: confirmation,
  })
  .strict();

export type CreateTeamMember = z.infer<typeof CreateTeamMemberSchema>;

export const UpdateTeamMemberSchema = z
  .object({ role: z.enum(ADMIN_ROLES), password: confirmation })
  .strict();

export type UpdateTeamMember = z.infer<typeof UpdateTeamMemberSchema>;

export const TeamMemberSchema = z.object({
  id: z.string(),
  username: z.string(),
  role: z.enum(ADMIN_ROLES),
  /** Null for the built-in owner, which cannot be changed on the site. */
  createdAt: z.number().nullable(),
});

export type TeamMember = z.infer<typeof TeamMemberSchema>;

export const TeamSchema = z.object({ members: z.array(TeamMemberSchema) });

/** The only answer that ever holds the password. */
export const TeamMemberPasswordSchema = z.object({
  member: TeamMemberSchema,
  password: z.string(),
});

export type TeamMemberPassword = z.infer<typeof TeamMemberPasswordSchema>;

export const REASONING_EFFORTS = ["none", "low", "medium", "high"] as const;

export const MAX_SYSTEM_PROMPT_LENGTH = 8000;

const tokens = z.number().int().min(256).max(10_000_000);
const price = z.number().min(0).max(1000);

const modelFields = {
  label: z.string().trim().min(1).max(60),
  description: z.string().trim().max(200),
  supportsTools: z.boolean(),
  supportsImages: z.boolean(),
  contextTokens: tokens,
  maxOutputTokens: tokens,
  /** Null sends nothing, so the model uses its own default. */
  reasoningEffort: z.enum(REASONING_EFFORTS).nullable(),
  inputPrice: price,
  outputPrice: price,
  /** Null means no limit of its own for a user in a day. */
  dailyMessages: z.number().int().min(0).max(100_000).nullable(),
};

/**
 * "@cf/author/name" runs on Workers AI. "author/name" is a model of another company, which AI
 * Gateway calls. A dynamic route is refused: its model, and so its price, can change unseen.
 */
const providerModelId = z
  .string()
  .regex(/^(?!dynamic\/)(@cf\/)?[a-z0-9][a-z0-9._-]*\/[a-z0-9._-]+$/);

export const isWorkersAi = (id: string) => id.startsWith("@cf/");

/** Below the context size, and below what the model can do when Cloudflare states it. */
export const suggestOutputLimit = (contextTokens: number | null, stated?: number | null) =>
  Math.min(8192, stated || 8192, contextTokens ? Math.floor(contextTokens / 2) : 8192);

/** A new model starts disabled and untested. */
export const CreateModelSchema = z
  .object({
    providerModelId,
    ...modelFields,
  })
  .strict();

export type CreateModel = z.infer<typeof CreateModelSchema>;

export const UpdateModelSchema = z
  .object({
    ...modelFields,
    enabled: z.boolean(),
    fallbackModelId: z.string().max(100).nullable(),
  })
  .partial()
  .strict()
  .refine((body) => Object.keys(body).length > 0);

export type UpdateModel = z.infer<typeof UpdateModelSchema>;

export const AdminModelSchema = z.object({
  id: z.string(),
  providerModelId: z.string(),
  ...modelFields,
  enabled: z.boolean(),
  isDefault: z.boolean(),
  fallbackModelId: z.string().nullable(),
  health: z.enum(["untested", "ok", "failed"]),
  /** Failed daily checks in a row. */
  failures: z.number(),
  lastTestedAt: z.number().nullable(),
  lastLatencyMs: z.number().nullable(),
  lastError: z.string().nullable(),
});

export type AdminModel = z.infer<typeof AdminModelSchema>;

export const AdminModelsSchema = z.object({ models: z.array(AdminModelSchema) });

/** Reaches the mock model on a local Worker, so a connection can be tried without an account. */
export const MOCK_ACCOUNT_ID = "0".repeat(32);

/** The exact formats. There is no address: the server always calls Cloudflare's own. */
export const ConnectionFieldsSchema = z.object({
  accountId: z.string().regex(/^[0-9a-f]{32}$/),
  gatewayId: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/),
  token: z.string().regex(/^[A-Za-z0-9_-]{20,200}$/),
});

/**
 * The model is tested through the new connection and becomes the default. The admin password is
 * asked again, because a connection receives every prompt.
 */
export const SaveConnectionSchema = z.discriminatedUnion("mode", [
  ConnectionFieldsSchema.pick({ gatewayId: true })
    .extend({ mode: z.literal("binding"), providerModelId, password: confirmation })
    .strict(),
  // Without a token, the saved one is kept.
  ConnectionFieldsSchema.partial({ token: true })
    .extend({ mode: z.literal("token"), providerModelId, password: confirmation })
    .strict(),
]);

export type SaveConnection = z.infer<typeof SaveConnectionSchema>;

export const AdminConnectionSchema = z.object({
  /** Where the values come from: this site, or the deployment. The mock is local only. */
  source: z.enum(["saved", "environment", "mock"]),
  mode: z.enum(["binding", "token"]).nullable(),
  accountId: z.string().nullable(),
  gatewayId: z.string().nullable(),
  /** All that ever leaves the server of a token. */
  tokenLast4: z.string().nullable(),
  updatedAt: z.number().nullable(),
  /** Why chats cannot use it, or null. */
  problem: z.string().nullable(),
  /** Whether the Worker can call this account without a token. */
  hasBinding: z.boolean(),
  /** Whether the server can encrypt a token. */
  canSaveToken: z.boolean(),
});

export type AdminConnection = z.infer<typeof AdminConnectionSchema>;

export const SavedConnectionSchema = z.object({
  connection: AdminConnectionSchema,
  /** The new default model first, then its fallback. A failure is null when the model answered. */
  tests: z.array(z.object({ label: z.string(), failure: z.string().nullable() })),
});

export type SavedConnection = z.infer<typeof SavedConnectionSchema>;

/** A model in Cloudflare's list. Null means that the list does not say. */
export const CatalogModelSchema = z.object({
  providerModelId: z.string(),
  label: z.string(),
  description: z.string(),
  contextTokens: z.number().nullable(),
  inputPrice: z.number().nullable(),
  outputPrice: z.number().nullable(),
  supportsTools: z.boolean(),
  supportsImages: z.boolean(),
});

export type CatalogModel = z.infer<typeof CatalogModelSchema>;

export const CatalogSchema = z.object({ models: z.array(CatalogModelSchema) });

export const UsageLimitsSchema = z.object({
  userDailyMessages: z.number(),
  userDailyTokens: z.number(),
  siteDailyCostUsd: z.number(),
  /** What one guest may send in total before signing in. 0 lets no guest start. */
  guestMessages: z.number(),
});

export type UsageLimits = z.infer<typeof UsageLimitsSchema>;

/** One answer reserves up to about 40,000 tokens, so a lower limit would block everyone. */
export const MIN_DAILY_TOKENS = 50_000;

const dailyMessages = z.number().int().min(0).max(100_000);
const dailyTokens = z.number().int().min(MIN_DAILY_TOKENS).max(1_000_000_000);

export const MAX_WEB_SEARCHES = 10;

export const AdminSettingsSchema = z.object({
  ...UsageLimitsSchema.shape,
  /** Whether the server has a webhook for alerts. Its address is a secret. */
  hasAlertWebhook: z.boolean(),
  /** Off until an admin turns it on. Existing users can always sign in. */
  allowsSignUps: z.boolean(),
  defaultModelId: z.string(),
  /** Null uses the default model. */
  titleModelId: z.string().nullable(),
  systemPrompt: z.string(),
  maxFileMb: z.number(),
  maxFilesPerMessage: z.number(),
  /** The most web searches in one answer. 0 turns the search off. */
  webSearches: z.number(),
});

export type AdminSettings = z.infer<typeof AdminSettingsSchema>;

/** One setting at a time, so a refused change never leaves half of a request saved. */
export const UpdateSettingsSchema = z.union([
  z.object({ defaultModelId: z.string().max(100) }).strict(),
  z.object({ titleModelId: z.string().max(100).nullable() }).strict(),
  z.object({ systemPrompt: z.string().trim().max(MAX_SYSTEM_PROMPT_LENGTH) }).strict(),
  // The Worker holds a whole upload in memory, so this cannot be much higher.
  z.object({ maxFileMb: z.number().int().min(1).max(20) }).strict(),
  z.object({ maxFilesPerMessage: z.number().int().min(1).max(MAX_FILES) }).strict(),
  z.object({ webSearches: z.number().int().min(0).max(MAX_WEB_SEARCHES) }).strict(),
  z.object({ userDailyMessages: dailyMessages }).strict(),
  z.object({ guestMessages: z.number().int().min(0).max(1_000) }).strict(),
  z.object({ userDailyTokens: dailyTokens }).strict(),
  z.object({ allowsSignUps: z.boolean() }).strict(),
  z.object({ siteDailyCostUsd: z.number().min(0).max(10_000) }).strict(),
]);

export type UpdateSettings = z.infer<typeof UpdateSettingsSchema>;

export const AuditQuerySchema = z.object({
  /** The ID of the last row already shown. */
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const AuditPageSchema = z.object({
  entries: z.array(
    z.object({
      id: z.number(),
      actor: z.string(),
      action: z.string(),
      target: z.string(),
      before: z.unknown(),
      after: z.unknown(),
      at: z.number(),
    }),
  ),
  nextBefore: z.number().nullable(),
});

export type AuditPage = z.infer<typeof AuditPageSchema>;

export const LOG_LEVELS = ["info", "warn", "error"] as const;

export type LogLevel = (typeof LOG_LEVELS)[number];

export const LOG_RANGES = ["1h", "24h", "7d", "30d"] as const;

export type LogRange = (typeof LOG_RANGES)[number];

export const LogsQuerySchema = z.object({
  range: z.enum(LOG_RANGES).default("24h"),
  level: z.enum(LOG_LEVELS).optional(),
  event: z.string().trim().max(100).default(""),
  request: z.string().trim().max(100).default(""),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export type LogsQuery = z.infer<typeof LogsQuerySchema>;

export const ServerLogEntrySchema = z.object({
  id: z.number(),
  at: z.number(),
  level: z.enum(LOG_LEVELS),
  event: z.string(),
  requestId: z.string().nullable(),
  fields: z.record(z.string(), z.unknown()),
});

export type ServerLogEntry = z.infer<typeof ServerLogEntrySchema>;

export const LogsPageSchema = z.object({
  entries: z.array(ServerLogEntrySchema),
  nextBefore: z.number().nullable(),
});

export type LogsPage = z.infer<typeof LogsPageSchema>;

export const USAGE_RANGES = [7, 30, 90] as const;

export const UsageQuerySchema = z.object({
  days: z.coerce
    .number()
    .refine((days) => USAGE_RANGES.some((range) => range === days))
    .default(30),
});

const usageSums = {
  messages: z.number(),
  failures: z.number(),
  tokens: z.number(),
  costUsd: z.number(),
};

const UsageGroupSchema = z.object({ id: z.string(), label: z.string(), ...usageSums });

export type UsageGroup = z.infer<typeof UsageGroupSchema>;

export const UsageReportSchema = z.object({
  /** Every day of the range, oldest first, in UTC. */
  days: z.array(z.object({ day: z.string(), ...usageSums })),
  models: z.array(UsageGroupSchema),
  /** The users with the highest cost. */
  users: z.array(UsageGroupSchema),
  /** The rest of the users together. */
  otherUsers: z.object({ count: z.number(), ...usageSums }),
  today: z.object({ costUsd: z.number(), reservedUsd: z.number(), limitUsd: z.number() }),
});

export type UsageReport = z.infer<typeof UsageReportSchema>;

export const USER_ROLES = ["user", "admin"] as const;

/** Which chat users to list. A guest is an anonymous visitor (#57). */
export const USER_KINDS = ["all", "accounts", "guests"] as const;

export type UserKind = (typeof USER_KINDS)[number];

export const UserQuerySchema = z.object({
  search: z.string().trim().max(100).default(""),
  /** The ID of the last user already shown. */
  after: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  kind: z.enum(USER_KINDS).default("all"),
});

export const AdminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  /** Set for an account that an admin made. Its address is made up and not shown. */
  username: z.string().nullable(),
  role: z.enum(USER_ROLES),
  /** An anonymous visitor (#57), who can never hold the admin role. */
  isGuest: z.boolean(),
  isBanned: z.boolean(),
  createdAt: z.number(),
  sessions: z.number(),
  /** Null follows the setting. */
  dailyMessages: z.number().nullable(),
  dailyTokens: z.number().nullable(),
  messagesToday: z.number(),
  tokensToday: z.number(),
});

export type AdminUser = z.infer<typeof AdminUserSchema>;

/** An account for a person who has no other way to sign in. The server makes its password. */
export const CreateUserSchema = z
  .object({
    username: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9_.]{3,30}$/),
  })
  .strict();

export type CreateUser = z.infer<typeof CreateUserSchema>;

/** The only time the password is ever sent. */
export const AdminUserPasswordSchema = z.object({ user: AdminUserSchema, password: z.string() });

export type AdminUserPassword = z.infer<typeof AdminUserPasswordSchema>;

export const AdminUserPageSchema = z.object({
  users: z.array(AdminUserSchema),
  nextAfter: z.string().nullable(),
});

export type AdminUserPage = z.infer<typeof AdminUserPageSchema>;

/** One change at a time, as with the settings. */
export const UpdateUserSchema = z.union([
  z.object({ isBanned: z.boolean() }).strict(),
  z.object({ role: z.enum(USER_ROLES) }).strict(),
  z
    .object({ dailyMessages: dailyMessages.nullable(), dailyTokens: dailyTokens.nullable() })
    .strict(),
]);

export type UpdateUser = z.infer<typeof UpdateUserSchema>;

export const AdminErrorSchema = z.object({ error: z.string() });
