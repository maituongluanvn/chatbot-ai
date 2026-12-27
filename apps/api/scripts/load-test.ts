// Opens many chats at once and sends messages in each, while other requests read D1.
// Only for the local stack with the mock model. It takes about a minute.
// Usage: docker compose exec dev pnpm --filter api run load-test [chats] [messages]
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createDevSession } from "../src/dev-session.ts";
import { runSql } from "./d1.ts";
import { requireMockModel } from "./mock-only.ts";

const BASE = "http://localhost:8787";
const [chats, messages] = [process.argv[2] ?? 50, process.argv[3] ?? 5].map(Number);
if (!(Number.isInteger(chats) && chats >= 1 && chats <= 200)) throw new Error("Chats: 1 to 200");
// The app allows 20 messages a minute, and that limit is not what this measures.
if (!(Number.isInteger(messages) && messages >= 1 && messages <= 15)) {
  throw new Error("Messages: 1 to 15");
}

const envFile = join(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
if (process.env.AI_ACCOUNT_ID || process.env.AI_API_TOKEN || process.env.AI_GATEWAY_ID) {
  throw new Error("Clear the AI_* values in .env first. With them, every message costs money.");
}
requireMockModel();
const health = (await (await fetch(`${BASE}/api/health`)).json()) as { environment?: string };
if (health.environment !== "local") throw new Error("This is not the local stack");

const origin = process.env.APP_ORIGIN || `http://localhost:${process.env.CHAT_PORT || 5173}`;
const users = await Promise.all(
  Array.from({ length: chats }, () =>
    createDevSession({
      userId: `load-${crypto.randomUUID()}`,
      token: crypto.randomUUID() + crypto.randomUUID(),
      secret: process.env.BETTER_AUTH_SECRET || undefined,
    }),
  ),
);
runSql(`${users.flatMap(({ statements }) => statements).join(";\n")};`, "local");

const times: Record<string, number[]> = {};
const failures: Record<string, number> = {};
const fail = (what: string) => {
  failures[what] = (failures[what] ?? 0) + 1;
};
const measure = (what: string, start: number) => {
  times[what] ??= [];
  times[what].push(performance.now() - start);
};

const call = async <T>(
  what: string,
  cookie: string,
  path: string,
  init: RequestInit = {},
): Promise<T> => {
  const start = performance.now();
  const headers = { Cookie: cookie, Origin: origin, "Content-Type": "application/json" };
  const response = await fetch(`${BASE}${path}`, { ...init, headers });
  const body = await response.json();
  if (response.ok) measure(what, start);
  else fail(`${what}: HTTP ${response.status}`);
  return body as T;
};

type Listener = (frame: { id?: string; done?: boolean; error?: boolean; body?: string }) => void;

async function openSocket(cookie: string, id: string) {
  const start = performance.now();
  // Node's WebSocket takes headers. The type is the browser's, which does not.
  const options = { headers: { Cookie: cookie, Origin: origin } } as unknown as string[];
  const socket = new WebSocket(`${BASE.replace("http", "ws")}/agents/chat-agent/${id}`, options);
  let listener: Listener = () => {};
  socket.addEventListener("message", ({ data }) => listener(JSON.parse(data)));
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve);
    socket.addEventListener("error", () => reject(new Error("socket refused")));
  });
  measure("open a socket", start);
  return {
    close: () => socket.close(),
    ask: (requestId: string) =>
      new Promise<void>((resolve) => {
        const sent = performance.now();
        let hasStarted = false;
        const timer = setTimeout(() => {
          fail("answer: none after 30 s");
          resolve();
        }, 30_000);
        listener = (frame) => {
          if (frame.id !== requestId) return;
          if (!hasStarted && frame.body?.includes("text-delta")) {
            hasStarted = true;
            measure("first word", sent);
          }
          if (!frame.done && !frame.error) return;
          clearTimeout(timer);
          if (frame.error || !hasStarted) fail(`answer: ${frame.body ?? "empty"}`);
          else measure("whole answer", sent);
          resolve();
        };
        const text = `load test ${"word ".repeat(40)}`;
        const message = { id: `m-${requestId}`, role: "user", parts: [{ type: "text", text }] };
        const body = JSON.stringify({ trigger: "submit-message", messages: [message] });
        const init = { method: "POST", body };
        socket.send(JSON.stringify({ type: "cf_agent_use_chat_request", id: requestId, init }));
      }),
  };
}

let isRunning = true;
const runChat = async (cookie: string) => {
  try {
    const { id } = await call<{ id: string }>("create a chat", cookie, "/api/conversations", {
      method: "POST",
      body: "{}",
    });
    const socket = await openSocket(cookie, id);
    for (let count = 0; count < messages; count += 1) await socket.ask(crypto.randomUUID());
    const saved = await call<unknown[]>(
      "read the messages",
      cookie,
      `/agents/chat-agent/${id}/get-messages`,
    );
    if (saved.length !== messages * 2) fail(`saved ${saved.length} of ${messages * 2} messages`);
    socket.close();
  } catch (error) {
    fail(error instanceof Error ? error.message : "unknown error");
  }
};
const readLists = async (cookie: string) => {
  while (isRunning) {
    await call("list the chats", cookie, "/api/conversations").catch(() => fail("list the chats"));
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
};

const start = performance.now();
const readers = users.slice(0, 20).map(({ cookie }) => readLists(cookie));
await Promise.all(users.map(({ cookie }) => runChat(cookie)));
isRunning = false;
await Promise.all(readers);

const seconds = ((performance.now() - start) / 1000).toFixed(1);
console.log(`${chats} chats at once, ${messages} messages each, in ${seconds} s`);
console.table(
  Object.fromEntries(
    Object.entries(times).map(([what, values]) => {
      values.sort((a, b) => a - b);
      const at = (part: number) =>
        Math.round(values[Math.min(values.length - 1, Math.floor(values.length * part))]);
      const row = {
        count: values.length,
        "median ms": at(0.5),
        "p95 ms": at(0.95),
        "max ms": at(1),
      };
      return [what, row];
    }),
  ),
);
if (Object.keys(failures).length > 0) {
  console.error("Failures:", failures);
  process.exitCode = 1;
}
