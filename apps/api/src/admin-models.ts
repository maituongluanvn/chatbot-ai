import { adminAudit, user } from "@chatbot-ai/db/schema";
import type {
  AdminModel,
  AdminSettings,
  AuditPage,
  CreateModel,
  UpdateModel,
  UpdateSettings,
} from "@chatbot-ai/shared/admin";
import { streamText } from "ai";
import { desc, eq, lt } from "drizzle-orm";
import { describeError, getModel } from "./models";
import {
  type Db,
  fileLimits,
  findModel,
  loadModels,
  type ModelRow,
  makesLoop,
} from "./resolve-model";
import type { Env } from "./types";

/** A change that the rules do not allow. The message is written for the admin. */
export class AdminRuleError extends Error {
  override name = "AdminRuleError";
  constructor(
    message: string,
    readonly status: 404 | 409 = 409,
  ) {
    super(message);
  }
}

const notFound = () => new AdminRuleError("This model does not exist.", 404);
const changedMeanwhile = () =>
  new AdminRuleError("Someone else changed this at the same time. Reload and try again.");

const TEST_TIMEOUT_MS = 30_000;
// Enough for a model that reasons before it answers.
const TEST_OUTPUT_TOKENS = 1024;

const toAdminModel = (row: ModelRow, defaultModelId?: string): AdminModel => ({
  ...row,
  isDefault: row.id === defaultModelId,
  lastTestedAt: row.lastTestedAt?.getTime() ?? null,
});

interface Change {
  actor: string;
  action: string;
  target: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Runs one write and its audit row in one batch. The write's own WHERE clause holds the
 * rule, because D1 has no transaction around a check and a write. When it matches
 * nothing, no audit row is written either, and this returns false.
 */
async function writeWithAudit(
  { DB }: Pick<Env, "DB">,
  write: D1PreparedStatement,
  { actor, action, target, before, after }: Change,
): Promise<boolean> {
  const [result] = await DB.batch([
    write,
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
    ),
  ]);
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
  const id = input.providerModelId.split("/").at(-1) as string;
  const write = env.DB.prepare(
    `INSERT INTO models (id, provider_model_id, label, description, supports_tools,
       supports_images, context_tokens, max_output_tokens, reasoning_effort, input_price,
       output_price)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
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
  createModel: typeof getModel = getModel,
): Promise<AdminModel> {
  const model = await findModel(db, id);
  if (!model) throw notFound();

  const startedAt = Date.now();
  let failure: string | null = null;
  try {
    const result = streamText({
      model: createModel(env, model),
      prompt: "Reply with one short word.",
      maxOutputTokens: Math.min(TEST_OUTPUT_TOKENS, model.maxOutputTokens),
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(TEST_TIMEOUT_MS),
      onError: ({ error }) => {
        failure = describeError(error);
      },
    });
    let text = "";
    for await (const delta of result.textStream) text += delta;
    if (!text.trim()) failure ??= "The model sent no text";
  } catch (error) {
    failure ??= describeError(error);
  }
  const latencyMs = Date.now() - startedAt;
  const health = failure === null ? "ok" : "failed";

  // "IS" also matches null. The result counts only for the effort that was tested.
  const write = env.DB.prepare(
    `UPDATE models SET health = ?, last_tested_at = ?, last_latency_ms = ?, last_error = ?
     WHERE id = ? AND reasoning_effort IS ?`,
  ).bind(health, startedAt, latencyMs, failure, id, model.reasoningEffort);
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

export async function getSettings(db: Db): Promise<AdminSettings> {
  const { settings } = await loadModels(db);
  return {
    defaultModelId: settings.default_model_id ?? "",
    titleModelId: settings.title_model_id || null,
    systemPrompt: settings.system_prompt ?? "",
    ...fileLimits(settings),
  };
}

export async function updateSettings(
  db: Db,
  env: Env,
  actor: string,
  input: UpdateSettings,
): Promise<AdminSettings> {
  const before = await getSettings(db);
  const [key, value, previous, modelId] =
    "defaultModelId" in input
      ? ([
          "default_model_id",
          input.defaultModelId,
          before.defaultModelId,
          input.defaultModelId,
        ] as const)
      : "titleModelId" in input
        ? ([
            "title_model_id",
            input.titleModelId ?? "",
            before.titleModelId,
            input.titleModelId,
          ] as const)
        : "systemPrompt" in input
          ? (["system_prompt", input.systemPrompt, before.systemPrompt, null] as const)
          : "maxFileMb" in input
            ? (["max_file_mb", `${input.maxFileMb}`, `${before.maxFileMb}`, null] as const)
            : ([
                "max_files_per_message",
                `${input.maxFilesPerMessage}`,
                `${before.maxFilesPerMessage}`,
                null,
              ] as const);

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
  return getSettings(db);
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
