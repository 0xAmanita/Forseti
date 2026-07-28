import { Hono } from "hono"
import { v4 as uuidv4 } from "uuid"
import { requireAuth } from "../middleware/auth.middleware"
import { validateTIN } from "../../../shared/src/validation/tin"
import { requirePermission } from "../middleware/rbac.middleware"
import { AuditService } from "../services/audit.service"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"
import { AppError, ErrorCode, ContextUser, HonoVariables } from "../types"

// In-memory mock invoice store
interface Invoice {
  id: string
  invoiceNumber: string
  taxpayerName: string
  tin: string
  amount: number
  taxAmount: number
  status: "DRAFT" | "ISSUED" | "VOIDED" | "LOCKED"
  createdAt: string
  createdBy: string
  updatedAt?: string
  updatedBy?: string
}

const mockInvoices = new Map<string, Invoice>()

const invoices = new Hono<{ Variables: HonoVariables }>()

/**
 * GET /invoices
 * List all mock invoices (requires 'invoices:read').
 */
invoices.get(
  "/",
  requireAuth,
  requirePermission("invoices:read"),
  async (c) => {
    const list = Array.from(mockInvoices.values())
    list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    return c.json({
      success: true,
      data: list,
    })
  }
)

/**
 * GET /invoices/:id
 * Retrieve details of a specific invoice.
 */
