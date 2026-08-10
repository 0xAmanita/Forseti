/**
 * TypeScript Type Definitions
 * Authentication and User Management Types
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

// User Roles
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// User Status
export type UserStatus = "FORCE_CHANGE_PASSWORD" | "CONFIRMED" | "DISABLED"

// User Interface
export interface User {
  userId: string
  email: string
  cognitoUsername: string
  firstName: string
  lastName: string
  role: UserRole
  department?: string
  employeeId?: string
  status: UserStatus
  mfaEnabled: boolean
  permissions: string[]
  lastSignIn?: string
  createdAt: string
  createdBy: string
  updatedAt?: string
  updatedBy?: string
  invitationSentAt?: string
  invitationAcceptedAt?: string
}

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

// JWT Token Payload
export interface JWTPayload {
  sub: string
  email: string
  "cognito:groups": string[]
  "cognito:username": string
  "custom:employee_id"?: string
  "custom:department"?: string
  "custom:created_by"?: string
  exp: number
  iat: number
}

// API Response Types
export interface ApiResponse<T = unknown> {
  success: boolean
  data?: T
  error?: string
  code?: string
  details?: Record<string, unknown>
  message?: string
  timestamp?: string
}

// Authentication Responses
export interface LoginResponse {
  accessToken: string
  idToken: string
  refreshToken: string
  expiresIn: number
  user: UserProfile
}

export interface UserProfile {
  id: string
  email: string
  firstName: string
  lastName: string
  role: UserRole
  permissions: string[]
  mfaEnabled: boolean
  department?: string
  employeeId?: string
}

export interface RefreshTokenResponse {
  accessToken: string
  idToken: string
  expiresIn: number
}

// User Management Types
export interface CreateUserRequest {
  email: string
  firstName: string
  lastName: string
  role: UserRole
  department?: string
  employeeId?: string
}

export interface UpdateUserRequest {
  firstName?: string
  lastName?: string
  role?: UserRole
  department?: string
}

export interface ListUsersQuery {
  page?: number
  limit?: number
  role?: UserRole
  status?: UserStatus
  search?: string
  department?: string
}

export interface ListUsersResponse {
  users: User[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

// Cognito Challenge Types
export interface CognitoChallenge {
  challengeName:
    "NEW_PASSWORD_REQUIRED" | "MFA_SETUP" | "SOFTWARE_TOKEN_MFA" | "SMS_MFA"
  session: string
  challengeParameters?: Record<string, unknown>
  secretCode?: string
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
  | "periods:read"
  | "periods:lock"
  | "periods:unlock"
  | "reports:read"
  | "reports:export"
  | "audit:read"
  | "system:configure"
  | "tax-rates:read"
  | "tax-rates:write"
  | "customers:read"
  | "customers:write"
  | "suppliers:read"
  | "suppliers:write"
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
    "periods:read",
    "periods:lock",
    "reports:read",
    "reports:export",
    "audit:read",
    "tax-rates:read",
    "tax-rates:write",
    "customers:read",
    "customers:write",
    "suppliers:read",
    "suppliers:write",
  ],
  Encoder: [
    "invoices:read",
    "invoices:write",
    "purchases:read",
    "purchases:write",
    "periods:read",
    "reports:read",
    "tax-rates:read",
    "customers:read",
    "customers:write",
    "suppliers:read",
    "suppliers:write",
  ],
  ReadOnly: [
    "invoices:read",
    "purchases:read",
    "returns:read",
    "periods:read",
    "reports:read",
    "tax-rates:read",
    "customers:read",
    "suppliers:read",
  ],
}

// Environment Variables
export interface EnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  USERS_TABLE: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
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
  NEW_PASSWORD_REQUIRED = "NEW_PASSWORD_REQUIRED",
  MFA_REQUIRED = "MFA_REQUIRED",
  ACCOUNT_DISABLED = "ACCOUNT_DISABLED",
  ACCOUNT_LOCKED = "ACCOUNT_LOCKED",
  DUPLICATE_EMAIL = "DUPLICATE_EMAIL",
  LAST_ADMIN_PROTECTION = "LAST_ADMIN_PROTECTION",
  SELF_MODIFICATION_DENIED = "SELF_MODIFICATION_DENIED",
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
