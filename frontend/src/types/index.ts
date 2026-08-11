export type UserRole = 'Admin' | 'Accountant' | 'Encoder' | 'ReadOnly';

export interface User {
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  status: string;
  permissions: string[];
  mfaEnabled: boolean;
  department?: string;
  employeeId?: string;
  createdAt: string;
  createdBy?: string;
}

export interface LoginResponse {
  success: boolean;
  data?: {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    expiresIn: number;
    user: User;
  };
  challengeName?: string;
  session?: string;
  secretCode?: string;
  message?: string;
  error?: string;
  code?: string;
}

export interface ChallengeResponse {
  success: boolean;
  challengeName?: string;
  session?: string;
  secretCode?: string;
  message?: string;
  error?: string;
  code?: string;
  data?: {
    accessToken: string;
    idToken: string;
    refreshToken: string;
    expiresIn: number;
    user: User;
  };
}

export interface ApiError {
  success: false;
  error: string;
  code: string;
  details?: Record<string, unknown>;
}

// Generic shape returned by the centralized request wrapper for every backend
// endpoint. `data` mirrors the `{ success, data }` envelope used by the
// invoice-service / Hono services; on failure `error`/`code`/`details` are set.
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
  code?: string;
  details?: Record<string, unknown>;
}

// ---- Sales Invoice PDF (SI-08) ----
//
// Mirrors the `data` envelope of GET /sales-invoices/:invoiceId/pdf from the
// invoice-service. The backend generates/stores the official PDF and returns a
// short-lived presigned S3 download URL; the frontend only opens/downloads it.
export interface InvoicePdfResponse {
  invoiceId: string;
  invoiceNumber: string;
  fileName: string;
  downloadUrl: string;
  expiresAt: string;
}

export type SlspRecordKind = 'SALES' | 'PURCHASE';

export interface SlspSalesRecord {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerTin: string;
  customerName: string;
  grossSales: number;
  outputVat: number;
  taxableSales: number;
  zeroRatedSales: number;
  vatExemptSales: number;
}

export interface SlspPurchaseRecord {
  purchaseInvoiceId: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  supplierTin: string;
  supplierName: string;
  grossPurchases: number;
  inputVat: number;
  importationDocuments: null;
}

export interface SlspReportSummary {
  salesCount: number;
  purchaseCount: number;
  totalGrossSales: number;
  totalOutputVat: number;
  totalGrossPurchases: number;
  totalInputVat: number;
}

export interface SlspReport {
  slspId: string;
  period: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  generatedBy: string;
  generatedByEmail?: string;
  summary: SlspReportSummary;
  salesRecords: SlspSalesRecord[];
  purchaseRecords: SlspPurchaseRecord[];
}

export interface SlspValidationIssue {
  type: SlspRecordKind;
  transactionId: string;
  transactionNumber: string;
  field: string;
  message: string;
}

export type AttachmentStatus = 'PENDING' | 'CONFIRMED' | 'ARCHIVED';

export interface PurchaseInvoiceAttachmentUploadRequest {
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  contentMD5: string;
}

export interface InitiatePurchaseInvoiceAttachmentResult {
  attachmentId: string;
  uploadUrl: string;
  expiresIn: number;
}

export interface ConfirmAttachmentResult {
  attachmentId: string;
  status: AttachmentStatus;
  confirmedAt: string;
}

export interface PurchaseInvoiceAttachmentListItem {
  attachmentId: string;
  fileName: string;
  contentType: string;
  fileSizeBytes: number;
  status: AttachmentStatus;
  uploadedByEmail: string;
  createdAt: string;
  url: string;
  expiresIn: number;
}

export const PERMISSIONS: Record<string, string[]> = {
  Admin: ['users:read', 'users:write', 'users:delete', 'periods:lock', 'reports:read', 'invoices:read', 'invoices:write'],
  Accountant: ['periods:lock', 'reports:read', 'invoices:read', 'invoices:write'],
  Encoder: ['invoices:read', 'invoices:write'],
  ReadOnly: ['invoices:read'],
};

export const RBAC_MATRIX: Record<string, Record<string, string>> = {
  'GET /users': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /users': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'PATCH /users/:id': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /users/:id/deactivate': { Admin: '✅', Accountant: '❌', Encoder: '❌', ReadOnly: '❌' },
  'POST /periods/:id/lock': { Admin: '✅', Accountant: '✅', Encoder: '❌', ReadOnly: '❌' },
  'POST /reports/tax': { Admin: '✅', Accountant: '✅', Encoder: '❌', ReadOnly: '❌' },
  'POST /invoices': { Admin: '✅', Accountant: '✅', Encoder: '✅', ReadOnly: '❌' },
  'GET /invoices': { Admin: '✅', Accountant: '✅', Encoder: '✅', ReadOnly: '✅' },
};

// ---- Credit & Debit Memos (BIR RR 7-2024 / EOPT Act) ----
//
// Mirrors backend/invoice-service/src/types Memo/MemoItem contracts exactly.

export type MemoType = 'CREDIT' | 'DEBIT';

export type MemoReasonCode =
  | 'SALES_RETURN'
  | 'SALES_ALLOWANCE'
  | 'PRICE_CORRECTION'
  | 'UNDERBILLING_CORRECTION'
  | 'OTHER';

// Request body for POST /credit-memos and POST /debit-memos.
// `adjustedBaseAmount` is net of VAT. When `adjustedVatAmount` is omitted the
// backend computes it using the invoice's VAT rate (source of truth).
export interface CreateMemoInput {
  originalInvoiceId: string;
  adjustedBaseAmount: number;
  adjustedVatAmount?: number;
  reasonCode: MemoReasonCode;
  reasonDescription: string;
  notes?: string;
  issuedDate?: string;
}

// Response entity returned by the memo endpoints. All financial values are
// backend-calculated and authoritative.
export interface Memo {
  memoId: string;
  memoNumber: string;
  type: MemoType;
  originalInvoiceId: string;
  originalInvoiceNumber: string;
  customerTin: string;
  customerName: string;
  reasonCode: MemoReasonCode;
  reasonDescription: string;
  adjustedBaseAmount: number;
  adjustedVatAmount: number;
  totalAdjustmentAmount: number;
  vatRate: number;
  issuedDate: string;
  createdBy: string;
  createdAt: string;
  notes?: string;
}
