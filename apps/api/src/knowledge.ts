import { documents, knowledgeBases } from "@chatbot-ai/db/schema";
import type {
  DocumentType,
  KnowledgeBase,
  KnowledgeBaseDetail,
  KnowledgeDocument,
  KnowledgeLimits,
  Passage,
} from "@chatbot-ai/shared/schemas";
import { embedMany } from "ai";
import { and, asc, desc, eq, inArray, isNull, lt, sql } from "drizzle-orm";
import { loadConnection } from "./connection";
import { detectDocumentType } from "./file-type";
import { cleanName, readUpTo } from "./files";
import { log } from "./log";
import { EMBEDDING_MODEL_ID, getEmbeddingModel, PRIVATE_CALL } from "./models";
import { type Db, knowledgeLimits, loadModels } from "./resolve-model";
import type { Env } from "./types";
import { recordEmbedding } from "./usage";

type BaseRow = typeof knowledgeBases.$inferSelect;
type DocRow = typeof documents.$inferSelect;

/** How long an unfinished delete waits before the scheduled job tries it again. */
const RETRY_AFTER_MS = 60_000;
const RETRY_BATCH = 50;
/** A document that has not finished indexing after this long is picked up again. */
const STUCK_MS = 10 * 60 * 1000;
/** One passage of about this many characters. */
const CHUNK_CHARS = 1_500;
const EMBED_BATCH = 100;

const FILE_PREFIX = "knowledge/files/";
const PASSAGE_PREFIX = "knowledge/passages/";

/** The file itself. */
const fileKeyOf = (id: string) => `${FILE_PREFIX}${id}`;
/** Its passages, as JSON, for citations and for the local search. */
const passagesKeyOf = (id: string) => `${PASSAGE_PREFIX}${id}.json`;
const vectorIdOf = (documentId: string, position: number) => `${documentId}:${position}`;

/** The message is for the user. */
export class DocumentRefusedError extends Error {
  override name = "DocumentRefusedError";
  constructor(
    message: string,
    readonly status: 400 | 409 | 413 | 415 | 422,
  ) {
    super(message);
  }
}

const toBase = (row: BaseRow, documentCount: number): KnowledgeBase => ({
  id: row.id,
  name: row.name,
  createdAt: row.createdAt.getTime(),
  updatedAt: row.updatedAt.getTime(),
  documentCount,
});

const toDocument = (row: DocRow): KnowledgeDocument => ({
  id: row.id,
  name: row.name,
  mime: row.mime as DocumentType,
  size: row.size,
  status: row.status,
  error: row.error,
  chunks: row.chunks,
  createdAt: row.createdAt.getTime(),
});

/** Every query for one knowledge base goes through this, so none can forget the owner. */
const ownedBase = (userId: string, id: string) =>
  and(
    eq(knowledgeBases.id, id),
    eq(knowledgeBases.userId, userId),
    isNull(knowledgeBases.deletedAt),
  );

const ownedDocument = (userId: string, baseId: string, id: string) =>
  and(
    eq(documents.id, id),
    eq(documents.knowledgeBaseId, baseId),
    eq(documents.userId, userId),
    isNull(documents.deletedAt),
  );

/** The knowledge bases of one user, newest first, with how many documents each holds. */
export async function listKnowledgeBases(db: Db, userId: string): Promise<KnowledgeBase[]> {
  const [rows, counts] = await db.batch([
    db
      .select()
      .from(knowledgeBases)
      .where(and(eq(knowledgeBases.userId, userId), isNull(knowledgeBases.deletedAt)))
      .orderBy(desc(knowledgeBases.updatedAt), desc(knowledgeBases.id)),
    db
      .select({ baseId: documents.knowledgeBaseId, count: sql<number>`COUNT(*)` })
      .from(documents)
      .where(and(eq(documents.userId, userId), isNull(documents.deletedAt)))
      .groupBy(documents.knowledgeBaseId),
  ]);
  const byBase = new Map(counts.map(({ baseId, count }) => [baseId, Number(count)]));
  return rows.map((row) => toBase(row, byBase.get(row.id) ?? 0));
}

