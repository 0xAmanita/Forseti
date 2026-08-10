/**
 * Tax Rate Routes
 * Resolve and create versioned, effective-dated tax rates (CP-03)
 */

import { Hono } from "hono"
import { TaxRateService } from "../services/tax-rate.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import { config } from "../utils/config"
import { isValidIsoDate, getCurrentDateInTimeZone } from "../utils/validators"
import { AppError, ErrorCode, ContextUser, HonoVariables } from "../types"

const taxRates = new Hono<{ Variables: HonoVariables }>()

const VALID_RATE_TYPES = ["VAT", "PERCENTAGE_TAX", "EWT"] as const
type RateType = (typeof VALID_RATE_TYPES)[number]

function assertValidRateType(value: unknown): asserts value is RateType {
  if (
    typeof value !== "string" ||
    !VALID_RATE_TYPES.includes(value as RateType)
  ) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "rateType must be one of VAT, PERCENTAGE_TAX, EWT",
      { field: "rateType", allowedValues: VALID_RATE_TYPES }
    )
  }
}

/**
 * Build the table's rateKey from the API's rateType/atcCode pair. The
 * service itself stays agnostic of the EWT/ATC scheme - this mapping is
 * the API layer's job.
 */
function buildRateKey(rateType: RateType, atcCode: unknown): string {
  if (rateType !== "EWT") {
    return rateType
  }

  if (typeof atcCode !== "string" || atcCode.trim() === "") {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      "atcCode is required when rateType is EWT",
      { field: "atcCode" }
    )
  }

  return `EWT#${atcCode}`
}

/**
 * GET /tax-rates?rateType=&atcCode=&asOfDate=
 *
 * Resolves the rate version active on `asOfDate` (defaults to "today" in
 * the service's configured time zone when omitted).
 *
 * Returns `200 { success: true, data: null }` - not 404 - when no version
 * covers the date. This is a query returning an empty result, not a
 * missing resource, consistent with how GET /audit-log returns an empty
 * item list rather than 404 when a filter matches nothing.
 */
taxRates.get(
  "/",
  requireAuth,
  requirePermission("tax-rates:read"),
  async (c) => {
    try {
      const rateType = c.req.query("rateType")
      assertValidRateType(rateType)

      const rateKey = buildRateKey(rateType, c.req.query("atcCode"))

      const asOfDateParam = c.req.query("asOfDate")
      if (asOfDateParam !== undefined && !isValidIsoDate(asOfDateParam)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "asOfDate must be a valid ISO date (YYYY-MM-DD)",
          { field: "asOfDate" }
        )
      }
      const asOfDate =
        asOfDateParam ?? getCurrentDateInTimeZone(config.get("TZ"))

      const rate = await TaxRateService.resolveRate(rateKey, asOfDate)

      return c.json({ success: true, data: rate })
    } catch (error) {
      logger.error("Failed to resolve tax rate", error)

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
          error: "Failed to resolve tax rate",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * GET /tax-rates/history?rateType=&atcCode=
 *
 * Returns all historical rate versions for a specific rateKey chronologically.
 */
taxRates.get(
  "/history",
  requireAuth,
  requirePermission("tax-rates:read"),
  async (c) => {
    try {
      const rateType = c.req.query("rateType")
      assertValidRateType(rateType)

      const rateKey = buildRateKey(rateType, c.req.query("atcCode"))
      const versions = await TaxRateService.listAllVersions(rateKey)

      return c.json({ success: true, data: versions })
    } catch (error) {
      logger.error("Failed to fetch tax rate history", error)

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
          error: "Failed to fetch tax rate history",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * POST /tax-rates
 * Body: { rateType, atcCode?, effectiveFrom, effectiveTo?, rate, description? }
 *
 * Creates a new rate version. Auto-closes the currently-open version when
 * the new one is open-ended; rejects with 409 when the requested period
 * overlaps an existing version. Emits a TAX_RATE_CREATED audit log entry
 * on success.
 */
taxRates.post(
  "/",
  requireAuth,
  requirePermission("tax-rates:write"),
  async (c) => {
    try {
      const body = await c.req.json()
      const {
        rateType,
        atcCode,
        effectiveFrom,
        effectiveTo,
        rate,
        description,
      } = body

      assertValidRateType(rateType)
      const rateKey = buildRateKey(rateType, atcCode)

      const currentUser = c.get("user") as ContextUser

      const created = await TaxRateService.createRate({
        rateKey,
        effectiveFrom,
        effectiveTo,
        rate,
        description,
        createdBy: currentUser.userId,
      })

      await AuditService.logRateCreated(
        created,
        currentUser.userId,
        currentUser.email
      )

      logger.info("Tax rate version created", {
        rateKey: created.rateKey,
        effectiveFrom: created.effectiveFrom,
        createdBy: currentUser.userId,
      })

      return c.json({ success: true, data: created }, 201)
    } catch (error) {
      logger.error("Failed to create tax rate", error)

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
          error: "Failed to create tax rate",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

export default taxRates
