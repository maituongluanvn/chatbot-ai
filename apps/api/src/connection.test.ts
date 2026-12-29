import { schema } from "@chatbot-ai/db/schema";
import {
  type AdminConnection,
  type AuditPage,
  MOCK_ACCOUNT_ID,
  type SaveConnection,
} from "@chatbot-ai/shared/admin";
import { APICallError } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_USERNAME } from "./admin-accounts";
import { adminApp } from "./admin-api";
import { testModel } from "./admin-models";
import { createAdminSession, LOCAL_ADMIN_PASSWORD } from "./admin-session";
import { listCatalog } from "./catalog";
import {
  explainProbe,
  getConnection,
  loadConnection,
  removeConnection,
  saveConnection,
} from "./connection";
import { checkModels } from "./health";
import { LOCAL_AUTH_SECRET } from "./local-auth-secret";
import { log } from "./log";
import { getMockModel, type getModel, type ModelConnection } from "./models";
import { loadModels } from "./resolve-model";
import { callAdmin, resetModels } from "./test-admin";
import { createConversation, env, openTab, withAgent } from "./test-chat";
import type { Env } from "./types";

const db = drizzle(env.DB, { schema });
const ACCOUNT = "a".repeat(32);
const TOKEN = "secret-token-of-the-owner-1234";
const password = LOCAL_ADMIN_PASSWORD;
const GPT = "@cf/openai/gpt-oss-120b";
const input = {
  mode: "token",
  accountId: ACCOUNT,
  gatewayId: "chat",
  token: TOKEN,
  providerModelId: GPT,
  password,
};
const tokenInput = input as SaveConnection & { mode: "token" };

const alert = vi.fn(async (_env: unknown, _text: string) => true);
const answers = vi.fn((_connection: ModelConnection, model: { providerModelId: string }) =>
  getMockModel(model.providerModelId),
);
const refuses = () =>
  new MockLanguageModelV4({
    doStream: async () => {
      throw new APICallError({
        message: `Bad token ${TOKEN}`,
        url: "https://api.cloudflare.com",
        requestBodyValues: {},
        statusCode: 401,
      });
    },
  });

const noList = (async () => {
  throw new Error("Cloudflare's list was not expected to be read");
}) as unknown as typeof fetch;

const save = (
  change: Partial<SaveConnection> = {},
  createModel: typeof getModel = answers,
  workerEnv: Env = env,
  fetcher: typeof fetch = noList,
) =>
  saveConnection(
    db,
    workerEnv,
    ADMIN_USERNAME,
    { ...tokenInput, ...change } as SaveConnection,
    createModel,
    alert,
    fetcher,
  );

const row = () =>
  env.DB.prepare("SELECT * FROM ai_connection").first<Record<string, string | number | null>>();
const healthOf = async (id: string) =>
  (await loadModels(db)).rows.find((model) => model.id === id)?.health;

/** Deployed: its own account through the binding, and a real key for tokens. */
const deployed: Env = {
  ...env,
  ENVIRONMENT: "production",
  AI: {} as Ai,
  AI_GATEWAY_ID: "of-the-deployment",
  AI_ACCOUNT_ID: undefined,
  AI_API_TOKEN: undefined,
  BETTER_AUTH_SECRET: "k".repeat(32),
};

beforeEach(async () => {
  vi.clearAllMocks();
  await resetModels();
  await env.DB.prepare(
    "DELETE FROM models WHERE provider_model_id LIKE '@cf/example/%' OR provider_model_id LIKE 'openai/%'",
  ).run();
});

