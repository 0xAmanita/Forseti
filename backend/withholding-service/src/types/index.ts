import type { ContentfulStatusCode } from "hono/utils/http-status"
import type { PeriodStatus } from "@ph-tax/shared"

// ---- Roles & permissions (AD-5) -------------------------------------
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Trimmed subset of auth-service's Permission union — this service only
// guards its own three routes.
export type WithholdingPermission = "returns:read" | "returns:prepare"

// Mirrors the returns:* entries of auth-service's ROLE_PERMISSIONS map.
// Encoder holds neither returns permission there, so it is empty here.
export const ROLE_PERMISSIONS: Record<UserRole, WithholdingPermission[]> = {
  Admin: ["returns:read", "returns:prepare"],
  Accountant: ["returns:read", "returns:prepare"],
  Encoder: [],
  ReadOnly: ["returns:read"],
}

// ---- Auth plumbing (identical shape to every other service) ---------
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

// ---- Errors ---------------------------------------------------------
export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  INVALID_PERIOD_FORMAT = "INVALID_PERIOD_FORMAT",
  FORM_PERIOD_MISMATCH = "FORM_PERIOD_MISMATCH",
  PERIOD_NOT_YET_ENDED = "PERIOD_NOT_YET_ENDED",
  WITHHOLDING_AGENT_NOT_CONFIGURED = "WITHHOLDING_AGENT_NOT_CONFIGURED",
  WORKSHEET_ALREADY_EXISTS = "WORKSHEET_ALREADY_EXISTS",
  NO_WITHHOLDING_TRANSACTIONS = "NO_WITHHOLDING_TRANSACTIONS",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  INTERNAL_ERROR = "INTERNAL_ERROR",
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

// ---- Domain ---------------------------------------------------------
/** Storage/key form. Display names live in FORM_DISPLAY (utils/form-meta.ts). */
export type WithholdingFormType = "0619E" | "1601EQ"
export type PeriodScope = "MONTH" | "QUARTER"
export type WithholdingBasis = "ACCRUAL"
export type WorksheetStatus = "GENERATED" | "SUPERSEDED"
export type DataStability = "STABLE" | "PROVISIONAL"

/** Reason a source row could not be classified cleanly. Never fatal. */
export type WithholdingWarningCode =
  | "MISSING_ATC"
  | "MISSING_PAYEE_TIN"
  | "RATE_MISMATCH"
  | "ZERO_TAX_BASE"
  | "SUPPLIER_NOT_FOUND"
  | "ATC_RATE_NOT_CONFIGURED"
  | "NO_WITHHOLDING_TRANSACTIONS"
  | "MONTHLY_REMITTANCE_MISMATCH"

export interface WithholdingWarning {
  code: WithholdingWarningCode
  message: string
  purchaseInvoiceId?: string
  supplierInvoiceNumber?: string
  atcCode?: string
  details?: Record<string, unknown>
}

/** One POSTED purchase invoice, normalised for aggregation. */
export interface WithholdingTransaction {
  purchaseInvoiceId: string
  supplierInvoiceNumber: string
  invoiceDate: string // YYYY-MM-DD
  monthCode: string // YYYY-MM  (derived, used for monthly breakdown)
  monthOfQuarter: 1 | 2 | 3
  supplierId: string
  payeeName: string
  payeeTin: string // "" when unresolved (warned)
  payeeAddress?: string
  atcCode: string // UNCLASSIFIED_ATC when unresolvable
  atcSource: "INVOICE_EWT" | "INVOICE_OVERRIDE" | "SUPPLIER_DEFAULT" | "NONE"
  natureOfIncomePayment: string
  taxBase: number
  taxRate: number // decimal fraction, 6 dp (0.02 == 2%)
  taxWithheld: number
}

/** Schedule 1 line — one per (ATC, rate) pair. */
export interface AtcGroup {
  atcCode: string
  taxRate: number
  taxRatePercent: number // taxRate * 100, 4 dp, for display
  natureOfIncomePayment: string
  taxBase: number
  taxWithheld: number
  transactionCount: number
  payeeCount: number
  /** 1601-EQ only; index 0/1/2 == 1st/2nd/3rd month of the quarter. */
  monthlyTaxWithheld?: [number, number, number]
  monthlyTaxBase?: [number, number, number]
}

/** QAP line — one per (payee TIN, ATC, rate). 1601-EQ only. */
export interface PayeeScheduleLine {
  payeeTin: string
  payeeName: string
  supplierId: string
  atcCode: string
  taxRate: number
  natureOfIncomePayment: string
  taxBase: number
  taxWithheld: number
  transactionCount: number
}

export interface MonthlyRemittanceLine {
  monthCode: string // YYYY-MM
  monthOfQuarter: 1 | 2 | 3
  taxBase: number
  taxWithheld: number
  transactionCount: number
  /** Set when a matching 0619-E worksheet exists for this month. */
  form0619EWorksheetId?: string
  form0619ERemitted?: number
}

