const { PrismaClient } = require('@prisma/client');

const DEFAULT_CONNECTION_LIMIT = parseInt(process.env.DB_CONNECTION_LIMIT || '5', 10) || 5;
const DEFAULT_POOL_TIMEOUT_SEC = parseInt(process.env.DB_POOL_TIMEOUT_SEC || '10', 10) || 10;
const DEFAULT_CONNECT_TIMEOUT_SEC = parseInt(process.env.DB_CONNECT_TIMEOUT_SEC || '10', 10) || 10;
const DEFAULT_QUERY_TIMEOUT_MS = parseInt(process.env.DB_QUERY_TIMEOUT_MS || '15000', 10) || 15000;
const SLOW_QUERY_THRESHOLD_MS = parseInt(process.env.DB_SLOW_QUERY_MS || '800', 10) || 800;

/**
 * Normalizes DATABASE_URL to ensure bounded connection pooling and connect/pool timeouts
 * suitable for low-memory Render Free Plan + managed PostgreSQL (e.g. Supabase).
 */
const buildPooledDatabaseUrl = (rawUrl) => {
  if (!rawUrl || typeof rawUrl !== 'string') return rawUrl;
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(DEFAULT_CONNECTION_LIMIT));
    }
    if (!parsed.searchParams.has('pool_timeout')) {
      parsed.searchParams.set('pool_timeout', String(DEFAULT_POOL_TIMEOUT_SEC));
    }
    if (!parsed.searchParams.has('connect_timeout')) {
      parsed.searchParams.set('connect_timeout', String(DEFAULT_CONNECT_TIMEOUT_SEC));
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
};

const createPrismaClient = () => {
  const pooledUrl = buildPooledDatabaseUrl(process.env.DATABASE_URL);
  const client = new PrismaClient({
    ...(pooledUrl ? { datasources: { db: { url: pooledUrl } } } : {}),
    log: [
      { level: 'error', emit: 'event' },
      { level: 'warn', emit: 'event' },
    ],
  });

  client.$on('error', (e) => {
    console.error('[Prisma Error]', e?.message || e);
  });

  client.$on('warn', (e) => {
    console.warn('[Prisma Warn]', e?.message || e);
  });

  return client;
};

const globalForPrisma = globalThis;
const prisma = globalForPrisma.__tmssaPrisma || createPrismaClient();
if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__tmssaPrisma = prisma;
}

/**
 * Guards any database operation against hanging indefinitely using an explicit execution timeout.
 * Logs slow queries exceeding SLOW_QUERY_THRESHOLD_MS for observability.
 */
const withQueryTimeout = async (operationPromise, timeoutMs = DEFAULT_QUERY_TIMEOUT_MS, label = 'Database operation') => {
  const startedAt = Date.now();
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timed out after ${timeoutMs}ms`);
      err.statusCode = 504;
      err.code = 'DB_QUERY_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([operationPromise, timeoutPromise]);
    const elapsed = Date.now() - startedAt;
    if (elapsed >= SLOW_QUERY_THRESHOLD_MS) {
      console.warn(`[Slow Query] ${label} took ${elapsed}ms`);
    }
    return result;
  } finally {
    if (timer) clearTimeout(timer);
  }
};

const checkDatabaseHealth = async (timeoutMs = 5000) => {
  const startedAt = Date.now();
  await withQueryTimeout(prisma.$queryRaw`SELECT 1`, timeoutMs, 'Database health probe');
  return { ok: true, latencyMs: Date.now() - startedAt };
};

const disconnectDatabase = async () => {
  try {
    await prisma.$disconnect();
  } catch (err) {
    console.warn('[Prisma Disconnect Warn]', err.message);
  }
};

prisma.buildPooledDatabaseUrl = buildPooledDatabaseUrl;
prisma.withQueryTimeout = withQueryTimeout;
prisma.checkDatabaseHealth = checkDatabaseHealth;
prisma.disconnectDatabase = disconnectDatabase;

module.exports = prisma;
