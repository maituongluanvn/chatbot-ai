import { z } from "zod";

/**
 * Makes a user an admin, but only while there is no admin: after that, admins are managed
 * in the admin app. The address must be verified, or anyone could claim it at a provider.
 */
export function firstAdminSql(input: string): string {
  const email = z.email().parse(input.trim().toLowerCase()).replaceAll("'", "''");
  return `UPDATE user SET role = 'admin'
    WHERE email = '${email}' AND email_verified = 1
      AND NOT EXISTS (SELECT 1 FROM user WHERE role = 'admin')
    RETURNING id`;
}
