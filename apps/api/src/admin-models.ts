import { adminAudit, user } from "@chatbot-ai/db/schema";
import {
  type AdminModel,
  type AdminSettings,
  type AuditPage,
  type CreateModel,
  isWorkersAi,
  type UpdateModel,
  type UpdateSettings,
} from "@chatbot-ai/shared/admin";
import { desc, eq, lt } from "drizzle-orm";
import { signUpProblem } from "./auth";
import { loadConnection } from "./connection";
import type { getModel } from "./models";
import { probeModel } from "./probe-model";
import {
  type Db,
  fileLimits,
  findModel,
  loadModels,
  type ModelRow,
  makesLoop,
  type SettingValues,
} from "./resolve-model";
import type { Env } from "./types";
import { usageLimits } from "./usage";
import { webSearchesOf } from "./web-search";

/** A change that the rules do not allow. The message is written for the admin. */
export class AdminRuleError extends Error {
  override name = "AdminRuleError";
  constructor(
    message: string,
    readonly status: 403 | 404 | 409 = 409,
  ) {
    super(message);
  }
}

const notFound = () => new AdminRuleError("This model does not exist.", 404);
export const changedMeanwhile = () =>
  new AdminRuleError("Someone else changed this at the same time. Reload and try again.");

/** The author stays in the ID of another company's model: Workers AI may have the same name. */
export const modelIdOf = (providerModelId: string): string =>
  isWorkersAi(providerModelId)
    ? (providerModelId.split("/").at(-1) as string)
    : providerModelId.replace("/", "-");

const toAdminModel = (row: ModelRow, defaultModelId?: string): AdminModel => ({
  ...row,
  isDefault: row.id === defaultModelId,
  lastTestedAt: row.lastTestedAt?.getTime() ?? null,
});

export interface Change {
  actor: string;
  action: string;
  target: string;
  before?: unknown;
  after?: unknown;
}

/** The audit row of the statement before it in a batch. Not written when that matched nothing. */
export const auditLastWrite = (
  DB: D1Database,
  { actor, action, target, before, after }: Change,
): D1PreparedStatement =>
  DB.prepare(
    `INSERT INTO admin_audit (actor, action, target, before, after, at)
     SELECT ?, ?, ?, ?, ?, ? WHERE changes() > 0`,
  ).bind(
    actor,
    action,
    target,
    JSON.stringify(before ?? null),
    JSON.stringify(after ?? null),
    Date.now(),
  );

/**
 * Runs one write and its audit row in one batch. The write's own WHERE clause holds the
 * rule, because D1 has no transaction around a check and a write. When it matches
 * nothing, no audit row is written either, and this returns false.
 */
export async function writeWithAudit(
  { DB }: Pick<Env, "DB">,
  write: D1PreparedStatement,
  change: Change,
  /** Run after it in the same batch, also when the write matched nothing. */
  more: D1PreparedStatement[] = [],
): Promise<boolean> {
  const [result] = await DB.batch([write, auditLastWrite(DB, change), ...more]);
  return result.meta.changes > 0;
}

export async function listModels(db: Db): Promise<AdminModel[]> {
  const { rows, settings } = await loadModels(db);
  return rows.map((row) => toAdminModel(row, settings.default_model_id));
}

async function getAdminModel(db: Db, id: string): Promise<AdminModel> {
  const model = (await listModels(db)).find((row) => row.id === id);
  if (!model) throw notFound();
  return model;
}

const checkLimits = ({ contextTokens, maxOutputTokens }: CreateModel | ModelRow) => {
  if (maxOutputTokens >= contextTokens) {
    throw new AdminRuleError("The output limit must be smaller than the context size.");
  }
};

