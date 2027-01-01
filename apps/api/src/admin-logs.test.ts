import { schema } from "@chatbot-ai/db/schema";
import { LogsQuerySchema } from "@chatbot-ai/shared/admin";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it } from "vitest";
import { cleanLogs, listLogs } from "./admin-logs";
import { resetModels } from "./test-admin";
import { env } from "./test-chat";

const db = drizzle(env.DB, { schema });
const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = 1_800_000_000_000;

const add = (
  at: number,
  level: string,
  event: string,
  requestId: string | null = null,
  fields: object = {},
) =>
  env.DB.prepare(
    "INSERT INTO server_logs (at, level, event, request_id, fields) VALUES (?, ?, ?, ?, ?)",
  )
    .bind(at, level, event, requestId, JSON.stringify(fields))
    .run();

const query = (values: object = {}) => LogsQuerySchema.parse(values);

beforeEach(resetModels);

describe("listLogs", () => {
  it("lists newest first, parses fields, and pages with before and nextBefore", async () => {
    await add(NOW - 1000, "info", "first", null, { conversationId: "c1" });
    await add(NOW, "error", "second", "r1", { status: "error", latencyMs: 120 });
    const page = await listLogs(db, query(), NOW);
    expect(page.entries).toEqual([
      {
        id: expect.any(Number),
        at: NOW,
        level: "error",
        event: "second",
        requestId: "r1",
        fields: { status: "error", latencyMs: 120 },
      },
      {
        id: expect.any(Number),
        at: NOW - 1000,
        level: "info",
        event: "first",
        requestId: null,
        fields: { conversationId: "c1" },
      },
    ]);
    expect(page.nextBefore).toBeNull();

    const first = await listLogs(db, query({ limit: "1" }), NOW);
    expect(first.entries.map(({ event }) => event)).toEqual(["second"]);
    expect(first.nextBefore).toBe(first.entries[0]?.id);
    const next = await listLogs(db, query({ limit: "1", before: String(first.nextBefore) }), NOW);
    expect(next.entries.map(({ event }) => event)).toEqual(["first"]);
    expect(next.nextBefore).toBeNull();
  });

  it("filters by range, level, event and request", async () => {
    await add(NOW - 30 * 60 * 1000, "info", "a", null);
    await add(NOW - 2 * 60 * 60 * 1000, "warn", "b", "r1");
    await add(NOW - 3 * DAY_MS, "error", "c", "r2");
    await add(NOW - 20 * DAY_MS, "info", "d", "r3");
    await add(NOW - 31 * DAY_MS, "info", "e", "r4");

    const events = async (values: object) =>
      (await listLogs(db, query(values), NOW)).entries.map(({ event }) => event);
    expect(await events({ range: "1h" })).toEqual(["a"]);
    expect(await events({ range: "24h" })).toEqual(["b", "a"]);
    expect(await events({ range: "7d" })).toEqual(["c", "b", "a"]);
    expect(await events({ range: "30d" })).toEqual(["d", "c", "b", "a"]);
    expect(await events({ level: "error", range: "30d" })).toEqual(["c"]);
    expect(await events({ event: "b" })).toEqual(["b"]);
    expect(await events({ event: "b", level: "error" })).toEqual([]);
    expect(await events({ request: "r1" })).toEqual(["b"]);
    expect(await events({ event: "none" })).toEqual([]);
  });
});

describe("cleanLogs", () => {
  it("deletes rows older than 30 days and keeps the rest", async () => {
    await add(NOW - 31 * DAY_MS, "info", "old");
    await add(NOW - 30 * DAY_MS + 1000, "info", "kept");
    expect(await cleanLogs(env, NOW)).toEqual({ count: 1 });
    const { results } = await env.DB.prepare("SELECT event FROM server_logs").all<{
      event: string;
    }>();
    expect(results).toEqual([{ event: "kept" }]);
  });
});
