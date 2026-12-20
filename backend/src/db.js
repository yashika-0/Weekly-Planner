import mysql from 'mysql2/promise';

export function createPool(dbConfig, extra = {}) {
  const base = {
    waitForConnections: true,
    connectionLimit: 10,
    dateStrings: true, // DATE columns stay 'YYYY-MM-DD' strings
    timezone: 'Z',
    charset: 'utf8mb4',
    ...extra,
  };
  const pool = dbConfig.uri
    ? mysql.createPool({ uri: dbConfig.uri, ...base })
    : mysql.createPool({ ...dbConfig, ...base });
  pool.on('connection', (conn) => conn.query("SET time_zone = '+00:00'"));
  return pool;
}

// Run `fn(conn)` inside one transaction; roll back on any error.
export async function withTransaction(pool, fn) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await fn(conn);
    await conn.commit();
    return result;
  } catch (err) {
    try {
      await conn.rollback();
    } catch {
      /* ignore rollback failure */
    }
    throw err;
  } finally {
    conn.release();
  }
}