invoices.get(
  "/:id",
  requireAuth,
  requirePermission("invoices:read"),
  async (c) => {
    const id = c.req.param("id")!
    const invoice = mockInvoices.get(id)

    if (!invoice) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Invoice with ID ${id} not found`
      )
    }

    return c.json({
      success: true,
      data: invoice,
    })
  }
)

/**
 * POST /invoices
 * Create a new invoice (requires 'invoices:write').
 */
invoices.post(
  "/",
  requireAuth,
  requirePermission("invoices:write"),
  async (c) => {
    try {
      const body = await c.req.json()
      const { invoiceNumber, taxpayerName, tin, amount } = body

      if (!invoiceNumber || !taxpayerName || !tin || amount === undefined) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Missing required fields: invoiceNumber, taxpayerName, tin, amount"
        )
      }

      const tinResult = validateTIN(tin)
      if (!tinResult.valid) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          tinResult.message
        )
      }

      const parsedAmount = parseFloat(amount)
      if (isNaN(parsedAmount) || parsedAmount <= 0) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Amount must be a positive number"
        )
      }

      const currentUser = c.get("user") as ContextUser
      const id = uuidv4()
      const now = getCurrentTimestamp()
      const taxAmount = parseFloat((parsedAmount * 0.12).toFixed(2)) // 12% VAT in the Philippines

      const invoice: Invoice = {
        id,
        invoiceNumber,
        taxpayerName,
        tin: tinResult.normalized || tin,
        amount: parsedAmount,
        taxAmount,
        status: "ISSUED",
        createdAt: now,
        createdBy: currentUser.userId,
      }

      mockInvoices.set(id, invoice)

      // Log the CREATE event
      await AuditService.log({
        entityId: id,
        eventType: "INVOICE_CREATED",
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action: "CREATE_INVOICE",
        resource: "Invoice",
        afterState: invoice,
      })

      logger.info("Invoice created", {
        id,
        invoiceNumber,
        userId: currentUser.userId,
      })

      return c.json({
        success: true,
        data: invoice,
      })
    } catch (error: any) {
      if (error instanceof AppError) throw error
      logger.error("Failed to create invoice", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to create invoice"
      )
    }
  }
)

/**
 * PATCH /invoices/:id
 * Update an existing invoice (requires 'invoices:write').
 * Stores before/after values in the audit log.
 */
invoices.patch(
  "/:id",
  requireAuth,
  requirePermission("invoices:write"),
  async (c) => {
    try {
      const id = c.req.param("id")!
      const body = await c.req.json()
      const { taxpayerName, tin, amount } = body

      const invoice = mockInvoices.get(id)
      if (!invoice) {
        throw new AppError(
          404,
          ErrorCode.NOT_FOUND,
          `Invoice with ID ${id} not found`
        )
      }

      if (invoice.status === "VOIDED" || invoice.status === "LOCKED") {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          `Cannot update invoice with status ${invoice.status}`
        )
      }

      const currentUser = c.get("user") as ContextUser
      const now = getCurrentTimestamp()
      const beforeState = { ...invoice }

      // Apply updates
      if (taxpayerName !== undefined) invoice.taxpayerName = taxpayerName
      if (tin !== undefined) invoice.tin = tin
      if (amount !== undefined) {
        const parsedAmount = parseFloat(amount)
        if (isNaN(parsedAmount) || parsedAmount <= 0) {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Amount must be a positive number"
          )
        }
        invoice.amount = parsedAmount
        invoice.taxAmount = parseFloat((parsedAmount * 0.12).toFixed(2))
      }

      invoice.updatedAt = now
      invoice.updatedBy = currentUser.userId
      const afterState = { ...invoice }

      mockInvoices.set(id, invoice)

      // Log the UPDATE event with beforeState and afterState
      await AuditService.log({
        entityId: id,
        eventType: "INVOICE_UPDATED",
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action: "UPDATE_INVOICE",
        resource: "Invoice",
        beforeState,
        afterState,
      })

      logger.info("Invoice updated", { id, userId: currentUser.userId })

      return c.json({
        success: true,
        data: invoice,
      })
    } catch (error: any) {
      if (error instanceof AppError) throw error
      logger.error("Failed to update invoice", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to update invoice"
      )
    }
  }
)

/**
 * POST /invoices/:id/void
 * Void an invoice (requires 'invoices:write').
 * Logs VOID event.
 */
invoices.post(
  "/:id/void",
  requireAuth,
  requirePermission("invoices:write"),
  async (c) => {
    try {
      const id = c.req.param("id")!
      const invoice = mockInvoices.get(id)

      if (!invoice) {
        throw new AppError(
          404,
          ErrorCode.NOT_FOUND,
          `Invoice with ID ${id} not found`
        )
      }

      if (invoice.status === "VOIDED") {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invoice is already voided"
        )
      }
      if (invoice.status === "LOCKED") {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Cannot void a locked invoice"
        )
      }

      const currentUser = c.get("user") as ContextUser
      const now = getCurrentTimestamp()
      const beforeState = { ...invoice }

      invoice.status = "VOIDED"
      invoice.updatedAt = now
      invoice.updatedBy = currentUser.userId
      const afterState = { ...invoice }

      mockInvoices.set(id, invoice)

      // Log the VOID event
      await AuditService.log({
        entityId: id,
        eventType: "INVOICE_VOIDED",
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action: "VOID_INVOICE",
        resource: "Invoice",
        beforeState,
        afterState,
      })

      logger.info("Invoice voided", { id, userId: currentUser.userId })

      return c.json({
        success: true,
        data: invoice,
      })
    } catch (error: any) {
      if (error instanceof AppError) throw error
      logger.error("Failed to void invoice", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to void invoice"
      )
    }
  }
)

/**
 * POST /invoices/:id/lock
 * Lock an invoice (requires 'periods:lock' permission).
 * Logs LOCK event.
 */
invoices.post(
  "/:id/lock",
  requireAuth,
  requirePermission("periods:lock"),
  async (c) => {
    try {
      const id = c.req.param("id")!
      const invoice = mockInvoices.get(id)

      if (!invoice) {
        throw new AppError(
          404,
          ErrorCode.NOT_FOUND,
          `Invoice with ID ${id} not found`
        )
      }

      if (invoice.status === "LOCKED") {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invoice is already locked"
        )
      }

      const currentUser = c.get("user") as ContextUser
      const now = getCurrentTimestamp()
      const beforeState = { ...invoice }

      invoice.status = "LOCKED"
      invoice.updatedAt = now
      invoice.updatedBy = currentUser.userId
      const afterState = { ...invoice }

      mockInvoices.set(id, invoice)

      // Log the LOCK event
      await AuditService.log({
        entityId: id,
        eventType: "INVOICE_LOCKED",
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action: "LOCK_INVOICE",
        resource: "Invoice",
        beforeState,
        afterState,
      })

      logger.info("Invoice locked", { id, userId: currentUser.userId })

      return c.json({
        success: true,
        data: invoice,
      })
    } catch (error: any) {
      if (error instanceof AppError) throw error
      logger.error("Failed to lock invoice", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to lock invoice"
      )
    }
  }
)

/**
 * POST /invoices/:id/adjust
 * Adjust an invoice (requires 'invoices:write' permission).
 * Logs ADJUST event.
 */
invoices.post(
  "/:id/adjust",
  requireAuth,
  requirePermission("invoices:write"),
  async (c) => {
    try {
      const id = c.req.param("id")!
      const body = await c.req.json()
      const { adjustmentAmount } = body

      if (adjustmentAmount === undefined) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Adjustment amount is required"
        )
      }

      const parsedAdjAmount = parseFloat(adjustmentAmount)
      if (isNaN(parsedAdjAmount)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Adjustment amount must be a number"
        )
      }

      const invoice = mockInvoices.get(id)
      if (!invoice) {
        throw new AppError(
          404,
          ErrorCode.NOT_FOUND,
          `Invoice with ID ${id} not found`
        )
      }

      if (invoice.status === "VOIDED" || invoice.status === "LOCKED") {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          `Cannot adjust invoice with status ${invoice.status}`
        )
      }

      const currentUser = c.get("user") as ContextUser
      const now = getCurrentTimestamp()
      const beforeState = { ...invoice }

      invoice.amount = parseFloat((invoice.amount + parsedAdjAmount).toFixed(2))
      invoice.taxAmount = parseFloat((invoice.amount * 0.12).toFixed(2))
      invoice.updatedAt = now
      invoice.updatedBy = currentUser.userId
      const afterState = { ...invoice }

      mockInvoices.set(id, invoice)

      // Log the ADJUST event
      await AuditService.log({
        entityId: id,
        eventType: "INVOICE_ADJUSTED",
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action: "ADJUST_INVOICE",
        resource: "Invoice",
        beforeState,
        afterState,
      })

      logger.info("Invoice adjusted", {
        id,
        adjustmentAmount: parsedAdjAmount,
        userId: currentUser.userId,
      })

      return c.json({
        success: true,
        data: invoice,
      })
    } catch (error: any) {
      if (error instanceof AppError) throw error
      logger.error("Failed to adjust invoice", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to adjust invoice"
      )
    }
  }
)

export default invoices
