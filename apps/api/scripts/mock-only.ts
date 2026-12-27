import { runSql } from "./d1.ts";

// The same as in packages/shared, which plain Node cannot import.
const MOCK_ACCOUNT_ID = "0".repeat(32);

/** Stops when the admin site has saved a real connection, because every message would cost money. */
export function requireMockModel(): void {
  const [rows] = runSql("SELECT mode, account_id FROM ai_connection;", "local");
  const { mode, account_id } = rows[0] as { mode: string; account_id: string | null };
  if (mode !== "environment" && account_id !== MOCK_ACCOUNT_ID) {
    throw new Error("Remove the connection on the local admin site first. It calls a real model.");
  }
}
