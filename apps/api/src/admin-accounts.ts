import { createHash, randomBytes } from "node:crypto";
import {
  type AdminMe,
  type AdminRole,
  type CreateTeamMember,
  can,
  type TeamMember,
  type TeamMemberPassword,
} from "@chatbot-ai/shared/admin";
import { AdminRuleError, changedMeanwhile, writeWithAudit } from "./admin-models";
import type { Env } from "./types";

type HasDb = Pick<Env, "DB">;

/** The built-in owner. Its password is a Worker secret, and it has no row in D1. */
export const ADMIN_USERNAME = "admin";
/** Names in the audit log that must not belong to a person. */
const RESERVED = [ADMIN_USERNAME, "system"];

export interface AdminAccount extends AdminMe {
  id: string;
  passwordHash: string;
}

interface AccountRow {
  id: string;
  username: string;
  role: AdminRole;
  password_hash: string;
  created_at: number;
}

const toAccount = (row: AccountRow | null): AdminAccount | null =>
  row && { id: row.id, username: row.username, role: row.role, passwordHash: row.password_hash };

const toMember = ({ id, username, role, created_at }: AccountRow): TeamMember => ({
  id,
  username,
  role,
  createdAt: created_at,
});

/**
 * One round of SHA-256 is safe only because the server makes the password from 24 random bytes,
 * which nobody can guess. Never let a person choose it: that needs a slow hash, which does not fit
 * in the CPU time of the Workers Free plan.
 */
export const hashPassword = (password: string) =>
  createHash("sha256").update(password).digest("hex");
export const createPassword = () => randomBytes(24).toString("base64url");

export const findAccountByName = async ({ DB }: HasDb, username: string) =>
  toAccount(
    await DB.prepare("SELECT * FROM admin_accounts WHERE username = ?")
      .bind(username)
      .first<AccountRow>(),
  );

export const findAccountById = async ({ DB }: HasDb, id: string) =>
  toAccount(
    await DB.prepare("SELECT * FROM admin_accounts WHERE id = ?").bind(id).first<AccountRow>(),
  );

/** The built-in owner first. */
export async function listTeam({ DB }: HasDb): Promise<TeamMember[]> {
  const { results } = await DB.prepare(
    "SELECT * FROM admin_accounts ORDER BY username",
  ).all<AccountRow>();
  return [
    { id: ADMIN_USERNAME, username: ADMIN_USERNAME, role: "owner", createdAt: null },
    ...results.map(toMember),
  ];
}

/** The member that `actor` wants to change, when the rules allow that. */
async function findChangeable({ DB }: HasDb, actor: AdminMe, id: string): Promise<AccountRow> {
  if (id === ADMIN_USERNAME) {
    throw new AdminRuleError("The built-in owner cannot be changed here.");
  }
  const row = await DB.prepare("SELECT * FROM admin_accounts WHERE id = ?")
    .bind(id)
    .first<AccountRow>();
  if (!row) throw new AdminRuleError("This account does not exist.", 404);
  if (row.role === "owner" && !can(actor.role, "team.owners")) {
    throw new AdminRuleError("Only an owner can change an owner.", 403);
  }
  return row;
}

const checkRole = (actor: AdminMe, role: AdminRole) => {
  if (role === "owner" && !can(actor.role, "team.owners")) {
    throw new AdminRuleError("Only an owner can make someone an owner.", 403);
  }
};

const checkNotSelf = (actor: AdminMe, { username }: AccountRow) => {
  if (username === actor.username) {
    throw new AdminRuleError("You cannot do this to your own account. Ask someone else.");
  }
};

export async function addMember(
  env: HasDb,
  actor: AdminMe,
  { username, role }: Pick<CreateTeamMember, "username" | "role">,
): Promise<TeamMemberPassword> {
  checkRole(actor, role);
  if (RESERVED.includes(username)) throw new AdminRuleError("This username is taken.");
  const password = createPassword();
  const id = crypto.randomUUID();
  const createdAt = Date.now();
  const write = env.DB.prepare(
    `INSERT INTO admin_accounts (id, username, role, password_hash, created_at)
     VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
  ).bind(id, username, role, hashPassword(password), createdAt);
  const change = { actor: actor.username, action: "team.add", target: username, after: { role } };
  if (!(await writeWithAudit(env, write, change))) {
    throw new AdminRuleError("This username is taken.");
  }
  return { member: { id, username, role, createdAt }, password };
}

// Each write repeats the role that was checked, so that a change in between makes it match nothing.

export async function changeRole(
  env: HasDb,
  actor: AdminMe,
  id: string,
  role: AdminRole,
): Promise<TeamMember> {
  checkRole(actor, role);
  const row = await findChangeable(env, actor, id);
  checkNotSelf(actor, row);
  const isWritten = await writeWithAudit(
    env,
    env.DB.prepare("UPDATE admin_accounts SET role = ? WHERE id = ? AND role = ?").bind(
      role,
      id,
      row.role,
    ),
    {
      actor: actor.username,
      action: "team.role",
      target: row.username,
      before: { role: row.role },
      after: { role },
    },
  );
  if (!isWritten) throw changedMeanwhile();
  return toMember({ ...row, role });
}

/** The old password and every session made with it stop working at once. */
export async function resetPassword(
  env: HasDb,
  actor: AdminMe,
  id: string,
): Promise<TeamMemberPassword> {
  const row = await findChangeable(env, actor, id);
  const password = createPassword();
  const isWritten = await writeWithAudit(
    env,
    env.DB.prepare("UPDATE admin_accounts SET password_hash = ? WHERE id = ? AND role = ?").bind(
      hashPassword(password),
      id,
      row.role,
    ),
    { actor: actor.username, action: "team.password", target: row.username },
  );
  if (!isWritten) throw changedMeanwhile();
  return { member: toMember(row), password };
}

export async function removeMember(env: HasDb, actor: AdminMe, id: string): Promise<void> {
  const row = await findChangeable(env, actor, id);
  checkNotSelf(actor, row);
  const isWritten = await writeWithAudit(
    env,
    env.DB.prepare("DELETE FROM admin_accounts WHERE id = ? AND role = ?").bind(id, row.role),
    {
      actor: actor.username,
      action: "team.remove",
      target: row.username,
      before: { role: row.role },
    },
  );
  if (!isWritten) throw changedMeanwhile();
}
