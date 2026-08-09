/**
 * Audit Service Types and Interfaces
 *
 * Defines core domain entities, authorization permissions, error handling classes,
 * and Hono context variables for the Audit Service.
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

/**
 * Supported User Roles in the system
 */
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

/**
 * Standard audit event types captured across all microservices
 */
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
  | "PERIOD_LOCKED"
  | "PERIOD_UNLOCKED"

/**
 * Cognito JWT Token Payload structure
 */
export interface JWTPayload {
  sub: string
  email: string
  "cognito:groups": string[]
  "cognito:username": string
  "custom:employee_id"?: string
  "custom:department"?: string
  exp: number
  iat: number
}

/**
 * Structure of an individual Audit Log record stored in DynamoDB
 */
export interface AuditLogEntry {
  /** Primary identifier of the audited entity (e.g., userId, invoiceId) */
  entityId: string
  /** ISO-8601 timestamp of when the event occurred */
  timestamp: string
  /** Unique UUID assigned to the audit event */
  eventId: string
  /** Categorized event type */
  eventType: AuditEventType
  /** ID of the user or service principal performing the action */
  actorId: string
  /** Email of the user performing the action */
  actorEmail: string
  /** Role of the user at the time of execution */
  actorRole?: string
  /** High-level action name (e.g. GET_AUDIT_LOGS) */
  action: string
  /** Resource path or entity target */
  resource: string
  /** State snapshot before mutation (if applicable) */
  beforeState?: object
  /** State snapshot after mutation (if applicable) */
  afterState?: object
  /** Whether the operation succeeded */
  success: boolean
  /** Error message if operation failed */
  errorMessage?: string
  /** Additional contextual details */
  metadata?: Record<string, unknown>
  /** Client IP address */
  ipAddress?: string
  /** Client User Agent string */
  userAgent?: string
  /** Time-To-Live timestamp for automated DynamoDB expiration */
  ttl?: number
}

/**
 * Granular permissions mapped to user roles
 */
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

/**
 * Role-to-Permissions Mapping matrix
 */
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

/**
 * Application Error Codes used in standardized API error responses
 */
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

/**
 * Custom Application Error class with HTTP status code and machine-readable error code
 */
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

/**
 * User context attached to Hono requests upon successful authentication
 */
export interface ContextUser {
  userId: string
  email: string
  groups: string[]
  role: UserRole
  permissions: Permission[]
}

/**
 * Hono environment variables signature for type safety in handlers
 */
export type HonoVariables = {
  user: ContextUser
  userId: string
  email: string
  role: UserRole
  groups: string[]
  permissions: Permission[]
}

/**
 * Query filter parameters supported by the AuditLog list service
 */
export interface AuditQueryParams {
  actorId?: string
  eventType?: string
  resource?: string
  entityId?: string
  startDate?: string
  endDate?: string
  limit?: number
  exclusiveStartKey?: Record<string, unknown>
}
