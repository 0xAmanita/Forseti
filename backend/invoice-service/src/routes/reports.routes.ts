/**
 * Tax & Accounts Payable Reporting Routes
 *
 * Endpoints:
 * - GET /reports/ap-aging (Accounts Payable Aging Report)
 */

import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { ApAgingService } from "../services/ap-aging.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const reportsRoutes = new Hono<{ Variables: HonoVariables }>()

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
