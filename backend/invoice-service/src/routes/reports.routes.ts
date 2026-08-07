import { Hono } from "hono"
import { ArAgingService } from "../services/ar-aging.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const reports = new Hono<{ Variables: HonoVariables }>()

reports.get("/ar-aging", requireAuth, async (c) => {
  try {
    const asOf = c.req.query("asOf")

    const report = await ArAgingService.generateReport({ asOf })

    return c.json({ success: true, data: report })
  } catch (error) {
    logger.error("Failed to generate AR aging report", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        error.statusCode
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to generate AR aging report",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default reports
