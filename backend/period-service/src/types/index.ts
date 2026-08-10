import type { ContentfulStatusCode } from "hono/utils/http-status"
import type {
  AccountingPeriodRecord,
  PeriodStatus,
  LockScope,
} from "@ph-tax/shared"

export type { AccountingPeriodRecord, PeriodStatus, LockScope }

export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Trimmed subset of auth-service's Permission union — this service only
// guards its own three routes.
export type PeriodPermission =
  "periods:read" | "periods:lock" | "periods:unlock"

// Mirrors the periods:* entries of auth-service's ROLE_PERMISSIONS map.
// Unlock is Admin-only: it is the control that undoes a filed close.
export const ROLE_PERMISSIONS: Record<UserRole, PeriodPermission[]> = {
  Admin: ["periods:read", "periods:lock", "periods:unlock"],
  Accountant: ["periods:read", "periods:lock"],
  Encoder: ["periods:read"],
  ReadOnly: ["periods:read"],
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
  INVALID_PERIOD_FORMAT = "INVALID_PERIOD_FORMAT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  PERIOD_ALREADY_LOCKED = "PERIOD_ALREADY_LOCKED",
  PERIOD_NOT_LOCKED = "PERIOD_NOT_LOCKED",
  PERIOD_NOT_YET_ENDED = "PERIOD_NOT_YET_ENDED",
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

// ---- DTOs -----------------------------------------------------------

export interface LockPeriodRequest {
  reason?: string
}

export interface UnlockPeriodRequest {
  reason: string
}

/** Wire shape returned by all three endpoints — storage-only PK/SK/GSI/
    entityType fields are stripped. */
export interface PeriodView {
  period: string
  year: number
  month: number
  quarter: number
  periodStart: string
  periodEnd: string
  status: PeriodStatus
  version: number
  lockedAt?: string
  lockedBy?: string
  lockedByEmail?: string
  lockReason?: string
  lockScope?: LockScope
  lockRequestCode?: string
  unlockedAt?: string
  unlockedBy?: string
  unlockedByEmail?: string
  unlockReason?: string
  lockCount: number
  unlockCount: number
  createdAt?: string
  updatedAt?: string
}

export interface QuarterRollup {
  quarter: string // "2026-Q1"
  year: number
  status: "OPEN" | "LOCKED" | "PARTIALLY_LOCKED"
  months: string[] // ["2026-01","2026-02","2026-03"]
  lockedMonths: string[]
}

export interface ListPeriodsQuery {
  year?: number
  from?: string // month code
  to?: string // month code
  status?: PeriodStatus
}

export interface ListPeriodsResult {
  periods: PeriodView[]
  quarters: QuarterRollup[]
  range: { from: string; to: string }
  count: number
}

export type PeriodAuditEventType = "PERIOD_LOCKED" | "PERIOD_UNLOCKED"

export interface AuditLogEntry {
  entityId: string
  timestamp: string
  eventId: string
  eventType: PeriodAuditEventType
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
