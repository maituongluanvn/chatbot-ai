import { writeWithAudit } from "./admin-models";
import { sendAlert } from "./alerts";
import { loadConnection } from "./connection";
import type { getModel } from "./models";
import { type Probe, probeModel } from "./probe-model";
import { type Db, followFallbacks, loadModels, type ModelRow } from "./resolve-model";
import type { Env } from "./types";

const ACTOR = "system";
/** Failed checks in a row before a model counts as unhealthy. */
const MAX_FAILURES = 3;
const GONE = 410;

/** Null when the connection changed during the check, so the result says nothing any more. */
const saveProbe = (env: Env, model: ModelRow, probe: Probe, version: number) =>
  env.DB.prepare(
    `UPDATE models SET
       failures = CASE WHEN ?1 IS NULL THEN 0 ELSE failures + 1 END,
       health = CASE WHEN ?1 IS NULL THEN 'ok' WHEN failures + 1 >= ?2 THEN 'failed' ELSE health END,
       last_error = ?1, last_tested_at = ?3, last_latency_ms = ?4
     WHERE id = ?5 AND (SELECT version FROM ai_connection) = ?6 RETURNING failures`,
  )
    .bind(probe.failure, MAX_FAILURES, probe.startedAt, probe.latencyMs, model.id, version)
    .first<{ failures: number }>();

/** Turns off a model that its provider has removed. Returns what the admin should know. */
async function retire(
  env: Env,
  model: ModelRow,
  { failure }: Probe,
  replacement: ModelRow | undefined,
): Promise<string> {
  // Both writes hold their own condition, so a change by an admin in the meantime wins.
  const isMoved =
    replacement !== undefined &&
    (await writeWithAudit(
      env,
      env.DB.prepare(
        `UPDATE settings SET value = ?1, updated_by = ?2, updated_at = ?3
         WHERE key = 'default_model_id' AND value = ?4
           AND EXISTS (SELECT 1 FROM models WHERE id = ?1 AND enabled = 1)`,
      ).bind(replacement.id, ACTOR, Date.now(), model.id),
      {
        actor: ACTOR,
        action: "setting.edit",
        target: "default_model_id",
        before: model.id,
        after: replacement.id,
      },
    ));
  const isDisabled = await writeWithAudit(
    env,
    env.DB.prepare(
      `UPDATE models SET enabled = 0, health = 'failed', last_error = ?1
       WHERE id = ?2 AND id <> (SELECT value FROM settings WHERE key = 'default_model_id')`,
    ).bind(failure, model.id),
    { actor: ACTOR, action: "model.disable", target: model.id, after: { error: failure } },
  );
  if (!isDisabled) {
    return `${model.label} was removed by its provider. It is the default and has no enabled fallback, so chats fail until you choose another default.`;
  }
  return isMoved
    ? `${model.label} was removed by its provider and is now off. The default is now ${replacement?.label}.`
    : `${model.label} was removed by its provider and is now off.`;
}

/** The daily check of every enabled model. */
export async function checkModels(
  db: Db,
  env: Env,
  createModel?: typeof getModel,
  alert: typeof sendAlert = sendAlert,
): Promise<{ checked: number; failed: number }> {
  const { connection, version } = await loadConnection(env, alert);
  const { rows } = await loadModels(db);
  const results = await Promise.all(
    rows
      .filter(({ enabled }) => enabled)
      .map(async (model) => ({ model, probe: await probeModel(connection, model, createModel) })),
  );
  const gone = new Set(
    results.filter(({ probe }) => probe.status === GONE).map(({ model }) => model.id),
  );

  for (const { model, probe } of results) {
    const saved = await saveProbe(env, model, probe, version);
    if (!saved) continue;
    if (gone.has(model.id)) {
      const replacement = followFallbacks(rows, model).find(
        ({ id, enabled }) => enabled && !gone.has(id),
      );
      await alert(env, await retire(env, model, probe, replacement));
    } else if (saved.failures === MAX_FAILURES) {
      await alert(env, `${model.label} failed ${MAX_FAILURES} daily checks: ${probe.failure}.`);
    }
  }
  return {
    checked: results.length,
    failed: results.filter(({ probe }) => probe.failure !== null).length,
  };
}
