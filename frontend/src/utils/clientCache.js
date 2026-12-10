/**
 * Lightweight Stale-While-Revalidate cache backed by sessionStorage + localStorage
 * with cross-tab live sync so public data renders instantly on repeat visits even while
 * the backend wakes up, and admin edits invalidate caches across open tabs.
 */
const PREFIX = 'tmssa_swr_';
const CHANNEL_NAME = 'tnmssa_cache_sync';
const STORAGE_PING_KEY = 'tnmssa_cache_ping';
const LOCAL_EVENT_NAME = 'tnmssa:cache-invalidated';
const DEFAULT_LOCAL_TTL_MS = 24 * 60 * 60 * 1000;

let channel = null;
const getBroadcastChannel = () => {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channel) {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return channel;
};

const removeStorageKey = (key) => {
  try {
    sessionStorage.removeItem(`${PREFIX}${key}`);
  } catch {
    // Ignore storage errors
  }
  try {
    localStorage.removeItem(`${PREFIX}${key}`);
  } catch {
    // Ignore storage errors
  }
};

const parseCachedValue = (raw, maxAgeMs) => {
  if (!raw) return null;
  const parsed = JSON.parse(raw);
  if (parsed && typeof parsed === 'object' && parsed.__swr === true) {
    if (maxAgeMs && parsed.ts && Date.now() - parsed.ts > maxAgeMs) {
      return null;
    }
    return parsed.data;
  }
  return parsed;
};

export const getCachedData = (key, maxAgeMs = DEFAULT_LOCAL_TTL_MS) => {
  try {
    const sessionRaw = sessionStorage.getItem(`${PREFIX}${key}`);
    const fromSession = parseCachedValue(sessionRaw, maxAgeMs);
    if (fromSession !== null) return fromSession;
  } catch {
    // Ignore sessionStorage parse errors
  }

  try {
    const localRaw = localStorage.getItem(`${PREFIX}${key}`);
    const fromLocal = parseCachedValue(localRaw, maxAgeMs);
    if (fromLocal !== null) return fromLocal;
  } catch {
    // Ignore localStorage parse errors
  }

  return null;
};

export const setCachedData = (key, data) => {
  const serialized = JSON.stringify({ __swr: true, ts: Date.now(), data });
  try {
    sessionStorage.setItem(`${PREFIX}${key}`, serialized);
  } catch {
    // Ignore storage quota errors
  }
  try {
    localStorage.setItem(`${PREFIX}${key}`, serialized);
  } catch {
    // Ignore storage quota errors
  }
};

export const clearCachedData = (key) => {
  removeStorageKey(key);
  if (typeof window === 'undefined') return;

  try {
    getBroadcastChannel()?.postMessage({ key, ts: Date.now() });
  } catch {
    // Ignore BroadcastChannel failures
  }

  try {
    localStorage.setItem(STORAGE_PING_KEY, JSON.stringify({ key, ts: Date.now() }));
  } catch {
    // Ignore localStorage quota/private mode errors
  }

  try {
    window.dispatchEvent(new CustomEvent(LOCAL_EVENT_NAME, { detail: { key } }));
  } catch {
    // Ignore CustomEvent failure
  }
};

/**
 * Subscribes to live invalidations for one or more cache keys (exact or prefix ending with `_`).
 * Returns an unsubscribe cleanup function.
 */
export const subscribeCacheInvalidation = (keys, onInvalidate) => {
  if (typeof window === 'undefined' || typeof onInvalidate !== 'function') {
    return () => {};
  }

  const keyList = (Array.isArray(keys) ? keys : [keys]).filter(Boolean);
  const matches = (changedKey) =>
    changedKey &&
    keyList.some((target) =>
      changedKey === target ||
      (target.endsWith('_') && changedKey.startsWith(target)) ||
      (changedKey.endsWith('_') && target.startsWith(changedKey))
    );

  const handleKey = (changedKey, fromRemote = false) => {
    if (!matches(changedKey)) return;
    if (fromRemote) {
      removeStorageKey(changedKey);
      keyList.forEach((k) => {
        if (!k.endsWith('_')) removeStorageKey(k);
      });
    }
    onInvalidate(changedKey);
  };

  const bc = getBroadcastChannel();
  const onBcMessage = (event) => handleKey(event.data?.key, true);
  bc?.addEventListener('message', onBcMessage);

  const onStorage = (event) => {
    if (event.key !== STORAGE_PING_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue);
      handleKey(parsed?.key, true);
    } catch {
      // Ignore malformed JSON
    }
  };
  window.addEventListener('storage', onStorage);

  const onLocalEvent = (event) => handleKey(event.detail?.key, false);
  window.addEventListener(LOCAL_EVENT_NAME, onLocalEvent);

  return () => {
    bc?.removeEventListener('message', onBcMessage);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(LOCAL_EVENT_NAME, onLocalEvent);
  };
};
