/**
 * Period Routes
 * Lock / unlock / list accounting periods (TX-05)
 */

import { Hono } from "hono"
import { PeriodService } from "../services/period.service"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import { parsePeriodParam, normalizeReason } from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  PeriodStatus,
} from "../types"

const periodRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /tax/periods/:period/lock
 * Locks a month (YYYY-MM) or quarter (YYYY-Qn). `reason` is optional,
 * 3-500 chars when supplied. Quarter locks are all-or-nothing.
 */
periodRoutes.post(
  "/:period/lock",
  requireAuth,
  requirePermission("periods:lock"),
  async (c) => {
    try {
      const { requestCode, scope, months } = parsePeriodParam(
        c.req.param("period") ?? ""
      )

      const body = await c.req.json().catch(() => ({}))
      const reason = normalizeReason(body.reason, "reason", {
        required: false,
        min: 3,
        max: 500,
      })

      const currentUser = c.get("user") as ContextUser

      const periods = await PeriodService.lock({
        requestCode,
        scope,
        months,
        reason,
        actor: {
          userId: currentUser.userId,
          email: currentUser.email,
          role: currentUser.role,
        },
      })

      logger.info("Accounting period locked", {
        requestCode,
        months,
        lockedBy: currentUser.userId,
      })

      return c.json(
        { success: true, data: { requestCode, scope, periods } },
        200
      )
    } catch (error) {
      logger.error("Failed to lock accounting period", error)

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
          error: "Failed to lock accounting period",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * POST /tax/periods/:period/unlock
 * Admin only. `reason` is mandatory (3-500 chars) - the audit trail is
 * the entire justification for allowing unlock at all.
 */
periodRoutes.post(
  "/:period/unlock",
  requireAuth,
  requirePermission("periods:unlock"),
  async (c) => {
    try {
      const { requestCode, scope, months } = parsePeriodParam(
        c.req.param("period") ?? ""
      )

      const body = await c.req.json().catch(() => ({}))
      const reason = normalizeReason(body.reason, "reason", {
        required: true,
        min: 3,
        max: 500,
      }) as string

      const currentUser = c.get("user") as ContextUser

      const periods = await PeriodService.unlock({
        requestCode,
        scope,
        months,
        reason,
        actor: {
          userId: currentUser.userId,
          email: currentUser.email,
          role: currentUser.role,
        },
      })

      logger.info("Accounting period unlocked", {
        requestCode,
        months,
        unlockedBy: currentUser.userId,
      })

      return c.json(
        { success: true, data: { requestCode, scope, periods } },
        200
      )
    } catch (error) {
      logger.error("Failed to unlock accounting period", error)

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
          error: "Failed to unlock accounting period",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * GET /tax/periods?year=&from=&to=&status=
 * Read is open to every role. Synthesises OPEN rows for untouched months
 * so the client always receives a complete, gap-free calendar (AD-5).
 */
periodRoutes.get(
  "/",
  requireAuth,
  requirePermission("periods:read"),
  async (c) => {
    try {
      const yearParam = c.req.query("year")
      const fromParam = c.req.query("from")
      const toParam = c.req.query("to")
      const statusParam = c.req.query("status")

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

      let status: PeriodStatus | undefined
      if (statusParam !== undefined) {
        if (statusParam !== "OPEN" && statusParam !== "LOCKED") {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "status must be OPEN or LOCKED",
            { field: "status", value: statusParam }
          )
        }
        status = statusParam
      }

      const result = await PeriodService.list({
        year,
        from: fromParam,
        to: toParam,
        status,
      })

      return c.json({ success: true, data: result })
    } catch (error) {
      logger.error("Failed to list accounting periods", error)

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
          error: "Failed to list accounting periods",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

export default periodRoutes
