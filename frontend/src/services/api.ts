import type {
  ApiResponse,
  CreateMemoInput, InvoicePdfResponse,
  GenerateWithholdingWorksheetInput,
  GetWorksheetResult,
  ListWorksheetsResult,
  ListWithholdingWorksheetsQuery,
  Memo,
  WithholdingFormType,
  WithholdingWorksheet,
} from '../types';

const API_BASE = import.meta.env.VITE_API_URL || '';
const INVOICE_API_BASE = import.meta.env.VITE_INVOICE_API_URL || API_BASE;
const PROFILE_API_BASE = import.meta.env.VITE_PROFILE_API_URL || API_BASE;
const SERIES_API_BASE = import.meta.env.VITE_SERIES_API_URL || API_BASE;
const SUPPLIER_API_BASE = import.meta.env.VITE_SUPPLIER_API_URL || API_BASE;
const CUSTOMER_API_BASE = import.meta.env.VITE_CUSTOMER_API_URL || API_BASE;
const TAX_RATE_API_BASE = import.meta.env.VITE_TAX_RATE_API_URL || API_BASE;
const ATTACHMENT_API_BASE = import.meta.env.VITE_ATTACHMENT_API_URL || API_BASE;
const PERIOD_API_BASE = import.meta.env.VITE_PERIOD_API_URL || API_BASE;
const WITHHOLDING_API_BASE = import.meta.env.VITE_WITHHOLDING_API_URL || API_BASE;

