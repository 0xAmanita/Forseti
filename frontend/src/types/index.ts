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

// ---- Accounts Receivable (AR) & Accounts Payable (AP) Aging Models ----

export type ArAgingBucketKey = 'current' | 'days1To30' | 'days31To60' | 'days61To90' | 'over90';

export interface ArAgingBucketSummary {
  key: ArAgingBucketKey;
  label: string;
  count: number;
  totalOutstanding: number;
}

export interface ArAgingInvoiceLine {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  customerTin: string;
  invoiceDate: string;
  dueDate: string;
  grandTotal: number;
  outstandingBalance: number;
  daysPastDue: number;
  bucket: ArAgingBucketKey;
}

export interface ArAgingReport {
  asOfDate: string;
  generatedAt: string;
  totalOutstanding: number;
  totalInvoiceCount: number;
  buckets: ArAgingBucketSummary[];
  invoices: ArAgingInvoiceLine[];
}

export interface ApAgingSupplierGroup {
  supplierId: string;
  supplierName: string;
  supplierTin?: string;
  current: number;
  days1To30: number;
  days31To60: number;
  days61To90: number;
  days90Plus: number;
  totalOutstanding: number;
  invoiceCount: number;
}

export interface ApAgingSummaryTotals {
  totalCurrent: number;
  totalDays1To30: number;
  totalDays31To60: number;
  totalDays61To90: number;
  totalDays90Plus: number;
  grandTotalOutstanding: number;
  totalUnpaidInvoices: number;
}

