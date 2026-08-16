import type { ContentfulStatusCode } from "hono/utils/http-status"

export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Permissions this service checks (trimmed subset of auth-service's
// Permission union - this service only ever guards its own routes)
export type InvoicePermission =
  "invoices:read" | "invoices:write" | "invoices:delete"

// Mirrors the invoices:* entries of auth-service's ROLE_PERMISSIONS map
export const ROLE_PERMISSIONS: Record<UserRole, InvoicePermission[]> = {
  Admin: ["invoices:read", "invoices:write", "invoices:delete"],
  Accountant: ["invoices:read", "invoices:write", "invoices:delete"],
  Encoder: ["invoices:read", "invoices:write"],
  ReadOnly: ["invoices:read"],
}

export type InvoiceStatus = "DRAFT" | "ISSUED" | "VOID"

// AR/payment lifecycle of an invoice, derived from its collection records.
// Kept separate from InvoiceStatus (DRAFT/ISSUED), which describes the
// invoice's document lifecycle, not how much of it has been collected.
export type PaymentStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID"

export type PaymentMethod =
  "CASH" | "BANK_TRANSFER" | "CHECK" | "ONLINE_TRANSFER"

// Tracks whether the BIR Form 2307 (certificate of final/information return)
// for withheld EWT has been received from the customer or is still expected.
export type Bir2307Status = "EXPECTED" | "RECEIVED"

export interface Bir2307 {
  status: Bir2307Status
  referenceNumber?: string
  taxPeriod?: string
  issuedAt?: string
}

export type VatType = "VATABLE" | "ZERO_RATED" | "EXEMPT"

export type VatClassification =
  "VATABLE" | "ZERO_RATED" | "VAT_EXEMPT" | "SPECIAL_DISCOUNT_EXEMPT"

export type VatStatus = "VAT_REGISTERED" | "NON_VAT" | "EXEMPT_ENTITY"

export type PricingModel = "VAT_INCLUSIVE" | "VAT_EXCLUSIVE"

export type ZeroRatingType =
  | "DIRECT_EXPORT"
  | "PEZA_REE_DIRECT_ATTRIBUTABLE"
  | "FOREIGN_CURRENCY_SERVICE"
  | "INTERNATIONAL_SHIPPING_AIR"

export type TaxIdType = "TIN" | "SENIOR_CITIZEN" | "PWD" | "SOLO_PARENT"

export interface ZeroRatingMetadata {
  type: ZeroRatingType
  certificate_number?: string
  valid_until?: string
}

export interface LineItem {
  description: string
  quantity: number
  unitPrice: number
  amount: number
  vatType?: VatType
  item_id?: string
  classification?: VatClassification
  zero_rating_metadata?: ZeroRatingMetadata
  is_sc_pwd_eligible?: boolean
  discount_amount?: number
}

// Line item shape accepted from API callers: `amount` is always server-computed,
// and `vatType` may be omitted (defaults to "VATABLE").
export type LineItemInput = Omit<LineItem, "amount" | "vatType"> & {
  vatType?: VatType
}

export interface Invoice {
  invoiceId: string
  invoiceNumber: string
  status: InvoiceStatus
  customerName: string
  customerAddress: string
  customerTin: string
  lineItems: LineItem[]
  subtotal: number
  vatRate: number
  vatAmount: number
  grandTotal: number
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  outputVat: number
  vatRateEffectiveFrom?: string
  computedAt?: string
  computedBy?: string
  invoiceDate: string
  dueDate: string
  notes?: string
  version: number
  createdBy: string
  createdAt: string
  updatedBy?: string
  updatedAt?: string
  issuedAt?: string
  issuedBy?: string
  voidReason?: string
  voidedAt?: string
  voidedBy?: string
  pricingModel?: PricingModel
  summaryTotals?: SummaryTotals
  // AR/collections fields. Present on invoices created after the
  // collections feature shipped; defaulted on read for pre-existing
  // records (see InvoiceService.toInvoice).
  appliedAmount?: number
  outstandingAmount?: number
  paymentStatus?: PaymentStatus
  totalCreditMemos?: number
  totalDebitMemos?: number
  netPayableBalance?: number
}

export interface InvoiceItem extends Invoice {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "INVOICE"
}

export interface CreateInvoiceRequest {
  customerName: string
  customerAddress: string
  customerTin: string
  lineItems: LineItemInput[]
  vatRate: number
  invoiceDate: string
  dueDate: string
  notes?: string
  pricingModel?: PricingModel
}

export interface UpdateInvoiceRequest {
  customerName?: string
  customerAddress?: string
  customerTin?: string
  lineItems?: LineItemInput[]
  vatRate?: number
  invoiceDate?: string
  dueDate?: string
  notes?: string
  pricingModel?: PricingModel
}

export interface VoidInvoiceRequest {
  reason: string
}

export interface ClassifyLineItemInput {
  item_id?: string
  description: string
  quantity: number
  unit_price: number
  discount_amount?: number
  suggested_classification?: VatClassification
  zero_rating_metadata?: ZeroRatingMetadata
  is_sc_pwd_eligible?: boolean
}

export interface ScPwdBreakdown {
  vat_inclusive_original: number
  vat_removed_base: number
  sc_pwd_discount_20pct: number
  final_exempt_price: number
}

export interface ClassifiedLineItem {
  item_id?: string
  description: string
  classification: VatClassification
  vat_rate: number
  gross_amount: number
  vatable_sales: number
  vat_amount: number
  zero_rated_sales: number
  vat_exempt_sales: number
  discount_amount: number
  net_line_total: number
  sc_pwd_breakdown?: ScPwdBreakdown
}

export interface SummaryTotals {
  vatable_sales: number
  vat_amount: number
  zero_rated_sales: number
  vat_exempt_sales: number
  gross_subtotal: number
  total_discounts: number
  net_sales: number
  total_amount_due: number
}

export interface ClassificationValidationErrorDetail {
  field: string
  code: string
  message: string
}

export interface ClassificationValidationResults {
  is_valid: boolean
  warnings: ClassificationValidationErrorDetail[]
  errors: ClassificationValidationErrorDetail[]
}

export interface SellerInfo {
  tin: string
  registered_name: string
  vat_status: VatStatus
}

export interface BuyerInfo {
  tin?: string
  name?: string
  tax_entity_type?: string
  id_type?: TaxIdType
  id_number?: string
}

// Company/seller profile fields needed to render the invoice PDF header
// (SI-08). Superset of the fields the pre-existing validate/classify flows
// already resolve, so CompanyProfileService.getActive() can serve both.
export interface CompanyProfileForPdf {
  registeredName: string
  tin: string
  rdoCode: string
  registeredAddress: string
  lineOfBusiness: string
  taxType: "VAT" | "Non-VAT"
  zipCode?: string
  taxpayerClassification?: string
  email?: string
  contactNumber?: string
  version: number
}

export interface InvoicePdfDownloadResponse {
  invoiceId: string
  invoiceNumber: string
  fileName: string
  downloadUrl: string
  expiresAt: string
}

export interface ClassifyInvoiceRequest {
  invoice_id?: string
  issue_date?: string
  pricing_model?: PricingModel
  seller?: SellerInfo
  buyer?: BuyerInfo
  line_items?: ClassifyLineItemInput[]
}

export interface ClassifyInvoiceResponse {
  status: "SUCCESS" | "VALIDATION_FAILED"
  invoice_id: string
  classified_at: string
  summary_totals: SummaryTotals
  classified_line_items: ClassifiedLineItem[]
  validation_results: ClassificationValidationResults
}

export interface ListInvoicesQuery {
  status?: InvoiceStatus
  customerName?: string
  invoiceNumber?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
}

// A customer collection (deposit) applied to a sales invoice. `amount` is the
// actual cash received; `appliedAmount` = amount + ewtAmount is what reduces
// the invoice's outstanding AR balance, since EWT withheld by the buyer still
// settles that portion of the invoice (recoverable later via BIR Form 2307).
export interface Payment {
  paymentId: string
  invoiceId: string
  paymentDate: string
  amount: number
  appliedAmount: number
  ewtAmount: number
  ewtRate?: number
  ewtAtcCode?: string
  paymentMethod: PaymentMethod
  referenceNumber?: string
  notes?: string
  bir2307?: Bir2307
  createdBy: string
  createdAt: string
}

export interface PaymentItem extends Payment {
  PK: string
  SK: string
  entityType: "PAYMENT"
}

export interface RecordPaymentRequest {
  paymentDate: string
  amount: number
  paymentMethod: PaymentMethod
  referenceNumber?: string
  notes?: string
  ewtAmount?: number
  ewtRate?: number
  ewtAtcCode?: string
  bir2307Status?: Bir2307Status
  bir2307ReferenceNumber?: string
  bir2307TaxPeriod?: string
  bir2307IssuedAt?: string
}

export interface JWTPayload {
  sub: string
  email: string
  "cognito:groups": string[]
  exp: number
  iat: number
}

export interface ContextUser {
  userId: string
  email: string
  groups: string[]
  role: UserRole
}

export type HonoVariables = {
  user: ContextUser
  userId: string
  email: string
  role: UserRole
  groups: string[]
}

export interface EnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  APP_TABLE: string
  SALES_INVOICE_PDF_BUCKET: string
  ATTACHMENTS_TABLE: string
  ATTACHMENTS_BUCKET: string
  PURCHASE_INVOICE_ATTACHMENT_MAX_BYTES: number
  REGION: string
  TZ: string
  NODE_ENV: string
}