export type CreateBaseRefusal = "no-user" | "limit";

/** The limit is checked in the statement itself, so parallel requests agree. */
export async function createKnowledgeBase(
  db: Db,
  userId: string,
  name: string,
  limits: KnowledgeLimits,
): Promise<KnowledgeBase | CreateBaseRefusal> {
  const id = crypto.randomUUID();
  const now = Date.now();
  const { meta } = await db.run(
    sql`INSERT INTO knowledge_bases (id, user_id, name, created_at, updated_at)
        SELECT ${id}, ${userId}, ${name}, ${now}, ${now}
        WHERE EXISTS (SELECT 1 FROM user WHERE id = ${userId})
          AND (SELECT COUNT(*) FROM knowledge_bases WHERE user_id = ${userId} AND deleted_at IS NULL) < ${limits.knowledgeBases}`,
  );
  if (meta.changes > 0) return { id, name, createdAt: now, updatedAt: now, documentCount: 0 };
  const user = await db.run(sql`SELECT 1 FROM user WHERE id = ${userId}`);
  return user.results.length > 0 ? "limit" : "no-user";
}

/** Null when the knowledge base is not this user's. */
export async function getKnowledgeBase(
  db: Db,
  userId: string,
  id: string,
): Promise<KnowledgeBaseDetail | null> {
  const base = await db.select().from(knowledgeBases).where(ownedBase(userId, id)).get();
  if (!base) return null;
  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.knowledgeBaseId, id),
        eq(documents.userId, userId),
        isNull(documents.deletedAt),
      ),
    )
    .orderBy(asc(documents.createdAt), asc(documents.id));
  return { ...toBase(base, rows.length), documents: rows.map(toDocument) };
}

/** Null when the knowledge base is not this user's. */
export async function renameKnowledgeBase(
  db: Db,
  userId: string,
  id: string,
  name: string,
): Promise<KnowledgeBase | null> {
  const row = await db
    .update(knowledgeBases)
    .set({ name, updatedAt: new Date() })
    .where(ownedBase(userId, id))
    .returning()
    .get();
  if (!row) return null;
  const count = await db
    .select({ count: sql<number>`COUNT(*)` })
    .from(documents)
    .where(and(eq(documents.knowledgeBaseId, id), isNull(documents.deletedAt)))
    .get();
  return toBase(row, Number(count?.count ?? 0));
}

/** Whether the knowledge base exists and is this user's. Checked before a body is read. */
export async function ownsKnowledgeBase(db: Db, userId: string, id: string): Promise<boolean> {
  const row = await db
    .select({ id: knowledgeBases.id })
    .from(knowledgeBases)
    .where(ownedBase(userId, id))
    .get();
  return row !== undefined;
}

/**
 * Stores a new document and leaves it waiting to be indexed. The limit and the owner check are in
 * the statement itself, so parallel uploads agree. Null when the knowledge base is gone.
 */
export async function saveDocument(
  db: Db,
  env: Env,
  userId: string,
  baseId: string,
  fullName: string,
  body: ReadableStream<Uint8Array> | null,
): Promise<KnowledgeDocument | null> {
  const { maxDocumentMb, documentsPerBase } = knowledgeLimits((await loadModels(db)).settings);
  const bytes = body && (await readUpTo(body, maxDocumentMb * 1024 * 1024));
  if (bytes === null && body) {
    throw new DocumentRefusedError(`The file is larger than ${maxDocumentMb} MB.`, 413);
  }
  if (!bytes?.byteLength) throw new DocumentRefusedError("The file is empty.", 400);

  const name = cleanName(fullName);
  const mime = detectDocumentType(bytes, name);
  if (!mime) {
    throw new DocumentRefusedError("Only PDF, Word, Excel, TXT, MD and CSV files work.", 415);
  }

  const id = crypto.randomUUID();
  const now = Date.now();
  const r2Key = fileKeyOf(id);
  const { meta } = await db.run(
    sql`INSERT INTO documents (id, knowledge_base_id, user_id, name, mime, size, r2_key, status, created_at)
        SELECT ${id}, ${baseId}, ${userId}, ${name}, ${mime}, ${bytes.byteLength}, ${r2Key}, 'waiting', ${now}
        WHERE EXISTS (SELECT 1 FROM knowledge_bases WHERE id = ${baseId} AND user_id = ${userId} AND deleted_at IS NULL)
          AND (SELECT COUNT(*) FROM documents WHERE knowledge_base_id = ${baseId} AND deleted_at IS NULL) < ${documentsPerBase}`,
  );
  if (meta.changes === 0) {
    // The caller checked the owner, so what is left is the limit.
    if (!(await ownsKnowledgeBase(db, userId, baseId))) return null;
    throw new DocumentRefusedError(
      `A knowledge base holds ${documentsPerBase} documents at most. Delete one to add another.`,
      409,
    );
  }
  // The row comes first, so that every object in R2 can be found again.
  await env.BUCKET.put(r2Key, bytes);
  return {
    id,
    name,
    mime,
    size: bytes.byteLength,
    status: "waiting",
    error: null,
    chunks: 0,
    createdAt: now,
  };
}

