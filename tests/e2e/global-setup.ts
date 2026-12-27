import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { COOKIES_FILE, USER_COUNT } from "./signed-in";

/** Signs users in by adding their sessions to the local database, in one step for all tests. */
export default function globalSetup() {
  const output = execFileSync(
    "docker",
    ["compose", "exec", "-T", "dev", "node", "apps/api/scripts/seed-sessions.ts", `${USER_COUNT}`],
    { encoding: "utf8" },
  );
  mkdirSync(dirname(COOKIES_FILE), { recursive: true });
  writeFileSync(COOKIES_FILE, output);
}