export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  TAX_RATE_NOT_CONFIGURED = "TAX_RATE_NOT_CONFIGURED",
  INVOICE_OVER_CREDIT_EXCEEDED = "INVOICE_OVER_CREDIT_EXCEEDED",
  INVOICE_OVERPAYMENT_EXCEEDED = "INVOICE_OVERPAYMENT_EXCEEDED",
  INVOICE_NOT_ISSUED = "INVOICE_NOT_ISSUED",
  IMMUTABLE_RECORD = "IMMUTABLE_RECORD",
  COMPANY_PROFILE_NOT_CONFIGURED = "COMPANY_PROFILE_NOT_CONFIGURED",
  PURCHASE_INVOICE_LOCKED = "PURCHASE_INVOICE_LOCKED",
  ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING = "ATTACHMENT_DELETE_NOT_ALLOWED_AFTER_POSTING",
  PERIOD_LOCKED = "PERIOD_LOCKED",
}

export class AppError extends Error {
  constructor(
    public statusCode: ContentfulStatusCode,
    public code: ErrorCode,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message)
    this.name = "AppError"
    Error.captureStackTrace(this, this.constructor)
  }
}

export interface ValidationError {
  field: string
  message: string
}

export type MemoType = "CREDIT" | "DEBIT"

export type MemoReasonCode =
  | "SALES_RETURN"
  | "SALES_ALLOWANCE"
  | "PRICE_CORRECTION"
  | "UNDERBILLING_CORRECTION"
  | "OTHER"