/** The text of a document, as Markdown. */
async function documentText(env: Env, name: string, mime: DocumentType, bytes: Uint8Array) {
  if (mime === "text/plain" || mime === "text/markdown" || mime === "text/csv") {
    return new TextDecoder().decode(bytes);
  }
  // Workers AI has no local simulation, and the apps must start without credentials.
  if (!env.AI && env.ENVIRONMENT === "local") return `Mock text of ${name}`;
  if (!env.AI) throw new Error("The AI binding is missing");
  if (!env.AI_GATEWAY_ID) throw new Error("AI_GATEWAY_ID is missing");
  const result = await env.AI.toMarkdown(
    { name, blob: new Blob([bytes], { type: mime }) },
    {
      gateway: { id: env.AI_GATEWAY_ID, ...PRIVATE_CALL },
      // Describing the pictures in a PDF would call a billed model for each of them.
      conversionOptions: { pdf: { metadata: false, images: { convert: false } } },
    },
  );
  if (result.format === "error" || !result.data.trim()) {
    throw new DocumentRefusedError("No text could be read from this file.", 422);
  }
  return result.data;
}

/** Splits a text into passages of about CHUNK_CHARS characters. */
export function passagesOf(text: string): string[] {
  const cleaned = text.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  const passages: string[] = [];
  for (let start = 0; start < cleaned.length; start += CHUNK_CHARS) {
    const piece = cleaned.slice(start, start + CHUNK_CHARS).trim();
    if (piece) passages.push(piece);
  }
  return passages;
}

/** One passage that the search found. */
export interface KnowledgeHit {
  documentId: string;
  position: number;
  score: number;
}

interface IndexInput {
  userId: string;
  knowledgeBaseId: string;
  documentId: string;
  passages: string[];
}

/** How the passages are indexed and found. The local mock does the same without Cloudflare. */
export interface KnowledgeIndex {
  /** Stores a document's passages. Returns how many vectors it wrote and the tokens it used. */
  index(input: IndexInput): Promise<{ chunks: number; tokens: number }>;
  /** The closest passages of one of this user's knowledge bases, best first. */
  search(input: {
    userId: string;
    knowledgeBaseId: string;
    query: string;
    topK: number;
  }): Promise<KnowledgeHit[]>;
  /** Removes one document's vectors. */
  remove(input: { userId: string; documentId: string; chunks: number }): Promise<void>;
}

