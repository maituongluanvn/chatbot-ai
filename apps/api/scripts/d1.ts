import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const appFolder = join(import.meta.dirname, "..");

/** Runs SQL against one environment's D1 database and returns the rows of each statement. */
export function runSql(sql: string, environment: "local" | "staging" | "production"): unknown[][] {
  const folder = mkdtempSync(join(tmpdir(), "chatbot-sql-"));
  try {
    const where = environment === "local" ? "--local" : "--remote";
    const source =
      environment === "local" ? ["--file", join(folder, "query.sql")] : ["--command", sql];
    writeFileSync(join(folder, "query.sql"), sql);
    const output = execFileSync(
      join(appFolder, "node_modules/.bin/wrangler"),
      ["d1", "execute", "DB", "--env", environment, where, "--json", "--yes", ...source],
      { cwd: appFolder, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    );
    return JSON.parse(output).map((result: { results: unknown[] }) => result.results);
  } finally {
    rmSync(folder, { recursive: true });
  }
}
