import { describe, expect, it, vi } from "vitest";
import admin from "./index";

describe("the admin Worker", () => {
  it("passes requests on to AdminApi with their cookie, and its cookie back", async () => {
    const forward = vi.fn(
      async (_request: Request) =>
        new Response(null, { status: 204, headers: { "Set-Cookie": "admin_session=new" } }),
    );
    const response = await admin.request(
      "https://admin.example/api/admin/session",
      { method: "POST", headers: { Cookie: "admin_session=old" } },
      { ADMIN_API: { fetch: forward } },
    );
    expect(forward.mock.calls[0][0].headers.get("Cookie")).toBe("admin_session=old");
    expect(response.headers.get("Set-Cookie")).toBe("admin_session=new");
  });

  it("answers 503 when AdminApi cannot be reached", async () => {
    const fetch = vi.fn().mockRejectedValue(new Error("offline"));
    const response = await admin.request("/api/admin/models", {}, { ADMIN_API: { fetch } });
    expect(response.status).toBe(503);
  });
});
