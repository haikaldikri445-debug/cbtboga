import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_CONNECT_CODES = new Set([
  'ENOENT',
  'ECONNREFUSED',
  'ETIMEDOUT',
  '57P01',
  '57P02',
  '57P03',
]);

function isTransientDbError(
  err: unknown,
  allowTerminatedDisconnect: boolean
): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string; cause?: unknown };
  const code = e.code || '';
  const msg = e.message || '';

  if (TRANSIENT_CONNECT_CODES.has(code)) return true;
  if (
    msg.includes('ENOENT') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('the database system is starting up')
  ) {
    return true;
  }

  if (
    allowTerminatedDisconnect &&
    (code === 'ECONNRESET' ||
      code === 'EPIPE' ||
      msg.includes('Connection terminated unexpectedly') ||
      msg.includes('Client has encountered a connection error'))
  ) {
    return true;
  }

  if (e.cause && e.cause !== err) {
    return isTransientDbError(e.cause, allowTerminatedDisconnect);
  }
  return false;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const createPool = () => {
  if (!global._postgresPool) {
    const pool = new Pool({
      host: process.env.SQL_HOST,
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      max: 25,
      idleTimeoutMillis: 20000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
    });

    pool.on('error', (err: NodeJS.ErrnoException) => {
      if (isTransientDbError(err, true)) {
        console.warn('SQL pool idle client recycled:', err.message);
        return;
      }
      console.error('Unexpected error on idle SQL pool client:', err);
    });

    const origQuery = pool.query.bind(pool) as (...args: unknown[]) => unknown;
    const origConnect = pool.connect.bind(pool) as (...args: unknown[]) => unknown;

    (pool as unknown as { query: (...args: unknown[]) => unknown }).query = (
      ...args: unknown[]
    ) => {
      if (typeof args[args.length - 1] === 'function') {
        return origQuery(...args);
      }

      const firstArg = args[0];
      const sqlText =
        typeof firstArg === 'string'
          ? firstArg
          : firstArg && typeof firstArg === 'object' && 'text' in firstArg
          ? String((firstArg as { text?: unknown }).text ?? '')
          : '';
      const isReadQuery = /^\s*(select|with)\b/i.test(sqlText);

      return (async () => {
        const maxRetries = 4;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            return await (origQuery(...args) as Promise<unknown>);
          } catch (err) {
            if (
              attempt < maxRetries &&
              isTransientDbError(err, isReadQuery)
            ) {
              await sleep(350 * (attempt + 1));
              continue;
            }
            throw err;
          }
        }
      })();
    };

    (pool as unknown as { connect: (...args: unknown[]) => unknown }).connect = (
      ...args: unknown[]
    ) => {
      if (typeof args[args.length - 1] === 'function') {
        return origConnect(...args);
      }
      return (async () => {
        const maxRetries = 4;
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          try {
            return await (origConnect(...args) as Promise<unknown>);
          } catch (err) {
            if (attempt < maxRetries && isTransientDbError(err, true)) {
              await sleep(350 * (attempt + 1));
              continue;
            }
            throw err;
          }
        }
      })();
    };

    global._postgresPool = pool;
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
