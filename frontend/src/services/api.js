import axios from 'axios';

const BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';

const api = axios.create({
  baseURL: BASE_URL,
  timeout: 25000,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// In-memory access token (also synced to sessionStorage for reload continuity; refresh token lives in HttpOnly cookie)
let accessTokenMemory = sessionStorage.getItem('tmssa_access_token') || null;

export const setAccessToken = (token) => {
  accessTokenMemory = token || null;
  if (token) {
    sessionStorage.setItem('tmssa_access_token', token);
  } else {
    sessionStorage.removeItem('tmssa_access_token');
  }
};

export const getAccessToken = () => accessTokenMemory;

// Request interceptor: attach Bearer access token
api.interceptors.request.use(
  (config) => {
    const token = accessTokenMemory || sessionStorage.getItem('tmssa_access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    // Let browser set multipart boundary automatically and allow longer timeout for file uploads
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
      if (config.timeout === 25000) {
        config.timeout = 120000;
      }
    }
    return config;
  },
  (error) => Promise.reject(error)
);

let isRefreshing = false;
let failedQueue = [];

const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

// Response interceptor: automatically refresh expired access token on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const status = error.response?.status;
    const url = originalRequest?.url || '';

    const isAuthEndpoint =
      url.includes('/admin/auth/login') ||
      url.includes('/admin/auth/refresh') ||
      url.includes('/auth/login');

    if (status === 401 && !originalRequest._retry && !isAuthEndpoint) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        })
          .then((token) => {
            originalRequest.headers.Authorization = `Bearer ${token}`;
            return api(originalRequest);
          })
          .catch((err) => Promise.reject(err));
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const res = await axios.post(
          `${BASE_URL}/admin/auth/refresh`,
          {},
          { withCredentials: true }
        );
        const newToken = res.data?.accessToken || res.data?.token;
        if (!newToken) throw new Error('No access token returned');

        setAccessToken(newToken);
        if (res.data?.user) {
          sessionStorage.setItem('tmssa_user', JSON.stringify(res.data.user));
        }

        processQueue(null, newToken);
        originalRequest.headers.Authorization = `Bearer ${newToken}`;
        return api(originalRequest);
      } catch (refreshError) {
        processQueue(refreshError, null);
        setAccessToken(null);
        sessionStorage.removeItem('tmssa_user');
        localStorage.removeItem('tmssa_admin_hint');
        if (window.location.pathname.startsWith('/admin') && window.location.pathname !== '/admin/login') {
          window.location.href = '/admin/login?expired=1';
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

// Coalesce identical concurrent GET requests and apply safe exponential backoff ONLY for idempotent GETs
const inflightGets = new Map();
const rawGet = api.get.bind(api);

const buildGetKey = (url, config) => {
  if (!config?.params) return url;
  const entries = Object.entries(config.params)
    .filter(([, v]) => v !== undefined && v !== null)
    .sort(([a], [b]) => a.localeCompare(b));
  return `${url}?${JSON.stringify(entries)}`;
};

export const isCanceledError = (err) =>
  axios.isCancel(err) || err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError';

const isRetryableGetError = (err) => {
  if (isCanceledError(err)) return false;
  if (!err.response || err.code === 'ECONNABORTED' || err.code === 'ERR_NETWORK') return true;
  return [502, 503, 504].includes(err.response.status);
};

const sleepWithSignal = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const cancelErr = new Error('canceled');
      cancelErr.code = 'ERR_CANCELED';
      reject(cancelErr);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      const cancelErr = new Error('canceled');
      cancelErr.code = 'ERR_CANCELED';
      reject(cancelErr);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

const getWithBackoff = async (url, config = {}) => {
  const maxRetries = typeof config.retries === 'number' ? config.retries : 1;
  let attempt = 0;

  while (true) {
    try {
      return await rawGet(url, config);
    } catch (err) {
      if (attempt >= maxRetries || !isRetryableGetError(err) || config.signal?.aborted) {
        throw err;
      }
      const backoffMs = Math.min(4000, 700 * Math.pow(2, attempt));
      attempt += 1;
      await sleepWithSignal(backoffMs, config.signal);
    }
  }
};

api.get = (url, config) => {
  if (config?.skipDedupe || config?.signal || (config?.responseType && config.responseType !== 'json')) {
    return getWithBackoff(url, config);
  }
  const key = buildGetKey(url, config);
  const existing = inflightGets.get(key);
  if (existing) return existing;

  const promise = getWithBackoff(url, config).finally(() => {
    inflightGets.delete(key);
  });
  inflightGets.set(key, promise);
  return promise;
};

export default api;
