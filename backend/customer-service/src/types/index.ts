/**
 * TypeScript Type Definitions
 * Customer Master Data Service (MD-01)
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

// Customer - the domain shape callers (routes, audit log) work with. Never
// includes the storage-only PK/SK/entityType/nameLower/missingTinFlag fields
// below - see SPECIFICATIONS.md for the full single-table contract.
export interface Customer {
  customerId: string
  customerName: string
  tin?: string // absent = no TIN on file
  registeredAddress?: string
  businessStyle?: string
  email?: string
  phone?: string
  contactPerson?: string
  version: number
  createdBy: string
  createdAt: string
  updatedBy?: string
  updatedAt?: string
}

// The shape actually persisted in the shared single-table ph-tax-table:
//   PK = "CUSTOMER#<customerId>"
//   SK = "CUSTOMER#METADATA"
// nameLower/missingTinFlag exist only to back the EntityNameIndex /
// MissingTinIndex GSIs and are stripped before returning a Customer to
// callers.
export interface CustomerItem extends Customer {
  PK: string
  SK: string
  entityType: "CUSTOMER"
  nameLower: string
  missingTinFlag?: "CUSTOMER"
}

export interface CreateCustomerRequest {
  customerName: string
  tin?: string
  registeredAddress?: string
  businessStyle?: string
  email?: string
  phone?: string
  contactPerson?: string
}

export interface UpdateCustomerRequest {
  customerName?: string
  tin?: string | null // null or "" (after trim) explicitly clears the TIN
  registeredAddress?: string
  businessStyle?: string
  email?: string
  phone?: string
  contactPerson?: string
}

export interface ListCustomersQuery {
  search?: string // name prefix, case-insensitive
  missingTin?: boolean
  limit: number
  cursor?: string
}

export interface ListCustomersResult {
  items: Customer[]
  nextCursor: string | null
}

// User Roles (mirrors auth-service; duplicated per the same self-contained
// decision attachment-service made - see SPECIFICATIONS.md)
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Permissions this service checks (trimmed subset of auth-service's
// Permission union - this service only ever guards its own routes)
export type CustomerPermission = "customers:read" | "customers:write"

// Mirrors the customers entries of auth-service's ROLE_PERMISSIONS map
export const ROLE_PERMISSIONS: Record<UserRole, CustomerPermission[]> = {
  Admin: ["customers:read", "customers:write"],
  Accountant: ["customers:read", "customers:write"],
  Encoder: ["customers:read", "customers:write"],
  ReadOnly: ["customers:read"],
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
  NOT_FOUND = "NOT_FOUND",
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
export type AuditEventType = "CUSTOMER_CREATED" | "CUSTOMER_UPDATED"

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
