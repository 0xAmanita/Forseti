/**
 * Credit & Debit Memo API Routes
 *
 * Compliant with BIR Revenue Regulations (RR) No. 7-2024 / EOPT Act.
 *
 * Endpoints:
 * - POST /credit-memos (Create Credit Memo against issued invoice)
 * - POST /debit-memos (Create Debit Memo against issued invoice)
 * - GET /credit-memos/:id (Fetch Credit Memo details)
 * - GET /debit-memos/:id (Fetch Debit Memo details)
 * - GET /sales-invoices/:id/memos (List all Memos linked to an invoice)
 */

import { Hono } from "hono"
import { PeriodLockedError } from "@ph-tax/shared"
import { requireAuth } from "../middleware/auth.middleware"
import { MemoService } from "../services/memo.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const memoRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /credit-memos
 * Issue a Credit Memo against an ISSUED invoice
 */
memoRoutes.post("/credit-memos", requireAuth, async (c) => {
  try {
    const body = await c.req.json()
    const userId = c.get("userId")
    const userEmail = c.get("email")
    const userRole = c.get("role")

    const memo = await MemoService.createCreditMemo(
      body,
      userId,
      userEmail,
      userRole
    )

    return c.json(
      {
        success: true,
        data: memo,
      },
      201 as const
    )
  } catch (error: unknown) {
    if (error instanceof AppError || error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Error in POST /credit-memos route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to issue Credit Memo"
    )
  }
})

/**
 * POST /debit-memos
 * Issue a Debit Memo against an ISSUED invoice
 */
memoRoutes.post("/debit-memos", requireAuth, async (c) => {
  try {
    const body = await c.req.json()
    const userId = c.get("userId")
    const userEmail = c.get("email")
    const userRole = c.get("role")

    const memo = await MemoService.createDebitMemo(
      body,
      userId,
      userEmail,
      userRole
    )

    return c.json(
      {
        success: true,
        data: memo,
      },
      201 as const
    )
  } catch (error: unknown) {
    if (error instanceof AppError || error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Error in POST /debit-memos route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to issue Debit Memo"
    )
  }
})

/**
 * GET /credit-memos/:id
 * Retrieve Credit Memo details by ID
 */
memoRoutes.get("/credit-memos/:id", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")

    if (!id) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Memo ID is required")
    }

    const memo = await MemoService.getMemo(id)

    if (!memo || memo.type !== "CREDIT") {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Credit Memo with ID '${id}' was not found`
      )
    }

    return c.json({
      success: true,
      data: memo,
    })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error in GET /credit-memos/:id route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to retrieve Credit Memo details"
    )
  }
})

/**
 * GET /debit-memos/:id
 * Retrieve Debit Memo details by ID
 */
memoRoutes.get("/debit-memos/:id", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")

    if (!id) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Memo ID is required")
    }

    const memo = await MemoService.getMemo(id)

    if (!memo || memo.type !== "DEBIT") {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Debit Memo with ID '${id}' was not found`
      )
    }

    return c.json({
      success: true,
      data: memo,
    })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error in GET /debit-memos/:id route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to retrieve Debit Memo details"
    )
  }
})

/**
 * GET /sales-invoices/:id/memos
 * List all Credit and Debit Memos linked to a specific Sales Invoice
 */
memoRoutes.get("/sales-invoices/:id/memos", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("id")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const memos = await MemoService.listMemosForInvoice(invoiceId)

    return c.json({
      success: true,
      data: memos,
    })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error in GET /sales-invoices/:id/memos route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to list Memos for invoice"
    )
  }
})

export default memoRoutes
