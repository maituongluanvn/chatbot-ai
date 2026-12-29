import { type CatalogModel, isWorkersAi } from "@chatbot-ai/shared/admin";
import { z } from "zod";
import { AdminRuleError } from "./admin-models";
import { loadConnection } from "./connection";
import type { ModelConnection } from "./models";
import { type Db, loadModels } from "./resolve-model";
import type { Env } from "./types";

const TIMEOUT_MS = 15_000;
const TASK = "Text Generation";
const NO_LIST = "Cloudflare did not send its list of models. Fill in the form by hand.";

// Cloudflare's docs do not describe an item. This is what the API sent on 2026-12-28.
const ItemSchema = z.object({
  name: z.string().startsWith("@cf/"),
  description: z.string().catch(""),
  properties: z.array(z.object({ property_id: z.string(), value: z.unknown() })).catch([]),
});

const PricesSchema = z.array(z.object({ unit: z.string(), price: z.number() })).catch([]);

type Item = z.infer<typeof ItemSchema>;

function toCatalogModel({ name, description, properties }: Item): CatalogModel {
  const propertyOf = (id: string) => properties.find((row) => row.property_id === id)?.value;
  const prices = PricesSchema.parse(propertyOf("price"));
  const priceOf = (unit: string) => prices.find((row) => row.unit === unit)?.price ?? null;
  const context = Number(propertyOf("context_window"));
  return {
    providerModelId: name,
    label: name.split("/").at(-1) as string,
    description: description.slice(0, 200),
    contextTokens: Number.isInteger(context) && context > 0 ? context : null,
    inputPrice: priceOf("per M input tokens"),
    outputPrice: priceOf("per M output tokens"),
    supportsTools: propertyOf("function_calling") === "true",
    supportsImages: propertyOf("vision") === "true",
  };
}

const isRetired = ({ properties }: Item, today: string) =>
  properties.some(
    ({ property_id, value }) =>
      property_id === "planned_deprecation_date" && typeof value === "string" && value <= today,
  );

/** For a local Worker without a connection. */
const MOCK_ITEMS = [
  {
    name: "@cf/openai/gpt-oss-20b",
    description: "A smaller open-weight model of OpenAI.",
    properties: [
      { property_id: "context_window", value: "128000" },
      {
        property_id: "price",
        value: [
          { unit: "per M input tokens", price: 0.2 },
          { unit: "per M output tokens", price: 0.3 },
        ],
      },
      { property_id: "function_calling", value: "true" },
    ],
  },
];