function getBaseUrl(path: string, base: string = API_BASE): string {
  if (base && base !== API_BASE) return base;
  if (path.startsWith('/invoice-series')) return SERIES_API_BASE;
  if (path.startsWith('/profiles')) return PROFILE_API_BASE;
  if (path.startsWith('/tax/periods') || path.startsWith('/periods')) return PERIOD_API_BASE;
  if (path.startsWith('/tax/withholding')) return WITHHOLDING_API_BASE;
  if (
    path.startsWith('/invoices') ||
    path.startsWith('/sales-invoices') ||
    path.startsWith('/purchase-invoices') ||
    path.startsWith('/memo') ||
    path.startsWith('/reports') ||
    path.startsWith('/tax') ||
    path.startsWith('/withholding-tax')
  ) {
    return INVOICE_API_BASE;
  }
  if (path.startsWith('/customers')) return CUSTOMER_API_BASE;
  if (path.startsWith('/suppliers')) return SUPPLIER_API_BASE;
  if (path.startsWith('/tax-rates')) return TAX_RATE_API_BASE;
  if (path.startsWith('/attachments')) return ATTACHMENT_API_BASE;
  return base;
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

async function request(path: string, options: RequestInit = {}, base: string = API_BASE): Promise<any> {
  let token = localStorage.getItem('authToken');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string>),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const cleanBase = getBaseUrl(path, base).replace(/\/+$/, '');
  const cleanPath = path.startsWith('/') ? path : '/' + path;
  const url = `${cleanBase}${cleanPath}`;
  const res = await fetch(url, { ...options, headers });

  // If unauthorized (401), attempt to refresh token
  if (res.status === 401 && path !== '/auth/login' && path !== '/auth/refresh') {
    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) {
      return res.json();
    }

    const refreshPromise = new Promise((resolve, reject) => {
      subscribeTokenRefresh((newToken) => {
        headers['Authorization'] = `Bearer ${newToken}`;
        fetch(url, { ...options, headers })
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

  voidInvoiceV2: (invoiceId: string, version: number, reason: string) =>
    request(`/sales-invoices/${invoiceId}/void`, {
      method: 'POST',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify({ reason }),
    }, INVOICE_API_BASE),

  lockInvoice: (invoiceId: string) =>
    request(`/invoices/${invoiceId}/lock`, { method: 'POST' }),

  adjustInvoice: (invoiceId: string, adjustmentAmount: number) =>
    request(`/invoices/${invoiceId}/adjust`, {
      method: 'POST',
      body: JSON.stringify({ adjustmentAmount }),
    }),

  // Sales-invoice API (single-table design)
  listInvoicesV2: (params?: { status?: string; customerName?: string; invoiceNumber?: string; dateFrom?: string; dateTo?: string; limit?: number }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/sales-invoices${qs}`, {}, INVOICE_API_BASE);
  },

  getInvoiceV2: (invoiceId: string) => request(`/sales-invoices/${invoiceId}`, {}, INVOICE_API_BASE),

  // Sales-invoice official PDF (SI-08). The backend generates/retrieves the
  // PDF and returns a short-lived presigned download URL; this method only
  // requests it and does not build any PDF on the client.
  getInvoicePdf: (invoiceId: string): Promise<ApiResponse<InvoicePdfResponse>> =>
    request(`/sales-invoices/${invoiceId}/pdf`, {}, INVOICE_API_BASE) as Promise<ApiResponse<InvoicePdfResponse>>,

  getSalesReport: (params?: { dateFrom?: string; dateTo?: string; customerName?: string; status?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/sales${qs}`, {}, INVOICE_API_BASE);
  },

  getPurchaseReport: (params?: { dateFrom?: string; dateTo?: string; supplierId?: string; status?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/purchases${qs}`, {}, INVOICE_API_BASE);
  },

  // Summary List of Sales & Purchases (SLSP) API (invoice-service /tax)
  generateSlsp: (period: string) =>
    request('/tax/slsp/generate', {
      method: 'POST',
      body: JSON.stringify({ period }),
    }, INVOICE_API_BASE),

  listSlsp: () => request('/tax/slsp', {}, INVOICE_API_BASE),

  getSlsp: (period: string) =>
    request(`/tax/slsp/${encodeURIComponent(period)}`, {}, INVOICE_API_BASE),

  createInvoiceV2: (data: {
    customerName: string;
    customerAddress: string;
    customerTin: string;
    lineItems: { description: string; quantity: number; unitPrice: number }[];
    vatRate: number;
    invoiceDate: string;
    dueDate: string;
    notes?: string;
  }) =>
    request('/sales-invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  updateInvoiceV2: (invoiceId: string, data: Record<string, unknown>, version: number) =>
    request(`/sales-invoices/${invoiceId}`, {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  issueInvoiceV2: (invoiceId: string, version: number, data?: { invoiceNumber?: string }) =>
    request(`/sales-invoices/${invoiceId}/issue`, {
      method: 'POST',
      headers: { 'If-Match': String(version) },
      body: data ? JSON.stringify(data) : undefined,
    }, INVOICE_API_BASE),

  validateInvoiceV2: (invoiceId: string) =>
    request(`/sales-invoices/${invoiceId}/validate`, { method: 'POST' }, INVOICE_API_BASE),

  // Sales-invoice collections (payments) API
  listPaymentsV2: (invoiceId: string) =>
    request(`/sales-invoices/${invoiceId}/payments`, {}, INVOICE_API_BASE),

  recordPaymentV2: (invoiceId: string, data: Record<string, unknown>) =>
    request(`/sales-invoices/${invoiceId}/payments`, {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  // Credit & Debit Memos API (BIR RR 7-2024 / EOPT Act)
  createCreditMemo: (data: CreateMemoInput): Promise<ApiResponse<Memo>> =>
    request('/credit-memos', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE) as Promise<ApiResponse<Memo>>,

  createDebitMemo: (data: CreateMemoInput): Promise<ApiResponse<Memo>> =>
    request('/debit-memos', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE) as Promise<ApiResponse<Memo>>,

  getInvoiceMemos: (invoiceId: string): Promise<ApiResponse<Memo[]>> =>
    request(`/sales-invoices/${invoiceId}/memos`, {}, INVOICE_API_BASE) as Promise<ApiResponse<Memo[]>>,

  // Seller profile API endpoints
  createProfile: (data: Record<string, unknown>) =>
    request('/profiles', {
      method: 'POST',
      body: JSON.stringify(data),
    }, PROFILE_API_BASE),

  getProfile: (profileId: string) =>
    request(`/profiles/${profileId}`, {}, PROFILE_API_BASE),

  getActiveProfile: () =>
    request('/profiles/active', {}, PROFILE_API_BASE),

  updateProfile: (profileId: string, data: Record<string, unknown>, version: number) =>
    request(`/profiles/${profileId}`, {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(data),
    }, PROFILE_API_BASE),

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
  deleteInvoiceSeries: (seriesId: string, companyId: string) =>
    request(`/invoice-series/${seriesId}?company_id=${encodeURIComponent(companyId)}`, {
      method: 'DELETE',
    }),

  issueInvoiceNumber: (seriesId: string, companyId: string, data?: Record<string, unknown>) =>
    request(`/invoice-series/${seriesId}/issue?company_id=${encodeURIComponent(companyId)}`, {
      method: 'POST',
      body: JSON.stringify({ company_id: companyId, ...(data || {}) }),
    }),

  // Purchase-invoice API (invoice-service)
  listPurchaseInvoices: (params?: { status?: string; supplierId?: string; invoiceNumber?: string; limit?: number }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/purchase-invoices${qs}`, {}, INVOICE_API_BASE);
  },

  getPurchaseInvoice: (id: string) => request(`/purchase-invoices/${id}`, {}, INVOICE_API_BASE),

  createPurchaseInvoice: (data: Record<string, unknown>) =>
    request('/purchase-invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  updatePurchaseInvoice: (id: string, data: Record<string, unknown>) =>
    request(`/purchase-invoices/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  computePurchaseInvoiceEwt: (id: string) =>
    request(`/purchase-invoices/${id}/compute-ewt`, {
      method: 'POST',
    }, INVOICE_API_BASE),

  // Purchase-invoice attachments (PI-05). Initiate returns a PENDING record
  // plus a pre-signed PUT URL; the client uploads the bytes directly to S3,
  // then confirms via the generic attachment-service confirm route.
  initiatePurchaseInvoiceAttachment: (id: string, data: { fileName: string; contentType: string; fileSizeBytes: number; contentMD5: string }) =>
    request(`/purchase-invoices/${id}/attachments`, {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  confirmAttachment: (attachmentId: string) =>
    request(`/attachments/${attachmentId}/confirm`, {
      method: 'POST',
    }, ATTACHMENT_API_BASE),

  listPurchaseInvoiceAttachments: (id: string) =>
    request(`/purchase-invoices/${id}/attachments`, {}, INVOICE_API_BASE),

  // Supplier master-data API (supplier-service)
  listSuppliers: (params?: { name?: string; tin?: string; isActive?: boolean; limit?: number }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const normalized = { ...clean };
    if (typeof normalized.isActive === 'boolean') normalized.isActive = String(normalized.isActive);
    const qs = Object.keys(normalized).length ? '?' + new URLSearchParams(normalized as Record<string, string>).toString() : '';
    return request(`/suppliers${qs}`, {}, SUPPLIER_API_BASE);
  },

  createSupplier: (data: any) =>
    request('/suppliers', {
      method: 'POST',
      body: JSON.stringify(data),
    }, SUPPLIER_API_BASE),

  updateSupplier: (id: string, data: any) =>
    request(`/suppliers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }, SUPPLIER_API_BASE),

  // Customer master-data API (customer-service)
  listCustomers: (params?: { search?: string; missingTin?: boolean; limit?: number; cursor?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const normalized: Record<string, string> = {};
    Object.entries(clean).forEach(([k, v]) => {
      normalized[k] = String(v);
    });
    const qs = Object.keys(normalized).length ? '?' + new URLSearchParams(normalized).toString() : '';
    return request(`/customers${qs}`, {}, CUSTOMER_API_BASE);
  },

  getCustomer: (id: string) => request(`/customers/${id}`, {}, CUSTOMER_API_BASE),

  createCustomer: (data: Record<string, unknown>) =>
    request('/customers', {
      method: 'POST',
      body: JSON.stringify(data),
    }, CUSTOMER_API_BASE),

  updateCustomer: (id: string, data: Record<string, unknown>, version: number) =>
    request(`/customers/${id}`, {
      method: 'PATCH',
      headers: { 'If-Match': String(version) },
      body: JSON.stringify(data),
    }, CUSTOMER_API_BASE),

  // BIR Form 2307 API (withholding-tax)
  listBir2307Certificates: (params?: {
    year?: number;
    quarter?: number;
    supplier?: string;
    certificateNumber?: string;
    dateFrom?: string;
    dateTo?: string;
  }) => {
    const queryObj: Record<string, string> = {};
    if (params?.year) queryObj.year = String(params.year);
    if (params?.quarter) queryObj.quarter = String(params.quarter);
    if (params?.supplier) queryObj.supplier = params.supplier;
    if (params?.certificateNumber) queryObj.certificateNumber = params.certificateNumber;
    if (params?.dateFrom) queryObj.dateFrom = params.dateFrom;
    if (params?.dateTo) queryObj.dateTo = params.dateTo;
    const qs = Object.keys(queryObj).length ? '?' + new URLSearchParams(queryObj).toString() : '';
    return request(`/withholding-tax/2307${qs}`, {}, INVOICE_API_BASE);
  },

  listEligiblePurchaseInvoicesFor2307: () =>
    request('/withholding-tax/2307/eligible-invoices', {}, INVOICE_API_BASE),

  getBir2307Certificate: (id: string) =>
    request(`/withholding-tax/2307/${id}`, {}, INVOICE_API_BASE),

  generateBir2307Certificate: (data: { purchaseInvoiceId: string; periodFrom?: string; periodTo?: string; quarter?: number; year?: number; signatoryName?: string; signatoryTitle?: string; notes?: string }) =>
    request('/withholding-tax/2307', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  getBir2307PdfBase64: (id: string) =>
    request(`/withholding-tax/2307/${id}/pdf`, {}, INVOICE_API_BASE),

  downloadBir2307Pdf: async (id: string, certificateNumber?: string) => {
    const res = await api.getBir2307PdfBase64(id);
    if (!res.success || !res.data?.pdfBase64) {
      throw new Error(res.error || 'Failed to download BIR Form 2307 PDF');
    }
    const binaryString = window.atob(res.data.pdfBase64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = res.data.filename || `BIR_Form_2307_${certificateNumber || id}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  // BIR Form 2550Q Quarterly VAT Worksheet API
  list2550QWorksheets: (params?: { year?: number; quarter?: number }) => {
    const queryObj: Record<string, string> = {};
    if (params?.year) queryObj.year = String(params.year);
    if (params?.quarter) queryObj.quarter = String(params.quarter);
    const qs = Object.keys(queryObj).length ? '?' + new URLSearchParams(queryObj).toString() : '';
    return request(`/tax/vat/2550q${qs}`, {}, INVOICE_API_BASE);
  },

  get2550QWorksheet: (period: string) =>
    request(`/tax/vat/2550q/${period}`, {}, INVOICE_API_BASE),

  generate2550QWorksheet: (data: { year: number; quarter: number; notes?: string }) =>
    request('/tax/vat/2550q/generate', {
      method: 'POST',
      body: JSON.stringify(data),
    }, INVOICE_API_BASE),

  get2550QPdfBlobUrl: async (period: string): Promise<{ success: boolean; data?: { blobUrl: string; filename?: string }; error?: string }> => {
    let token = localStorage.getItem('authToken');
    const headers: Record<string, string> = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const cleanBase = INVOICE_API_BASE.replace(/\/+$/, '');
    const url = `${cleanBase}/tax/vat/2550q/${period}/pdf`;
    const res = await fetch(url, { headers });

    if (!res.ok) {
      try {
        const errJson = await res.json();
        return { success: false, error: errJson.error || 'Failed to generate PDF' };
      } catch {
        return { success: false, error: `Failed to fetch PDF (Status ${res.status})` };
      }
    }

    const textData = await res.text();
    let pdfBytes: Uint8Array;

    if (textData.startsWith('%PDF-')) {
      const encoder = new TextEncoder();
      pdfBytes = encoder.encode(textData);
    } else {
      // API Gateway returns base64-encoded PDF string ("JVBERi0x...")
      const cleanBase64 = textData.trim().replace(/[^A-Za-z0-9+/=]/g, '');
      const binaryString = window.atob(cleanBase64);
      pdfBytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        pdfBytes[i] = binaryString.charCodeAt(i);
      }
    }

    const pdfBlob = new Blob([pdfBytes.buffer as ArrayBuffer], { type: 'application/pdf' });
    const blobUrl = window.URL.createObjectURL(pdfBlob);
    return {
      success: true,
      data: {
        blobUrl,
        filename: `BIR_Form_2550Q_${period}.pdf`,
      },
    };
  },

  download2550QPdf: async (period: string) => {
    const res = await api.get2550QPdfBlobUrl(period);
    if (!res.success || !res.data?.blobUrl) {
      throw new Error(res.error || 'Failed to download BIR Form 2550Q PDF');
    }
    const a = document.createElement('a');
    a.href = res.data.blobUrl;
    a.download = res.data.filename || `BIR_Form_2550Q_${period}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  },

  // Tax Rate management API (tax-rate-service)
  getTaxRate: (params: { rateType: string; atcCode?: string; asOfDate?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/tax-rates${qs}`, {}, TAX_RATE_API_BASE);
  },

  getTaxRateHistory: (params: { rateType: string; atcCode?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/tax-rates/history${qs}`, {}, TAX_RATE_API_BASE);
  },

  createTaxRate: (data: {
    rateType: string;
    atcCode?: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    rate: number;
    description?: string;
  }) =>
    request('/tax-rates', {
      method: 'POST',
      body: JSON.stringify(data),
    }, TAX_RATE_API_BASE),

  // Executive Landing Dashboard API (RP-01)
  getDashboardSummary: (params?: { dateFrom?: string; dateTo?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/dashboard${qs}`, {}, INVOICE_API_BASE);
  },

  // Statutory Aging Reports API (RP-02)
  getArAgingReport: (params?: { asOf?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/ar-aging${qs}`, {}, INVOICE_API_BASE);
  },

  getApAgingReport: (params?: { asOfDate?: string; supplierId?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/ap-aging${qs}`, {}, INVOICE_API_BASE);
  },

  // Consolidated Tax Register API (RP-04)
  getTaxRegisterReport: (params?: { dateFrom?: string; dateTo?: string; taxType?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/reports/tax-register${qs}`, {}, INVOICE_API_BASE);
  },

  // Accounting Period Lock Management API (TX-05)
  listPeriods: (params?: { year?: number; status?: string }) => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/tax/periods${qs}`, {}, PERIOD_API_BASE);
  },

  lockPeriod: (period: string, reason?: string) =>
    request(`/tax/periods/${encodeURIComponent(period)}/lock`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }, PERIOD_API_BASE),

  unlockPeriod: (period: string, reason: string) =>
    request(`/tax/periods/${encodeURIComponent(period)}/unlock`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }, PERIOD_API_BASE),

  // Withholding tax worksheets API (TX-03, BIR 0619-E / 1601-EQ)
  generateWithholdingWorksheet: (data: GenerateWithholdingWorksheetInput): Promise<ApiResponse<WithholdingWorksheet>> =>
    request('/tax/withholding/generate', {
      method: 'POST',
      body: JSON.stringify(data),
    }, WITHHOLDING_API_BASE) as Promise<ApiResponse<WithholdingWorksheet>>,

  listWithholdingWorksheets: (params?: ListWithholdingWorksheetsQuery): Promise<ApiResponse<ListWorksheetsResult>> => {
    const clean = Object.fromEntries(
      Object.entries(params || {}).filter(([_, v]) => v !== undefined && v !== '')
    );
    const qs = Object.keys(clean).length ? '?' + new URLSearchParams(clean as Record<string, string>).toString() : '';
    return request(`/tax/withholding${qs}`, {}, WITHHOLDING_API_BASE) as Promise<ApiResponse<ListWorksheetsResult>>;
  },

  getWithholdingWorksheet: (period: string, formType?: WithholdingFormType, options?: { revision?: number; includeTransactions?: boolean }): Promise<ApiResponse<GetWorksheetResult>> => {
    const params: Record<string, string> = {};
    if (formType) params.formType = formType;
    if (options?.revision !== undefined) params.revision = String(options.revision);
    if (options?.includeTransactions) params.includeTransactions = 'true';
    const qs = Object.keys(params).length ? '?' + new URLSearchParams(params).toString() : '';
    return request(`/tax/withholding/${encodeURIComponent(period)}${qs}`, {}, WITHHOLDING_API_BASE) as Promise<ApiResponse<GetWorksheetResult>>;
  },
};

if (typeof window !== 'undefined') {
  (window as any).api = api;
}

