// Makes the first admin, after that person has signed in once.
// Usage: pnpm run make-admin <email> [local|production]
import { firstAdminSql } from "../src/first-admin.ts";
import { runSql } from "./d1.ts";

const [email = "", environment = "local"] = process.argv.slice(2);
if (environment !== "local" && environment !== "production") {
  throw new Error("Environment: local or production");
}

const [rows] = runSql(firstAdminSql(email), environment);
if (rows.length === 0) {
  console.error("Nothing changed: no user with that verified address, or an admin exists already.");
  process.exit(1);
}
console.log(`Done. The user is now the first admin of ${environment}.`);
