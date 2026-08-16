import type { ContentfulStatusCode } from "hono/utils/http-status"

export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

export type TaxType = "VAT" | "Non-VAT"

export type TaxpayerClassification = "Micro" | "Small" | "Medium" | "Large"

export interface Profile {
  profileId: string
  registeredName: string
  tin: string
  rdoCode: string
  registeredAddress: string
  zipCode?: string
  lineOfBusiness: string
  taxType: TaxType
  taxpayerClassification: TaxpayerClassification
  email?: string
  contactNumber?: string
  version: number
  createdBy: string
  createdAt: string
  updatedBy?: string
  updatedAt?: string
}

export interface ProfileItem extends Profile {
  PK: string
  SK: string
  entityType: "PROFILE"
}

export interface CreateProfileRequest {
  registeredName: string
  tin: string
  rdoCode: string
  registeredAddress: string
  zipCode?: string
  lineOfBusiness: string
  taxType: TaxType
  taxpayerClassification: TaxpayerClassification
  email?: string
  contactNumber?: string
}

export interface UpdateProfileRequest {
  registeredName?: string
  rdoCode?: string
  registeredAddress?: string
  zipCode?: string
  lineOfBusiness?: string
  taxType?: TaxType
  taxpayerClassification?: TaxpayerClassification
  email?: string
  contactNumber?: string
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
  AUDIT_LOG_TABLE: string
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

export type AuditEventType = "PROFILE_CREATED" | "PROFILE_UPDATED"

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
