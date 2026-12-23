/**
 * Minimal Cloudflare D1-compatible database interface and local Node 22
 * `node:sqlite` adapter for zero-cost isolated staging verification.
 *
 * Uses strictly parameterized SQL queries and atomic BEGIN IMMEDIATE / COMMIT /
 * ROLLBACK transactions inside `batch()`.
 */

export interface D1RunMeta {
  changes: number;
  last_row_id?: number;
}

export interface D1QueryResult<T = Record<string, unknown>> {
  success: boolean;
  results: T[];
  meta: D1RunMeta;
}

export interface D1LikePreparedStatement {
  bind(...values: unknown[]): D1LikePreparedStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>>;
  run(): Promise<D1QueryResult>;
}

export interface D1LikeDatabase {
  prepare(sql: string): D1LikePreparedStatement;
  batch<T = Record<string, unknown>>(
    statements: D1LikePreparedStatement[]
  ): Promise<D1QueryResult<T>[]>;
  exec?(sql: string): Promise<unknown>;
}

interface BoundStatementMeta {
  sql: string;
  params: unknown[];
}

const BOUND_META = Symbol('boricart.d1.bound');

interface InternalPreparedStatement extends D1LikePreparedStatement {
  [BOUND_META]: BoundStatementMeta;
}

function normalizeParam(val: unknown): string | number | bigint | Uint8Array | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 1 : 0;
  if (typeof val === 'number' || typeof val === 'string' || typeof val === 'bigint') {
    return val;
  }
  if (val instanceof Uint8Array) return val;
  return String(val);
}

/**
 * Wraps Node 22 built-in `node:sqlite` DatabaseSync into a Cloudflare D1-compatible
 * interface with real ACID batch transactions. Used strictly in local/CI tests —
 * Cloudflare Workers binds the real `env.DB` D1 instance at runtime.
 */
export async function createNodeSqliteD1Adapter(
  dbPath: string,
  schemaSql?: string
): Promise<{ db: D1LikeDatabase; close: () => void }> {
  const sqliteModuleName = 'node:sqlite';
  const { DatabaseSync } = (await import(sqliteModuleName)) as {
    DatabaseSync: new (filename: string) => {
      exec(sql: string): void;
      prepare(sql: string): {
        get(...params: unknown[]): Record<string, unknown> | undefined;
        all(...params: unknown[]): Record<string, unknown>[];
        run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
      };
      close(): void;
    };
  };

  const nativeDb = new DatabaseSync(dbPath);
  nativeDb.exec('PRAGMA foreign_keys = ON;');
  nativeDb.exec('PRAGMA busy_timeout = 5000;');
  if (schemaSql) {
    nativeDb.exec(schemaSql);
  }

  const makeStmt = (sql: string, params: unknown[] = []): InternalPreparedStatement => {
    const stmt: InternalPreparedStatement = {
      [BOUND_META]: { sql, params },
      bind(...values: unknown[]) {
        return makeStmt(sql, values.map(normalizeParam));
      },
      async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
        const prepared = nativeDb.prepare(sql);
        const row = prepared.get(...params.map(normalizeParam));
        if (!row) return null;
        if (colName) {
          return (colName in row ? row[colName] : null) as T | null;
        }
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1QueryResult<T>> {
        const prepared = nativeDb.prepare(sql);
        const rows = prepared.all(...params.map(normalizeParam)) as T[];
        return { success: true, results: rows, meta: { changes: 0 } };
      },
      async run(): Promise<D1QueryResult> {
        const prepared = nativeDb.prepare(sql);
        const info = prepared.run(...params.map(normalizeParam));
        return {
          success: true,
          results: [],
          meta: {
            changes: Number(info.changes || 0),
            last_row_id: Number(info.lastInsertRowid || 0),
          },
        };
      },
    };
    return stmt;
  };

  const db: D1LikeDatabase = {
    prepare(sql: string) {
      return makeStmt(sql);
    },
    async batch<T = Record<string, unknown>>(
      statements: D1LikePreparedStatement[]
    ): Promise<D1QueryResult<T>[]> {
      const results: D1QueryResult<T>[] = [];
      nativeDb.exec('BEGIN IMMEDIATE;');
      try {
        for (const s of statements) {
          const meta = (s as InternalPreparedStatement)[BOUND_META];
          if (!meta) {
            throw new Error('Invalid statement passed to D1 batch()');
          }
          const trimmed = meta.sql.trim().toUpperCase();
          const isRead = trimmed.startsWith('SELECT') || trimmed.startsWith('PRAGMA');
          const prepared = nativeDb.prepare(meta.sql);
          const args = meta.params.map(normalizeParam);
          if (isRead) {
            const rows = prepared.all(...args) as T[];
            results.push({ success: true, results: rows, meta: { changes: 0 } });
          } else {
            const info = prepared.run(...args);
            results.push({
              success: true,
              results: [],
              meta: {
                changes: Number(info.changes || 0),
                last_row_id: Number(info.lastInsertRowid || 0),
              },
            });
          }
        }
        nativeDb.exec('COMMIT;');
        return results;
      } catch (err) {
        try {
          nativeDb.exec('ROLLBACK;');
        } catch {
          // ignore rollback error after failed commit
        }
        throw err;
      }
    },
    async exec(sql: string) {
      nativeDb.exec(sql);
    },
  };

  return {
    db,
    close: () => nativeDb.close(),
  };
}
