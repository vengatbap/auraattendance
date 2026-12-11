import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

// Load .env.local only when DATABASE_URL is not already injected (e.g., standalone CLI scripts / Vitest)
if (!process.env.DATABASE_URL) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const dotenv = require("dotenv") as typeof import("dotenv");
  dotenv.config({ path: ".env.local", quiet: true });
}

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

// Configure WebSocket constructor only if native global WebSocket is unavailable (Node < 22)
if (typeof globalThis.WebSocket === "undefined") {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  neonConfig.webSocketConstructor = require("ws");
}

const globalForDb = globalThis as unknown as { __auraNeonPool?: Pool };

const pool =
  globalForDb.__auraNeonPool ??
  new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__auraNeonPool = pool;
}

export const db = drizzle(pool, { schema });
export type DbClient = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];
