import { conversations, files } from "@chatbot-ai/db/schema";
import {
  type FileInfo,
  type FileType,
  isImage,
  MAX_FILE_NAME_LENGTH,
} from "@chatbot-ai/shared/schemas";
import { and, eq, exists, inArray, isNull, lt, ne, type SQL } from "drizzle-orm";
import { detectType } from "./file-type";
import { PRIVATE_CALL } from "./models";
import { type Db, fileLimits, loadModels } from "./resolve-model";
import { DAY_MS } from "./time";
import type { Env } from "./types";

type FileRow = typeof files.$inferSelect;

/** Uploads that no message uses are kept this long. */
const UNSENT_MS = DAY_MS;
// A query takes at most 100 parameters, and each file has two objects.
const BATCH = 90;

/** The message is for the user. */
export class FileRefusedError extends Error {
  override name = "FileRefusedError";
  constructor(
    message: string,
    readonly status: 400 | 413 | 415 | 422,
  ) {
    super(message);
  }
}

export const toFileInfo = ({ id, name, mime, size }: FileRow): FileInfo => ({
  id,
  name,
  mime: mime as FileType,
  size,
});

/** Where the text of a document is. A text file is its own text. */
export const textKeyOf = ({ r2Key, mime }: Pick<FileRow, "r2Key" | "mime">): string =>
  mime === "application/pdf" ? `${r2Key}.txt` : r2Key;

/** The conversation is still there. A delete marks it first and then looks for its files. */
const isKept = (db: Db, conversationId: string) =>
  exists(
    db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), isNull(conversations.deletedAt))),
  );

/** Stops reading at the limit, whatever length the browser announced. */
async function readUpTo(
  body: ReadableStream<Uint8Array>,
  limit: number,
): Promise<Uint8Array | null> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += chunk.byteLength;
    if (size > limit) return null;
    chunks.push(chunk);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function extractPdfText(env: Env, name: string, bytes: Uint8Array): Promise<string> {
  // Workers AI has no local simulation, and the apps must start without credentials.
  if (!env.AI && env.ENVIRONMENT === "local") return `Mock text of ${name}`;
  if (!env.AI) throw new Error("The AI binding is missing");
  if (!env.AI_GATEWAY_ID) throw new Error("AI_GATEWAY_ID is missing");
  const result = await env.AI.toMarkdown(
    { name: "document.pdf", blob: new Blob([bytes], { type: "application/pdf" }) },
    {
      gateway: { id: env.AI_GATEWAY_ID, ...PRIVATE_CALL },
      // Describing the pictures in a PDF would call a billed model for each of them.
      conversionOptions: { pdf: { metadata: false, images: { convert: false } } },
    },
  );
  if (result.format === "error" || !result.data.trim()) {
    throw new FileRefusedError("No text could be read from this PDF.", 422);
  }
  return result.data;
}

// Control characters could fake a line of the prompt or of a header.
const cleanName = (name: string): string =>
  name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}/\\]/gu, "_").slice(-MAX_FILE_NAME_LENGTH);

/** Returns null when the conversation is gone. */
export async function saveFile(
  db: Db,
  env: Env,
  { userId, conversationId }: { userId: string; conversationId: string },
  fullName: string,
  body: ReadableStream<Uint8Array> | null,
): Promise<FileInfo | null> {
  const { maxFileMb } = fileLimits((await loadModels(db)).settings);
  const bytes = body && (await readUpTo(body, maxFileMb * 1024 * 1024));
  if (bytes === null && body) {
    throw new FileRefusedError(`The file is larger than ${maxFileMb} MB.`, 413);
  }
  if (!bytes?.byteLength) throw new FileRefusedError("The file is empty.", 400);

  const name = cleanName(fullName);
  const mime = detectType(bytes, name);
  if (!mime) {
    throw new FileRefusedError("Only PNG, JPEG, WebP, PDF, TXT, MD and CSV files work.", 415);
  }
  const text = mime === "application/pdf" ? await extractPdfText(env, name, bytes) : null;

  // The row comes first, so that every object in R2 can be found again.
  const row: FileRow = {
    id: crypto.randomUUID(),
    userId,
    conversationId,
    r2Key: `files/${crypto.randomUUID()}`,
    name,
    mime,
    size: bytes.byteLength,
    status: "pending",
    createdAt: new Date(),
  };
  await db.insert(files).values(row);
  await env.BUCKET.put(row.r2Key, bytes);
  if (text !== null) await env.BUCKET.put(textKeyOf(row), text);

  const ready = await db
    .update(files)
    .set({ status: "ready" })
    .where(and(eq(files.id, row.id), eq(files.status, "pending"), isKept(db, conversationId)))
    .returning()
    .get();
  if (ready) return toFileInfo(ready);

  // Deleted meanwhile, and that delete may have run before the objects were there.
  await env.BUCKET.delete([row.r2Key, textKeyOf(row)]);
  await db.delete(files).where(eq(files.id, row.id));
  return null;
}

