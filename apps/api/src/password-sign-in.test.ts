import { beforeEach, describe, expect, it } from "vitest";
import { hashPassword } from "./admin-accounts";
import { resetModels } from "./test-admin";
import { createConversation, env, fetchWorker, ORIGIN, signIn } from "./test-chat";

const PASSWORD = "p".repeat(32);

/** An account as an admin makes it. */
const makeAccount = (id: string, username: string) =>
  env.DB.batch([
    env.DB.prepare(
      `INSERT INTO user (id, name, email, username, display_username)
       VALUES (?1, ?2, ?2 || '@account.invalid', ?2, ?2)`,
    ).bind(id, username),
    env.DB.prepare(
      `INSERT INTO account (id, account_id, provider_id, user_id, password, updated_at)
       VALUES (?1 || '-credential', ?1, 'credential', ?1, ?2, 0)`,
    ).bind(id, hashPassword(PASSWORD)),
  ]);

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetchWorker(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ORIGIN, ...headers },
    body: JSON.stringify(body),
  });
const signInWith = (username: string, password: string, headers: Record<string, string> = {}) =>
  post("sign-in/username", { username, password }, headers);

const cookieOf = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");

const chatsOf = async (cookie: string) => {
  const response = await fetchWorker("/api/conversations", {
    headers: { Cookie: cookie, Origin: ORIGIN },
  });
  expect(response.status).toBe(200);
  return JSON.stringify(await response.json());
};

beforeEach(async () => {
  await resetModels();
  await env.DB.batch(
    ["DELETE FROM rate_limit", "DELETE FROM session", "DELETE FROM user"].map((sql) =>
      env.DB.prepare(sql),
    ),
  );
  await makeAccount("ann", "ann.test");
});

describe("signing in with a username and password", () => {
  it("works whatever the capitals and spaces around the name", async () => {
    const response = await signInWith(" Ann.Test ", PASSWORD);
    expect(response.status).toBe(200);
    await chatsOf(cookieOf(response));
  });

  it("answers the same for a wrong password and an unknown name", async () => {
    const wrong = await signInWith("ann.test", "x".repeat(32));
    const unknown = await signInWith("nobody", PASSWORD);
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.getSetCookie()).toEqual([]);
  });

  it("opens no sign-up or password route", async () => {
    for (const path of [
      "sign-up/email",
      "sign-in/email",
      "change-password",
      "is-username-available",
      "request-password-reset",
      "update-user",
    ]) {
      expect((await post(path, {})).status, path).toBe(404);
    }
  });

  it("moves a guest's chats into the account", async () => {
    const guest = await signIn("visitor");
    await env.DB.prepare("UPDATE user SET is_anonymous = 1 WHERE id = 'visitor'").run();
    const chat = await createConversation("visitor");
    const response = await signInWith("ann.test", PASSWORD, { Cookie: guest.Cookie as string });
    expect(response.status).toBe(200);
    expect(await chatsOf(cookieOf(response))).toContain(chat);
  });
});
