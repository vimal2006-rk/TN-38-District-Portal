/**
 * Shared controller helpers for safe ID parsing, pagination bounds,
 * and consistent HTTP caching headers on public API endpoints.
 */

const parsePositiveInt = (val) => {
  const num = parseInt(val, 10);
  return Number.isInteger(num) && num > 0 ? num : null;
};

const parsePagination = (query, defaultLimit = 16, maxLimit = 50) => {
  const usePagination = query.page !== undefined || query.limit !== undefined;
  const pageNum = Math.max(1, parseInt(query.page || '1', 10) || 1);
  const pageSize = Math.min(maxLimit, Math.max(1, parseInt(query.limit || String(defaultLimit), 10) || defaultLimit));
  return { usePagination, pageNum, pageSize };
};

const setPublicCacheHeaders = (res, maxAgeSec = 60, swrSec = 300) => {
  res.set('Cache-Control', `public, max-age=${maxAgeSec}, stale-while-revalidate=${swrSec}`);
};

module.exports = {
  parsePositiveInt,
  parsePagination,
  setPublicCacheHeaders,
};
