/** The independent Worker initializes a new D1 database once at first sign-in.
 * Idempotent statements allow concurrent first sign-ins and preserve existing data.
 * The game tables intentionally match drizzle/0000_sloppy_siren.sql. */
export const standaloneSchema = [
  "CREATE TABLE IF NOT EXISTS players (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, handle TEXT NOT NULL, created INTEGER NOT NULL)",
  "CREATE UNIQUE INDEX IF NOT EXISTS players_handle ON players(handle)",
  "CREATE TABLE IF NOT EXISTS friends (owner TEXT NOT NULL, friend TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(owner, friend))",
  "CREATE TABLE IF NOT EXISTS invites (room TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(room, recipient))",
  "CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY NOT NULL, host TEXT NOT NULL, state TEXT NOT NULL, revision INTEGER DEFAULT 0 NOT NULL, updated INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS google_sessions (token_hash TEXT PRIMARY KEY NOT NULL, user_id TEXT NOT NULL, email TEXT NOT NULL, full_name TEXT, expires_at INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS google_sessions_expires ON google_sessions(expires_at)",
] as const;
export async function initStandaloneDatabase(db: D1Database) {
  // Execute DDL in order: finish each table before creating its index. This also
  // makes recovery from a partially initialized database safe and repeatable.
  for (const sql of standaloneSchema) {
    const result = await db.prepare(sql).run();
    if (!result.success) throw new Error("Database schema initialization failed");
  }
}
