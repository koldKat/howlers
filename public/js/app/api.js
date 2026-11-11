import { TOKEN_KEY } from './constants.js';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(url, options = {}) {
  const token = getToken();
  const response = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
    ...options,
    signal: options.signal ?? (globalThis.appStartup?.pending ? AbortSignal.timeout(20000) : undefined),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || 'Заявката е неуспешна.');
    error.field = typeof data.field === 'string' ? data.field : '';
    error.status = response.status;
    throw error;
  }
  return data;
}
