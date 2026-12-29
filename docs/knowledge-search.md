# Choosing the search for the knowledge base

Step 1 of #38. The Cloudflare docs were read on 2026-12-29. No billed trial was run: it needs the owner's
account and would call real models, which the tests must never do. Every number below is from the docs.

- <https://developers.cloudflare.com/ai-search/platform/limits-pricing/>
- <https://developers.cloudflare.com/ai-search/configuration/models/ai-gateway/>
- <https://developers.cloudflare.com/ai-search/api/search/workers-binding/>
- <https://developers.cloudflare.com/vectorize/platform/pricing/>
- <https://developers.cloudflare.com/workers-ai/platform/pricing/>
- <https://developers.cloudflare.com/workers-ai/features/markdown-conversion/>

## What the knowledge base needs

- `index`, `search` and `remove` behind one interface (`apps/api/src/knowledge.ts`), with a local mock, because
  Docker with an empty `.env` must start (rule 12).
- Separation between users that a forged ID cannot break.
- Passages with stable IDs, so a citation opens the passage it came from.
- PDF, DOCX, XLSX and Markdown.
- Every model call through AI Gateway, with tokens and cost in `usage_events`, and no text in the logs (rules 9
  and 11).

## Option A: Cloudflare AI Search (managed)

Creates an instance, parses and chunks the files, embeds them, keeps a hybrid index (vector and BM25), can rerank
with `@cf/baai/bge-reranker-base`, and can answer from the chunks with citations. It reads `.pdf`, `.docx`,
`.xlsx` and `.md`. A search returns `chunks` with `id`, `score`, `text` and `item.key`, which is what a citation
needs.

| | Workers Free | Workers Paid |
| --- | --- | --- |
| Instances per account | 100 | 5,000, then $0.10 each a month |
| Files per instance | 100,000 | 1M (500K with hybrid search) |
| File size | 4 MiB (10 MiB for text and PDF with OCR) | the same |
| Included each month | 5M ingestion tokens, 10 GB-month storage, 1,000 semantic and 1,000 full-text queries | the same |
| Beyond that | $0.75 per M ingestion tokens, $2 per GB-month, $0.75 per 1,000 semantic queries | the same |
| Crawled pages a day | 500 | no limit |

- **Rules:** Workers AI embedding and reranking calls run under AI Search. The docs say they "do not appear in
  your AI Gateway logs or count toward your Workers AI usage". Those calls cannot go through `getModel()`, and
  their tokens never reach `usage_events`. Generation and query rewriting do use the instance's `ai_gateway_id`.
- **Price per token:** ingestion is $0.75 per million tokens, against $0.0118 per million for embedding with
  bge-m3 ourselves. A semantic query is $0.00075; 1,024 queried dimensions on Vectorize is about $0.00001.
- **Tenancy:** one instance per user is what Cloudflare recommends for separation. The namespace binding creates,
  lists and deletes instances at runtime, so no account API token is needed, but a Free account stops at 100
  users with a knowledge base.
- **Local:** no local simulation. `remote: true` proxies to a deployed instance, so our own mock is needed
  either way.

## Option B: Vectorize with Workers AI embeddings (own pipeline)

`env.AI.toMarkdown()` already converts PDF, DOCX, XLSX and Markdown (free for text, and `files.ts` already calls
it with the gateway). We chunk the Markdown, embed with `@cf/baai/bge-m3` (1,024 dimensions, multilingual)
through `createAI` and `getModel()`, upsert into one Vectorize index under a namespace per user, keep the passage
text in R2, and cite by chunk ID.

| | Workers Free | Workers Paid |
| --- | --- | --- |
| Indexes | 100 | 50,000 |
| Namespaces per index | 1,000 | 50,000 |
| Stored dimensions | 5M | 10M, then $0.05 per 100M |
| Queried dimensions a month | 30M | 50M, then $0.01 per 1M |
| Embedding | bge-m3 $0.0118 per M input tokens (Workers AI: 10,000 neurons a day free) | the same |

- **Rules:** fits. Embedding is an ordinary model call: it goes through the gateway, `usage_events` records its
  tokens and cost, and `MockEmbeddingModel` from `ai/test` keeps the tests offline. A namespace per user keeps
  the separation inside the query, and the owner check in D1 still comes first.
- **The catch:** 5M stored dimensions on Free is about 4,800 chunks of 1,024 dimensions, about two 4 MB
  documents. Real use needs Workers Paid ($5 a month minimum); after that storage is close to free — $0.05 per
  100M dimensions is about 50 four-MB documents.

## Choice

**Vectorize**, because:

1. It keeps rules 9 and 11: every model call goes through AI Gateway and is recorded with its tokens. AI Search
   would need an exception written into CLAUDE.md.
2. It costs far less per token and per query, and that cost lands in the same `usage_events` as every other model
   call.
3. The pipeline is ours, so chunk size, citations and reranking are code that tests can reach with mocks.

We give up hybrid keyword search and reranking until we build them. Step 3 can start with plain vector search
and add reranking once there is a reason to.

**Needs the owner:** Workers Paid, $5 a month. On the Free plan, Vectorize's 5M stored dimensions is about two
4 MB documents. If the plan stays Free, AI Search fits the Free plan better (10 GB-month of storage and 100
instances), at the price of an exception to the AI Gateway rule and a higher price per token.