describe("the saved connection", () => {
  it("is used by the next call, with the token as it was entered", async () => {
    expect((await loadConnection(env)).connection).toEqual({ kind: "mock" });
    const { connection } = await save();
    expect(connection).toMatchObject({ source: "saved", tokenLast4: "1234", problem: null });
    expect((await loadConnection(env)).connection).toEqual({
      kind: "token",
      accountId: ACCOUNT,
      gatewayId: "chat",
      apiToken: TOKEN,
    });
    expect(alert).toHaveBeenCalledOnce();
  });

  it("holds an encrypted token, with a new random part for each save", async () => {
    await save();
    const first = await row();
    await save();
    const second = await row();
    for (const saved of [first, second]) {
      expect(JSON.stringify(saved)).not.toContain(TOKEN);
      expect(atob(String(saved?.token_encrypted))).not.toContain(TOKEN);
    }
    expect(second?.token_encrypted).not.toBe(first?.token_encrypted);
  });

  it("shows the token in no response, log, alert or audit row, also after a failure", async () => {
    const logged = [vi.spyOn(log, "info"), vi.spyOn(log, "warn"), vi.spyOn(log, "error")];
    const failure = await save({}, refuses).catch((error: Error) => error.message);
    const saved = await save();
    const seen = [
      failure,
      saved,
      await getConnection(env),
      await (await callAdmin("/connection")).text(),
      await (await callAdmin("/audit")).text(),
      await (await callAdmin("/models")).text(),
      alert.mock.calls.map(([, text]) => text),
      logged.map((spy) => spy.mock.calls),
    ];
    expect(JSON.stringify(seen)).not.toContain(TOKEN);
    expect(JSON.stringify(seen)).not.toContain(TOKEN.slice(0, 12));
  });

  it("changes nothing when the default model does not answer, and says what to check", async () => {
    await save();
    const before = await row();
    await expect(save({ gatewayId: "other" }, refuses)).rejects.toThrow(/Check the token/);
    expect(await row()).toEqual(before);
    const { entries } = await (await callAdmin("/audit")).json<AuditPage>();
    expect(entries).toHaveLength(1);
  });

  it("is saved when only the fallback fails, and says so", async () => {
    await env.DB.prepare(
      "UPDATE models SET fallback_model_id = 'qwen3.8-27b' WHERE id = 'gpt-oss-120b'",
    ).run();
    const { tests } = await save({}, (_connection, model) =>
      model.providerModelId.includes("qwen") ? refuses() : getMockModel("x"),
    );
    expect(tests).toEqual([
      { label: "GPT-OSS 120B", failure: null },
      { label: "Qwen 3.8 27B", failure: expect.stringContaining("Check the token") },
    ]);
    expect(await healthOf("qwen3.8-27b")).toBe("failed");
  });

  it("keeps the token when the field is empty, but only for the same account", async () => {
    await expect(save({ token: undefined })).rejects.toThrow("Enter the token");
    await save();
    await expect(save({ token: undefined, accountId: "b".repeat(32) })).rejects.toThrow(
      "Enter the token",
    );
    expect((await row())?.account_id).toBe(ACCOUNT);

    await save({ token: undefined, gatewayId: "second" });
    expect((await loadConnection(env)).connection).toMatchObject({
      gatewayId: "second",
      apiToken: TOKEN,
    });
  });

  it("makes every model untested but disables none", async () => {
    await env.DB.prepare(
      "UPDATE models SET health = 'failed', failures = 2 WHERE id = 'glm-5.3'",
    ).run();
    await save();
    const { rows } = await loadModels(db);
    const enabled = rows.filter((model) => model.enabled).map(({ id }) => id);
    expect(enabled.sort()).toEqual(["gpt-oss-120b", "qwen3.8-27b"]);
    // The default was tested with the new values.
    expect(await healthOf("gpt-oss-120b")).toBe("ok");
    expect(await healthOf("qwen3.8-27b")).toBe("untested");
    expect(await healthOf("glm-5.3")).toBe("untested");
  });

  it("loses to a change that was saved while it was being tested", async () => {
    let isFirst = true;
    const slow: typeof getModel = (connection, model) => {
      if (!isFirst) return answers(connection, model);
      isFirst = false;
      return new MockLanguageModelV4({
        doStream: async (options) => {
          await save({ gatewayId: "winner" });
          return getMockModel("x").doStream(options);
        },
      });
    };
    await expect(save({ gatewayId: "loser" }, slow)).rejects.toThrow("Someone else changed this");
    expect((await row())?.gateway_id).toBe("winner");
    expect(await healthOf("gpt-oss-120b")).toBe("ok");
  });

  it("goes back to the deployment when it is removed, and leaves no token behind", async () => {
    await save();
    const version = Number((await row())?.version);
    expect(await removeConnection(env, ADMIN_USERNAME, alert)).toMatchObject({ source: "mock" });
    expect(await row()).toMatchObject({
      mode: "environment",
      token_encrypted: null,
      token_last4: null,
      version: version + 1,
    });
    expect(alert).toHaveBeenCalledTimes(2);
    await expect(removeConnection(env, ADMIN_USERNAME, alert)).rejects.toThrow("no saved");
  });
});