async function fetchItems(connection: ModelConnection, fetcher: typeof fetch): Promise<unknown[]> {
  if (connection.kind === "mock") return MOCK_ITEMS;
  if (connection.kind === "binding") {
    return connection.binding.models({ task: TASK, per_page: 100 });
  }
  const query = new URLSearchParams({ task: TASK, per_page: "100" });
  const response = await fetcher(
    `https://api.cloudflare.com/client/v4/accounts/${connection.accountId}/ai/models/search?${query}`,
    {
      headers: { Authorization: `Bearer ${connection.apiToken}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return z.object({ result: z.array(z.unknown()) }).parse(await response.json()).result;
}

const parseItems = (items: unknown[]): Item[] => {
  const today = new Date().toISOString().slice(0, 10);
  return items
    .flatMap((item) => ItemSchema.safeParse(item).data ?? [])
    .filter((item) => !isRetired(item, today));
};

const PublicPricesSchema = z.object({
  input_tokens: z.number().optional(),
  output_tokens: z.number().optional(),
  short_context_input_tokens: z.number().optional(),
  short_context_output_tokens: z.number().optional(),
  under_200k_per_1m_input_tokens: z.number().optional(),
  under_200k_per_1m_output_tokens: z.number().optional(),
});

// A model of the public catalog, as the API sent it on 2026-12-29.
const PublicModelSchema = z.object({
  name: z.string(),
  description: z.string().nullish(),
  task: z.literal("Text Generation"),
  tags: z.array(z.string()).nullish(),
  context_length: z.number().nullish(),
  max_output_tokens: z.number().nullish(),
  metadata: z.record(z.string(), z.unknown()).nullish(),
  model_providers: z
    .array(z.object({ byok_only: z.boolean().nullish(), pricing: PublicPricesSchema.nullish() }))
    .nullish(),
});

/**
 * The highest price of the companies that may serve the model, or null when one is unknown. A
 * chat sends at most MAX_CONTEXT_TOKENS, far below where any long-context price starts.
 */
function publicPrice(
  providers: z.infer<typeof PublicModelSchema>["model_providers"],
  kind: "input" | "output",
): number | null {
  const prices = (providers ?? [])
    .filter(({ byok_only }) => !byok_only)
    .map(
      ({ pricing }) =>
        pricing?.[`${kind}_tokens`] ??
        pricing?.[`short_context_${kind}_tokens`] ??
        pricing?.[`under_200k_per_1m_${kind}_tokens`],
    );
  const known = prices.filter((price) => price !== undefined);
  return known.length > 0 && known.length === prices.length ? Math.max(...known) : null;
}

/** For a local Worker without a connection. */
const MOCK_PUBLIC = {
  name: "GPT-6.2 Sol",
  description: "A model of another company.",
  task: "Text Generation",
  tags: ["Multimodal"],
  metadata: { Tools: "Functions, web search" },
  context_length: 1_050_000,
  max_output_tokens: 128_000,
  model_providers: [{ byok_only: false, pricing: { input_tokens: 2, output_tokens: 10 } }],
};

async function fetchPublic(
  connection: ModelConnection,
  id: string,
  fetcher: typeof fetch,
): Promise<unknown> {
  if (connection.kind === "mock") return id === "openai/gpt-6.2-sol" ? MOCK_PUBLIC : null;
  // Public, so it gets no token.
  const response = await fetcher(`https://api.cloudflare.com/client/v4/ai/catalog/models/${id}`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return z.object({ result: z.unknown() }).parse(await response.json()).result;
}

export type FoundModel = CatalogModel & { maxOutputTokens?: number | null };

/** A model of another company. Undefined when it is unknown or does not answer with text. */
async function findPublic(
  connection: ModelConnection,
  providerModelId: string,
  fetcher: typeof fetch,
): Promise<FoundModel | undefined> {
  const { data } = PublicModelSchema.safeParse(
    await fetchPublic(connection, providerModelId, fetcher),
  );
  if (!data) return undefined;
  const modalities = data.metadata?.["Input modalities"];
  const tags = data.tags?.join(" ") ?? "";
  return {
    providerModelId,
    label: data.name,
    description: (data.description ?? "").slice(0, 200),
    contextTokens: data.context_length ?? null,
    maxOutputTokens: data.max_output_tokens,
    inputPrice: publicPrice(data.model_providers, "input"),
    outputPrice: publicPrice(data.model_providers, "output"),
    supportsTools: /tool|function/i.test(`${tags} ${data.metadata?.Tools ?? ""}`),
    supportsImages:
      typeof modalities === "string" ? /image/i.test(modalities) : /multimodal|vision/i.test(tags),
  };
}

/** What Cloudflare says about one model. Undefined when it is retired or not in the list. */
export async function findInCatalog(
  connection: ModelConnection,
  providerModelId: string,
  fetcher: typeof fetch,
): Promise<FoundModel | undefined> {
  if (!isWorkersAi(providerModelId)) return findPublic(connection, providerModelId, fetcher);
  const items = parseItems(await fetchItems(connection, fetcher));
  const item = items.find(({ name }) => name === providerModelId);
  return item && toCatalogModel(item);
}

/** The text models of Workers AI that are not in our list yet. */
export async function listCatalog(
  db: Db,
  env: Env,
  fetcher: typeof fetch = (input, init) => fetch(input, init),
): Promise<CatalogModel[]> {
  const { connection } = await loadConnection(env);
  const items = await fetchItems(connection, fetcher).catch(() => {
    throw new AdminRuleError(NO_LIST);
  });
  const known = new Set((await loadModels(db)).rows.map((row) => row.providerModelId));
  return parseItems(items)
    .filter((item) => !known.has(item.name))
    .map(toCatalogModel)
    .sort((a, b) => a.label.localeCompare(b.label));
}
