import type { ContentfulStatusCode } from "hono/utils/http-status"

// User Roles
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Audit Log Event Types
export type AuditEventType =
  | "USER_SIGN_IN"
  | "USER_SIGN_OUT"
  | "USER_CREATED"
  | "USER_UPDATED"
  | "USER_DEACTIVATED"
  | "USER_REACTIVATED"
  | "USER_PASSWORD_RESET"
  | "USER_MFA_ENABLED"
  | "USER_MFA_DISABLED"
  | "PERMISSION_DENIED"
  | "ROLE_CHANGED"
  | "API_CALL"
  | "INVOICE_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_VOIDED"
  | "INVOICE_LOCKED"
  | "INVOICE_ADJUSTED"

// Audit Log Entry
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
  beforeState?: object
  afterState?: object
  success: boolean
  errorMessage?: string
  metadata?: Record<string, unknown>
  ipAddress?: string
  userAgent?: string
  ttl?: number
}

// Permission Types
export type Permission =
  | "users:read"
  | "users:write"
  | "users:delete"
  | "invoices:read"
  | "invoices:write"
  | "invoices:delete"
  | "purchases:read"
  | "purchases:write"
  | "purchases:delete"
  | "returns:read"
  | "returns:prepare"
  | "periods:lock"
  | "reports:read"
  | "reports:export"
  | "audit:read"
  | "tax-rates:read"
  | "tax-rates:write"
  | "system:configure"
  | "*"

// Role Permissions Map
export const ROLE_PERMISSIONS: Record<UserRole, Permission[]> = {
  Admin: ["*"],
  Accountant: [
    "invoices:read",
    "invoices:write",
    "invoices:delete",
    "purchases:read",
    "purchases:write",
    "purchases:delete",
    "returns:read",
    "returns:prepare",
    "periods:lock",
    "reports:read",
    "reports:export",
    "audit:read",
    "tax-rates:read",
    "tax-rates:write",
  ],
  Encoder: [
    "invoices:read",
    "invoices:write",
    "purchases:read",
    "purchases:write",
    "reports:read",
    "tax-rates:read",
  ],
  ReadOnly: [
    "invoices:read",
    "purchases:read",
    "returns:read",
    "reports:read",
    "tax-rates:read",
  ],
}

// Error Codes
export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  RATE_LIMIT_EXCEEDED = "RATE_LIMIT_EXCEEDED",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  SERVICE_UNAVAILABLE = "SERVICE_UNAVAILABLE",
  INVALID_CREDENTIALS = "INVALID_CREDENTIALS",
}

// Custom Error Class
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

// Hono Context User Type
export interface ContextUser {
  userId: string
  email: string
  groups: string[]
  role: UserRole
  permissions: Permission[]
}

// Hono Context Variables
export type HonoVariables = {
  user: ContextUser
  userId: string
  email: string
  role: UserRole
  groups: string[]
  permissions: Permission[]
}

export interface AuditQueryParams {
  actorId?: string
  eventType?: string
  resource?: string
  entityId?: string
  startDate?: string
  endDate?: string
  limit?: number
  exclusiveStartKey?: Record<string, any>
}
