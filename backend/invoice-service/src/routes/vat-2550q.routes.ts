import { Hono } from "hono"
import { PeriodLockedError } from "@ph-tax/shared"
import { requireAuth } from "../middleware/auth.middleware"
import { Vat2550QService } from "../services/vat2550q.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const vat2550qRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /tax/vat/2550q/generate
 * Generates or regenerates the Quarterly VAT Worksheet (BIR Form 2550Q).
 */
vat2550qRoutes.post("/2550q/generate", requireAuth, async (c) => {
  try {
    const body = await c.req.json()
    const currentUser = c.get("user")

    if (!body.year || typeof body.year !== "number") {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Numeric 'year' field is required"
      )
    }

    if (!body.quarter || typeof body.quarter !== "number") {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Numeric 'quarter' field is required (1-4)"
      )
    }

    const worksheet = await Vat2550QService.generateWorksheet(
      {
        year: body.year,
        quarter: body.quarter,
        notes: body.notes,
      },
      currentUser
    )

    return c.json({ success: true, data: worksheet }, 201)
  } catch (error: unknown) {
    if (error instanceof PeriodLockedError || error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate BIR Form 2550Q worksheet", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate BIR Form 2550Q worksheet"
    )
  }
})

/**
 * GET /tax/vat/2550q
 * Lists generated Quarterly VAT Worksheets.
 */
vat2550qRoutes.get("/2550q", requireAuth, async (c) => {
  try {
    const year = c.req.query("year")
    const quarter = c.req.query("quarter")
    const limit = c.req.query("limit")

    const worksheets = await Vat2550QService.listWorksheets({
      year: year ? Number(year) : undefined,
      quarter: quarter ? Number(quarter) : undefined,
      limit: limit ? Number(limit) : undefined,
    })

    return c.json({ success: true, data: worksheets })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to list BIR Form 2550Q worksheets", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to list BIR Form 2550Q worksheets"
    )
  }
})

/**
 * GET /tax/vat/2550q/:period/pdf
 * Downloads filled BIR Form 2550Q PDF.
 * (MUST be declared before /:period so Hono doesn't match 'pdf' as period parameter)
 */
vat2550qRoutes.get("/2550q/:period/pdf", requireAuth, async (c) => {
  try {
    const period = c.req.param("period")

    const pdfBuffer = await Vat2550QService.generatePdfBuffer(period)

    c.header("Content-Type", "application/pdf")
    c.header(
      "Content-Disposition",
      `attachment; filename="BIR_Form_2550Q_${period}.pdf"`
    )
    return c.body(pdfBuffer as unknown as ArrayBuffer)
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate BIR Form 2550Q PDF", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate BIR Form 2550Q PDF"
    )
  }
})

/**
 * GET /tax/vat/2550q/:period
 * Retrieves a Quarterly VAT Worksheet by period string (e.g. '2026-Q3').
 */
vat2550qRoutes.get("/2550q/:period", requireAuth, async (c) => {
  try {
    const period = c.req.param("period")

    const worksheet = await Vat2550QService.getWorksheetByPeriod(period)

    if (!worksheet) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `BIR Form 2550Q worksheet for period '${period}' was not found`
      )
    }

    return c.json({ success: true, data: worksheet })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to get BIR Form 2550Q worksheet", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to get BIR Form 2550Q worksheet"
    )
  }
})

export default vat2550qRoutes