describe("the model of the form", () => {
  const NEW = "@cf/example/new";
  const listed = (properties: Record<string, unknown>, name = NEW) =>
    vi.fn(async (_url: unknown, _init?: RequestInit) =>
      Response.json({
        result: [
          {
            name,
            description: "About it",
            properties: Object.entries(properties).map(([property_id, value]) => ({
              property_id,
              value,
            })),
          },
        ],
      }),
    );
  const complete = {
    context_window: "64000",
    price: [
      { unit: "per M input tokens", price: 0.1 },
      { unit: "per M output tokens", price: 0.4 },
    ],
  };
  const saveNew = (
    fetcher: ReturnType<typeof listed>,
    createModel: typeof getModel = answers,
    providerModelId = NEW,
  ) => save({ providerModelId }, createModel, env, fetcher as unknown as typeof fetch);
  const defaultId = async () => (await loadModels(db)).settings.default_model_id;
  const find = async (id: string) => (await loadModels(db)).rows.find((model) => model.id === id);
  const actions = async () =>
    (await (await callAdmin("/audit")).json<AuditPage>()).entries.map(({ action }) => action);

  it("is tested instead of the old default, then enabled and made the default", async () => {
    // The old default does not answer in this account.
    const { tests } = await save({ providerModelId: "@cf/zai-org/glm-5.3" }, (_c, model) =>
      model.providerModelId === GPT ? refuses() : getMockModel("x"),
    );
    expect(tests).toEqual([{ label: "GLM 5.3", failure: null }]);
    expect(await defaultId()).toBe("glm-5.3");
    expect(await find("glm-5.3")).toMatchObject({ enabled: true, health: "ok" });
    expect((await actions()).sort()).toEqual(["connection.save", "model.enable", "setting.edit"]);
  });

  it("changes nothing when it does not answer", async () => {
    const before = [await row(), await loadModels(db)];
    await expect(save({ providerModelId: "@cf/zai-org/glm-5.3" }, refuses)).rejects.toThrow(
      /Nothing was saved\. GLM 5\.3: Check the token/,
    );
    await expect(saveNew(listed(complete), refuses)).rejects.toThrow(/Check the token/);
    expect([await row(), await loadModels(db)]).toEqual(before);
    expect(await actions()).toEqual([]);
  });

  it("is added with the values of Cloudflare's list, read with the new token", async () => {
    const fetcher = listed(complete);
    await saveNew(fetcher);
    expect(await find("new")).toMatchObject({
      providerModelId: NEW,
      label: "new",
      contextTokens: 64000,
      maxOutputTokens: 8192,
      inputPrice: 0.1,
      outputPrice: 0.4,
      enabled: true,
      health: "ok",
    });
    expect(await defaultId()).toBe("new");
    expect((await actions()).sort()).toEqual(["connection.save", "model.add", "setting.edit"]);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toContain(`/accounts/${ACCOUNT}/`);
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("is not added without a context size, prices or a place in the list", async () => {
    const { context_window, price } = complete;
    for (const fetcher of [
      listed({ price }),
      listed({ context_window }),
      listed({ context_window, price: price.slice(0, 1) }),
      listed(complete, "@cf/example/other"),
    ]) {
      await expect(saveNew(fetcher)).rejects.toThrow(/Nothing was saved.*Models page/);
    }
    const down = vi.fn(async () => new Response(TOKEN, { status: 500 }));
    await expect(saveNew(down)).rejects.toThrow(/Nothing was saved.*Models page/);
    expect(await row()).toMatchObject({ mode: "environment" });
    expect(await find("new")).toBeUndefined();
  });

  describe("of another company", () => {
    const SOL = "openai/gpt-6.2-sol";
    /** One model of Cloudflare's public catalog, cut to the fields that are read. */
    const published = (change: object = {}) =>
      vi.fn(async (_url: unknown, _init?: RequestInit) =>
        Response.json({
          result: {
            model_id: SOL,
            name: "GPT-6.2 Sol",
            description: "OpenAI's go-to model",
            task: "Text Generation",
            tags: ["LLM", "Multimodal"],
            context_length: 1_050_000,
            max_output_tokens: 128_000,
            metadata: { "Input modalities": "Text, image", Tools: "Functions, web search" },
            model_providers: [
              {
                byok_only: false,
                pricing: {
                  short_context_input_tokens: 2,
                  short_context_output_tokens: 10,
                  long_context_input_tokens: 4,
                  long_context_output_tokens: 15,
                },
              },
            ],
            ...change,
          },
        }),
      );

    it("is added with its public prices, and the token goes nowhere else", async () => {
      const fetcher = published();
      const { tests } = await saveNew(fetcher, answers, SOL);
      expect(tests).toEqual([{ label: "GPT-6.2 Sol", failure: null }]);
      expect(await find("openai-gpt-6.2-sol")).toMatchObject({
        providerModelId: SOL,
        contextTokens: 1_050_000,
        maxOutputTokens: 8192,
        // A chat sends 32,000 tokens at most, so the long-context price never applies.
        inputPrice: 2,
        outputPrice: 10,
        // As in Cloudflare's own example for this model.
        reasoningEffort: "medium",
        supportsImages: true,
        supportsTools: true,
        enabled: true,
      });
      expect(await defaultId()).toBe("openai-gpt-6.2-sol");
      const [url, init] = fetcher.mock.calls[0];
      expect(url).toBe(`https://api.cloudflare.com/client/v4/ai/catalog/models/${SOL}`);
      expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    });

    it("counts with the highest price of the companies that may serve it", async () => {
      const priced = (input_tokens: number, output_tokens: number, byok_only = false) => ({
        byok_only,
        pricing: { input_tokens, output_tokens },
      });
      const model_providers = [priced(1, 5), priced(2, 4), priced(9, 9, true)];
      await saveNew(published({ model_providers }), answers, SOL);
      expect(await find("openai-gpt-6.2-sol")).toMatchObject({ inputPrice: 2, outputPrice: 5 });
    });

    it("is not added without prices, a context size or a text answer", async () => {
      for (const change of [
        { model_providers: [] },
        { model_providers: [{ byok_only: false, pricing: null }] },
        {
          model_providers: [
            { byok_only: false, pricing: { input_tokens: 1, output_tokens: 1 } },
            { byok_only: false, pricing: {} },
          ],
        },
        { context_length: null },
        { task: "Text-to-Image" },
      ]) {
        await expect(saveNew(published(change), answers, SOL)).rejects.toThrow(
          /Nothing was saved.*Models page/,
        );
      }
      const unknown = vi.fn(async () => Response.json({ result: null }, { status: 404 }));
      await expect(saveNew(unknown, answers, SOL)).rejects.toThrow(/not in Cloudflare's list/);
      expect(await row()).toMatchObject({ mode: "environment" });
    });

    it("stands next to the model of the same name on Workers AI", async () => {
      const name = "openai/gpt-oss-120b";
      await saveNew(published({ model_id: name }), answers, name);
      expect((await find("gpt-oss-120b"))?.providerModelId).toBe(GPT);
      expect((await find("openai-gpt-oss-120b"))?.providerModelId).toBe(name);
    });
  });

  it("does not replace another author's model of the same name", async () => {
    const other = "@cf/example/gpt-oss-120b";
    await expect(saveNew(listed(complete, other), answers, other)).rejects.toThrow(
      /Nothing was saved.*same name/,
    );
    expect((await find("gpt-oss-120b"))?.providerModelId).toBe(GPT);
    expect(await row()).toMatchObject({ mode: "environment" });
  });

  it("saves nothing at all when the model changed during its test", async () => {
    const during =
      (sql: string): typeof getModel =>
      () =>
        new MockLanguageModelV4({
          doStream: async (options) => {
            await env.DB.prepare(sql).run();
            return getMockModel("x").doStream(options);
          },
        });
    await expect(
      save(
        { providerModelId: "@cf/zai-org/glm-5.3" },
        during("UPDATE models SET reasoning_effort = 'high' WHERE id = 'glm-5.3'"),
      ),
    ).rejects.toThrow("Someone else changed this");
    await env.DB.prepare("UPDATE models SET reasoning_effort = 'low' WHERE id = 'glm-5.3'").run();
    await expect(
      saveNew(
        listed(complete),
        during(
          `INSERT INTO models (id, provider_model_id, label, context_tokens, max_output_tokens,
             input_price, output_price) VALUES ('new', '${NEW}', 'Theirs', 1000, 500, 1, 1)`,
        ),
      ),
    ).rejects.toThrow("Someone else changed this");
    expect((await find("new"))?.label).toBe("Theirs");
    expect(await defaultId()).toBe("gpt-oss-120b");
    expect(await healthOf("gpt-oss-120b")).toBe("ok");
    expect(await row()).toMatchObject({ mode: "environment" });
    expect(await actions()).toEqual([]);
  });
});

describe("a token that cannot be read", () => {
  const withValues: Env = {
    ...env,
    AI_ACCOUNT_ID: "b".repeat(32),
    AI_API_TOKEN: "of-the-environment",
    AI_GATEWAY_ID: "of-the-environment",
  };

  it("gives an error and one alert, and never uses the environment's values", async () => {
    await save();
    const others: Env[] = [
      { ...withValues, BETTER_AUTH_SECRET: "another-secret" },
      { ...deployed, BETTER_AUTH_SECRET: undefined },
      { ...deployed, BETTER_AUTH_SECRET: "z".repeat(32) },
    ];
    for (const other of others) {
      await expect(loadConnection(other, alert)).rejects.toThrow("cannot be read");
      expect(await getConnection(other)).toMatchObject({
        source: "saved",
        problem: expect.stringContaining("cannot be read"),
      });
    }
    // One for the save, and one for all three failures.
    expect(alert).toHaveBeenCalledTimes(2);
  });

  it("includes one whose row was changed to another account", async () => {
    await save();
    await env.DB.prepare("UPDATE ai_connection SET account_id = ?").bind("c".repeat(32)).run();
    await expect(loadConnection(withValues, alert)).rejects.toThrow("cannot be read");
  });

  it("stops a chat before any model is created", async () => {
    await save();
    await env.DB.prepare("UPDATE ai_connection SET token_encrypted = 'broken'").run();
    const id = await createConversation();
    const createModel = vi.fn(() => getMockModel("x"));
    await withAgent(id, (agent) => {
      agent.createModel = createModel;
    });
    const tab = await openTab(id);
    tab.send("r1", "Hello");
    expect(await tab.waitForEnd("r1")).toMatchObject({ error: true });
    expect(createModel).not.toHaveBeenCalled();
    tab.close();
  });
});

describe("a deployed Worker", () => {
  it("refuses to save a token without a sign-in secret of its own", async () => {
    for (const BETTER_AUTH_SECRET of [undefined, "", LOCAL_AUTH_SECRET]) {
      const without = { ...deployed, BETTER_AUTH_SECRET };
      await expect(save({}, answers, without)).rejects.toThrow("BETTER_AUTH_SECRET");
      expect((await loadConnection(without)).connection).toEqual({
        kind: "binding",
        binding: deployed.AI,
        gatewayId: "of-the-deployment",
      });
    }
    expect(answers).not.toHaveBeenCalled();
  });

  it("can use another gateway of its own account, without a secret", async () => {
    const without = { ...deployed, BETTER_AUTH_SECRET: undefined };
    const binding = {
      mode: "binding",
      gatewayId: "second",
      providerModelId: GPT,
      password,
    } as const;
    await saveConnection(db, without, ADMIN_USERNAME, binding, answers, alert);
    expect((await loadConnection(without)).connection).toMatchObject({
      kind: "binding",
      gatewayId: "second",
    });
    // A local Worker has no binding.
    await expect(
      saveConnection(db, { ...env, AI: undefined }, ADMIN_USERNAME, binding, answers, alert),
    ).rejects.toThrow("Use an API token");
  });

  it("does not take the account of the mock for one", async () => {
    await save({ accountId: MOCK_ACCOUNT_ID }, answers, deployed);
    expect((await loadConnection(deployed)).connection).toMatchObject({ kind: "token" });
    expect(answers.mock.calls[0]?.[0]).toMatchObject({ kind: "token" });
  });
});

describe("a test that started before the connection changed", () => {
  const changeDuring: typeof getModel = () =>
    new MockLanguageModelV4({
      doStream: async (options) => {
        await save();
        return getMockModel("x").doStream(options);
      },
    });

  it("does not mark a model as passed", async () => {
    await expect(testModel(db, env, ADMIN_USERNAME, "glm-5.3", changeDuring)).rejects.toThrow(
      "Someone else changed this",
    );
    expect(await healthOf("glm-5.3")).toBe("untested");
  });

  it("does not count in the daily check either", async () => {
    await env.DB.prepare("UPDATE models SET enabled = 0 WHERE id = 'qwen3.8-27b'").run();
    const failing: typeof getModel = () =>
      new MockLanguageModelV4({
        doStream: async () => {
          await save();
          throw new Error("old connection");
        },
      });
    await checkModels(db, env, failing, alert);
    const { rows } = await loadModels(db);
    expect(rows.find(({ id }) => id === "gpt-oss-120b")).toMatchObject({
      health: "ok",
      failures: 0,
    });
  });
});

it("applies to the next message of an open chat, while a running answer keeps the old one", async () => {
  const id = await createConversation();
  const used: ModelConnection[] = [];
  let finish = () => {};
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await withAgent(id, (agent) => {
    agent.createModel = (connection, model) => {
      used.push(connection);
      if (used.length > 1) return getMockModel(model.providerModelId);
      return new MockLanguageModelV4({
        doStream: async (options) => {
          await gate;
          return getMockModel("x").doStream(options);
        },
      });
    };
  });
  const tab = await openTab(id);
  tab.send("r1", "one");
  await vi.waitFor(() => expect(used).toHaveLength(1));
  await save();
  finish();
  await tab.waitForEnd("r1");
  expect(tab.answer("r1")).toBe("Mock response to: one");
  expect(used[0]).toEqual({ kind: "mock" });

  // The title of the first answer, and then the second answer.
  await vi.waitFor(() => expect(used).toHaveLength(2));
  tab.send("r2", "two");
  await tab.waitForEnd("r2");
  for (const connection of used.slice(1)) expect(connection).toMatchObject({ apiToken: TOKEN });
  expect(used.length).toBeGreaterThanOrEqual(3);
  tab.close();
});

describe("the connection routes", () => {
  const ORIGIN = "http://localhost:5174";
  const call = async (method: string, body: unknown, ip = "192.0.2.7") =>
    adminApp.request(
      `${ORIGIN}/api/admin/connection`,
      {
        method,
        headers: {
          Origin: ORIGIN,
          "CF-Connecting-IP": ip,
          Cookie: `admin_session=${await createAdminSession(env, password)}`,
        },
        body: JSON.stringify(body),
      },
      env,
    );
  const mock = { ...input, accountId: MOCK_ACCOUNT_ID };

  it("need the admin password again, and stop guessing", async () => {
    expect((await call("PUT", mock)).status).toBe(200);
    const before = await row();
    const { password: _, ...withoutPassword } = mock;
    expect((await call("PUT", withoutPassword)).status).toBe(400);
    expect((await call("DELETE", {})).status).toBe(400);

    for (let count = 0; count < 5; count += 1) {
      const [method, body] = count % 2 ? ["PUT", mock] : ["DELETE", {}];
      const response = await call(method as string, { ...(body as object), password: "guess" });
      expect(response.status).toBe(403);
    }
    expect((await call("PUT", mock)).status).toBe(429);
    expect((await call("DELETE", { password })).status).toBe(429);
    expect(await row()).toEqual(before);

    expect((await call("DELETE", { password }, "192.0.2.8")).status).toBe(200);
    expect(await row()).toMatchObject({ mode: "environment" });
  });

  it("accept only the exact formats, and no address", async () => {
    for (const change of [
      { accountId: "A".repeat(32) },
      { accountId: `${ACCOUNT}/../x` },
      { gatewayId: "a/b" },
      { gatewayId: "" },
      { gatewayId: "x".repeat(65) },
      { token: "short" },
      { token: `${TOKEN}\n` },
      { url: "https://example.com" },
      { mode: "environment" },
      { providerModelId: undefined },
      { providerModelId: "gpt-oss-120b" },
      { providerModelId: "dynamic/route" },
      { providerModelId: "https://api.openai.com/v1" },
      { providerModelId: "@cf/openai/../x" },
    ]) {
      expect((await call("PUT", { ...mock, ...change })).status, JSON.stringify(change)).toBe(400);
    }
    expect(await row()).toMatchObject({ mode: "environment" });
  });

  it("show where the values come from", async () => {
    const response = await callAdmin("/connection");
    expect(await response.json<AdminConnection>()).toMatchObject({
      source: "mock",
      hasBinding: false,
      canSaveToken: true,
    });
  });
});

it("names the value to check for each kind of failure", () => {
  const explain = (status?: number, code?: number) =>
    explainProbe({ startedAt: 0, latencyMs: 0, failure: "x", status, code });
  expect(explain(401, 10000)).toContain("Check the token");
  expect(explain(400, 2001)).toContain("Check the gateway ID");
  expect(explain(404, 7003)).toContain("Check the account ID");
  expect(explain(403, 5035)).toContain("Check the model");
  expect(explain(402, 2052)).toContain("credits");
  expect(explain(403, 2049)).toContain("credits");
  expect(explain(400, 2044)).toContain("provider key");
  expect(explain(401, 2009)).toContain("provider key");
  expect(explain(429)).toContain("Try again later");
  expect(explain()).toContain("Check the gateway ID");
});

describe("Cloudflare's list of models", () => {
  const item = (name: string, properties: Record<string, unknown> = {}) => ({
    name,
    description: "About it",
    properties: Object.entries(properties).map(([property_id, value]) => ({ property_id, value })),
  });

  it("gives what Cloudflare says, without the models that are known or retired", async () => {
    await save();
    const fetcher = vi.fn(async (_url: unknown, _init?: RequestInit) =>
      Response.json({
        result: [
          item("@cf/example/new", {
            context_window: "64000",
            vision: "true",
            price: [
              { unit: "per M input tokens", price: 0.1, currency: "USD" },
              { unit: "per M output tokens", price: 0.4, currency: "USD" },
            ],
          }),
          item("@cf/example/bare"),
          item("@cf/openai/gpt-oss-120b"),
          item("@cf/example/old", { planned_deprecation_date: "2020-01-01" }),
          item("@hf/other/one"),
          { strange: true },
        ],
      }),
    );
    expect(await listCatalog(db, env, fetcher as unknown as typeof fetch)).toEqual([
      {
        providerModelId: "@cf/example/bare",
        label: "bare",
        description: "About it",
        contextTokens: null,
        inputPrice: null,
        outputPrice: null,
        supportsTools: false,
        supportsImages: false,
      },
      {
        providerModelId: "@cf/example/new",
        label: "new",
        description: "About it",
        contextTokens: 64000,
        inputPrice: 0.1,
        outputPrice: 0.4,
        supportsTools: false,
        supportsImages: true,
      },
    ]);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toMatch(
      new RegExp(`^https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/`),
    );
    expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${TOKEN}`);
  });

  it("asks for the form by hand when Cloudflare does not answer", async () => {
    await save();
    const refused = async () => new Response(TOKEN, { status: 403 });
    await expect(listCatalog(db, env, refused as unknown as typeof fetch)).rejects.toThrow(
      "Fill in the form by hand",
    );
  });
});
