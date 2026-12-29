import type { ChatAgent } from "./chat-agent";
import type { ProjectStore } from "./project-store";

export const version = "0.1.0";

export interface Env {
  DB: D1Database;
  /** Private: files leave it only through the owner check in index.ts. */
  BUCKET: R2Bucket;
  ChatAgent: DurableObjectNamespace<ChatAgent>;
  /** One per project: its instructions. Reached only after the owner check in D1. */
  ProjectStore: DurableObjectNamespace<ProjectStore>;
  /** The knowledge base's vectors. Missing locally, where the mock index takes its place. */
  VECTORIZE?: VectorizeIndex;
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
  /** Turnstile on the sign-in page. A deployed site needs both to allow sign-ups. */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** "true" opens the chat site to everyone. Anything else keeps Cloudflare Access required. */
  IS_PUBLIC?: string;
  /** "true" shows the chat app's sign-in buttons. Otherwise visitors chat as guests (#61). */
  SHOWS_SIGN_IN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
}
