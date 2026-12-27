import { z } from "zod";
import { MAX_FILES } from "./schemas";

/** What AdminApi and the admin app send each other. */

export const AdminLoginSchema = z
  .object({ username: z.string().min(1).max(100), password: z.string().min(1).max(200) })
  .strict();

export type AdminLogin = z.infer<typeof AdminLoginSchema>;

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
};

/** A new model starts disabled and untested. */
export const CreateModelSchema = z
  .object({
    providerModelId: z.string().regex(/^@cf\/[a-z0-9._-]+\/[a-z0-9._-]+$/),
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

export const UsageLimitsSchema = z.object({
  userDailyMessages: z.number(),
  userDailyTokens: z.number(),
  siteDailyCostUsd: z.number(),
});

export type UsageLimits = z.infer<typeof UsageLimitsSchema>;

/** One answer reserves up to about 40,000 tokens, so a lower limit would block everyone. */
export const MIN_DAILY_TOKENS = 50_000;

const dailyMessages = z.number().int().min(0).max(100_000);
const dailyTokens = z.number().int().min(MIN_DAILY_TOKENS).max(1_000_000_000);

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
  z.object({ userDailyMessages: dailyMessages }).strict(),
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

export const UserQuerySchema = z.object({
  search: z.string().trim().max(100).default(""),
  /** The ID of the last user already shown. */
  after: z.string().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const AdminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(USER_ROLES),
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
