import {
  type AdminConnection,
  type CreateModel,
  CreateModelSchema,
  MOCK_ACCOUNT_ID,
  type SaveConnection,
  type SavedConnection,
  suggestOutputLimit,
} from "@chatbot-ai/shared/admin";
import {
  AdminRuleError,
  auditLastWrite,
  type Change,
  changedMeanwhile,
  modelIdOf,
} from "./admin-models";
import { sendAlert } from "./alerts";
import { AuthSetupError, getSecret } from "./auth";
import { findInCatalog } from "./catalog";
import { environmentConnection, getModel, type ModelConnection, ModelSetupError } from "./models";
import { isOpenAi } from "./openai-model";
import { type Probe, probeModel } from "./probe-model";
import { isWithinRate } from "./rate-limit";
import { type Db, followFallbacks, loadModels, type ModelRow } from "./resolve-model";
import { DAY_MS } from "./time";
import type { Env } from "./types";

const IV_BYTES = 12;

const UNREADABLE =
  "The saved AI Gateway token cannot be read. Enter it again on the Connection page.";
const NO_KEY = "The server cannot keep a token: BETTER_AUTH_SECRET is missing.";

interface Row {
  mode: "environment" | "binding" | "token";
  account_id: string | null;
  gateway_id: string | null;
  token_encrypted: string | null;
  token_last4: string | null;
  version: number;
  updated_at: number;
}

/** Made from the sign-in secret, so a deployment has nothing more to set up. */
function getConnectionKey(env: Env): string | null {
  try {
    return `ai-connection:${getSecret(env)}`;
  } catch (error) {
    if (error instanceof AuthSetupError) return null;
    throw error;
  }
}

const encode = (text: string) => new TextEncoder().encode(text);

