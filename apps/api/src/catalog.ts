import type { CatalogModel } from "@chatbot-ai/shared/admin";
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

/** What Cloudflare says about one model. Undefined when it is retired or not in the list. */
export async function findInCatalog(
  connection: ModelConnection,
  providerModelId: string,
  fetcher: typeof fetch,
): Promise<CatalogModel | undefined> {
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
