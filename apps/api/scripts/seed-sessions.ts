// Adds signed-in users to the local database and prints their cookies as JSON.
// Usage: pnpm run db:seed-sessions [count] [--mock-only]
// With --mock-only it stops when chats would call a real model. The browser tests use that.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createDevSession } from "../src/dev-session.ts";
import { runSql } from "./d1.ts";
import { requireMockModel } from "./mock-only.ts";

const count = Number(process.argv[2] ?? 1);
if (!Number.isInteger(count) || count < 1 || count > 200) throw new Error("Count: 1 to 200");

if (process.argv.includes("--mock-only")) requireMockModel();

// The Worker reads the same file, so the cookies match its secret.
const envFile = join(import.meta.dirname, "../../../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);
const secret = process.env.BETTER_AUTH_SECRET || undefined;
const sessions = await Promise.all(
  Array.from({ length: count }, () =>
    createDevSession({
      userId: `dev-${crypto.randomUUID()}`,
      token: crypto.randomUUID() + crypto.randomUUID(),
      secret,
    }),
  ),
);
runSql(`${sessions.flatMap(({ statements }) => statements).join(";\n")};`, "local");
console.log(JSON.stringify(sessions.map(({ cookie }) => cookie)));
