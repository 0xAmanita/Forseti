const API_BASE = import.meta.env.VITE_API_URL || '';

async function request(path: string, options: RequestInit = {}): Promise<any> {
  const token = localStorage.getItem('authToken');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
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
};
