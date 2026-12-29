import { schema } from "@chatbot-ai/db/schema";
import type {
  DocumentType,
  KnowledgeBase,
  KnowledgeBaseDetail,
  KnowledgeBaseList,
  KnowledgeDocument,
} from "@chatbot-ai/shared/schemas";
import { drizzle } from "drizzle-orm/d1";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { detectDocumentType } from "./file-type";
import {
  finishKnowledgeBaseDelete,
  indexDocument,
  indexOf,
  passagesOf,
  retryKnowledgeDeletes,
} from "./knowledge";
import { callAdmin, resetModels } from "./test-admin";
import { env, fetchWorker, request } from "./test-chat";

const db = drizzle(env.DB, { schema });
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** A ZIP with stored (uncompressed) entries. Enough for the type check, which reads no data. */
function zipOf(entries: Record<string, string>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(entries)) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(content);
    const local = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(local.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(4, 20, true);
    view.setUint32(18, data.length, true);
    view.setUint32(22, data.length, true);
    view.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    parts.push(local, data);

    const entry = new Uint8Array(46 + nameBytes.length);
    const entryView = new DataView(entry.buffer);
    entryView.setUint32(0, 0x02014b50, true);
    entryView.setUint16(4, 20, true);
    entryView.setUint16(6, 20, true);
    entryView.setUint32(20, data.length, true);
    entryView.setUint32(24, data.length, true);
    entryView.setUint16(28, nameBytes.length, true);
    entry.set(nameBytes, 46);
    central.push(entry);
    offset += local.length + data.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, Object.keys(entries).length, true);
  endView.setUint16(10, Object.keys(entries).length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of all) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

const docxBytes = () =>
  zipOf({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": "<w:document/>",
  });
const xlsxBytes = () =>
  zipOf({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": "<workbook/>",
  });
const macroBytes = () =>
  zipOf({
    "[Content_Types].xml": "<Types/>",
    "word/document.xml": "<w:document/>",
    "word/vbaProject.bin": "macro",
  });
/** An executable with the .docx name. */
const exeBytes = () => new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

const md = (text: string) => new TextEncoder().encode(text);

const createBase = async (userId: string, name = "Handbook") => {
  const response = await request("/api/knowledge-bases", userId, {
    method: "POST",
    body: JSON.stringify({ name }),
  });
  expect(response.status).toBe(201);
  return response.json<KnowledgeBase>();
};

const upload = (userId: string, baseId: string, name: string, body: Uint8Array, type?: string) =>
  request(`/api/knowledge-bases/${baseId}/documents?name=${encodeURIComponent(name)}`, userId, {
    method: "POST",
    body,
    ...(type && { headers: { "Content-Type": type } }),
  });

const detailOf = async (userId: string, baseId: string) => {
  const response = await request(`/api/knowledge-bases/${baseId}`, userId);
  expect(response.status).toBe(200);
  return response.json<KnowledgeBaseDetail>();
};

/** Waits until the document leaves waiting or indexing. */
const settled = async (userId: string, baseId: string, id: string) => {
  let document: KnowledgeDocument | undefined;
  await vi.waitFor(async () => {
    document = (await detailOf(userId, baseId)).documents.find((row) => row.id === id);
    expect(document).toBeDefined();
    expect(["ready", "failed"]).toContain(document?.status);
  });
  return document as KnowledgeDocument;
};

beforeEach(async () => {
  await resetModels();
  await env.DB.batch(
    ["DELETE FROM documents", "DELETE FROM knowledge_bases"].map((sql) => env.DB.prepare(sql)),
  );
  // The files and passages of earlier tests would still be found by the local search.
  const stored = await env.BUCKET.list({ prefix: "knowledge/" });
  if (stored.objects.length > 0) {
    await env.BUCKET.delete(stored.objects.map(({ key }) => key));
  }
});

