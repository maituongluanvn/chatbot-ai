// Adds the admin that the local admin app acts as. There is no Access on localhost.
import { LOCAL_ADMIN } from "../src/local-admin.ts";
import { runSql } from "./d1.ts";

runSql(
  `INSERT OR IGNORE INTO user (id, name, email, email_verified, role)
   VALUES ('${LOCAL_ADMIN.id}', '${LOCAL_ADMIN.name}', '${LOCAL_ADMIN.email}', 1, 'admin');`,
  "local",
);
