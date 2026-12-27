import { describe, expect, it } from "vitest";
import { firstAdminSql } from "./first-admin";
import { env, signIn } from "./test-chat";

const run = async (email: string) =>
  (await env.DB.prepare(firstAdminSql(email)).all<{ id: string }>()).results.map(({ id }) => id);

describe("firstAdminSql", () => {
  it("makes one verified user the first admin, and never a second", async () => {
    await signIn("first");
    await signIn("second");
    await env.DB.prepare("UPDATE user SET email_verified = 0 WHERE id = 'first'").run();
    expect(await run("first@example.test")).toEqual([]);

    await env.DB.prepare("UPDATE user SET email_verified = 1 WHERE id = 'first'").run();
    expect(await run(" First@Example.test ")).toEqual(["first"]);
    expect(await run("second@example.test")).toEqual([]);
  });

  it("refuses text that is not an email address", () => {
    for (const text of ["", "x", "a@b.co' OR 1=1 --"]) expect(() => firstAdminSql(text)).toThrow();
  });
});
