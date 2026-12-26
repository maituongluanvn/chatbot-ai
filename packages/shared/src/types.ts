export type HealthResponse = {
  status: "ok";
  version: string;
  environment: string;
  database: string;
};
