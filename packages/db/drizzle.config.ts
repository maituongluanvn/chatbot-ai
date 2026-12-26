import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema.ts",
  dialect: "sqlite",
  migrations: {
    table: "__drizzle_migrations__",
    schema: "public",
  },
  out: "./migrations",
});