/** Vectorize, one namespace per user, with bge-m3 embeddings through the gateway. */
function vectorizeIndex(env: Env, index: VectorizeIndex): KnowledgeIndex {
  return {
    async index({ userId, knowledgeBaseId, documentId, passages }) {
      const { connection } = await loadConnection(env);
      const model = getEmbeddingModel(connection);
      const started = Date.now();
      const vectors: VectorizeVector[] = [];
      let tokens = 0;
      for (let start = 0; start < passages.length; start += EMBED_BATCH) {
        const batch = passages.slice(start, start + EMBED_BATCH);
        const result = await embedMany({ model, values: batch });
        tokens += result.usage.tokens;
        result.embeddings.forEach((values, offset) => {
          const position = start + offset;
          vectors.push({
            id: vectorIdOf(documentId, position),
            values,
            namespace: userId,
            metadata: { documentId, position, knowledgeBaseId },
          });
        });
      }
      for (let start = 0; start < vectors.length; start += EMBED_BATCH) {
        await index.upsert(vectors.slice(start, start + EMBED_BATCH));
      }
      await recordEmbedding(
        env,
        { requestId: `embed:${documentId}`, userId, tokens },
        Date.now() - started,
      );
      return { chunks: passages.length, tokens };
    },
    async search({ userId, knowledgeBaseId, query, topK }) {
      const { connection } = await loadConnection(env);
      const model = getEmbeddingModel(connection);
      const result = await embedMany({ model, values: [query] });
      const matches = await index.query(result.embeddings[0], {
        topK,
        namespace: userId,
        returnMetadata: "all",
        filter: { knowledgeBaseId },
      });
      return matches.matches.flatMap(({ score, metadata }) => {
        const documentId = metadata?.documentId;
        const position = metadata?.position;
        return typeof documentId === "string" && typeof position === "number"
          ? [{ documentId, position, score }]
          : [];
      });
    },
    async remove({ documentId, chunks }) {
      const ids = Array.from({ length: chunks }, (_, position) => vectorIdOf(documentId, position));
      for (let start = 0; start < ids.length; start += EMBED_BATCH) {
        await index.deleteByIds(ids.slice(start, start + EMBED_BATCH));
      }
    },
  };
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/**
 * The local index: no vectors, just the words of the passages. It reads the same R2 objects that
 * citations use, so an empty .env has a working knowledge base.
 */
function mockIndex(env: Env): KnowledgeIndex {
  return {
    async index({ passages }) {
      return { chunks: passages.length, tokens: Math.ceil(passages.join("").length / 4) };
    },
    async search({ userId, knowledgeBaseId, query, topK }) {
      const wanted = wordsOf(query);
      if (wanted.size === 0) return [];
      const listed = await env.BUCKET.list({ prefix: PASSAGE_PREFIX });
      const hits: KnowledgeHit[] = [];
      for (const { key } of listed.objects) {
        const object = await env.BUCKET.get(key);
        if (!object) continue;
        const stored = (await object.json()) as {
          userId: string;
          knowledgeBaseId: string;
          passages: string[];
        };
        if (stored.userId !== userId || stored.knowledgeBaseId !== knowledgeBaseId) continue;
        const documentId = key.slice(PASSAGE_PREFIX.length, -".json".length);
        stored.passages.forEach((passage, position) => {
          const words = wordsOf(passage);
          let shared = 0;
          for (const word of wanted) if (words.has(word)) shared += 1;
          if (shared > 0) hits.push({ documentId, position, score: shared / wanted.size });
        });
      }
      return hits.sort((a, b) => b.score - a.score).slice(0, topK);
    },
    async remove() {},
  };
}

/** The index of this deployment: Vectorize when the binding is there, else the local mock. */
export function indexOf(env: Env, db: Db): KnowledgeIndex {
  void db;
  return env.VECTORIZE ? vectorizeIndex(env, env.VECTORIZE) : mockIndex(env);
}

/**
 * Reads the document, splits it into passages, embeds them and stores them. Safe to repeat: a
 * retry replaces the vectors of the same IDs. A failure leaves the row marked failed, with a
 * message for the user and never any text.
 */
export async function indexDocument(db: Db, env: Env, id: string): Promise<void> {
  const row = await db
    .select()
    .from(documents)
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
    .get();
  if (!row || row.status === "ready") return;

  const started = Date.now();
  await db
    .update(documents)
    .set({ status: "indexing", error: null })
    .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
    .run();
  try {
    const object = await env.BUCKET.get(row.r2Key);
    if (!object) throw new Error("The file is gone");
    const bytes = new Uint8Array(await object.arrayBuffer());
    const text = await documentText(env, row.name, row.mime as DocumentType, bytes);
    const passages = passagesOf(text);
    if (passages.length === 0)
      throw new DocumentRefusedError("No text could be read from this file.", 422);

    // The passages come first: a search that finds a vector must find its text.
    await env.BUCKET.put(
      passagesKeyOf(id),
      JSON.stringify({ userId: row.userId, knowledgeBaseId: row.knowledgeBaseId, passages }),
    );
    const { chunks, tokens } = await indexOf(env, db).index({
      userId: row.userId,
      knowledgeBaseId: row.knowledgeBaseId,
      documentId: id,
      passages,
    });
    await db
      .update(documents)
      .set({ status: "ready", chunks, error: null })
      .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
      .run();
    log.info("knowledge.document.indexed", {
      documentId: id,
      chunks,
      tokens,
      model: EMBEDDING_MODEL_ID,
      latencyMs: Date.now() - started,
    });
  } catch (error) {
    const message =
      error instanceof DocumentRefusedError
        ? error.message
        : "The document could not be read. Try another file.";
    await db
      .update(documents)
      .set({ status: "failed", error: message, chunks: 0 })
      .where(and(eq(documents.id, id), isNull(documents.deletedAt)))
      .run();
    log.error("knowledge.document.failed", {
      documentId: id,
      error: error instanceof Error ? error.name : typeof error,
      latencyMs: Date.now() - started,
    });
  }
}

/** Marks a failed document as waiting again. Null when it is not this user's or not failed. */
export async function retryDocument(
  db: Db,
  userId: string,
  baseId: string,
  id: string,
): Promise<KnowledgeDocument | null> {
  const row = await db
    .update(documents)
    .set({ status: "waiting", error: null })
    .where(and(ownedDocument(userId, baseId, id), eq(documents.status, "failed")))
    .returning()
    .get();
  return row ? toDocument(row) : null;
}

/** Removes a document's vectors, its file and its passages, then its row. */
async function clearDocument(db: Db, env: Env, row: DocRow): Promise<void> {
  await indexOf(env, db).remove({
    userId: row.userId,
    documentId: row.id,
    chunks: row.chunks,
  });
  await env.BUCKET.delete([row.r2Key, passagesKeyOf(row.id)]);
  await db.delete(documents).where(eq(documents.id, row.id));
}

/** True when there was one to remove. False also when it is not this user's. */
export async function deleteDocument(
  db: Db,
  env: Env,
  userId: string,
  baseId: string,
  id: string,
): Promise<boolean> {
  // Marked first, so a search or a retry that is running finds it gone.
  const row = await db
    .update(documents)
    .set({ deletedAt: new Date() })
    .where(ownedDocument(userId, baseId, id))
    .returning()
    .get();
  if (!row) return false;
  await clearDocument(db, env, row);
  return true;
}

/** Only for a knowledge base already marked as deleted. Safe to repeat. */
export async function finishKnowledgeBaseDelete(db: Db, env: Env, id: string): Promise<void> {
  const rows = await db.select().from(documents).where(eq(documents.knowledgeBaseId, id));
  for (const row of rows) await clearDocument(db, env, row);
  await db.delete(knowledgeBases).where(eq(knowledgeBases.id, id));
}

/** True when there was one to remove. False also when it is not this user's. */
export async function deleteKnowledgeBase(
  db: Db,
  env: Env,
  userId: string,
  id: string,
): Promise<boolean> {
  const row = await db
    .update(knowledgeBases)
    .set({ deletedAt: new Date() })
    .where(ownedBase(userId, id))
    .returning()
    .get();
  if (!row) return false;
  await finishKnowledgeBaseDelete(db, env, id);
  return true;
}

/** The scheduled job finishes what a failure left. One failure does not stop the rest. */
export async function retryKnowledgeDeletes(
  db: Db,
  env: Env,
  now = Date.now(),
): Promise<{ finished: number; failed: number }> {
  const rows = await db
    .select({ id: knowledgeBases.id })
    .from(knowledgeBases)
    .where(lt(knowledgeBases.deletedAt, new Date(now - RETRY_AFTER_MS)))
    .orderBy(knowledgeBases.deletedAt)
    .limit(RETRY_BATCH);
  let failed = 0;
  for (const { id } of rows) {
    try {
      await finishKnowledgeBaseDelete(db, env, id);
    } catch (error) {
      failed += 1;
      log.error("knowledge.delete.failed", {
        knowledgeBaseId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
  return { finished: rows.length - failed, failed };
}

/** Scheduled: a document left waiting or indexing, as after a restart, is indexed again. */
export async function resumeDocuments(db: Db, env: Env, now = Date.now()): Promise<number> {
  const rows = await db
    .select({ id: documents.id })
    .from(documents)
    .where(
      and(
        inArray(documents.status, ["waiting", "indexing"]),
        lt(documents.createdAt, new Date(now - STUCK_MS)),
        isNull(documents.deletedAt),
      ),
    )
    .limit(RETRY_BATCH);
  for (const { id } of rows) await indexDocument(db, env, id);
  return rows.length;
}

/** For an account that is gone: clears the knowledge bases it still has marked. */
export async function clearKnowledgeBases(db: Db, env: Env, ids: string[]): Promise<void> {
  for (const id of ids) {
    try {
      await finishKnowledgeBaseDelete(db, env, id);
    } catch (error) {
      log.error("knowledge.delete.failed", {
        knowledgeBaseId: id,
        error: error instanceof Error ? error.name : typeof error,
      });
    }
  }
}

/** A passage that the search found, with its text. */
export interface RetrievedPassage {
  documentId: string;
  name: string;
  position: number;
  text: string;
  score: number;
}

/**
 * The passages of one knowledge base that best match a question. Only documents that are still
 * there, still ready and still in the base are returned; a deleted document drops out at once.
 */
export async function searchPassages(
  db: Db,
  env: Env,
  {
    userId,
    knowledgeBaseId,
    query,
    topK,
  }: { userId: string; knowledgeBaseId: string; query: string; topK: number },
): Promise<RetrievedPassage[]> {
  const hits = await indexOf(env, db).search({ userId, knowledgeBaseId, query, topK });
  if (hits.length === 0) return [];
  const rows = await db
    .select({ id: documents.id, name: documents.name })
    .from(documents)
    .where(
      and(
        eq(documents.knowledgeBaseId, knowledgeBaseId),
        eq(documents.userId, userId),
        eq(documents.status, "ready"),
        isNull(documents.deletedAt),
      ),
    );
  const nameOf = new Map(rows.map((row) => [row.id, row.name]));
  const passagesOfDocument = new Map<string, string[]>();
  const found: RetrievedPassage[] = [];
  for (const hit of hits) {
    const name = nameOf.get(hit.documentId);
    if (!name) continue;
    if (!passagesOfDocument.has(hit.documentId)) {
      const object = await env.BUCKET.get(passagesKeyOf(hit.documentId));
      const stored = object ? ((await object.json()) as { passages?: string[] }) : null;
      passagesOfDocument.set(hit.documentId, stored?.passages ?? []);
    }
    const text = passagesOfDocument.get(hit.documentId)?.[hit.position];
    if (typeof text === "string") {
      found.push({
        documentId: hit.documentId,
        name,
        position: hit.position,
        text,
        score: hit.score,
      });
    }
  }
  return found;
}

/**
 * One passage, for the owner of its document, and only through its knowledge base. Null for
 * anyone else, for a document of another base, and when it is gone.
 */
export async function getPassage(
  db: Db,
  env: Env,
  userId: string,
  baseId: string,
  documentId: string,
  position: number,
): Promise<Passage | null> {
  const row = await db
    .select({ id: documents.id, name: documents.name })
    .from(documents)
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.knowledgeBaseId, baseId),
        eq(documents.userId, userId),
        isNull(documents.deletedAt),
      ),
    )
    .get();
  if (!row) return null;
  const object = await env.BUCKET.get(passagesKeyOf(documentId));
  const stored = object ? ((await object.json()) as { passages?: string[] }) : null;
  const text = stored?.passages?.[position];
  if (typeof text !== "string") return null;
  return { documentId, name: row.name, position, text };
}
