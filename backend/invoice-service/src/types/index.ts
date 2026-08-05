import type { ContentfulStatusCode } from "hono/utils/http-status"

export type UserRole = "Admin" | "Accountant" | "Encoder" | "ReadOnly"

export type InvoiceStatus = "DRAFT" | "ISSUED"

export type VatType = "VATABLE" | "ZERO_RATED" | "EXEMPT"

export interface LineItem {
  description: string
  quantity: number
  unitPrice: number
  amount: number
  vatType: VatType
}

// Line item shape accepted from API callers: `amount` is always server-computed,
// and `vatType` may be omitted (defaults to "VATABLE").
export type LineItemInput = Omit<LineItem, "amount" | "vatType"> & {
  vatType?: VatType
}

export interface Invoice {
  invoiceId: string
  invoiceNumber: string
  status: InvoiceStatus
  customerName: string
  customerAddress: string
  customerTin: string
  lineItems: LineItem[]
  subtotal: number
  vatRate: number
  vatAmount: number
  grandTotal: number
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  outputVat: number
  vatRateEffectiveFrom?: string
  computedAt?: string
  computedBy?: string
  invoiceDate: string
  dueDate: string
  notes?: string
  version: number
  createdBy: string
  createdAt: string
  updatedBy?: string
  updatedAt?: string
  issuedAt?: string
  issuedBy?: string
}

export interface InvoiceItem extends Invoice {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "INVOICE"
}

export interface CreateInvoiceRequest {
  customerName: string
  customerAddress: string
  customerTin: string
  lineItems: LineItemInput[]
  vatRate: number
  invoiceDate: string
  dueDate: string
  notes?: string
}

export interface UpdateInvoiceRequest {
  customerName?: string
  customerAddress?: string
  customerTin?: string
  lineItems?: LineItemInput[]
  vatRate?: number
  invoiceDate?: string
  dueDate?: string
  notes?: string
}

export interface ListInvoicesQuery {
  status?: InvoiceStatus
  customerName?: string
  invoiceNumber?: string
  dateFrom?: string
  dateTo?: string
  limit?: number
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
  UNAUTHORIZED = "UNAUTHORIZED",
  FORBIDDEN = "FORBIDDEN",
  NOT_FOUND = "NOT_FOUND",
  CONFLICT = "CONFLICT",
  UNPROCESSABLE_ENTITY = "UNPROCESSABLE_ENTITY",
  INTERNAL_ERROR = "INTERNAL_ERROR",
  TAX_RATE_NOT_CONFIGURED = "TAX_RATE_NOT_CONFIGURED",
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

export interface ValidationError {
  field: string
  message: string
}

export type AuditEventType =
  | "INVOICE_CREATED"
  | "INVOICE_UPDATED"
  | "INVOICE_ISSUED"
  | "INVOICE_VAT_COMPUTED"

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