const importKey = async (secret: string) =>
  crypto.subtle.importKey(
    "raw",
    await crypto.subtle.digest("SHA-256", encode(secret)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );

/** The account is part of the seal, so a changed row cannot send the token to another one. */
const cipher = (iv: Uint8Array, accountId: string) => ({
  name: "AES-GCM",
  iv,
  additionalData: encode(accountId),
});

async function encryptToken(secret: string, accountId: string, token: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const sealed = await crypto.subtle.encrypt(
    cipher(iv, accountId),
    await importKey(secret),
    encode(token),
  );
  return Buffer.concat([iv, new Uint8Array(sealed)]).toString("base64");
}

/** Null when the key, the account or the stored value is not the one it was made with. */
async function decryptToken(env: Env, row: Row): Promise<string | null> {
  const secret = getConnectionKey(env);
  if (!secret || !row.token_encrypted || !row.account_id) return null;
  try {
    const bytes = new Uint8Array(Buffer.from(row.token_encrypted, "base64"));
    const opened = await crypto.subtle.decrypt(
      cipher(bytes.slice(0, IV_BYTES), row.account_id),
      await importKey(secret),
      bytes.slice(IV_BYTES),
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}

async function readRow({ DB }: Pick<Env, "DB">): Promise<Row> {
  const row = await DB.prepare("SELECT * FROM ai_connection").first<Row>();
  if (!row) throw new ModelSetupError("The row of ai_connection is missing");
  return row;
}

const bindingTo = ({ AI }: Env, gatewayId: string): ModelConnection => {
  if (!AI) throw new ModelSetupError("The AI binding is missing");
  return { kind: "binding", binding: AI, gatewayId };
};

const tokenTo = (
  env: Env,
  { accountId, gatewayId, apiToken }: Record<"accountId" | "gatewayId" | "apiToken", string>,
): ModelConnection =>
  env.ENVIRONMENT === "local" && accountId === MOCK_ACCOUNT_ID
    ? { kind: "mock" }
    : { kind: "token", accountId, gatewayId, apiToken };

/** Throws when the saved connection does not work. It never uses another one in its place. */
async function toConnection(env: Env, row: Row): Promise<ModelConnection> {
  if (row.mode === "environment") return environmentConnection(env);
  if (!row.gateway_id) throw new ModelSetupError(UNREADABLE);
  if (row.mode === "binding") return bindingTo(env, row.gateway_id);
  const apiToken = await decryptToken(env, row);
  if (!apiToken || !row.account_id) throw new ModelSetupError(UNREADABLE);
  return tokenTo(env, { accountId: row.account_id, gatewayId: row.gateway_id, apiToken });
}

/**
 * What model calls use now: the saved connection, or the deployment's own values. A turn reads
 * it once. The version says which tests count for it.
 */
export async function loadConnection(
  env: Env,
  alert: typeof sendAlert = sendAlert,
): Promise<{ connection: ModelConnection; version: number }> {
  const row = await readRow(env);
  try {
    return { connection: await toConnection(env, row), version: row.version };
  } catch (error) {
    // Once a day, because every message comes through here.
    if (
      row.mode !== "environment" &&
      (await isWithinRate(env, `alert:connection:${row.version}`, 1, DAY_MS))
    ) {
      await alert(env, `Chats fail. ${error instanceof Error ? error.message : ""}`);
    }
    throw error;
  }
}

/** What the admin site shows. It never holds more of the token than its last 4 characters. */
export async function getConnection(env: Env): Promise<AdminConnection> {
  const row = await readRow(env);
  let connection: ModelConnection | undefined;
  let problem: string | null = null;
  try {
    connection = await toConnection(env, row);
  } catch (error) {
    if (!(error instanceof ModelSetupError)) throw error;
    problem = error.message;
  }
  const abilities = { hasBinding: Boolean(env.AI), canSaveToken: getConnectionKey(env) !== null };
  if (row.mode !== "environment") {
    return {
      source: "saved",
      mode: row.mode,
      accountId: row.account_id,
      gatewayId: row.gateway_id,
      tokenLast4: row.token_last4,
      updatedAt: row.updated_at,
      problem,
      ...abilities,
    };
  }
  const isMock = connection?.kind === "mock";
  return {
    source: isMock ? "mock" : "environment",
    mode: connection && connection.kind !== "mock" ? connection.kind : null,
    accountId: connection?.kind === "token" ? connection.accountId : null,
    gatewayId: connection && connection.kind !== "mock" ? connection.gatewayId : null,
    tokenLast4: null,
    updatedAt: null,
    problem,
    ...abilities,
  };
}

/** Which value the admin should look at. Cloudflare does not always tell them apart. */
export function explainProbe({ failure, status, code }: Probe): string {
  const advice = () => {
    if (code === 2001) return "Check the gateway ID: Cloudflare does not know this gateway.";
    if (code === 2049 || code === 2052 || code === 2021 || status === 402) {
      return "Models of other companies need AI Gateway credits. In Cloudflare, load credits and turn on authentication for this gateway, or store the company's own key under Provider Keys.";
    }
    if (code === 2009 || code === 2044) {
      return "Check the provider key that is stored on this gateway in Cloudflare: it is missing or was refused.";
    }
    if (code === 7000) return "Check the account ID: Cloudflare does not know it.";
    if (code === 7003) {
      return "Check the account ID and the model ID: Cloudflare does not know one of them, or the model refused the request.";
    }
    if (code === 5035) return "Check the model: this account's plan does not include it.";
    if (code === 3036 || code === 3040 || status === 429) {
      return "The model is busy or the account has reached its limit. Try again later.";
    }
    if (code === 3023 || code === 3041 || code === 5016 || code === 5018) {
      return "Check the model: this account may not use it.";
    }
    if (status === 401 || status === 403) {
      return "Check the token and the account ID: the token must belong to this account and have the permission Workers AI Read.";
    }
    if (status === 404 || status === 410) {
      return "Check the model and the gateway ID: Cloudflare did not find one of them.";
    }
    if (status === 400 || status === 422) return "Check the gateway ID and the model.";
    return "Cloudflare did not answer as expected. Check the gateway ID, or try again later.";
  };
  return `${advice()} (${failure})`;
}

/** The new values of a request, with the saved token when it was not entered again. */
async function readInput(env: Env, row: Row, input: SaveConnection) {
  if (input.mode === "binding") {
    if (!env.AI) {
      throw new AdminRuleError("This server cannot call its own account. Use an API token.");
    }
    return {
      connection: bindingTo(env, input.gatewayId),
      columns: [null, input.gatewayId, null, null],
    };
  }
  const secret = getConnectionKey(env);
  if (!secret) throw new AdminRuleError(NO_KEY);
  const { accountId, gatewayId } = input;
  let apiToken = input.token;
  if (!apiToken) {
    if (row.mode !== "token" || row.account_id !== accountId) {
      throw new AdminRuleError("Enter the token. A saved one is kept only for the same account.");
    }
    apiToken = (await decryptToken(env, row)) ?? undefined;
    if (!apiToken) throw new AdminRuleError(UNREADABLE);
  }
  return {
    connection: tokenTo(env, { accountId, gatewayId, apiToken }),
    columns: [
      accountId,
      gatewayId,
      await encryptToken(secret, accountId, apiToken),
      apiToken.slice(-4),
    ],
  };
}

const describeRow = ({ mode, account_id, gateway_id, token_last4 }: Row) => ({
  mode,
  accountId: account_id,
  gatewayId: gateway_id,
  tokenLast4: token_last4,
});

/** The model of the form. "added" holds its values when it is not in the list yet. */
interface Target {
  id: string;
  label: string;
  providerModelId: string;
  reasoningEffort: ModelRow["reasoningEffort"];
  maxOutputTokens: number;
  enabled: boolean;
  added?: CreateModel;
}

interface Tested {
  model: Pick<Target, "id" | "label" | "reasoningEffort">;
  probe: Probe;
}

const nothingSaved = (reason: string) => new AdminRuleError(`Nothing was saved. ${reason}`);

/** The model in our list, or one that is still to be added and has no values yet. */
function findTarget(
  rows: ModelRow[],
  providerModelId: string,
  connection: ModelConnection,
): Target {
  const known = rows.find((row) => row.providerModelId === providerModelId);
  if (known) return known;
  const id = modelIdOf(providerModelId);
  if (rows.some((row) => row.id === id)) {
    throw nothingSaved(`The list already has another model of the same name, ${id}.`);
  }
  return {
    id,
    label: id,
    providerModelId,
    // As in Cloudflare's own examples. createOpenAiModel leaves it out for a model that cannot reason;
    // the binding goes through createAI, which would send it.
    reasoningEffort: isOpenAi(providerModelId) && connection.kind !== "binding" ? "medium" : null,
    maxOutputTokens: suggestOutputLimit(null),
    enabled: false,
  };
}

/** Never guesses a context size or a price: the daily cost limit counts with them. */
async function readNewModel(
  connection: ModelConnection,
  { providerModelId, reasoningEffort }: Target,
  fetcher: typeof fetch,
): Promise<CreateModel> {
  const byHand = "Add the model on the Models page first, then save this form again.";
  const found = await findInCatalog(connection, providerModelId, fetcher).catch(() => {
    throw nothingSaved(`The model answered, but Cloudflare did not send its list. ${byHand}`);
  });
  if (!found) {
    throw nothingSaved(`The model answered, but it is not in Cloudflare's list. ${byHand}`);
  }
  const { maxOutputTokens, ...values } = found;
  const parsed = CreateModelSchema.safeParse({
    ...values,
    label: found.label.slice(0, 60),
    maxOutputTokens: suggestOutputLimit(found.contextTokens, maxOutputTokens),
    reasoningEffort,
    dailyMessages: null,
  });
  if (!parsed.success) {
    throw nothingSaved(
      `The model answered, but Cloudflare's list does not state its context size and prices. ${byHand}`,
    );
  }
  return parsed.data;
}

/** The statements that add the model of the form, enable it and make it the default. */
function defaultStatements(
  DB: D1Database,
  actor: string,
  target: Target,
  previousId: string | undefined,
  version: number,
  guard: { sql: string; values: (string | number | null)[] },
) {
  const { id, added } = target;
  const audit = (action: string, on: string, before?: unknown, after?: unknown) =>
    auditLastWrite(DB, { actor, action, target: on, before, after });
  const add = added && [
    // Without ON CONFLICT: when someone else just added it, the whole batch is undone.
    DB.prepare(
      `INSERT INTO models (id, provider_model_id, label, description, supports_tools,
         supports_images, context_tokens, max_output_tokens, reasoning_effort, input_price,
         output_price, enabled)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1 WHERE (SELECT version FROM ai_connection) = ?`,
    ).bind(
      id,
      added.providerModelId,
      added.label,
      added.description,
      Number(added.supportsTools),
      Number(added.supportsImages),
      added.contextTokens,
      added.maxOutputTokens,
      added.reasoningEffort,
      added.inputPrice,
      added.outputPrice,
      version,
    ),
    audit("model.add", id, undefined, added),
  ];
  return {
    add: add ?? [],
    use: [
      DB.prepare(
        `UPDATE models SET enabled = 1 WHERE id = ? AND enabled = 0 AND ${guard.sql}`,
      ).bind(id, ...guard.values),
      audit("model.enable", id, { enabled: false }, { enabled: true }),
      DB.prepare(
        `INSERT INTO settings (key, value, updated_by, updated_at)
         SELECT 'default_model_id', ?, ?, ? WHERE ${guard.sql}
         ON CONFLICT (key) DO UPDATE SET value = excluded.value,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at
         WHERE settings.value <> excluded.value`,
      ).bind(id, actor, Date.now(), ...guard.values),
      audit("setting.edit", "default_model_id", previousId, id),
    ],
  };
}

/**
 * Writes the connection, and with it the model of the form, unless someone else changed one of
 * them since they were read. Every model needs a new test, because the old ones ran somewhere else.
 */
async function writeConnection(
  { DB }: Env,
  row: Row,
  mode: Row["mode"],
  columns: (string | null)[],
  change: Omit<Change, "target" | "before">,
  next?: { target: Target; previousId: string | undefined; tested: Tested[] },
): Promise<void> {
  // The version changes last, so each statement before it holds the same condition.
  const isCurrent = "(SELECT version FROM ai_connection) = ?";
  const guard = next
    ? {
        sql: `${isCurrent} AND EXISTS (SELECT 1 FROM models AS chosen WHERE chosen.id = ?
           AND chosen.provider_model_id = ? AND chosen.reasoning_effort IS ?)`,
        values: [
          row.version,
          next.target.id,
          next.target.providerModelId,
          next.target.reasoningEffort,
        ],
      }
    : { sql: isCurrent, values: [row.version] };
  const model =
    next && defaultStatements(DB, change.actor, next.target, next.previousId, row.version, guard);

  const results = await DB.batch([
    ...(model?.add ?? []),
    DB.prepare(
      `UPDATE models SET health = 'untested', failures = 0, last_error = NULL,
         last_tested_at = NULL, last_latency_ms = NULL WHERE ${guard.sql}`,
    ).bind(...guard.values),
    ...(next?.tested ?? []).map(({ model: { id, reasoningEffort }, probe }) =>
      DB.prepare(
        `UPDATE models SET health = ?, last_error = ?, last_tested_at = ?, last_latency_ms = ?
         WHERE id = ? AND reasoning_effort IS ? AND ${guard.sql}`,
      ).bind(
        probe.failure === null ? "ok" : "failed",
        probe.failure,
        probe.startedAt,
        probe.latencyMs,
        id,
        reasoningEffort,
        ...guard.values,
      ),
    ),
    ...(model?.use ?? []),
    DB.prepare(
      `UPDATE ai_connection SET mode = ?, account_id = ?, gateway_id = ?, token_encrypted = ?,
         token_last4 = ?, version = version + 1, updated_at = ? WHERE ${guard.sql}`,
    ).bind(mode, ...columns, Date.now(), ...guard.values),
    auditLastWrite(DB, { ...change, target: "ai_connection", before: describeRow(row) }),
  ]).catch((error: unknown) => {
    if (String(error).includes("UNIQUE constraint failed")) throw changedMeanwhile();
    throw error;
  });
  if (results.at(-2)?.meta.changes !== 1) throw changedMeanwhile();
}

/**
 * Tests the model of the form through the new values. Only when it answers, saves them and makes
 * it the default, all in one batch.
 */
export async function saveConnection(
  db: Db,
  env: Env,
  actor: string,
  input: SaveConnection,
  createModel: typeof getModel = getModel,
  alert: typeof sendAlert = sendAlert,
  fetcher: typeof fetch = (url, init) => fetch(url, init),
): Promise<SavedConnection> {
  const row = await readRow(env);
  const { connection, columns } = await readInput(env, row, input);

  const { rows, settings } = await loadModels(db);
  const { providerModelId } = input;
  const target = findTarget(rows, providerModelId, connection);
  const known = rows.find(({ id }) => id === target.id);
  const fallback = known && followFallbacks(rows, known).find(({ enabled }) => enabled);
  const tested = await Promise.all(
    [target, ...(fallback ? [fallback] : [])].map(async (model) => ({
      model,
      probe: await probeModel(connection, model, createModel),
    })),
  );
  const [{ probe }] = tested;
  if (probe.failure !== null) throw nothingSaved(`${target.label}: ${explainProbe(probe)}`);
  if (!known) {
    target.added = await readNewModel(connection, target, fetcher);
    target.label = target.added.label;
  }

  const [accountId, gatewayId, , tokenLast4] = columns;
  const after = { mode: input.mode, accountId, gatewayId, tokenLast4, providerModelId };
  await writeConnection(
    env,
    row,
    input.mode,
    columns,
    { actor, action: "connection.save", after },
    { target, previousId: settings.default_model_id, tested },
  );
  await alert(env, "The AI Gateway connection was changed on the admin site.");
  return {
    connection: await getConnection(env),
    tests: tested.map(({ model, probe: result }) => ({
      label: model.label,
      failure: result.failure === null ? null : explainProbe(result),
    })),
  };
}

/** Goes back to the values of the deployment, or to the mock on a local Worker. */
export async function removeConnection(
  env: Env,
  actor: string,
  alert: typeof sendAlert = sendAlert,
): Promise<AdminConnection> {
  const row = await readRow(env);
  if (row.mode === "environment") throw new AdminRuleError("There is no saved connection.");
  const change = { actor, action: "connection.remove", after: { mode: "environment" } };
  await writeConnection(env, row, "environment", [null, null, null, null], change);
  await alert(env, "The AI Gateway connection was removed on the admin site.");
  return getConnection(env);
}
