import type { ChatAgent } from "./chat-agent";

export const version = "0.1.0";

export interface Env {
  DB: D1Database;
  BUCKET: R2Bucket;
  ChatAgent: DurableObjectNamespace<ChatAgent>;
  AI?: Ai;
  ENVIRONMENT?: string;
  AI_GATEWAY_ID?: string;
  AI_ACCOUNT_ID?: string;
  AI_API_TOKEN?: string;
  TEAM_DOMAIN?: string;
  CHAT_POLICY_AUD?: string;
  ADMIN_POLICY_AUD?: string;
}
