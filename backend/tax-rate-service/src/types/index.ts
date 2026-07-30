/**
 * TypeScript Type Definitions
 * Configurable Tax Rate Service (CP-03)
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

// Tax rate version - the domain shape callers (routes, audit log) work
// with. Never includes the storage-only PK/SK/entityType fields below.
export interface TaxRate {
  rateKey: string // "VAT" | "PERCENTAGE_TAX" | "EWT#<atcCode>"
  effectiveFrom: string // ISO date (YYYY-MM-DD), inclusive
  effectiveTo: string | null // ISO date (YYYY-MM-DD), exclusive; null = open-ended
  rate: number
  description?: string
  createdBy: string
  createdAt: string // ISO 8601 timestamp
}

// The shape actually persisted in the shared single-table ph-tax-table
// (see database_construct.py / SPECIFICATIONS.md for the full contract):
//   PK = "TAXRATE#<rateKey>"     e.g. "TAXRATE#VAT", "TAXRATE#EWT#WC160"
//   SK = "RATE#<effectiveFrom>"  e.g. "RATE#2024-01-01"
// Domain fields are stored redundantly alongside PK/SK rather than parsed
// back out of them, so business logic never has to know about the key
// scheme - only the DynamoDB command-building code in TaxRateService does.
export interface TaxRateItem extends TaxRate {
  PK: string
  SK: string
  entityType: "TAX_RATE"
}

export interface CreateTaxRateInput {
  rateKey: string
  effectiveFrom: string
  effectiveTo?: string | null
  rate: number
  description?: string
  createdBy: string
}

// User Roles (mirrors auth-service; duplicated per the same self-contained
// decision attachment-service made - see SPECIFICATIONS.md)
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Permissions this service checks (trimmed subset of auth-service's
// Permission union - this service only ever guards its own two routes)
export type TaxRatePermission = "tax-rates:read" | "tax-rates:write"

// Mirrors the tax-rates entries of auth-service's ROLE_PERMISSIONS map
export const ROLE_PERMISSIONS: Record<UserRole, TaxRatePermission[]> = {
  Admin: ["tax-rates:read", "tax-rates:write"],
  Accountant: ["tax-rates:read", "tax-rates:write"],
  Encoder: ["tax-rates:read"],
  ReadOnly: ["tax-rates:read"],
}

// JWT Token Payload (mirrors auth-service; only the fields this service reads)
export interface JWTPayload {
  sub: string
  email: string
  "cognito:groups": string[]
  exp: number
  iat: number
}

// Hono Context User Type
export interface ContextUser {
  userId: string
  email: string
  groups: string[]
  role: UserRole
}

// Hono Context Variables
export type HonoVariables = {
  user: ContextUser
  userId: string
  email: string
  role: UserRole
  groups: string[]
}

// Environment Variables
export interface EnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  APP_TABLE: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
}

// Error Codes (trimmed to what this service actually throws)
export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  CONFLICT = "CONFLICT",
  INTERNAL_ERROR = "INTERNAL_ERROR",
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

// Audit event types this service emits, written to the shared audit log table
export type AuditEventType = "TAX_RATE_CREATED"

// Audit Log Entry (shape matches the existing shared ph-tax-audit-log table)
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
