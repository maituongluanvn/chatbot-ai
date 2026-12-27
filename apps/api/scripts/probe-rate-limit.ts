// Finds out how many requests a minute the real model accepts, up to MAX_REQUESTS.
// It costs money and uses the account's own limit, so ask the owner before each run.
// Nothing else calls this: no test, no turbo task, no CI job.
// Usage: pnpm --filter api run probe-rate-limit MODEL_ID --spend-real-money
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generateText } from "ai";
import { environmentConnection, getModel, statusOf } from "../src/models.ts";

const MAX_REQUESTS = 25;
const MAX_COST_USD = 0.05;
const MAX_OUTPUT_TOKENS = 16;
/** More than any of our models costs, for input and output alike. */
const USD_PER_MILLION_TOKENS = 10;
const TOKENS_PER_REQUEST = 200 + MAX_OUTPUT_TOKENS;

const [modelId, flag] = process.argv.slice(2);
if (flag !== "--spend-real-money" || !modelId?.startsWith("@cf/")) {
  throw new Error("Usage: probe-rate-limit @cf/... --spend-real-money (ask the owner first)");
}

const root = join(import.meta.dirname, "../../..");
if (existsSync(join(root, ".env"))) process.loadEnvFile(join(root, ".env"));
const { AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID } = process.env;
if (!AI_ACCOUNT_ID || !AI_API_TOKEN || !AI_GATEWAY_ID) {
  throw new Error("Set AI_ACCOUNT_ID, AI_API_TOKEN and AI_GATEWAY_ID in .env");
}
const config = readFileSync(join(import.meta.dirname, "../wrangler.jsonc"), "utf8");
if (config.includes(`"AI_GATEWAY_ID": "${AI_GATEWAY_ID}"`)) {
  throw new Error("This is the gateway of the production site. Use another one.");
}

const env = { ENVIRONMENT: "local", AI_ACCOUNT_ID, AI_API_TOKEN, AI_GATEWAY_ID } as const;
const model = getModel(environmentConnection(env), {
  providerModelId: modelId,
  reasoningEffort: "low",
});
const costOfOne = (TOKENS_PER_REQUEST * USD_PER_MILLION_TOKENS) / 1_000_000;

const started = performance.now();
let accepted = 0;
for (let sent = 1; sent <= MAX_REQUESTS; sent += 1) {
  if (sent * costOfOne > MAX_COST_USD) {
    console.log(`Stopped: the next request could pass the cost limit of $${MAX_COST_USD}.`);
    break;
  }
  try {
    await generateText({
      model,
      prompt: "Answer with the word ok.",
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      maxRetries: 0,
    });
    accepted += 1;
  } catch (error) {
    const status = statusOf(error);
    console.log(`Request ${sent} was refused with HTTP ${status ?? "?"}.`);
    break;
  }
}
const seconds = ((performance.now() - started) / 1000).toFixed(0);
console.log(`${accepted} requests were accepted in ${seconds} s.`);