describe("detectDocumentType", () => {
  it("recognises Word and Excel by what is inside the ZIP", () => {
    expect(detectDocumentType(docxBytes(), "report.docx")).toBe(DOCX);
    expect(detectDocumentType(xlsxBytes(), "sheet.xlsx")).toBe(XLSX);
    expect(detectDocumentType(md("# Title"), "notes.md")).toBe("text/markdown");
    expect(detectDocumentType(new TextEncoder().encode("%PDF-1.7"), "a.pdf")).toBe(
      "application/pdf",
    );
  });

  it("refuses a renamed executable, a macro-enabled file and a plain ZIP", () => {
    expect(detectDocumentType(exeBytes(), "report.docx")).toBeNull();
    expect(detectDocumentType(macroBytes(), "report.docx")).toBeNull();
    expect(detectDocumentType(zipOf({ "a.txt": "x" }), "a.docx")).toBeNull();
    expect(detectDocumentType(zipOf({ "word/document.xml": "x" }), "a.docx")).toBeNull();
  });

  it("refuses a ZIP that claims to unpack far larger than the upload", () => {
    const bomb = zipOf({ "[Content_Types].xml": "x", "word/document.xml": "x" });
    const view = new DataView(bomb.buffer);
    // The central directory says the document unpacks to 1 GB.
    let at = -1;
    for (let index = 0; index < bomb.length - 4; index++) {
      if (
        bomb[index] === 0x50 &&
        bomb[index + 1] === 0x4b &&
        bomb[index + 2] === 1 &&
        bomb[index + 3] === 2
      ) {
        at = index;
        break;
      }
    }
    expect(at).toBeGreaterThan(0);
    view.setUint32(at + 24, 1024 * 1024 * 1024, true);
    expect(detectDocumentType(bomb, "bomb.docx")).toBeNull();
  });

  it("refuses images: a knowledge base holds text", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(detectDocumentType(png, "picture.png")).toBeNull();
  });
});

