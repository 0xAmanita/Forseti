const API_BASE = import.meta.env.VITE_API_URL || '';
const SERIES_API_BASE = import.meta.env.VITE_SERIES_API_URL || 'http://localhost:3001';

function getBaseUrl(path: string): string {
  return path.startsWith('/invoice-series') ? SERIES_API_BASE : API_BASE;
}

let isRefreshing = false;
let refreshSubscribers: ((token: string) => void)[] = [];

function subscribeTokenRefresh(cb: (token: string) => void) {
  refreshSubscribers.push(cb);
}

function onRefreshed(token: string) {
  refreshSubscribers.forEach((cb) => cb(token));
  refreshSubscribers = [];
}

async function request(path: string, options: RequestInit = {}): Promise<any> {
  let token = localStorage.getItem('authToken');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const baseUrl = getBaseUrl(path);
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });

  // If unauthorized (401), attempt to refresh token
  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) {
      return res.json();
    }

    const refreshPromise = new Promise((resolve, reject) => {
      subscribeTokenRefresh((newToken) => {
        headers['Authorization'] = `Bearer ${newToken}`;
        fetch(`${baseUrl}${path}`, { ...options, headers })
          .then((r) => r.json())
          .then(resolve)
          .catch(reject);
      });
    });

    if (!isRefreshing) {
      isRefreshing = true;
      fetch(`${API_BASE}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      })
        .then((refreshRes) => {
          if (refreshRes.ok) {
            return refreshRes.json();
          }
          throw new Error('Refresh request failed');
        })
        .then((refreshData) => {
          if (refreshData.success && refreshData.data?.idToken) {
            const newToken = refreshData.data.idToken;
            localStorage.setItem('authToken', newToken);
            isRefreshing = false;
            onRefreshed(newToken);
          } else {
            throw new Error('Refresh response invalid');
          }
        })
        .catch(() => {
          isRefreshing = false;
          refreshSubscribers = [];
          localStorage.removeItem('authToken');
          localStorage.removeItem('refreshToken');
          localStorage.removeItem('user');
          window.location.href = '/login';
        });
    }

    return refreshPromise;
  }

  return res.json();
}

export const api = {
  health: () => request('/health'),

  login: (email: string, password: string) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  newPassword: (email: string, session: string, newPassword: string, confirmPassword: string) =>
    request('/auth/new-password', {
      method: 'POST',
      body: JSON.stringify({ email, session, newPassword, confirmPassword }),
    }),

  mfaSetupVerify: (email: string, session: string, code: string) =>
    request('/auth/mfa/setup/verify', {
      method: 'POST',
      body: JSON.stringify({ email, session, code }),
    }),

  mfaVerify: (email: string, session: string, code: string) =>
    request('/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ email, session, code }),
    }),

  refresh: (refreshToken: string) =>
    request('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),

  logout: () =>
    request('/auth/logout', { method: 'POST' }),

  acceptInvitation: (email: string, newPassword: string, confirmPassword: string) =>
    request('/auth/accept-invitation', {
      method: 'POST',
      body: JSON.stringify({ email, newPassword, confirmPassword }),
    }),

  listUsers: () => request('/users'),

  createUser: (data: { email: string; firstName: string; lastName: string; role: string; department?: string }) =>
    request('/users', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  getUser: (userId: string) => request(`/users/${userId}`),

  updateUser: (userId: string, data: Record<string, unknown>) =>
    request(`/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  deactivateUser: (userId: string, reason?: string) =>
    request(`/users/${userId}/deactivate`, {
      method: 'POST',
      body: JSON.stringify({ reason: reason || 'Deactivated by admin' }),
    }),

  reactivateUser: (userId: string) =>
    request(`/users/${userId}/reactivate`, { method: 'POST' }),

  resetPassword: (userId: string) =>
    request(`/users/${userId}/reset-password`, { method: 'POST' }),

  listAuditLogs: (filters?: Record<string, string>) => {
    const cleanFilters = Object.fromEntries(
      Object.entries(filters || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const params = Object.keys(cleanFilters).length ? '?' + new URLSearchParams(cleanFilters).toString() : '';
    return request(`/audit-log${params}`);
  },

  listInvoices: () => request('/invoices'),

  createInvoice: (data: { invoiceNumber: string; taxpayerName: string; tin: string; amount: number }) =>
    request('/invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateInvoice: (invoiceId: string, data: { taxpayerName?: string; tin?: string; amount?: number }) =>
    request(`/invoices/${invoiceId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  voidInvoice: (invoiceId: string) =>
    request(`/invoices/${invoiceId}/void`, { method: 'POST' }),

  lockInvoice: (invoiceId: string) =>
    request(`/invoices/${invoiceId}/lock`, { method: 'POST' }),

  adjustInvoice: (invoiceId: string, adjustmentAmount: number) =>
    request(`/invoices/${invoiceId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ adjustmentAmount }),
    }),

  // Invoice Series API endpoints (local Hono backend)
  listInvoiceSeries: (companyId: string) =>
    request(`/invoice-series?company_id=${encodeURIComponent(companyId)}`),

  getInvoiceSeries: (seriesId: string, companyId: string) =>
    request(`/invoice-series/${seriesId}?company_id=${encodeURIComponent(companyId)}`),

  createInvoiceSeries: (data: Record<string, unknown>) =>
    request('/invoice-series', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  updateInvoiceSeries: (seriesId: string, data: Record<string, unknown>, companyId: string) =>
    request(`/invoice-series/${seriesId}?company_id=${encodeURIComponent(companyId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),

  issueInvoiceNumber: (seriesId: string, companyId: string, data?: Record<string, unknown>) =>
    request(`/invoice-series/${seriesId}/issue?company_id=${encodeURIComponent(companyId)}`, {
      method: 'POST',
      body: JSON.stringify({ company_id: companyId, ...(data || {}) }),
    }),
};

if (typeof window !== 'undefined') {
  (window as any).api = api;
}

