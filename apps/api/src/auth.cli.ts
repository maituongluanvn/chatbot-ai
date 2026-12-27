import { drizzle } from "drizzle-orm/d1";
import { createAuth } from "./auth";

/** Read only by the Better Auth CLI, which needs an instance to generate the schema from. */
export const auth = createAuth({ ENVIRONMENT: "local" }, drizzle({} as D1Database) as never);