export async function addModel(
  db: Db,
  env: Env,
  actor: string,
  input: CreateModel,
): Promise<AdminModel> {
  checkLimits(input);
  const id = modelIdOf(input.providerModelId);
  const write = env.DB.prepare(
    `INSERT INTO models (id, provider_model_id, label, description, supports_tools,
       supports_images, context_tokens, max_output_tokens, reasoning_effort, input_price,
       output_price, daily_messages)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
  ).bind(
    id,
    input.providerModelId,
    input.label,
    input.description,
    Number(input.supportsTools),
    Number(input.supportsImages),
    input.contextTokens,
    input.maxOutputTokens,
    input.reasoningEffort,
    input.inputPrice,
    input.outputPrice,
    input.dailyMessages,
  );
  const change = { actor, action: "model.add", target: id, after: input };
  if (!(await writeWithAudit(env, write, change))) {
    throw new AdminRuleError("This model is already in the list.");
  }
  return getAdminModel(db, id);
}

const COLUMNS = {
  label: "label",
  description: "description",
  enabled: "enabled",
  supportsTools: "supports_tools",
  supportsImages: "supports_images",
  contextTokens: "context_tokens",
  maxOutputTokens: "max_output_tokens",
  reasoningEffort: "reasoning_effort",
  inputPrice: "input_price",
  outputPrice: "output_price",
  dailyMessages: "daily_messages",
  fallbackModelId: "fallback_model_id",
} as const satisfies Record<keyof UpdateModel, string>;

export async function updateModel(
  db: Db,
  env: Env,
  actor: string,
  id: string,
  input: UpdateModel,
): Promise<AdminModel> {
  const { rows, settings } = await loadModels(db);
  const current = rows.find((row) => row.id === id);
  if (!current) throw notFound();

  const keys = (Object.keys(COLUMNS) as (keyof UpdateModel)[]).filter(
    (key) => input[key] !== undefined && input[key] !== current[key],
  );
  if (keys.length === 0) return toAdminModel(current, settings.default_model_id);

  checkLimits({ ...current, ...input });
  // The test ran with the old effort, so it says nothing about the new one.
  const needsTest = keys.includes("reasoningEffort");
  const enables = keys.includes("enabled") && input.enabled === true;
  const disables = keys.includes("enabled") && input.enabled === false;

  if (enables && (needsTest || current.health !== "ok")) {
    throw new AdminRuleError("Test this model first. Only a model that passed can be enabled.");
  }
  if (disables && settings.default_model_id === id) {
    throw new AdminRuleError("This is the default model. Choose another default first.");
  }
  const fallbackId = input.fallbackModelId;
  if (keys.includes("fallbackModelId") && fallbackId) {
    if (!rows.some((row) => row.id === fallbackId)) {
      throw new AdminRuleError("The fallback model does not exist.");
    }
    if (makesLoop(rows, id, fallbackId)) {
      throw new AdminRuleError("This fallback leads back to the same model.");
    }
  }

  const sets = keys.map((key) => `${COLUMNS[key]} = ?`);
  if (needsTest) sets.push("health = 'untested'", "last_error = NULL", "last_latency_ms = NULL");
  const values = keys.map((key) => {
    const value = input[key] ?? null;
    return typeof value === "boolean" ? Number(value) : value;
  });
  // The checks above explain a refusal. These conditions also hold against another admin.
  const conditions = ["id = ?"];
  if (enables) conditions.push("health = 'ok'");
  if (disables) {
    conditions.push("id <> (SELECT value FROM settings WHERE key = 'default_model_id')");
  }
  const write = env.DB.prepare(
    `UPDATE models SET ${sets.join(", ")} WHERE ${conditions.join(" AND ")}`,
  ).bind(...values, id);

  const pick = (from: UpdateModel | ModelRow) =>
    Object.fromEntries(keys.map((key) => [key, from[key]]));
  const change = {
    actor,
    action: enables ? "model.enable" : disables ? "model.disable" : "model.edit",
    target: id,
    before: pick(current),
    after: pick(input),
  };
  if (!(await writeWithAudit(env, write, change))) throw changedMeanwhile();
  return getAdminModel(db, id);
}

/** Asks the model itself for a short answer, with no fallback that could hide a failure. */
export async function testModel(
  db: Db,
  env: Env,
  actor: string,
  id: string,
  createModel?: typeof getModel,
): Promise<AdminModel> {
  const model = await findModel(db, id);
  if (!model) throw notFound();

  const { connection, version } = await loadConnection(env);
  const { startedAt, latencyMs, failure } = await probeModel(connection, model, createModel);
  const health = failure === null ? "ok" : "failed";

  // "IS" also matches null. The result counts only for the effort and connection it ran with.
  const write = env.DB.prepare(
    `UPDATE models SET health = ?, last_tested_at = ?, last_latency_ms = ?, last_error = ?,
       failures = 0
     WHERE id = ? AND reasoning_effort IS ? AND (SELECT version FROM ai_connection) = ?`,
  ).bind(health, startedAt, latencyMs, failure, id, model.reasoningEffort, version);
  const change = {
    actor,
    action: "model.test",
    target: id,
    before: { health: model.health },
    after: { health, latencyMs, error: failure },
  };
  if (!(await writeWithAudit(env, write, change))) throw changedMeanwhile();
  return getAdminModel(db, id);
}

/** One step for the admin. A model that does not pass changes no default and stays disabled. */
export async function testAndSetDefault(
  db: Db,
  env: Env,
  actor: string,
  id: string,
  createModel?: typeof getModel,
): Promise<AdminModel> {
  const { label, health, lastError } = await testModel(db, env, actor, id, createModel);
  if (health !== "ok") {
    throw new AdminRuleError(`${label} did not pass (${lastError}). The default stays the same.`);
  }
  await updateModel(db, env, actor, id, { enabled: true });
  await updateSettings(db, env, actor, { defaultModelId: id });
  return getAdminModel(db, id);
}

export async function deleteModel(db: Db, env: Env, actor: string, id: string): Promise<void> {
  const model = await findModel(db, id);
  if (!model) throw notFound();
  const write = env.DB.prepare(
    `DELETE FROM models WHERE id = ?1
       AND NOT EXISTS (SELECT 1 FROM settings
         WHERE key IN ('default_model_id', 'title_model_id') AND value = ?1)
       AND NOT EXISTS (SELECT 1 FROM models AS other WHERE other.fallback_model_id = ?1)
       AND NOT EXISTS (SELECT 1 FROM conversations WHERE model_id = ?1)`,
  ).bind(id);
  const change = { actor, action: "model.delete", target: id, before: model };
  if (!(await writeWithAudit(env, write, change))) {
    throw new AdminRuleError(
      `${model.label} is still used by a chat, a fallback or a setting. Disable it instead.`,
    );
  }
}

export async function getSettings(
  db: Db,
  env: Pick<Env, "ALERT_WEBHOOK_URL">,
): Promise<AdminSettings> {
  const { settings } = await loadModels(db);
  return {
    defaultModelId: settings.default_model_id ?? "",
    titleModelId: settings.title_model_id || null,
    systemPrompt: settings.system_prompt ?? "",
    ...fileLimits(settings),
    ...usageLimits(settings),
    webSearches: webSearchesOf(settings),
    hasAlertWebhook: Boolean(env.ALERT_WEBHOOK_URL),
    allowsSignUps: settings.allows_sign_ups === "true",
  };
}

const SETTING_KEYS = {
  defaultModelId: "default_model_id",
  titleModelId: "title_model_id",
  systemPrompt: "system_prompt",
  maxFileMb: "max_file_mb",
  maxFilesPerMessage: "max_files_per_message",
  userDailyMessages: "user_daily_messages",
  userDailyTokens: "user_daily_tokens",
  siteDailyCostUsd: "site_daily_cost_usd",
  guestMessages: "guest_messages",
  webSearches: "web_searches",
  allowsSignUps: "allows_sign_ups",
} as const satisfies Partial<Record<keyof AdminSettings, keyof SettingValues>>;

const toText = (value: string | number | boolean | null) => (value === null ? null : String(value));

export async function updateSettings(
  db: Db,
  env: Env,
  actor: string,
  input: UpdateSettings,
): Promise<AdminSettings> {
  const [name, given] = Object.entries(input)[0] as [
    keyof typeof SETTING_KEYS,
    string | number | boolean | null,
  ];
  const problem = name === "allowsSignUps" && given === true ? signUpProblem(env) : null;
  if (problem) throw new AdminRuleError(problem);
  const key = SETTING_KEYS[name];
  const previous = toText((await getSettings(db, env))[name]);
  const value = toText(given) ?? "";
  const modelId = name === "defaultModelId" || name === "titleModelId" ? given : null;

  const write = env.DB.prepare(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     SELECT ?1, ?2, ?3, ?4
     WHERE ?5 IS NULL OR EXISTS (SELECT 1 FROM models WHERE id = ?5 AND enabled = 1)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
  ).bind(key, value, actor, Date.now(), modelId);
  const change = {
    actor,
    action: "setting.edit",
    target: key,
    before: previous,
    after: value || null,
  };
  if (!(await writeWithAudit(env, write, change))) {
    throw new AdminRuleError("Choose a model that is enabled.");
  }
  return getSettings(db, env);
}

/** Newest first. */
export async function listAudit(
  db: Db,
  { before, limit }: { before?: number; limit: number },
): Promise<AuditPage> {
  const rows = await db
    .select({ entry: adminAudit, name: user.name })
    .from(adminAudit)
    .leftJoin(user, eq(user.id, adminAudit.actor))
    .where(before ? lt(adminAudit.id, before) : undefined)
    .orderBy(desc(adminAudit.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    entries: page.map(({ entry, name }) => ({
      ...entry,
      actor: name ?? entry.actor,
      at: entry.at.getTime(),
    })),
    nextBefore: rows.length > limit ? (page.at(-1)?.entry.id ?? null) : null,
  };
}
