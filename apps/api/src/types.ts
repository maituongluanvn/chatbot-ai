import type { ChatAgent } from "./chat-agent";

export const version = "0.1.0";

export interface Env {
  DB: D1Database;
  /** Not bound in production until M5. */
  BUCKET?: R2Bucket;
  ChatAgent: DurableObjectNamespace<ChatAgent>;
  AI?: Ai;
  ENVIRONMENT?: string;
  AI_GATEWAY_ID?: string;
  AI_ACCOUNT_ID?: string;
  AI_API_TOKEN?: string;
  TEAM_DOMAIN?: string;
  CHAT_POLICY_AUD?: string;
  ADMIN_POLICY_AUD?: string;
  /** The chat app's public origin, such as https://chat.example.com. */
  APP_ORIGIN?: string;
  /** Local only: the port of the Vite dev server. */
  CHAT_PORT?: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}
