import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { SlspService } from "../services/slsp.service"
import { logger } from "../utils/logger"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  GenerateSlspRequest,
} from "../types"

/**
 * SLSP (Summary List of Sales & Purchases) Routes - BIR compliance layer.
 *
 * Endpoints (mounted at /tax/slsp):
 * - POST /tax/slsp/generate   Generate the SLSP for a reporting period
 * - GET  /tax/slsp            List generated SLSP reports
 * - GET  /tax/slsp/{period}   Retrieve one generated SLSP report
 */
const slspRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /tax/slsp/generate
 * Validates the reporting period, aggregates eligible sales & purchase
 * transactions, validates required transaction data, persists the report and
 * returns it. Rejects an invalid period or incomplete transaction data with a
 * useable error (including per-transaction validation issues).
 */
slspRoutes.post("/generate", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as GenerateSlspRequest
    const currentUser = c.get("user") as ContextUser

    const report = await SlspService.generate(body.period, currentUser)

    logger.info("SLSP generated via API", {
      period: report.period,
      salesCount: report.summary.salesCount,
      purchaseCount: report.summary.purchaseCount,
      generatedBy: currentUser.userId,
    })

    return c.json({ success: true, data: report }, 201)
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate SLSP", error)
    throw new AppError(500, ErrorCode.INTERNAL_ERROR, "Failed to generate SLSP")
  }
})

/**
 * GET /tax/slsp
 * Lists all generated SLSP reports (newest first) with their metadata and
 * record counts.
 */
slspRoutes.get("/", requireAuth, async (c) => {
  try {
    const reports = await SlspService.list()
    return c.json({ success: true, data: reports, count: reports.length })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to list SLSP reports", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to list SLSP reports"
    )
  }
})

/**
 * GET /tax/slsp/{period}
 * Retrieves the generated SLSP for a specific reporting period.
 */
slspRoutes.get("/:period", requireAuth, async (c) => {
  try {
    const period = c.req.param("period")
    if (!period) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Reporting period is required"
      )
    }
    const report = await SlspService.getByPeriod(period)

    if (!report) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `No generated SLSP found for period '${period}'`
      )
    }

    return c.json({ success: true, data: report })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to retrieve SLSP report", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to retrieve SLSP report"
    )
  }
})

export default slspRoutes