export interface Memo {
  memoId: string
  memoNumber: string
  type: MemoType
  originalInvoiceId: string
  originalInvoiceNumber: string
  taxpayerId?: string
  customerTin: string
  customerName: string
  reasonCode: MemoReasonCode
  reasonDescription: string
  adjustedBaseAmount: number
  adjustedVatAmount: number
  totalAdjustmentAmount: number
  vatRate: number
  issuedDate: string
  createdBy: string
  createdAt: string
  notes?: string
}

export interface MemoItem extends Memo {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  GSI2PK: string
  GSI2SK: string
  entityType: "MEMO"
}

export interface CreateCreditMemoInput {
  originalInvoiceId: string
  adjustedBaseAmount: number
  adjustedVatAmount?: number
  reasonCode: MemoReasonCode
  reasonDescription: string
  notes?: string
  issuedDate?: string
}

export interface CreateDebitMemoInput {
  originalInvoiceId: string
  adjustedBaseAmount: number
  adjustedVatAmount?: number
  reasonCode: MemoReasonCode
  reasonDescription: string
  notes?: string
  issuedDate?: string
}

export interface SupplierPayment {
  paymentId: string
  purchaseInvoiceId: string
  supplierInvoiceNumber: string
  supplierId: string
  supplierName: string
  paymentDate: string
  amount: number
  ewtAmount?: number
  totalPaid: number
  paymentMethod: PaymentMethod
  referenceNumber?: string
  notes?: string
  createdBy: string
  createdAt: string
}

export interface SupplierPaymentItem extends SupplierPayment {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "PURCHASE_PAYMENT"
}

export interface RecordSupplierPaymentRequest {
  paymentDate: string
  amount: number
  ewtAmount?: number
  paymentMethod: PaymentMethod
  referenceNumber?: string
  notes?: string
}

export interface ApAgingSupplierGroup {
  supplierId: string
  supplierName: string
  supplierTin?: string
  current: number
  days1To30: number
  days31To60: number
  days61To90: number
  days90Plus: number
  totalOutstanding: number
  invoiceCount: number
}

