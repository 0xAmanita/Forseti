/**
 * Purchase Invoice Payment API Routes
 *
 * Endpoints:
 * - POST /purchase-invoices/:id/payments (Record a supplier payment)
 * - GET /purchase-invoices/:id/payments (List payment history for purchase invoice)
 */

import { Hono } from "hono"
import { PeriodLockedError } from "@ph-tax/shared"
import { requireAuth } from "../middleware/auth.middleware"
import { SupplierPaymentService } from "../services/supplier-payment.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const purchasePaymentsRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /purchase-invoices/:id/payments
 * Record a payment against a Purchase Invoice
 */
purchasePaymentsRoutes.post(
  "/purchase-invoices/:id/payments",
  requireAuth,
  async (c) => {
    try {
      const purchaseInvoiceId = c.req.param("id")
      const body = await c.req.json()
      const userId = c.get("userId")
      const userEmail = c.get("email")
      const userRole = c.get("role")

      const payment = await SupplierPaymentService.recordPayment(
        purchaseInvoiceId,
        body,
        userId,
        userEmail,
        userRole
      )

      return c.json(
        {
          success: true,
          data: payment,
        },
        201 as const
      )
    } catch (error: unknown) {
      if (error instanceof AppError || error instanceof PeriodLockedError) {
        throw error
      }

      logger.error("Error in POST /purchase-invoices/:id/payments route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to record supplier payment"
      )
    }
  }
)

/**
 * GET /purchase-invoices/:id/payments
 * List payment history for a Purchase Invoice
 */
purchasePaymentsRoutes.get(
  "/purchase-invoices/:id/payments",
  requireAuth,
  async (c) => {
    try {
      const purchaseInvoiceId = c.req.param("id")
      const payments =
        await SupplierPaymentService.listPaymentsForPurchaseInvoice(
          purchaseInvoiceId
        )

      return c.json({
        success: true,
        data: payments,
      })
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error
      }

      logger.error("Error in GET /purchase-invoices/:id/payments route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to list payments for purchase invoice"
      )
    }
  }
)

export default purchasePaymentsRoutes
