import { models, type schema, settings } from "@chatbot-ai/db/schema";
import type { FileLimits, KnowledgeLimits } from "@chatbot-ai/shared/schemas";
import { asc, eq } from "drizzle-orm";
import type { DrizzleD1Database } from "drizzle-orm/d1";
import { DEFAULT_MODEL_ID, ModelSetupError } from "./models";

export type Db = DrizzleD1Database<typeof schema>;
export type ModelRow = typeof models.$inferSelect;
export type SettingValues = Partial<Record<typeof settings.$inferSelect.key, string>>;

/** Every model and setting, read together so that they agree with each other. */
export async function loadModels(db: Db) {
  const [rows, settingRows] = await db.batch([
    db.select().from(models).orderBy(asc(models.label)),
    db.select({ key: settings.key, value: settings.value }).from(settings),
  ]);
  const values: SettingValues = Object.fromEntries(
    settingRows.map(({ key, value }) => [key, value]),
  );
  return { rows, settings: values };
}

/** The limits for uploads, with the defaults that hold until an admin changes them. */
export const fileLimits = (values: SettingValues): FileLimits => ({
  maxFileMb: Number(values.max_file_mb ?? 10),
  maxFilesPerMessage: Number(values.max_files_per_message ?? 5),
});

/** The limits for knowledge bases, with the defaults that hold until an admin changes them. */
export const knowledgeLimits = (values: SettingValues): KnowledgeLimits => ({
  knowledgeBases: Number(values.knowledge_bases_per_user ?? 5),
  documentsPerBase: Number(values.documents_per_base ?? 100),
  maxDocumentMb: Number(values.max_document_mb ?? 4),
});

export const findModel = async (db: Db, id: string): Promise<ModelRow | undefined> =>
  db.select().from(models).where(eq(models.id, id)).get();

/** The fallbacks that would be tried after a model, in order. Stops at a loop. */
export function followFallbacks(rows: ModelRow[], first: ModelRow): ModelRow[] {
  const chain: ModelRow[] = [];
  let next = rows.find(({ id }) => id === first.fallbackModelId);
  while (next && next.id !== first.id && !chain.includes(next)) {
    chain.push(next);
    const { fallbackModelId } = next;
    next = rows.find(({ id }) => id === fallbackModelId);
  }
  return chain;
}

export const makesLoop = (rows: ModelRow[], id: string, fallbackModelId: string): boolean => {
  if (id === fallbackModelId) return true;
  const fallback = rows.find((row) => row.id === fallbackModelId);
  return fallback !== undefined && followFallbacks(rows, fallback).some((row) => row.id === id);
};

/** The model that names conversations: its own setting while that is enabled, or the default. */
export async function resolveTitleModel(db: Db): Promise<ModelRow> {
  const { rows, settings: values } = await loadModels(db);
  const chosen = rows.find(({ id, enabled }) => enabled && id === values.title_model_id);
  const model = chosen ?? rows.find(({ id }) => id === values.default_model_id);
  if (!model) throw new ModelSetupError("The default model is missing");
  return model;
}

export interface ResolvedModel {
  model: ModelRow;
  /** Tried in order, only when the model fails before its first output. */
  fallbacks: ModelRow[];
  /** The label of the conversation's own model, when it is turned off. */
  unavailableModel?: string;
  systemPrompt?: string;
  settings: SettingValues;
  /** Set when the messages hold an image and this model cannot read it. */
  imageProblem?: string;
}

/** Decides the models of one turn. An answer that is running keeps what it started with. */
export async function resolveModel(
  db: Db,
  pinnedId: string | null,
  { hasImages }: { hasImages: boolean },
): Promise<ResolvedModel> {
  const { rows, settings: values } = await loadModels(db);
  const pinned =
    pinnedId === null || pinnedId === DEFAULT_MODEL_ID
      ? undefined
      : rows.find(({ id }) => id === pinnedId);

  const model = pinned?.enabled ? pinned : rows.find(({ id }) => id === values.default_model_id);
  if (!model) throw new ModelSetupError("The default model is missing");

  const readers = rows.filter((row) => row.enabled && row.supportsImages);
  return {
    model,
    imageProblem:
      hasImages && !model.supportsImages
        ? `${model.label} cannot read images. ${
            readers.length > 0
              ? `Choose ${readers.map(({ label }) => label).join(" or ")}.`
              : "No model here can, so send the message without images."
          }`
        : undefined,
    fallbacks: followFallbacks(rows, model).filter(
      (row) => row.enabled && (row.supportsImages || !hasImages),
    ),
    unavailableModel: pinned && !pinned.enabled ? pinned.label : undefined,
    systemPrompt: values.system_prompt || undefined,
    settings: values,
  };
}
