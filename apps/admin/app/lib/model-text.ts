import type { AdminModel } from "@chatbot-ai/shared/admin";

export const testResult = ({ health, lastLatencyMs, lastError, lastTestedAt }: AdminModel) => {
  if (health === "untested") return "Not tested";
  const at = lastTestedAt ? `, ${new Date(lastTestedAt).toLocaleString()}` : "";
  if (health === "failed") return `Failed: ${lastError ?? "unknown error"}${at}`;
  return lastLatencyMs === null
    ? "Passed"
    : `Passed in ${(lastLatencyMs / 1000).toFixed(1)} s${at}`;
};

/** A model that is on and passed can be the default at once. Others need a test first. */
export const isReady = ({ enabled, health }: AdminModel) => enabled && health === "ok";