export interface ApAgingSummaryTotals {
  totalCurrent: number
  totalDays1To30: number
  totalDays31To60: number
  totalDays61To90: number
  totalDays90Plus: number
  grandTotalOutstanding: number
  totalUnpaidInvoices: number
}

export interface ApAgingReport {
  asOfDate: string
  generatedAt: string
  summaryTotals: ApAgingSummaryTotals
  bySupplier: ApAgingSupplierGroup[]
}

export type AuditEventType =
  | "INVOICE_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_ISSUED"
  | "INVOICE_VOIDED"
  | "INVOICE_VAT_COMPUTED"
  | "INVOICE_CLASSIFIED"
  | "INVOICE_PDF_GENERATED"
  | "PAYMENT_RECORDED"
  | "SUPPLIER_PAYMENT_RECORDED"
  | "CREDIT_MEMO_CREATED"
  | "DEBIT_MEMO_CREATED"
  | "PURCHASE_INVOICE_CREATED"
  | "PURCHASE_INVOICE_UPDATED"
  | "PURCHASE_INVOICE_POSTED"
  | "PURCHASE_INVOICE_EWT_COMPUTED"
  | "PURCHASE_INVOICE_VAT_VALIDATED"
  | "ATTACHMENT_UPLOAD_INITIATED"
  | "ATTACHMENT_ARCHIVED"
  | "SLSP_GENERATED"

export interface InputVatValidationDiscrepancy {
  lineIndex?: number
  field: string
  expected: number | string | boolean
  actual: number | string | boolean
  message: string
}

export interface InputVatLineItemValidation {
  lineIndex: number
  description: string
  quantity: number
  unitPrice: number
  amount: number
  vatType: VatType
  billedVatAmount: number
  computedVatAmount: number
  claimableInputVat: number
  nonClaimableInputVat: number
  isVatValid: boolean
}

export interface InputVatValidationResult {
  purchaseInvoiceId: string
  supplierId: string
  supplierTin: string
  supplierVatRegistered: boolean
  appliedVatRate: number
  totalBilledVat: number
  totalClaimableInputVat: number
  totalNonClaimableInputVat: number
  isValid: boolean
  discrepancies: InputVatValidationDiscrepancy[]
  lineItemsValidation: InputVatLineItemValidation[]
  validatedAt: string
}

export type PurchaseInvoiceStatus = "DRAFT" | "POSTED" | "CANCELLED"

// Origin of the ATC used when computing EWT for a purchase invoice.
export type EwtAtcSource = "INVOICE_OVERRIDE" | "SUPPLIER_DEFAULT" | "NONE"

// Result of a purchase-invoice EWT computation (POST /purchase-invoices/:id/compute-ewt).
export interface EwtComputationResult {
  purchaseInvoiceId: string
  supplierId: string
  atcCode: string | null
  atcSource: EwtAtcSource
  ewtApplicable: boolean
  ewtRate: number | null
  taxBase: number
  withholdingAmount: number
  supplierNetPayable: number
  ewtComputedAt: string
  ewtComputedBy: string
}

export interface PurchaseInvoiceLineItem {
  description: string
  quantity: number
  unitPrice: number
  amount: number
  vatType: VatType
  vatAmount: number
  atcCode?: string
  ewtRate?: number
  ewtAmount?: number
}

export type PurchaseInvoiceLineItemInput = {
  description: string
  quantity: number
  unitPrice: number
  vatType?: VatType
  atcCode?: string
  ewtRate?: number
}

export interface PurchaseInvoice {
  purchaseInvoiceId: string
  supplierId: string
  supplierInvoiceNumber: string
  supplierName: string
  supplierTin: string
  supplierAddress?: string
  status: PurchaseInvoiceStatus
  invoiceDate: string
  dueDate: string
  lineItems: PurchaseInvoiceLineItem[]
  subtotal: number
  totalVatAmount: number
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  totalWithholdingTax: number
  totalAmountDue: number
  totalAmountPaid?: number
  totalEwtWithheld?: number
  outstandingBalance?: number
  paymentStatus?: PaymentStatus
  // Input VAT validation fields, written by the VAT validation endpoint
  // (POST /purchase-invoices/:id/validate-vat). Present only after that
  // validation has run; when absent the claimable amount is derived from the
  // supplier's VAT-registered status (see purchase-report.service).
  claimableInputVat?: number
  nonClaimableInputVat?: number
  vatValidationStatus?: "VALIDATED" | "DISCREPANCY"
  // Invoice-level ATC override. Takes precedence over the supplier's default
  // ATC when computing EWT. Never mutates the supplier's own configuration.
  atcCode?: string
  // Fields written by the EWT computation endpoint (computeEwt).
  ewtAtcCode?: string
  ewtAtcSource?: EwtAtcSource
  ewtApplicable?: boolean
  ewtRate?: number | null
  ewtTaxBase?: number
  supplierNetPayable?: number
  ewtComputedAt?: string
  ewtComputedBy?: string
  notes?: string
  version: number
  createdBy: string
  createdAt: string
  updatedBy?: string
  updatedAt?: string
  postedAt?: string
  postedBy?: string
}