export interface ApAgingReport {
  asOfDate: string;
  generatedAt: string;
  summaryTotals: ApAgingSummaryTotals;
  bySupplier: ApAgingSupplierGroup[];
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

// ---- Accounting Period Locking (TX-05 / EOPT Act) ----

export type PeriodStatus = 'OPEN' | 'LOCKED';
export type LockScope = 'MONTH' | 'QUARTER';

export interface AccountingPeriodView {
  period: string;
  year: number;
  month: number;
  quarter: number;
  periodStart: string;
  periodEnd: string;
  status: PeriodStatus;
  version: number;
  lockedAt?: string;
  lockedBy?: string;
  lockedByEmail?: string;
  lockReason?: string;
  lockScope?: LockScope;
  lockRequestCode?: string;
  unlockedAt?: string;
  unlockedBy?: string;
  unlockedByEmail?: string;
  unlockReason?: string;
  lockCount: number;
  unlockCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface LockPeriodInput {
  reason?: string;
}

export interface UnlockPeriodInput {
  reason: string;
}

// ---- Withholding Tax Worksheets (TX-03, BIR 0619-E / 1601-EQ) ----
//
// Mirrors backend/withholding-service/src/types exactly (wire shapes only;
// PK/SK/GSI1PK/GSI1SK/entityType are stripped server-side).

export type WithholdingFormType = '0619E' | '1601EQ';
export type PeriodScope = 'MONTH' | 'QUARTER';
export type WithholdingBasis = 'ACCRUAL';
export type WorksheetStatus = 'GENERATED' | 'SUPERSEDED';
export type DataStability = 'STABLE' | 'PROVISIONAL';

export type WithholdingWarningCode =
  | 'MISSING_ATC'
  | 'MISSING_PAYEE_TIN'
  | 'RATE_MISMATCH'
  | 'ZERO_TAX_BASE'
  | 'SUPPLIER_NOT_FOUND'
  | 'ATC_RATE_NOT_CONFIGURED'
  | 'NO_WITHHOLDING_TRANSACTIONS'
  | 'MONTHLY_REMITTANCE_MISMATCH';

export interface WithholdingWarning {
  code: WithholdingWarningCode;
  message: string;
  purchaseInvoiceId?: string;
  supplierInvoiceNumber?: string;
  atcCode?: string;
  details?: Record<string, unknown>;
}

export interface WithholdingTransaction {
  purchaseInvoiceId: string;
  supplierInvoiceNumber: string;
  invoiceDate: string;
  monthCode: string;
  monthOfQuarter: 1 | 2 | 3;
  supplierId: string;
  payeeName: string;
  payeeTin: string;
  payeeAddress?: string;
  atcCode: string;
  atcSource: 'INVOICE_EWT' | 'INVOICE_OVERRIDE' | 'SUPPLIER_DEFAULT' | 'NONE';
  natureOfIncomePayment: string;
  taxBase: number;
  taxRate: number;
  taxWithheld: number;
}

export interface AtcGroup {
  atcCode: string;
  taxRate: number;
  taxRatePercent: number;
  natureOfIncomePayment: string;
  taxBase: number;
  taxWithheld: number;
  transactionCount: number;
  payeeCount: number;
  monthlyTaxWithheld?: [number, number, number];
  monthlyTaxBase?: [number, number, number];
}

export interface PayeeScheduleLine {
  payeeTin: string;
  payeeName: string;
  supplierId: string;
  atcCode: string;
  taxRate: number;
  natureOfIncomePayment: string;
  taxBase: number;
  taxWithheld: number;
  transactionCount: number;
}

export interface MonthlyRemittanceLine {
  monthCode: string;
  monthOfQuarter: 1 | 2 | 3;
  taxBase: number;
  taxWithheld: number;
  transactionCount: number;
  form0619EWorksheetId?: string;
  form0619ERemitted?: number;
}

export interface WithholdingAgent {
  registeredName: string;
  tin: string;
  rdoCode: string;
  registeredAddress: string;
  zipCode?: string;
  lineOfBusiness?: string;
  taxType?: string;
  categoryOfWithholdingAgent: 'PRIVATE';
}

export interface WorksheetSummary {
  totalTaxBase: number;
  totalTaxWithheld: number;
  transactionCount: number;
  payeeCount: number;
  atcCount: number;
  lessRemittedPreviousMonths?: number;
  taxStillDue?: number;
}

export interface FormLine {
  line: string;
  label: string;
  value: number | string;
  computed: boolean;
}

export interface PeriodLockSnapshot {
  period: string;
  status: PeriodStatus;
  lockedAt?: string;
  lockedBy?: string;
}

export interface WithholdingWorksheet {
  worksheetId: string;
  formType: WithholdingFormType;
  formName: string;
  formRevision: string;
  periodCode: string;
  periodScope: PeriodScope;
  periodStart: string;
  periodEnd: string;
  year: number;
  quarter: number;
  month?: number;
  monthOfQuarter?: 1 | 2;
  basis: WithholdingBasis;
  status: WorksheetStatus;
  revision: number;
  withholdingAgent: WithholdingAgent;
  summary: WorksheetSummary;
  atcGroups: AtcGroup[];
  payeeSchedule?: PayeeScheduleLine[];
  monthlyBreakdown?: MonthlyRemittanceLine[];
  formLines: FormLine[];
  warnings: WithholdingWarning[];
  sourceCriteria: {
    entityType: 'PURCHASE_INVOICE';
    status: 'POSTED';
    dateField: 'invoiceDate';
    dateFrom: string;
    dateTo: string;
    minTaxWithheld: number;
  };
  sourceTransactionIds: string[];
  sourceTransactionCount: number;
  sourcePeriodLocks: PeriodLockSnapshot[];
  dataStability: DataStability;
  truncated: boolean;
  truncationReason?: string;
  notes?: string;
  generatedAt: string;
  generatedBy: string;
  generatedByEmail: string;
  createdAt: string;
  updatedAt: string;
  version: number;
  transactions?: WithholdingTransaction[];
}

export interface WithholdingWorksheetSummaryView {
  worksheetId: string;
  formType: WithholdingFormType;
  formName: string;
  periodCode: string;
  periodScope: PeriodScope;
  periodStart: string;
  periodEnd: string;
  year: number;
  quarter: number;
  month?: number;
  status: WorksheetStatus;
  revision: number;
  totalTaxBase: number;
  totalTaxWithheld: number;
  transactionCount: number;
  atcCount: number;
  dataStability: DataStability;
  warningCount: number;
  generatedAt: string;
  generatedBy: string;
}

export interface ListWorksheetsResult {
  worksheets: WithholdingWorksheetSummaryView[];
  range: { from: string; to: string };
  count: number;
}

export interface GetWorksheetResult {
  worksheet: WithholdingWorksheet;
  related?: { monthlyRemittances: WithholdingWorksheetSummaryView[] };
}

// Request/query DTOs for the withholding endpoints.
export interface GenerateWithholdingWorksheetInput {
  period: string;
  formType?: WithholdingFormType;
  basis?: WithholdingBasis;
  regenerate?: boolean;
  includeTransactions?: boolean;
  notes?: string;
}

export interface ListWithholdingWorksheetsQuery {
  year?: number;
  formType?: WithholdingFormType;
  from?: string;
  to?: string;
  status?: WorksheetStatus;
  limit?: number;
}

// Consolidated Tax Register Types (RP-04)
export type TaxType = 'OUTPUT_VAT' | 'INPUT_VAT' | 'EWT';

export interface TaxRegisterLineItem {
  transactionId: string;
  documentNumber: string;
  transactionDate: string;
  counterpartyName: string;
  counterpartyTin: string;
  taxType: TaxType;
  netAmount: number;
  vatAmount: number;
  ewtAmount: number;
  totalAmount: number;
  status: string;
}

export interface TaxRegisterSummary {
  outputVat: number;
  inputVat: number;
  netVatPayable: number;
  totalEwt: number;
  totalTaxableSales: number;
  totalTaxablePurchases: number;
}

export interface TaxRegisterReport {
  period: string;
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  summary: TaxRegisterSummary;
  items: TaxRegisterLineItem[];
}

