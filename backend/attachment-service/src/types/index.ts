/**
 * TypeScript Type Definitions
 * Generic Attachment Service (DS-03)
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"
import type { AttachmentEntityType } from "@ph-tax/shared"

// User Roles (mirrors auth-service; duplicated per the Phase 0 decision to
// keep this service's auth verification self-contained rather than sharing
// it with auth-service yet - see SPECIFICATIONS.md)
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

// Attachment lifecycle status
export type AttachmentStatus = "PENDING" | "CONFIRMED" | "ARCHIVED"

// Attachment record (ph-tax-attachments table)
export interface Attachment {
  attachmentId: string
  entityType: AttachmentEntityType
  entityId: string
  entityKey: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  s3Bucket: string
  s3Key: string
  status: AttachmentStatus
  uploadedBy: string
  uploadedByEmail: string
  createdAt: string
  confirmedAt?: string
  archivedAt?: string
  archivedBy?: string
}

// Request/response shapes

export interface UploadUrlRequest {
  entityType: string
  entityId: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  contentMD5?: string
}

export interface UploadUrlResponse {
  attachmentId: string
  uploadUrl: string
  s3Key: string
  expiresAt: string
}

export interface ConfirmAttachmentResponse {
  attachmentId: string
  status: AttachmentStatus
  confirmedAt?: string
}

export interface ListAttachmentsQuery {
  entityType: string
  entityId: string
  includePending?: boolean
}

export interface ListAttachmentsResponse {
  attachments: Attachment[]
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
  ATTACHMENTS_TABLE: string
  ATTACHMENTS_BUCKET: string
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
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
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
export type AuditEventType =
  "ATTACHMENT_UPLOAD_URL_CREATED" | "ATTACHMENT_CONFIRMED"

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