describe("the knowledge base routes", () => {
  it("needs a session for every route", async () => {
    const headers = { Origin: "http://localhost:5173" };
    for (const [method, path] of [
      ["GET", "/api/knowledge-bases"],
      ["POST", "/api/knowledge-bases"],
      ["GET", "/api/knowledge-bases/one"],
      ["PATCH", "/api/knowledge-bases/one"],
      ["DELETE", "/api/knowledge-bases/one"],
      ["POST", "/api/knowledge-bases/one/documents?name=a.md"],
      ["POST", "/api/knowledge-bases/one/documents/two/retry"],
      ["DELETE", "/api/knowledge-bases/one/documents/two"],
    ] as const) {
      const init = method === "GET" ? { method } : { method, headers };
      expect((await fetchWorker(path, init)).status).toBe(401);
    }
  });

  it("gives another user 404 for the base, its documents and every change", async () => {
    const base = await createBase("alice");
    const uploadResponse = await upload("alice", base.id, "notes.md", md("The sky is blue."));
    const document = await uploadResponse.json<KnowledgeDocument>();

    expect((await request(`/api/knowledge-bases/${base.id}`, "vic")).status).toBe(404);
    expect(
      (
        await request(`/api/knowledge-bases/${base.id}`, "vic", {
          method: "PATCH",
          body: JSON.stringify({ name: "Mine now" }),
        })
      ).status,
    ).toBe(404);
    expect(
      (await request(`/api/knowledge-bases/${base.id}`, "vic", { method: "DELETE" })).status,
    ).toBe(404);
    expect((await upload("vic", base.id, "x.md", md("x"))).status).toBe(404);
    expect(
      (
        await request(`/api/knowledge-bases/${base.id}/documents/${document.id}/retry`, "vic", {
          method: "POST",
        })
      ).status,
    ).toBe(404);
    expect(
      (
        await request(`/api/knowledge-bases/${base.id}/documents/${document.id}`, "vic", {
          method: "DELETE",
        })
      ).status,
    ).toBe(404);
    // And the list never shows it.
    expect(
      (await (await request("/api/knowledge-bases", "vic")).json<KnowledgeBaseList>())
        .knowledgeBases,
    ).toEqual([]);
    // Nothing changed for the owner.
    const mine = await detailOf("alice", base.id);
    expect(mine.name).toBe("Handbook");
    expect(mine.documents).toHaveLength(1);
  });

  it("creates, lists, renames and deletes a base, with the limits from the settings", async () => {
    const first = await createBase("alice", "Handbook");
    expect(first.documentCount).toBe(0);

    const list = await (await request("/api/knowledge-bases", "alice")).json<KnowledgeBaseList>();
    expect(list.knowledgeBases.map(({ name }) => name)).toEqual(["Handbook"]);
    expect(list.limits).toEqual({ knowledgeBases: 5, documentsPerBase: 100, maxDocumentMb: 4 });

    const renamed = await request(`/api/knowledge-bases/${first.id}`, "alice", {
      method: "PATCH",
      body: JSON.stringify({ name: "Policies" }),
    });
    expect(renamed.status).toBe(200);
    expect((await renamed.json<KnowledgeBase>()).name).toBe("Policies");

    expect(
      (await request(`/api/knowledge-bases/${first.id}`, "alice", { method: "DELETE" })).status,
    ).toBe(204);
    expect((await request(`/api/knowledge-bases/${first.id}`, "alice")).status).toBe(404);
  });

  it("refuses a name that is empty or too long", async () => {
    for (const name of ["", "   ", "x".repeat(81)]) {
      const response = await request("/api/knowledge-bases", "alice", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      expect(response.status).toBe(400);
    }
  });

  it("stops at the admin's limit of knowledge bases", async () => {
    expect((await callAdmin("/settings", "PATCH", { knowledgeBases: 1 })).status).toBe(200);
    await createBase("alice");
    const second = await request("/api/knowledge-bases", "alice", {
      method: "POST",
      body: JSON.stringify({ name: "Another" }),
    });
    expect(second.status).toBe(409);
    // Another user still has their own allowance.
    await createBase("vic");
  });
});

describe("documents", () => {
  it("uploads Markdown, PDF, Word and Excel, and indexes each one", async () => {
    const base = await createBase("alice");
    const uploads: [string, Uint8Array, DocumentType][] = [
      ["notes.md", md("# Notes\n\nRefunds take 14 days."), "text/markdown"],
      ["guide.pdf", new TextEncoder().encode("%PDF-1.7 body"), "application/pdf"],
      ["report.docx", docxBytes(), DOCX],
      ["sheet.xlsx", xlsxBytes(), XLSX],
    ];
    for (const [name, body, mime] of uploads) {
      const response = await upload("alice", base.id, name, body);
      expect(response.status).toBe(201);
      const document = await response.json<KnowledgeDocument>();
      expect(document.mime).toBe(mime);
      expect(document.status).toBe("waiting");
      const done = await settled("alice", base.id, document.id);
      expect(done.status).toBe("ready");
      expect(done.chunks).toBeGreaterThan(0);
      expect(done.error).toBeNull();
    }
    const detail = await detailOf("alice", base.id);
    expect(detail.documentCount).toBe(4);
    const list = await (await request("/api/knowledge-bases", "alice")).json<KnowledgeBaseList>();
    expect(list.knowledgeBases[0].documentCount).toBe(4);
    expect(detail.documents.map(({ name }) => name)).toEqual([
      "notes.md",
      "guide.pdf",
      "report.docx",
      "sheet.xlsx",
    ]);
  });

  it("refuses an executable with a Word name, a macro file and an image", async () => {
    const base = await createBase("alice");
    const bad: [string, Uint8Array][] = [
      ["report.docx", exeBytes()],
      ["macro.docx", macroBytes()],
      ["picture.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
    ];
    for (const [name, body] of bad) {
      const response = await upload("alice", base.id, name, body);
      expect(response.status).toBe(415);
      expect(await response.json<{ error: string }>()).toEqual({
        error: "Only PDF, Word, Excel, TXT, MD and CSV files work.",
      });
    }
    expect((await detailOf("alice", base.id)).documents).toEqual([]);
  });

  it("refuses a document over the admin's size limit", async () => {
    expect((await callAdmin("/settings", "PATCH", { maxDocumentMb: 1 })).status).toBe(200);
    const base = await createBase("alice");
    const response = await upload("alice", base.id, "big.md", md("x".repeat(1024 * 1024 + 1)));
    expect(response.status).toBe(413);
    expect((await response.json<{ error: string }>()).error).toBe("The file is larger than 1 MB.");
  });

  it("stops at the admin's limit of documents", async () => {
    expect((await callAdmin("/settings", "PATCH", { documentsPerBase: 1 })).status).toBe(200);
    const base = await createBase("alice");
    expect((await upload("alice", base.id, "one.md", md("one"))).status).toBe(201);
    const second = await upload("alice", base.id, "two.md", md("two"));
    expect(second.status).toBe(409);
    expect((await second.json<{ error: string }>()).error).toContain("1 documents at most");
  });

  it("marks a document failed when its file is gone, and indexes it again on retry", async () => {
    const base = await createBase("alice");
    // A row as an upload leaves it, but with no file in R2.
    const uploaded = { id: crypto.randomUUID() } as KnowledgeDocument;
    await env.DB.prepare(
      `INSERT INTO documents (id, knowledge_base_id, user_id, name, mime, size, r2_key, status, created_at)
       VALUES (?, ?, 'alice', 'notes.md', 'text/markdown', 21, ?, 'waiting', 1)`,
    )
      .bind(uploaded.id, base.id, `knowledge/files/${uploaded.id}`)
      .run();
    await indexDocument(db, env, uploaded.id);
    const failed = (await detailOf("alice", base.id)).documents[0];
    expect(failed.status).toBe("failed");
    expect(failed.error).toBe("The document could not be read. Try another file.");
    expect(failed.chunks).toBe(0);

    // Retry, with the file back, as an upload would have stored it.
    await env.BUCKET.put(`knowledge/files/${uploaded.id}`, md("Refunds take 14 days."));
    const retry = await request(
      `/api/knowledge-bases/${base.id}/documents/${uploaded.id}/retry`,
      "alice",
      { method: "POST" },
    );
    expect(retry.status).toBe(200);
    expect((await retry.json<KnowledgeDocument>()).status).toBe("waiting");
    const done = await settled("alice", base.id, uploaded.id);
    expect(done.status).toBe("ready");
    expect(done.error).toBeNull();
  });

  it("removes the file, the passages and the row when a document is deleted", async () => {
    const base = await createBase("alice");
    const uploaded = await (
      await upload("alice", base.id, "notes.md", md("Refunds take 14 days."))
    ).json<KnowledgeDocument>();
    await settled("alice", base.id, uploaded.id);
    expect(await env.BUCKET.head(`knowledge/files/${uploaded.id}`)).not.toBeNull();
    expect(await env.BUCKET.head(`knowledge/passages/${uploaded.id}.json`)).not.toBeNull();

    const removed = await request(
      `/api/knowledge-bases/${base.id}/documents/${uploaded.id}`,
      "alice",
      { method: "DELETE" },
    );
    expect(removed.status).toBe(204);
    expect(await env.BUCKET.head(`knowledge/files/${uploaded.id}`)).toBeNull();
    expect(await env.BUCKET.head(`knowledge/passages/${uploaded.id}.json`)).toBeNull();
    expect((await detailOf("alice", base.id)).documents).toEqual([]);
  });

  it("removes every document when its knowledge base is deleted, and finishes a failed delete", async () => {
    const base = await createBase("alice");
    const uploaded = await (
      await upload("alice", base.id, "notes.md", md("Refunds take 14 days."))
    ).json<KnowledgeDocument>();
    await settled("alice", base.id, uploaded.id);

    expect(
      (await request(`/api/knowledge-bases/${base.id}`, "alice", { method: "DELETE" })).status,
    ).toBe(204);
    expect(await env.BUCKET.head(`knowledge/files/${uploaded.id}`)).toBeNull();
    expect((await request(`/api/knowledge-bases/${base.id}`, "alice")).status).toBe(404);

    // A base left marked, as after a failure, is finished by the scheduled job.
    await env.DB.prepare(
      "INSERT INTO knowledge_bases (id, user_id, name, created_at, updated_at, deleted_at) VALUES ('left', 'alice', 'Left', 1, 1, 1)",
    ).run();
    expect(await retryKnowledgeDeletes(db, env)).toEqual({ finished: 1, failed: 0 });
    await finishKnowledgeBaseDelete(db, env, "left");
    const left = await env.DB.prepare("SELECT 1 FROM knowledge_bases WHERE id = 'left'").first();
    expect(left).toBeNull();
  });
});

describe("the index", () => {
  it("finds a passage by its words, for its owner only", async () => {
    const base = await createBase("alice");
    const notes = await (
      await upload("alice", base.id, "notes.md", md("Refunds take 14 days from delivery."))
    ).json<KnowledgeDocument>();
    await settled("alice", base.id, notes.id);
    const other = await createBase("vic");
    const theirs = await (
      await upload("vic", other.id, "theirs.md", md("Refunds are never given, says the handbook."))
    ).json<KnowledgeDocument>();
    await settled("vic", other.id, theirs.id);

    const index = indexOf(env, db);
    const hits = await index.search({
      userId: "alice",
      knowledgeBaseId: base.id,
      query: "How long do refunds take?",
      topK: 5,
    });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].documentId).toBe(notes.id);
    expect(hits.every(({ documentId }) => documentId === notes.id)).toBe(true);

    const forVic = await index.search({
      userId: "vic",
      knowledgeBaseId: other.id,
      query: "How long do refunds take?",
      topK: 5,
    });
    expect(forVic.every(({ documentId }) => documentId === theirs.id)).toBe(true);
    expect(forVic.some(({ documentId }) => documentId === notes.id)).toBe(false);
    // A user with no documents finds nothing, whatever they ask.
    expect(
      await index.search({
        userId: "nobody",
        knowledgeBaseId: base.id,
        query: "refunds",
        topK: 5,
      }),
    ).toEqual([]);
    // Another of alice's own knowledge bases never sees this document.
    const elsewhere = await createBase("alice", "Other");
    expect(
      await index.search({
        userId: "alice",
        knowledgeBaseId: elsewhere.id,
        query: "How long do refunds take?",
        topK: 5,
      }),
    ).toEqual([]);
  });

  it("keeps the passages of a document in R2, split into pieces", async () => {
    const base = await createBase("alice");
    const long = "Sentence about refunds. ".repeat(200);
    const uploaded = await (
      await upload("alice", base.id, "long.md", md(long))
    ).json<KnowledgeDocument>();
    await settled("alice", base.id, uploaded.id);

    const stored = await env.BUCKET.get(`knowledge/passages/${uploaded.id}.json`);
    const parsed = (await stored?.json()) as { userId: string; passages: string[] };
    expect(parsed.userId).toBe("alice");
    expect(parsed.passages.length).toBeGreaterThan(1);
    expect(parsed.passages.join("").replace(/\s/g, "")).toBe(long.replace(/\s/g, ""));
    expect(passagesOf("")).toEqual([]);
  });
});

