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
  lastTestedAt: z.number().nullable(),
  lastLatencyMs: z.number().nullable(),
  lastError: z.string().nullable(),
});

export type AdminModel = z.infer<typeof AdminModelSchema>;

export const AdminModelsSchema = z.object({ models: z.array(AdminModelSchema) });

export const AdminSettingsSchema = z.object({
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

export const AdminErrorSchema = z.object({ error: z.string() });
