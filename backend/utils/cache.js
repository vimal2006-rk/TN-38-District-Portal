/**
 * Bounded in-memory TTL cache with LRU eviction and prefix invalidation
 * for low-memory Render hosting and fast public API responses.
 */
const MAX_CACHE_ENTRIES = parseInt(process.env.API_CACHE_MAX_ENTRIES || '250', 10) || 250;
const store = new Map();

const getCache = (key) => {
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return null;
  }
  // Refresh LRU order on read
  store.delete(key);
  store.set(key, entry);
  return entry.value;
};

const setCache = (key, value, ttlMs = 30000) => {
  if (store.has(key)) {
    store.delete(key);
  }
  while (store.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
};

const invalidateCache = (prefix) => {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) {
      store.delete(key);
    }
  }
};

const getCacheStats = () => ({
  entries: store.size,
  maxEntries: MAX_CACHE_ENTRIES,
});

module.exports = { getCache, setCache, invalidateCache, getCacheStats };
