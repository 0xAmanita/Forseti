import type { ContentfulStatusCode } from "hono/utils/http-status"

export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

export type InvoiceStatus = "DRAFT" | "ISSUED" | "VOID"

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
  INVOICE_NOT_ISSUED = "INVOICE_NOT_ISSUED",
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

export type AuditEventType =
  | "INVOICE_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_ISSUED"
  | "INVOICE_VOIDED"
  | "INVOICE_VAT_COMPUTED"
  | "INVOICE_CLASSIFIED"
  | "CREDIT_MEMO_CREATED"
  | "DEBIT_MEMO_CREATED"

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
