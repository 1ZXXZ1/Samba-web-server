import axios from 'axios';

// Default backend URL
const DEFAULT_API_URL = 'http://127.0.0.1:8099/api/v1';

// The base URL is resolved dynamically on each request via the interceptor.
const getDefaultBaseURL = () => {
  if (typeof window !== 'undefined') {
    const stored = localStorage.getItem('samba-api-url');
    if (stored) return stored;
    // Auto-set default on first visit
    localStorage.setItem('samba-api-url', DEFAULT_API_URL);
    return DEFAULT_API_URL;
  }
  return '/api/v1';
};

const api = axios.create({
  baseURL: getDefaultBaseURL(),
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

// Request interceptor: re-evaluate baseURL + attach auth headers
api.interceptors.request.use((config) => {
  // Dynamically update baseURL from localStorage (in case user changed it on login page)
  if (typeof window !== 'undefined') {
    const storedUrl = localStorage.getItem('samba-api-url');
    const baseURL = storedUrl || DEFAULT_API_URL;
    if (config.baseURL !== baseURL) {
      config.baseURL = baseURL;
    }

    // Attach auth headers
    const authMethod = localStorage.getItem('samba-auth-method');

    if (authMethod === 'jwt') {
      const token = localStorage.getItem('samba-access-token');
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } else if (authMethod === 'apikey') {
      const apiKey = localStorage.getItem('samba-api-key');
      if (apiKey) {
        config.headers['X-API-Key'] = apiKey;
      }
    }
  }

  return config;
});

// Response interceptor: handle 401 and token refresh
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      const authMethod = localStorage.getItem('samba-auth-method');

      if (authMethod === 'jwt') {
        const refreshToken = localStorage.getItem('samba-refresh-token');
        if (refreshToken) {
          originalRequest._retry = true;
          try {
            // Use the same base URL for refresh request
            const currentBaseURL = getDefaultBaseURL();
            const response = await axios.post(
              `${currentBaseURL}/auth/refresh`,
              { refresh_token: refreshToken }
            );
            const { access_token, refresh_token } = response.data;
            localStorage.setItem('samba-access-token', access_token);
            localStorage.setItem('samba-refresh-token', refresh_token);
            originalRequest.headers.Authorization = `Bearer ${access_token}`;
            return api(originalRequest);
          } catch {
            // Refresh failed, redirect to login
            localStorage.removeItem('samba-access-token');
            localStorage.removeItem('samba-refresh-token');
            localStorage.removeItem('samba-auth-method');
            localStorage.removeItem('samba-user');
            window.location.href = '/';
            return Promise.reject(error);
          }
        }
      }

      // API key auth or no refresh token - redirect to login
      localStorage.removeItem('samba-access-token');
      localStorage.removeItem('samba-refresh-token');
      localStorage.removeItem('samba-api-key');
      localStorage.removeItem('samba-auth-method');
      localStorage.removeItem('samba-user');
      // Don't redirect if it's just a check request
      if (!originalRequest.url?.includes('/auth/check') && !originalRequest.url?.includes('/auth/me')) {
        window.location.href = '/';
      }
    }

    return Promise.reject(error);
  }
);

/**
 * Safely extract a string error message from any API error.
 * Handles: FastAPI validation errors ({detail: [{type, loc, msg, input}]}),
 * plain error objects ({message, detail}), string errors, and JS Error instances.
 * This prevents "Objects are not valid as a React child" errors in toast notifications.
 */
export function getErrorMessage(err: unknown, fallback = 'Unknown error'): string {
  if (err === null || err === undefined) return fallback;
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message || fallback;

  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;

    // Axios error: err.response.data.detail or err.response.data.message
    if (obj.response && typeof obj.response === 'object') {
      const resp = obj.response as Record<string, unknown>;
      const data = resp.data;
      if (data && typeof data === 'object') {
        const d = data as Record<string, unknown>;
        // FastAPI validation errors: {detail: [{type, loc, msg, input}, ...]}
        if (Array.isArray(d.detail)) {
          return d.detail
            .map((item: unknown) => {
              if (typeof item === 'string') return item;
              if (item && typeof item === 'object') {
                const v = item as Record<string, unknown>;
                // Format: field path + message
                const loc = Array.isArray(v.loc) ? v.loc.join('.') : '';
                const msg = v.msg ? String(v.msg) : '';
                return loc ? `${loc}: ${msg}` : msg;
              }
              return String(item);
            })
            .filter(Boolean)
            .join('; ');
        }
        if (typeof d.detail === 'string') return d.detail;
        if (typeof d.message === 'string') return d.message;
      }
      if (typeof data === 'string') return data;
    }

    // Direct error objects
    if (typeof obj.message === 'string') return obj.message;
    if (typeof obj.detail === 'string') return obj.detail;
    if (Array.isArray(obj.detail)) {
      return obj.detail
        .map((item: unknown) => {
          if (typeof item === 'string') return item;
          if (item && typeof item === 'object') {
            const v = item as Record<string, unknown>;
            const loc = Array.isArray(v.loc) ? v.loc.join('.') : '';
            const msg = v.msg ? String(v.msg) : '';
            return loc ? `${loc}: ${msg}` : msg;
          }
          return String(item);
        })
        .filter(Boolean)
        .join('; ');
    }
  }

  return fallback;
}

export default api;
