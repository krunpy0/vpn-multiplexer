const { Pool } = require('pg');

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('DATABASE_URL is not set. Database queries will fail until it is configured.');
}

const pool = new Pool({
  connectionString,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : undefined,
});

async function migrate() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS settings (
      id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      source_url text NOT NULL DEFAULT '',
      updated_at timestamptz NOT NULL DEFAULT now()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS friend_links (
      id uuid PRIMARY KEY,
      name text NOT NULL,
      enabled boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      last_accessed_at timestamptz
    );
  `);

  await pool.query(`
    INSERT INTO settings (id, source_url)
    VALUES (1, '')
    ON CONFLICT (id) DO NOTHING;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS friend_links_created_at_idx
    ON friend_links (created_at DESC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS friend_links_last_accessed_at_idx
    ON friend_links (last_accessed_at DESC NULLS LAST);
  `);
}

module.exports = {
  migrate,
  pool,
};
