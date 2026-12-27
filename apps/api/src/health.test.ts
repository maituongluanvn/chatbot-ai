import { schema } from "@chatbot-ai/db/schema";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkModels } from "./health";
import { getMockModel, type getModel } from "./models";
import { loadModels } from "./resolve-model";
import { resetModels } from "./test-admin";
import { env } from "./test-chat";

const db = drizzle(env.DB, { schema });
const DEFAULT = "gpt-oss-120b";
const FALLBACK = "qwen3.8-27b";

const alert = vi.fn(async (_env: unknown, _text: string) => true);
const alerts = () => alert.mock.calls.map(([, text]) => text);

/** Models named here fail with an HTTP status. The others answer. */
const check = (failures: Record<string, number>) => {
  const create: typeof getModel = (_env, model) => {
    const id = model.providerModelId.split("/").at(-1) as string;
    const statusCode = failures[id];
    if (!statusCode) return getMockModel(id);
    return new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({
          message: "x",
          url: "https://gateway.example",
          requestBodyValues: {},
          statusCode,
        });
      },
    });
  };
  return checkModels(db, env, create, alert);
};

const state = async () => {
  const { rows, settings } = await loadModels(db);
  const get = (id: string) => rows.find((row) => row.id === id);
  return { default: settings.default_model_id, first: get(DEFAULT), second: get(FALLBACK) };
};
const linkFallback = () =>
  env.DB.prepare("UPDATE models SET fallback_model_id = ? WHERE id = ?")
    .bind(FALLBACK, DEFAULT)
    .run();

beforeEach(async () => {
  alert.mockClear();
  await resetModels();
});

describe("the daily model check", () => {
  it("checks only enabled models, and says nothing when all answer", async () => {
    expect(await check({ "glm-5.3": 500 })).toEqual({ checked: 2, failed: 0 });
    expect(alerts()).toEqual([]);
  });

  it("moves the default to its fallback when the default is gone, with an audit row", async () => {
    await linkFallback();
    await check({ [DEFAULT]: 410 });
    const after = await state();
    expect(after.default).toBe(FALLBACK);
    expect(after.first).toMatchObject({ enabled: false, health: "failed" });
    expect(after.second?.enabled).toBe(true);
    expect(alerts()).toEqual([expect.stringContaining("default is now Qwen 3.8 27B")]);
    const { results } = await env.DB.prepare(
      "SELECT actor, action, target FROM admin_audit ORDER BY id",
    ).all();
    expect(results).toEqual([
      { actor: "system", action: "setting.edit", target: "default_model_id" },
      { actor: "system", action: "model.disable", target: DEFAULT },
    ]);
  });

  it("turns off another model that is gone, and leaves the default", async () => {
    await check({ [FALLBACK]: 410 });
    const after = await state();
    expect(after.default).toBe(DEFAULT);
    expect(after.second?.enabled).toBe(false);
    expect(alerts()).toHaveLength(1);
  });

  it("keeps a default without a fallback, and warns the admin", async () => {
    await check({ [DEFAULT]: 410 });
    expect(await state()).toMatchObject({ default: DEFAULT, first: { enabled: true } });
    expect(alerts()).toEqual([expect.stringContaining("no enabled fallback")]);
  });

  it("does not move the default to a fallback that is gone too", async () => {
    await linkFallback();
    await check({ [DEFAULT]: 410, [FALLBACK]: 410 });
    expect(await state()).toMatchObject({ default: DEFAULT, second: { enabled: false } });
  });

  it("marks a model unhealthy and alerts once, after three failures in a row", async () => {
    for (const failures of [1, 2]) {
      await check({ [DEFAULT]: 500 });
      expect((await state()).first).toMatchObject({ failures, health: "ok", enabled: true });
    }
    expect(alerts()).toEqual([]);
    await check({ [DEFAULT]: 500 });
    expect((await state()).first).toMatchObject({ health: "failed", enabled: true });
    await check({ [DEFAULT]: 500 });
    expect(alerts()).toEqual([expect.stringContaining("failed 3 daily checks")]);

    await check({});
    expect((await state()).first).toMatchObject({ failures: 0, health: "ok", lastError: null });
  });
});
