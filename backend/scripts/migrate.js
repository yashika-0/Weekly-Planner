// Applies migrations/*.sql in order. Safe to re-run: applied files are
// recorded in schema_migrations and skipped. Never drops anything.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { loadConfig } from '../src/config.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function migrate(dbConfig, log = console.log) {
  const conn = await (dbConfig.uri
    ? mysql.createConnection({ uri: dbConfig.uri, multipleStatements: true })
    : mysql.createConnection({ ...dbConfig, multipleStatements: true }));
  try {
    await conn.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
         name VARCHAR(200) PRIMARY KEY,
         applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
       )`
    );
    const [rows] = await conn.query('SELECT name FROM schema_migrations');
    const done = new Set(rows.map((r) => r.name));
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      if (done.has(file)) continue;
      log(`Applying ${file}`);
      await conn.query(fs.readFileSync(path.join(dir, file), 'utf8'));
      await conn.query('INSERT INTO schema_migrations (name) VALUES (?)', [file]);
    }
    log('Migrations up to date');
  } finally {
    await conn.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  migrate(loadConfig(process.env, { requireJwt: false }).db).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
