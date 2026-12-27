import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { COOKIES_FILE, USER_COUNT } from "./signed-in";

const BATCH = 200; // The most that the script adds at once.

/** Signs users in by adding their sessions to the local database, before all tests. */
export default function globalSetup() {
  if (process.env.SCREENSHOTS) return; // scripts/update-screenshots.sh did it.
  const cookies: string[] = [];
  while (cookies.length < USER_COUNT) {
    const output = execFileSync(
      "docker",
      [
        "compose",
        "exec",
        "-T",
        "dev",
        "node",
        "apps/api/scripts/seed-sessions.ts",
        `${BATCH}`,
        "--mock-only",
      ],
      { encoding: "utf8" },
    );
    cookies.push(...JSON.parse(output));
  }
  mkdirSync(dirname(COOKIES_FILE), { recursive: true });
  writeFileSync(COOKIES_FILE, JSON.stringify(cookies));
}
