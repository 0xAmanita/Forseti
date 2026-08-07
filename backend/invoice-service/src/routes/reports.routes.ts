/**
 * Tax, Accounts Receivable (AR) & Accounts Payable (AP) Reporting Routes
 *
 * Endpoints:
 * - GET /reports/ar-aging (Accounts Receivable Aging Report)
 * - GET /reports/ap-aging (Accounts Payable Aging Report)
 */

import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { ArAgingService } from "../services/ar-aging.service"
import { ApAgingService } from "../services/ap-aging.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const reportsRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * GET /reports/ar-aging
 * Generate Accounts Receivable (AR) Aging Report
 */
reportsRoutes.get("/ar-aging", requireAuth, async (c) => {
  try {
    const asOf = c.req.query("asOf")

    const report = await ArAgingService.generateReport({ asOf })

    return c.json({ success: true, data: report })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate AR aging report", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate AR aging report"
    )
  }
})

/**
 * GET /reports/ap-aging
 * Generate Accounts Payable (AP) Aging Report
 */
reportsRoutes.get("/ap-aging", requireAuth, async (c) => {
  try {
    const asOfDate = c.req.query("asOfDate")
    const supplierId = c.req.query("supplierId")

    const report = await ApAgingService.generateApAgingReport(
      asOfDate,
      supplierId
    )

    return c.json({
      success: true,
      data: report,
    })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error in GET /reports/ap-aging route", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate AP Aging Report"
    )
  }
})

export default reportsRoutes