/** The file as a response, or null when it is not this user's. */
export async function getFile(
  db: Db,
  env: Env,
  userId: string,
  id: string,
): Promise<Response | null> {
  const row = await db
    .select({ file: files })
    .from(files)
    .innerJoin(conversations, eq(conversations.id, files.conversationId))
    .where(
      and(
        eq(files.id, id),
        eq(files.userId, userId),
        eq(conversations.userId, userId),
        isNull(conversations.deletedAt),
        inArray(files.status, ["ready", "sent"]),
      ),
    )
    .get();
  const object = row && (await env.BUCKET.get(row.file.r2Key));
  if (!object) return null;

  const { name, mime, size } = row.file;
  const type = mime.startsWith("text/") ? `${mime}; charset=utf-8` : mime;
  const encoded = encodeURIComponent(name).replace(/['()*]/g, escape);
  return new Response(object.body, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(size),
      "Content-Disposition": `${isImage(mime) ? "inline" : "attachment"}; filename*=UTF-8''${encoded}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, no-cache",
    },
  });
}

/** Removes the objects and then the rows, so a failure leaves the rows to try again. */
export async function deleteFiles(db: Db, env: Env, where: SQL | undefined): Promise<number> {
  let count = 0;
  for (;;) {
    const rows = await db.select().from(files).where(where).limit(BATCH);
    if (rows.length === 0) return count;
    await env.BUCKET.delete(rows.flatMap((row) => [row.r2Key, textKeyOf(row)]));
    await db.delete(files).where(
      inArray(
        files.id,
        rows.map(({ id }) => id),
      ),
    );
    count += rows.length;
  }
}

/** For the remove button in the composer. A sent file goes with its conversation. */
export async function deleteUnsentFile(
  db: Db,
  env: Env,
  userId: string,
  id: string,
): Promise<boolean> {
  // Marked first, so that a message sent at the same moment cannot use it.
  const row = await db
    .update(files)
    .set({ status: "expired" })
    .where(and(eq(files.id, id), eq(files.userId, userId), eq(files.status, "ready")))
    .returning({ id: files.id })
    .get();
  if (!row) return false;
  await deleteFiles(db, env, and(eq(files.id, id), eq(files.status, "expired")));
  return true;
}

/** Scheduled, once a day. */
export async function removeUnsentFiles(db: Db, env: Env, now = Date.now()): Promise<number> {
  await db
    .update(files)
    .set({ status: "expired" })
    .where(and(ne(files.status, "sent"), lt(files.createdAt, new Date(now - UNSENT_MS))));
  return deleteFiles(db, env, eq(files.status, "expired"));
}

/** The files of a conversation, in the order asked for. Unknown IDs are left out. */
export async function findFiles(db: Db, conversationId: string, ids: string[]): Promise<FileRow[]> {
  const found: FileRow[] = [];
  for (let start = 0; start < ids.length; start += BATCH) {
    found.push(
      ...(await db
        .select()
        .from(files)
        .where(
          and(
            eq(files.conversationId, conversationId),
            inArray(files.status, ["ready", "sent"]),
            inArray(files.id, ids.slice(start, start + BATCH)),
          ),
        )),
    );
  }
  return ids.flatMap((id) => found.find((row) => row.id === id) ?? []);
}

/** Moves files between "ready" and "sent". Returns how many of them are there. */
export async function markFiles(
  db: Db,
  conversationId: string,
  ids: string[],
  status: "ready" | "sent",
): Promise<number> {
  let count = 0;
  for (let start = 0; start < ids.length; start += BATCH) {
    const rows = await db
      .update(files)
      .set({ status })
      .where(
        and(
          eq(files.conversationId, conversationId),
          inArray(files.status, ["ready", "sent"]),
          inArray(files.id, ids.slice(start, start + BATCH)),
        ),
      )
      .returning({ id: files.id });
    count += rows.length;
  }
  return count;
}
