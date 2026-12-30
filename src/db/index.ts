import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

const globalForDb = globalThis as typeof globalThis & {
  __arenaNextJsPostgresqlPool?: Pool;
};

// Cloud saves are optional: without DATABASE_URL the pool and drizzle client
// are left as null and every /api/saves call degrades gracefully to a 503.
// The rest of the game (combat, world, local saves) never touches the database.
export const pool: Pool | null = databaseUrl
  ? (globalForDb.__arenaNextJsPostgresqlPool ??= new Pool({ connectionString: databaseUrl }))
  : null;

export const db = pool ? drizzle(pool) : null;