export interface WithholdingAgent {
  registeredName: string
  tin: string
  rdoCode: string
  registeredAddress: string
  zipCode?: string
  lineOfBusiness?: string
  taxType?: string
  categoryOfWithholdingAgent: "PRIVATE" // fixed; government agents out of scope
}

export interface WorksheetSummary {
  totalTaxBase: number
  totalTaxWithheld: number
  transactionCount: number
  payeeCount: number
  atcCount: number
  /** 1601-EQ only. */
  lessRemittedPreviousMonths?: number
  taxStillDue?: number
}

/** A renderable line of the BIR form. See §0.4 form-revision caveat. */
export interface FormLine {
  line: string // "13", "15A", …
  label: string
  value: number | string
  computed: boolean // false ⇒ preparer input (penalties, AD-11)
}

export interface PeriodLockSnapshot {
  period: string // YYYY-MM
  status: PeriodStatus
  lockedAt?: string
  lockedBy?: string
}

export interface SourceCriteria {
  entityType: "PURCHASE_INVOICE"
  status: "POSTED"
  dateField: "invoiceDate"
  dateFrom: string
  dateTo: string
  minTaxWithheld: number // exclusive lower bound: 0
}

/** Wire shape returned by all three endpoints. */
export interface WithholdingWorksheet {
  worksheetId: string
  formType: WithholdingFormType
  formName: string // "BIR Form No. 0619-E"
  formRevision: string // "January 2018 (ENCS)"
  periodCode: string // "2026-01" | "2026-Q1"
  periodScope: PeriodScope
  periodStart: string
  periodEnd: string
  year: number
  quarter: number
  month?: number // 0619-E only
  monthOfQuarter?: 1 | 2 // 0619-E only; 3 is illegal (§3.2)
  basis: WithholdingBasis
  status: WorksheetStatus
  revision: number
  withholdingAgent: WithholdingAgent
  summary: WorksheetSummary
  atcGroups: AtcGroup[]
  payeeSchedule?: PayeeScheduleLine[] // 1601-EQ only
  monthlyBreakdown?: MonthlyRemittanceLine[] // 1601-EQ only
  formLines: FormLine[]
  warnings: WithholdingWarning[]
  sourceCriteria: SourceCriteria
  sourceTransactionIds: string[]
  sourceTransactionCount: number
  sourcePeriodLocks: PeriodLockSnapshot[]
  dataStability: DataStability
  truncated: boolean
  truncationReason?: string
  notes?: string
  generatedAt: string
  generatedBy: string
  generatedByEmail: string
  createdAt: string
  updatedAt: string
  version: number
  /** Populated only when explicitly requested; never persisted. */
  transactions?: WithholdingTransaction[]
}

/** Persisted shape — worksheet plus single-table keys (AD-12). */
export interface WithholdingWorksheetItem extends WithholdingWorksheet {
  PK: string
  SK: string
  GSI1PK?: string
  GSI1SK?: string
  entityType: "WITHHOLDING_WORKSHEET" | "WITHHOLDING_WORKSHEET_REVISION"
}

// ---- DTOs -----------------------------------------------------------
export interface GenerateWorksheetRequest {
  period: string
  formType?: WithholdingFormType
  basis?: WithholdingBasis
  regenerate?: boolean
  includeTransactions?: boolean
  notes?: string
}

export interface ListWorksheetsQuery {
  year?: number
  formType?: WithholdingFormType
  from?: string // YYYY-MM
  to?: string // YYYY-MM
  status?: WorksheetStatus
  limit?: number
}

export interface ListWorksheetsResult {
  worksheets: WithholdingWorksheetSummaryView[]
  range: { from: string; to: string }
  count: number
}

/** Trimmed projection for the list endpoint — no atcGroups/payeeSchedule. */
export interface WithholdingWorksheetSummaryView {
  worksheetId: string
  formType: WithholdingFormType
  formName: string
  periodCode: string
  periodScope: PeriodScope
  periodStart: string
  periodEnd: string
  year: number
  quarter: number
  month?: number
  status: WorksheetStatus
  revision: number
  totalTaxBase: number
  totalTaxWithheld: number
  transactionCount: number
  atcCount: number
  dataStability: DataStability
  warningCount: number
  generatedAt: string
  generatedBy: string
}

export interface GetWorksheetResult {
  worksheet: WithholdingWorksheet
  /** For a quarter code: the 0619-E worksheets of months 1 and 2 (§4.5). */
  related?: { monthlyRemittances: WithholdingWorksheetSummaryView[] }
}

// ---- Audit (AD-6) ---------------------------------------------------
export type WithholdingAuditEventType =
  "WITHHOLDING_WORKSHEET_GENERATED" | "WITHHOLDING_WORKSHEET_REGENERATED"

export interface AuditLogEntry {
  entityId: string
  timestamp: string
  eventId: string
  eventType: WithholdingAuditEventType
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
