import { useState, useEffect, useCallback, useRef } from 'react';
import api, { isCanceledError } from '../services/api';
import { getCachedData, setCachedData } from '../utils/clientCache';
import { useAutoRefresh } from './useAutoRefresh';

/**
 * Shared public data loader with SWR cache hydration, AbortController cancellation,
 * slow-server detection, error tracking, and cross-tab auto-refresh.
 */
export function usePublicResource({
  endpoint,
  cacheKey,
  refreshKeys,
  fallbackValue = [],
  transform = (raw) => raw,
  isTa = false,
  enabled = true,
  timeout = 25000,
}) {
  const initialCached = cacheKey ? getCachedData(cacheKey) : null;
  const [data, setData] = useState(() =>
    initialCached !== null && initialCached !== undefined ? transform(initialCached) : fallbackValue
  );
  const [loading, setLoading] = useState(() => initialCached === null || initialCached === undefined);
  const [slowLoad, setSlowLoad] = useState(false);
  const [error, setError] = useState(null);

  const mountedRef = useRef(true);
  const abortRef = useRef(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const isTaRef = useRef(isTa);
  isTaRef.current = isTa;
  const transformRef = useRef(transform);
  transformRef.current = transform;
  const fallbackRef = useRef(fallbackValue);
  fallbackRef.current = fallbackValue;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const fetchResource = useCallback(async () => {
    if (!enabled || !endpoint || !mountedRef.current) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    const cachedSnapshot = cacheKey ? getCachedData(cacheKey) : null;
    const hasExisting =
      Array.isArray(dataRef.current) ? dataRef.current.length > 0 : Boolean(dataRef.current);

    if (!hasExisting && cachedSnapshot == null) {
      setLoading(true);
    }
    setError(null);
    setSlowLoad(false);

    const slowTimer = setTimeout(() => {
      if (mountedRef.current && !controller.signal.aborted) {
        setSlowLoad(true);
      }
    }, 3500);

    try {
      const res = await api.get(endpoint, {
        signal: controller.signal,
        skipDedupe: true,
        timeout,
        retries: 1,
      });

      if (!mountedRef.current || controller.signal.aborted) return;

      const raw = res.data?.data ?? fallbackRef.current;
      const nextValue = transformRef.current(raw);
      setData(nextValue);
      setError(null);
      if (cacheKey && raw !== null && raw !== undefined) {
        setCachedData(cacheKey, raw);
      }
    } catch (err) {
      if (isCanceledError(err) || !mountedRef.current || controller.signal.aborted) return;
      setError(
        err.response?.data?.message ||
          (isTaRef.current
            ? 'சேவையகத்துடன் இணைக்க முடியவில்லை. தயவுசெய்து மீண்டும் முயற்சிக்கவும்.'
            : 'Unable to connect to the server right now. Please try again.')
      );
    } finally {
      clearTimeout(slowTimer);
      if (mountedRef.current && !controller.signal.aborted) {
        setLoading(false);
        setSlowLoad(false);
      }
    }
  }, [endpoint, cacheKey, enabled, timeout]);

  useEffect(() => {
    const cached = cacheKey ? getCachedData(cacheKey) : null;
    if (cached !== null && cached !== undefined) {
      setData(transformRef.current(cached));
      setLoading(false);
    }
    fetchResource();
  }, [cacheKey, fetchResource]);

  useAutoRefresh(refreshKeys || cacheKey, fetchResource);

  return {
    data,
    setData,
    loading,
    slowLoad,
    error,
    retry: fetchResource,
  };
}
