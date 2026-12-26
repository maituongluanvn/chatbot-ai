export const version = "0.1.0";
export const environment = process.env.ENVIRONMENT || "development";

export interface CloudflareEnv {
  Bindings: {
    DB: D1Database;
    BUCKET: R1Bucket;
    AI: Ai;
    AI_GATEWAY_ID?: string;
    AI_ACCOUNT_ID?: string;
    AI_API_TOKEN?: string;
    TEAM_DOMAIN?: string;
    CHAT_POLICY_AUD?: string;
    ADMIN_POLICY_AUD?: string;
  };
  Variables: {
    env: CloudflareEnv;
  };
}
