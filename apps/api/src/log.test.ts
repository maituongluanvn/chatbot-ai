import { beforeEach, describe, expect, it, vi } from "vitest";
import { sendAlert } from "./alerts";
import { log, logTo } from "./log";
import { resetModels } from "./test-admin";
import { env } from "./test-chat";

const rows = async () =>
  (
    await env.DB.prepare(
      "SELECT level, event, request_id, fields FROM server_logs ORDER BY id",
    ).all<{ level: string; event: string; request_id: string | null; fields: string }>()
  ).results;

beforeEach(resetModels);

describe("logTo", () => {
  it("logs to the console and stores only the allowlisted fields", async () => {
    const spy = vi.spyOn(log, "error");
    await logTo(env, "error", "chat.turn.failed", {
      requestId: "r1",
      conversationId: "c1",
      modelId: "m",
      inputTokens: 10,
      outputTokens: 5,
      latencyMs: 120,
      status: "error",
      error: "Error",
      message: "secret user text",
      token: "secret-token",
      prompt: "hello",
    });
    expect(spy).toHaveBeenCalledWith(
      "chat.turn.failed",
      expect.objectContaining({ requestId: "r1" }),
    );
    spy.mockRestore();
    const [row] = await rows();
    expect(row).toMatchObject({
      level: "error",
      event: "chat.turn.failed",
      request_id: "r1",
    });
    expect(JSON.parse(row?.fields ?? "{}")).toEqual({
      conversationId: "c1",
      modelId: "m",
      inputTokens: 10,
      outputTokens: 5,
      latencyMs: 120,
      status: "error",
      error: "Error",
    });
  });

  it("stores info and warn levels too, and an empty fields object", async () => {
    await logTo(env, "info", "usage.cleaned", { expired: 2 });
    await logTo(env, "warn", "admin.login.refused", { requestId: "r2" });
    expect(await rows()).toEqual([
      {
        level: "info",
        event: "usage.cleaned",
        request_id: null,
        fields: JSON.stringify({ expired: 2 }),
      },
      { level: "warn", event: "admin.login.refused", request_id: "r2", fields: "{}" },
    ]);
  });

  it("never fails its caller when the write fails", async () => {
    const broken = {
      DB: {
        prepare: () => {
          throw new Error("D1 is down");
        },
      },
    } as unknown as Pick<typeof env, "DB">;
    await expect(logTo(broken, "info", "test.event")).resolves.toBeUndefined();
  });

  it("records an alert without a webhook", async () => {
    expect(await sendAlert({ DB: env.DB }, "Problem")).toBe(false);
    const [row] = await rows();
    expect(row).toMatchObject({ level: "error", event: "alert" });
    expect(JSON.parse(row?.fields ?? "{}")).toEqual({ text: "Problem" });
  });
});
