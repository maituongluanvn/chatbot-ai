import type { ChatAgent } from "./chat-agent";

export const version = "0.1.0";

export interface Env {
  DB: D1Database;
  /** Private: files leave it only through the owner check in index.ts. */
  BUCKET: R2Bucket;
  ChatAgent: DurableObjectNamespace<ChatAgent>;
  AI?: Ai;
  ENVIRONMENT?: string;
  AI_GATEWAY_ID?: string;
  AI_ACCOUNT_ID?: string;
  AI_API_TOKEN?: string;
  TEAM_DOMAIN?: string;
  CHAT_POLICY_AUD?: string;
  /** The admin site's password. A deployed Worker refuses a short one. */
  ADMIN_PASSWORD?: string;
  /** Where alerts go: a Slack or Discord webhook. It is a secret. */
  ALERT_WEBHOOK_URL?: string;
  /** The chat app's public origin, such as https://chat.example.com. */
  APP_ORIGIN?: string;
  /** The admin app's public origin. */
  ADMIN_ORIGIN?: string;
  /** Local only: the ports of the Vite dev servers. */
  CHAT_PORT?: string;
  ADMIN_PORT?: string;
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}
