const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';
const DEFAULT_TIMEOUT_MS = 25000;

async function request(path, options = {}) {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, headers: customHeaders, ...fetchOptions } = options;
  const token = localStorage.getItem('token');
  const headers = {
    'Content-Type': 'application/json',
    ...(customHeaders || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...fetchOptions,
      headers,
      signal: controller.signal,
    });
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutError = new Error('Request timed out. The server may be waking up—please retry shortly.');
      timeoutError.code = 'TIMEOUT';
      throw timeoutError;
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    if (response.status === 401) {
      localStorage.removeItem('token');
      localStorage.removeItem('user');

      const reason = data?.error || 'Your session has expired. Please log in again.';
      const code = data?.code || 'UNAUTHORIZED';

      window.dispatchEvent(new CustomEvent('auth:unauthorized', {
        detail: { reason, code }
      }));
    }

    const error = new Error(data?.error || `Request failed with status ${response.status}`);
    error.response = { data, status: response.status };
    throw error;
  }

  return { data };
}

export const authService = {
  register: (name, email, phone, password) =>
    request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, phone, password }),
    }),

  login: (email, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  getProfile: () =>
    request('/auth/profile'),
};

export const schemesService = {
  getByState: (state) =>
    request(`/schemes?state=${encodeURIComponent(state)}`),

  getAll: () =>
    request('/schemes'),
};

export const helpdeskService = {
  getAll: () => request('/helpdesk'),
};

const apiClient = { request };

export default apiClient;