export interface PurchaseInvoiceItem extends PurchaseInvoice {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  GSI2PK: string
  GSI2SK: string
  entityType: "PURCHASE_INVOICE"
}

export interface CreatePurchaseInvoiceRequest {
  supplierId: string
  supplierInvoiceNumber: string
  supplierName: string
  supplierTin: string
  supplierAddress?: string
  lineItems: PurchaseInvoiceLineItemInput[]
  invoiceDate: string
  dueDate: string
  atcCode?: string
  notes?: string
}

export interface UpdatePurchaseInvoiceRequest {
  supplierId?: string
  supplierInvoiceNumber?: string
  supplierName?: string
  supplierTin?: string
  supplierAddress?: string
  lineItems?: PurchaseInvoiceLineItemInput[]
  invoiceDate?: string
  dueDate?: string
  atcCode?: string
  notes?: string
  status?: PurchaseInvoiceStatus
}

export interface ListPurchaseInvoicesQuery {
  status?: PurchaseInvoiceStatus
  supplierId?: string
  invoiceNumber?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
}

export interface AuditLogEntry {
  entityId: string
  timestamp: string
  eventId: string
  eventType: AuditEventType
  actorId: string
  actorEmail: string
  actorRole?: string
  action: string
  resource: string
  beforeState?: Record<string, unknown>
  afterState?: Record<string, unknown>
  success: boolean
  errorMessage?: string
  metadata?: Record<string, unknown>
  ttl?: number
}

export type ArAgingBucketKey =
  "current" | "days1To30" | "days31To60" | "days61To90" | "over90"

export interface ArAgingBucketSummary {
  key: ArAgingBucketKey
  label: string
  count: number
  totalOutstanding: number
}

export interface ArAgingInvoiceLine {
  invoiceId: string
  invoiceNumber: string
  customerName: string
  customerTin: string
  invoiceDate: string
  dueDate: string
  grandTotal: number
  outstandingBalance: number
  daysPastDue: number
  bucket: ArAgingBucketKey
}

export interface ArAgingReport {
  asOfDate: string
  generatedAt: string
  totalOutstanding: number
  totalInvoiceCount: number
  buckets: ArAgingBucketSummary[]
  invoices: ArAgingInvoiceLine[]
}

export interface ArAgingReportQuery {
  asOf?: string
}

// ---- Sales Report (GET /reports/sales) ----

export interface SalesReportQuery {
  dateFrom?: string
  dateTo?: string
  customerName?: string
  status?: InvoiceStatus
}

export interface SalesReportSummary {
  totalSales: number
  taxableSales: number
  vatableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  outputVat: number
  transactionCount: number
}

export interface SalesTransactionLine {
  invoiceId: string
  invoiceNumber: string
  invoiceDate: string
  customerName: string
  status: InvoiceStatus
  totalSales: number
  taxableSales: number
  vatableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  outputVat: number
}

export interface SalesReport {
  dateFrom: string
  dateTo: string
  generatedAt: string
  filters: {
    customerName?: string
    status?: InvoiceStatus
  }
  summary: SalesReportSummary
  transactions: SalesTransactionLine[]
}

// ---- Purchase & Input VAT Report (GET /reports/purchases) ----
//
// This report is a projection/aggregation layer over the existing
// purchase-invoice model. It never recalculates taxes independently; it
// aggregates the VAT, Input VAT, claimable Input VAT, EWT and net payable
// figures already computed and persisted by the purchase-invoice service.

export interface PurchaseReportQuery {
  dateFrom?: string
  dateTo?: string
  supplierId?: string
  status?: PurchaseInvoiceStatus
}

