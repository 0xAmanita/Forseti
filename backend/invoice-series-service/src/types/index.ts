/**
 * TypeScript Type Definitions
 * BIR-Compliant Invoice Series Service (CP-02)
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

// ─── User & Auth ───────────────────────────────────────────────────────────────

// User Roles (mirrors auth-service; duplicated per the pattern established
// in attachment-service of keeping auth verification self-contained)
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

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

// ─── BIR Domain Enums ──────────────────────────────────────────────────────────

/**
 * BIR authority under which the series was registered.
 * ATP = Authority to Print (traditional manual/computerized invoice printing).
 * PTU = Permit to Use (for pre-printed forms supplied by BIR).
 * CAS = Computerized Accounting System registration.
 */
export type PermitType = "ATP" | "PTU" | "CAS"

/**
 * BIR-recognised document types covered by RR 7-2024 (EOPT).
 * SALES_INVOICE is the primary document for both goods and services under EOPT.
 */
export type DocumentType =
  | "SALES_INVOICE"
  | "SERVICE_INVOICE"
  | "CASH_INVOICE"
  | "CHARGE_INVOICE"
  | "CREDIT_MEMO"
  | "DEBIT_MEMO"

export const VALID_PERMIT_TYPES: PermitType[] = ["ATP", "PTU", "CAS"]

export const VALID_DOCUMENT_TYPES: DocumentType[] = [
  "SALES_INVOICE",
  "SERVICE_INVOICE",
  "CASH_INVOICE",
  "CHARGE_INVOICE",
  "CREDIT_MEMO",
  "DEBIT_MEMO",
]

// ─── Series State Machine ──────────────────────────────────────────────────────

/**
 * Series lifecycle states:
 *   DRAFT     → ACTIVE | CANCELLED
 *   ACTIVE    → LOCKED | EXHAUSTED
 *   LOCKED / EXHAUSTED / CANCELLED  (terminal - no further transitions)
 */
export type SeriesStatus = "DRAFT" | "ACTIVE" | "LOCKED" | "EXHAUSTED" | "CANCELLED"

// Allowed status transitions per state
export const ALLOWED_TRANSITIONS: Record<SeriesStatus, SeriesStatus[]> = {
  DRAFT: ["ACTIVE", "CANCELLED"],
  ACTIVE: ["LOCKED"],        // EXHAUSTED is system-set only via counter
  LOCKED: [],
  EXHAUSTED: [],
  CANCELLED: [],
}

// ─── Domain Models ─────────────────────────────────────────────────────────────

/** DynamoDB item shape for ph-tax-invoice-series */
export interface InvoiceSeries {
  // DynamoDB keys
  PK: string                     // COMPANY#{companyId}
  SK: string                     // SERIES#{seriesId}
  GSI1PK: string                 // COMPANY#{companyId}#BRANCH#{branchCode}#DOC#{documentType}
  GSI1SK: string                 // RANGESTART#{rangeStart zero-padded 12 digits}

  // Identity
  id: string                     // UUID v4
  company_id: string             // UUID v4
  branch_code: string            // zero-padded 3-digit string, e.g. "000"
  document_type: DocumentType

  // BIR Permit
  permit_type: PermitType
  permit_reference: string       // e.g. BIR ATP number

  // Range & Counter
  series_prefix?: string         // Optional cosmetic prefix, e.g. "SI"
  range_start: number            // >= 1
  range_end: number              // > range_start
  next_number: number            // current pointer; starts at range_start

  // State
  status: SeriesStatus
  version: number                // Optimistic concurrency lock counter

  // Timestamps (ISO 8601 Manila time)
  created_at: string
  updated_at: string
  activated_at?: string
  locked_at?: string
  exhausted_at?: string
  cancelled_at?: string
}

/** DynamoDB item shape for ph-tax-invoice-issuance (append-only) */
export interface InvoiceNumberIssuance {
  PK: string          // SERIES#{seriesId}
  SK: string          // ISSUED#{issuedNumber zero-padded 12 digits}

  id: string          // UUID v4
  series_id: string
  issued_number: number
  invoice_id?: string // Set when a real invoice consumes the number
  issued_at: string   // ISO 8601
  status: "ISSUED" | "VOIDED"
}

// ─── Request / Response Shapes ─────────────────────────────────────────────────

export interface CreateSeriesInput {
  company_id: string
  branch_code: string
  document_type: string
  permit_type: string
  permit_reference: string
  range_start: number
  range_end: number
  series_prefix?: string
}

export interface PatchSeriesInput {
  version: number
  status?: string
  series_prefix?: string
  // DRAFT-only mutable fields
  branch_code?: string
  document_type?: string
  permit_type?: string
  permit_reference?: string
  range_start?: number
  range_end?: number
}

export interface SeriesResponse extends Omit<InvoiceSeries, "PK" | "SK" | "GSI1PK" | "GSI1SK"> {
  issued_count: number
  remaining_count: number
}

// ─── Environment Config ────────────────────────────────────────────────────────

export interface EnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  INVOICE_SERIES_TABLE: string
  INVOICE_ISSUANCE_TABLE: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
}

// ─── Error Handling ────────────────────────────────────────────────────────────

export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  RANGE_OVERLAP = "RANGE_OVERLAP",
  DUPLICATE_ACTIVE_SERIES = "DUPLICATE_ACTIVE_SERIES",
  SERIES_EXHAUSTED = "SERIES_EXHAUSTED",
  SERIES_NOT_ACTIVE = "SERIES_NOT_ACTIVE",
  IMMUTABLE_FIELD = "IMMUTABLE_FIELD",
  ILLEGAL_TRANSITION = "ILLEGAL_TRANSITION",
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

// ─── Audit ─────────────────────────────────────────────────────────────────────

export type AuditEventType =
  | "INVOICE_SERIES_CREATED"
  | "INVOICE_SERIES_UPDATED"
  | "INVOICE_SERIES_ACTIVATED"
  | "INVOICE_SERIES_LOCKED"
  | "INVOICE_SERIES_CANCELLED"
  | "INVOICE_NUMBER_ISSUED"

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
