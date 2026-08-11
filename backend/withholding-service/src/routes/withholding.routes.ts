/**
 * Withholding Routes
 * Generate / list / fetch withholding tax worksheets (BIR 0619-E / 1601-EQ)
 * for TX-03.
 */

import { Hono } from "hono"
import { WithholdingService } from "../services/withholding.service"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  WithholdingFormType,
  WorksheetStatus,
} from "../types"

const withholdingRoutes = new Hono<{ Variables: HonoVariables }>()

function parseFormTypeQuery(
  raw: string | undefined
): WithholdingFormType | undefined {
  if (raw === undefined) return undefined
  if (raw !== "0619E" && raw !== "1601EQ") {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "formType must be 0619E or 1601EQ",
      { field: "formType", value: raw }
    )
  }
  return raw
}

/**
 * Route-ordering note: "/generate" is declared before "/:period" so Hono
 * never mistakes the literal "generate" for a period path parameter. The
 * two don't collide today (POST vs GET), but a later ticket adding
 * POST /:period/... would otherwise shadow this route - keeping the more
 * specific path first is deliberate, not incidental.
 */

// POST /tax/withholding/generate
withholdingRoutes.post(
  "/generate",
  requireAuth,
  requirePermission("returns:prepare"),
  async (c) => {
    try {
      const body = await c.req.json().catch(() => ({}))

      if (!body.period || typeof body.period !== "string") {
        throw new AppError(400, ErrorCode.INVALID_INPUT, "period is required", {
          field: "period",
        })
      }

      const currentUser = c.get("user") as ContextUser

      const worksheet = await WithholdingService.generate({
        request: {
          period: body.period,
          formType: body.formType,
          basis: body.basis,
          regenerate: body.regenerate,
          includeTransactions: body.includeTransactions,
          notes: body.notes,
        },
        actor: {
          userId: currentUser.userId,
          email: currentUser.email,
          role: currentUser.role,
        },
      })

      // First generation always persists at revision 1; a regeneration is
      // never the first write for that (formType, period).
      const statusCode = worksheet.revision === 1 ? 201 : 200

      return c.json({ success: true, data: worksheet }, statusCode)
    } catch (error) {
      logger.error("Failed to generate withholding tax worksheet", error)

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
          error: "Failed to generate withholding tax worksheet",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

// GET /tax/withholding?year=&formType=&from=&to=&status=&limit=
withholdingRoutes.get(
  "/",
  requireAuth,
  requirePermission("returns:read"),
  async (c) => {
    try {
      const yearParam = c.req.query("year")
      const fromParam = c.req.query("from")
      const toParam = c.req.query("to")
      const statusParam = c.req.query("status")
      const limitParam = c.req.query("limit")

      let year: number | undefined
      if (yearParam !== undefined) {
        year = Number(yearParam)
        if (!Number.isInteger(year) || String(year) !== yearParam.trim()) {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "year must be a valid 4-digit year",
            { field: "year", value: yearParam }
          )
        }
      }

      const formType = parseFormTypeQuery(c.req.query("formType"))

      let status: WorksheetStatus | undefined
      if (statusParam !== undefined) {
        if (statusParam !== "GENERATED" && statusParam !== "SUPERSEDED") {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "status must be GENERATED or SUPERSEDED",
            { field: "status", value: statusParam }
          )
        }
        status = statusParam
      }

      let limit: number | undefined
      if (limitParam !== undefined) {
        limit = Number(limitParam)
        if (!Number.isInteger(limit) || limit < 1) {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "limit must be a positive integer",
            { field: "limit", value: limitParam }
          )
        }
      }

      const result = await WithholdingService.list({
        year,
        formType,
        from: fromParam,
        to: toParam,
        status,
        limit,
      })

      return c.json({ success: true, data: result })
    } catch (error) {
      logger.error("Failed to list withholding tax worksheets", error)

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
          error: "Failed to list withholding tax worksheets",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

// GET /tax/withholding/:period?formType=&revision=&includeTransactions=
withholdingRoutes.get(
  "/:period",
  requireAuth,
  requirePermission("returns:read"),
  async (c) => {
    try {
      const period = c.req.param("period") ?? ""
      const formType = parseFormTypeQuery(c.req.query("formType"))
      const revisionParam = c.req.query("revision")
      const includeTransactionsParam = c.req.query("includeTransactions")

      let revision: number | undefined
      if (revisionParam !== undefined) {
        revision = Number(revisionParam)
        if (!Number.isInteger(revision) || revision < 1) {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "revision must be a positive integer",
            { field: "revision", value: revisionParam }
          )
        }
      }

      const includeTransactions =
        includeTransactionsParam === "true" || includeTransactionsParam === "1"

      const result = await WithholdingService.getByPeriod({
        period,
        formType,
        revision,
        includeTransactions,
      })

      return c.json({ success: true, data: result })
    } catch (error) {
      logger.error("Failed to fetch withholding tax worksheet", error)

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
          error: "Failed to fetch withholding tax worksheet",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

export default withholdingRoutes
