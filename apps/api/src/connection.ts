import {
  type AdminConnection,
  MOCK_ACCOUNT_ID,
  type SaveConnection,
  type SavedConnection,
} from "@chatbot-ai/shared/admin";
import { AdminRuleError, auditLastWrite, type Change, changedMeanwhile } from "./admin-models";
import { sendAlert } from "./alerts";
import { environmentConnection, getModel, type ModelConnection, ModelSetupError } from "./models";
import { type Probe, probeModel } from "./probe-model";
import { isWithinRate } from "./rate-limit";
import { type Db, followFallbacks, loadModels, type ModelRow } from "./resolve-model";
import type { Env } from "./types";

/** Too short for a deployed Worker, so that one never encrypts with it. */
const LOCAL_CONNECTION_KEY = "local-connection-key";
const MIN_KEY_LENGTH = 32;
const IV_BYTES = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

const UNREADABLE =
  "The saved AI Gateway token cannot be read. Enter it again on the Connection page.";
const NO_KEY =
  "The server cannot keep a token yet. Set its key first: pnpm --filter api run set-connection-key";

interface Row {
  mode: "environment" | "binding" | "token";
  account_id: string | null;
  gateway_id: string | null;
  token_encrypted: string | null;
  token_last4: string | null;
  version: number;
  updated_at: number;
}

function getConnectionKey({ ENVIRONMENT, CONNECTION_KEY }: Env): string | null {
  if (ENVIRONMENT === "local") return CONNECTION_KEY || LOCAL_CONNECTION_KEY;
  return CONNECTION_KEY && CONNECTION_KEY.length >= MIN_KEY_LENGTH ? CONNECTION_KEY : null;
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
    if (code === 7000 || code === 7003) return "Check the account ID: Cloudflare does not know it.";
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

/**
 * Writes the connection, unless someone else changed it since `row` was read. Every model
 * needs a new test, because the old ones ran somewhere else.
 */
async function writeConnection(
  { DB }: Env,
  row: Row,
  mode: Row["mode"],
  columns: (string | null)[],
  change: Omit<Change, "target" | "before">,
  tested: { model: ModelRow; probe: Probe }[] = [],
): Promise<void> {
  // The version changes last, so each statement before it holds the same condition.
  const isCurrent = "(SELECT version FROM ai_connection) = ?";
  const results = await DB.batch([
    DB.prepare(
      `UPDATE models SET health = 'untested', failures = 0, last_error = NULL,
         last_tested_at = NULL, last_latency_ms = NULL WHERE ${isCurrent}`,
    ).bind(row.version),
    ...tested.map(({ model, probe }) =>
      DB.prepare(
        `UPDATE models SET health = ?, last_error = ?, last_tested_at = ?, last_latency_ms = ?
         WHERE id = ? AND reasoning_effort IS ? AND ${isCurrent}`,
      ).bind(
        probe.failure === null ? "ok" : "failed",
        probe.failure,
        probe.startedAt,
        probe.latencyMs,
        model.id,
        model.reasoningEffort,
        row.version,
      ),
    ),
    DB.prepare(
      `UPDATE ai_connection SET mode = ?, account_id = ?, gateway_id = ?, token_encrypted = ?,
         token_last4 = ?, version = version + 1, updated_at = ? WHERE version = ?`,
    ).bind(mode, ...columns, Date.now(), row.version),
    auditLastWrite(DB, { ...change, target: "ai_connection", before: describeRow(row) }),
  ]);
  if (results.at(-2)?.meta.changes !== 1) throw changedMeanwhile();
}

/** Tests the new values first, and saves them only when the default model answers. */
export async function saveConnection(
  db: Db,
  env: Env,
  actor: string,
  input: SaveConnection,
  createModel: typeof getModel = getModel,
  alert: typeof sendAlert = sendAlert,
): Promise<SavedConnection> {
  const row = await readRow(env);
  const { connection, columns } = await readInput(env, row, input);

  const { rows, settings } = await loadModels(db);
  const first = rows.find(({ id }) => id === settings.default_model_id);
  if (!first) throw new AdminRuleError("The default model is missing.");
  const fallback = followFallbacks(rows, first).find(({ enabled }) => enabled);
  const tested = await Promise.all(
    [first, ...(fallback ? [fallback] : [])].map(async (model) => ({
      model,
      probe: await probeModel(connection, model, createModel),
    })),
  );
  const [{ probe }] = tested;
  if (probe.failure !== null) {
    throw new AdminRuleError(`Nothing was saved. ${first.label}: ${explainProbe(probe)}`);
  }

  const [accountId, gatewayId, , tokenLast4] = columns;
  const after = { mode: input.mode, accountId, gatewayId, tokenLast4 };
  await writeConnection(
    env,
    row,
    input.mode,
    columns,
    { actor, action: "connection.save", after },
    tested,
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
