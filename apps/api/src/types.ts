export const version = "0.1.0";

export interface CloudflareEnv {
  Bindings: {
    DB: D1Database;
    BUCKET: R2Bucket;
    AI?: Ai;
    ENVIRONMENT?: string;
    AI_GATEWAY_ID?: string;
    AI_ACCOUNT_ID?: string;
    AI_API_TOKEN?: string;
    TEAM_DOMAIN?: string;
    CHAT_POLICY_AUD?: string;
    ADMIN_POLICY_AUD?: string;
  };
}