export interface PurchaseReportSummary {
  totalPurchases: number
  taxablePurchases: number
  inputVat: number
  claimableInputVat: number
  expandedWithholdingTax: number
  netPayable: number
  transactionCount: number
}

export interface PurchaseTransactionLine {
  purchaseInvoiceId: string
  invoiceNumber: string
  invoiceDate: string
  supplierId: string
  supplierName: string
  status: PurchaseInvoiceStatus
  totalPurchases: number
  taxablePurchases: number
  inputVat: number
  claimableInputVat: number
  expandedWithholdingTax: number
  netPayable: number
}

export interface PurchaseReport {
  dateFrom: string
  dateTo: string
  generatedAt: string
  filters: {
    supplierId?: string
    status?: PurchaseInvoiceStatus
  }
  summary: PurchaseReportSummary
  transactions: PurchaseTransactionLine[]
}

// ---- Purchase invoice attachments (PI-05, backed by shared ph-tax-attachments / DS-03) ----

export type PurchaseInvoiceAttachmentStatus =
  "PENDING" | "CONFIRMED" | "ARCHIVED"

export interface PurchaseInvoiceAttachmentUploadRequest {
  fileName: string
  contentType: string
  fileSizeBytes: number
  contentMD5: string
}

export interface InitiatePurchaseInvoiceAttachmentResult {
  attachmentId: string
  uploadUrl: string
  expiresIn: number
}

export interface PurchaseInvoiceAttachmentListItem {
  attachmentId: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  status: PurchaseInvoiceAttachmentStatus
  uploadedByEmail: string
  createdAt: string
  url: string
  expiresIn: number
}

// ---- BIR Form No. 2307 Certificate Types (WT-01 / WT-02) ----

export interface GenerateBir2307Request {
  purchaseInvoiceId: string
  quarter?: number
  year?: number
  periodFrom?: string
  periodTo?: string
  signatoryName?: string
  signatoryTitle?: string
  notes?: string
}

export interface ListBir2307Query {
  year?: number
  quarter?: number
  supplier?: string
  certificateNumber?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
}

export interface Bir2307Payee {
  tin: string
  name: string
  address: string
  zipCode?: string
}

export interface Bir2307Payor {
  tin: string
  name: string
  address: string
  zipCode?: string
}

export interface Bir2307LineItem {
  atcCode: string
  natureOfPayment: string
  firstMonthAmount: number
  secondMonthAmount: number
  thirdMonthAmount: number
  grossPaymentAmount: number
  taxRate?: number
  taxWithheldAmount: number
}

export interface Bir2307Cert {
  certificateId: string
  certificateNumber: string
  purchaseInvoiceId: string
  supplierInvoiceNumber: string
  quarter: number
  year: number
  periodFrom: string
  periodTo: string
  payee: Bir2307Payee
  payor: Bir2307Payor
  lineItems: Bir2307LineItem[]
  totalGrossPayment: number
  totalTaxWithheld: number
  signatoryName: string
  signatoryTitle: string
  notes?: string
  createdAt: string
  createdBy: string
}

export interface Bir2307CertItem extends Bir2307Cert {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "BIR_2307_CERTIFICATE"
}

// ---- Executive Landing Dashboard (RP-01) ----

export interface DashboardReportQuery {
  dateFrom?: string
  dateTo?: string
}

export interface DashboardSummary {
  dateFrom: string
  dateTo: string
  generatedAt: string
  totalSales: number
  totalPurchases: number
  outputVat: number
  inputVat: number
  netVatPayable: number
  totalWithholdingTax: number
  accountsReceivableBalance: number
  accountsPayableBalance: number
  taxBreakdown: {
    taxableSales: number
    zeroRatedSales: number
    vatExemptSales: number
  }
  arAgingSummary: ArAgingBucketSummary[]
  apAgingSummary: {
    current: number
    days1To30: number
    days31To60: number
    days61To90: number
    over90: number
  }
}

// ---- BIR Form No. 2550Q Quarterly VAT Return / Worksheet Types ----

export interface Generate2550QRequest {
  year: number
  quarter: number
  periodFrom?: string
  periodTo?: string
  notes?: string
}

export interface List2550QQuery {
  year?: number
  quarter?: number
  limit?: number
}

export interface Vat2550QSalesSummary {
  vatableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  totalSales: number
  outputVat: number
  transactionCount: number
}

