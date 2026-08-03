/**
 * Supplier Service Types and Interfaces
 * 
 * Defines data structures, DTOs, permission scopes, error codes,
 * and context types for the Supplier Master Data microservice.
 */

import type { ContentfulStatusCode } from "hono/utils/http-status"

/**
 * Supported User Roles
 */
export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

/**
 * Taxpayer VAT Classification Type
 */
export type VatType = "VAT_REGISTERED" | "NON_VAT" | "EXEMPT"

/**
 * Taxpayer Category Type
 */
export type TaxpayerClassification = "INDIVIDUAL" | "CORPORATION"

/**
 * Supplier Address Structure
 */
export interface SupplierAddress {
  line1?: string
  line2?: string
  city?: string
  province?: string
  zipCode?: string
}

/**
 * Supplier Master Record stored in DynamoDB (ph-tax-table)
 */
export interface SupplierRecord {
  /** Partition key: SUPPLIER#<supplierId> */
  PK: string
  /** Sort key: METADATA#<supplierId> */
  SK: string
  /** GSI1 partition key: SUPPLIERS */
  GSI1PK: string
  /** GSI1 sort key: NAME#<normalizedName> */
  GSI1SK: string
  /** GSI2 partition key: SUPPLIERS */
  GSI2PK: string
  /** GSI2 sort key: TIN#<normalizedTin> or MISSING_TIN#<normalizedName> */
  GSI2SK: string
  /** Unique Supplier ID (UUID) */
  supplierId: string
  /** Primary Display Name of Supplier */
  name: string
  /** Official Registered Taxpayer Name */
  registeredName: string
  /** Optional Trade Name or DBA */
  tradeName?: string
  /** Normalized Taxpayer Identification Number (9 or 12 digits), or null if missing */
  tin: string | null
  /** Flag indicating whether the supplier record has no TIN */
  missingTin: boolean
  /** VAT Registration Type */
  vatType: VatType
  /** Individual or Corporate classification */
  taxpayerClassification: TaxpayerClassification
  /** Optional Business Address */
  address?: SupplierAddress
  /** Contact Email */
  email?: string
  /** Contact Phone Number */
  phone?: string
  /** Default EWT withholding tax rate (e.g. 0.01 for 1%, 0.02 for 2%) */
  defaultEwtRate?: number
  /** Default BIR Aliquot Tax Code (ATC) (e.g., WC160, WI160) */
  defaultAtcCode?: string
  /** Active status flag (false indicates deactivated supplier) */
  isActive: boolean
  /** Optimistic locking version number (starts at 1) */
  version: number
  /** ISO-8601 creation timestamp */
  createdAt: string
  /** User ID who created the record */
  createdBy: string
  /** ISO-8601 last update timestamp */
  updatedAt: string
  /** User ID who last updated the record */
  updatedBy: string
}

/**
 * Request payload for creating a new supplier
 */
export interface CreateSupplierInput {
  name: string
  registeredName?: string
  tradeName?: string
  tin?: string | null
  vatType?: VatType
  taxpayerClassification?: TaxpayerClassification
  address?: SupplierAddress
  email?: string
  phone?: string
  defaultEwtRate?: number
  defaultAtcCode?: string
}

/**
 * Request payload for updating an existing supplier
 */
export interface UpdateSupplierInput {
  name?: string
  registeredName?: string
  tradeName?: string
  tin?: string | null
  vatType?: VatType
  taxpayerClassification?: TaxpayerClassification
  address?: SupplierAddress
  email?: string
  phone?: string
  defaultEwtRate?: number
  defaultAtcCode?: string
  isActive?: boolean
}

/**
 * Query filter parameters for searching suppliers
 */
export interface ListSuppliersQuery {
  name?: string
  tin?: string
  missingTin?: boolean
  isActive?: boolean
  limit?: number
  exclusiveStartKey?: Record<string, unknown>
}

/**
 * Granular Permission Scopes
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
  | "suppliers:read"
  | "suppliers:write"
  | "system:configure"
  | "*"

/**
 * Role Permission Mappings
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
    "suppliers:read",
    "suppliers:write",
  ],
  Encoder: [
    "invoices:read",
    "invoices:write",
    "purchases:read",
    "purchases:write",
    "reports:read",
    "tax-rates:read",
    "suppliers:read",
    "suppliers:write",
  ],
  ReadOnly: [
    "invoices:read",
    "purchases:read",
    "returns:read",
    "reports:read",
    "tax-rates:read",
    "suppliers:read",
  ],
}

/**
 * Standard Application Error Codes
 */
export enum ErrorCode {
  INVALID_INPUT = "INVALID_INPUT",
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  INTERNAL_ERROR = "INTERNAL_ERROR",
}

/**
 * Custom Application Error class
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
 * User Context attached to Hono request handlers
 */
export interface ContextUser {
  userId: string
  email: string
  groups: string[]
  role: UserRole
  permissions: Permission[]
}

/**
 * Hono Variables signature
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
 * Cognito JWT Token Payload structure
 */
export interface JWTPayload {
  sub: string
  email: string
  "cognito:groups": string[]
  "cognito:username": string
  exp: number
  iat: number
}