describe("an account", () => {
  it("exports its knowledge bases and documents, and deleting it leaves nothing", async () => {
    const base = await createBase("alice", "Handbook");
    const uploaded = await (
      await upload("alice", base.id, "notes.md", md("Refunds take 14 days."))
    ).json<KnowledgeDocument>();
    await settled("alice", base.id, uploaded.id);

    const exported = await (await request("/api/account/export", "alice")).json<{
      knowledgeBases: { name: string; documents: { name: string }[] }[];
    }>();
    expect(exported.knowledgeBases).toHaveLength(1);
    expect(exported.knowledgeBases[0].name).toBe("Handbook");
    expect(exported.knowledgeBases[0].documents.map(({ name }) => name)).toEqual(["notes.md"]);

    const email = `alice@example.test`;
    const deleted = await request("/api/account", "alice", {
      method: "DELETE",
      body: JSON.stringify({ email }),
    });
    expect(deleted.status).toBe(204);
    await vi.waitFor(async () => {
      expect(await env.BUCKET.head(`knowledge/files/${uploaded.id}`)).toBeNull();
    });
    const left = await env.DB.prepare(
      "SELECT (SELECT COUNT(*) FROM knowledge_bases WHERE user_id = 'alice') AS bases, (SELECT COUNT(*) FROM documents WHERE user_id = 'alice') AS docs",
    ).first<{ bases: number; docs: number }>();
    expect(left).toEqual({ bases: 0, docs: 0 });
  });
});

describe("the knowledge settings", () => {
  it("accepts the limits and refuses nonsense", async () => {
    for (const [key, value] of [
      ["knowledgeBases", 10],
      ["documentsPerBase", 200],
      ["maxDocumentMb", 8],
    ] as const) {
      expect((await callAdmin("/settings", "PATCH", { [key]: value })).status).toBe(200);
    }
    for (const [key, value] of [
      ["knowledgeBases", -1],
      ["knowledgeBases", 101],
      ["documentsPerBase", 20_000],
      ["maxDocumentMb", 0],
      ["maxDocumentMb", 21],
    ] as const) {
      expect((await callAdmin("/settings", "PATCH", { [key]: value })).status).toBe(400);
    }
    const settings = await (await callAdmin("/settings")).json<Record<string, number>>();
    expect(settings).toMatchObject({
      knowledgeBases: 10,
      documentsPerBase: 200,
      maxDocumentMb: 8,
    });
  });
});