export interface Vat2550QPurchaseSummary {
  vatablePurchases: number
  zeroRatedPurchases: number
  vatExemptPurchases: number
  totalPurchases: number
  inputVat: number
  claimableInputVat: number
  nonClaimableInputVat: number
  transactionCount: number
}

export interface Vat2550QWorksheet {
  worksheetId: string
  period: string
  year: number
  quarter: number
  periodFrom: string
  periodTo: string
  salesSummary: Vat2550QSalesSummary
  purchaseSummary: Vat2550QPurchaseSummary
  netVatPayable: number
  excessInputVat: number
  status: "DRAFT" | "GENERATED" | "FINALIZED"
  notes?: string
  generatedAt: string
  generatedBy: string
  updatedAt: string
  updatedBy: string
}

export interface Vat2550QWorksheetItem extends Vat2550QWorksheet {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "VAT_2550Q_WORKSHEET"
}

// ---- Summary List of Sales & Purchases (SLSP) ----
//
// A BIR compliance/reporting layer over the existing Sales Invoice and
// Purchase Invoice systems. It NEVER recalculates VAT/Output VAT/Input VAT,
// gross sales/purchases or classifications - it aggregates the figures
// already computed and stored by the sales-invoice and purchase-invoice
// services, and validates the transaction data required for a BIR submission.

// Reporting period for an SLSP. Uses the application's existing period-code
// convention (e.g. "2026-Q1" for a quarter or "2026-01" for a month),
// matching the @ph-tax/shared period helpers.
export type SlspPeriodCode = string

// Side of transaction used in validation errors.
export type SlspRecordKind = "SALES" | "PURCHASE"

export interface SlspSalesRecord {
  invoiceId: string
  invoiceNumber: string
  invoiceDate: string
  customerTin: string
  customerName: string
  // Gross sales EXCLUSIVE of VAT = invoice.subtotal
  // (taxable + zero-rated + VAT-exempt line amounts as computed by the
  // sales-invoice VAT logic). NOT invoice.grandTotal, which includes Output VAT.
  grossSales: number
  outputVat: number
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
}

export interface SlspPurchaseRecord {
  purchaseInvoiceId: string
  supplierInvoiceNumber: string
  invoiceDate: string
  supplierTin: string
  supplierName: string
  // Gross purchases EXCLUSIVE of VAT = purchase-invoice.subtotal.
  // NOT totalAmountDue, which is net of EWT, and not subtotal + Input VAT.
  grossPurchases: number
  inputVat: number
  // Importation documentation is not modelled by the purchase-invoice
  // service today, so this is always null (never fabricated).
  importationDocuments: null
}

export interface SlspReportSummary {
  salesCount: number
  purchaseCount: number
  totalGrossSales: number
  totalOutputVat: number
  totalGrossPurchases: number
  totalInputVat: number
}

export interface SlspReport {
  slspId: string
  period: SlspPeriodCode
  periodStart: string
  periodEnd: string
  generatedAt: string
  generatedBy: string
  generatedByEmail?: string
  summary: SlspReportSummary
  salesRecords: SlspSalesRecord[]
  purchaseRecords: SlspPurchaseRecord[]
}

export interface SlspReportItem extends SlspReport {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "SLSP_REPORT"
}

export interface GenerateSlspRequest {
  period?: string
}

export interface SlspValidationIssue {
  type: SlspRecordKind
  transactionId: string
  transactionNumber: string
  field: string
  message: string
}

// ---- Consolidated Tax Register (RP-04) -------------------------------------

export type TaxType = "OUTPUT_VAT" | "INPUT_VAT" | "EWT"

export interface TaxRegisterQuery {
  dateFrom?: string
  dateTo?: string
  taxType?: TaxType
}

export interface TaxRegisterLineItem {
  transactionId: string
  documentNumber: string
  transactionDate: string
  counterpartyName: string
  counterpartyTin: string
  taxType: TaxType
  netAmount: number
  vatAmount: number
  ewtAmount: number
  totalAmount: number
  status: string
}

export interface TaxRegisterSummary {
  outputVat: number
  inputVat: number
  netVatPayable: number
  totalEwt: number
  totalTaxableSales: number
  totalTaxablePurchases: number
}

export interface TaxRegisterReport {
  period: string
  dateFrom: string
  dateTo: string
  generatedAt: string
  summary: TaxRegisterSummary
  items: TaxRegisterLineItem[]
}
