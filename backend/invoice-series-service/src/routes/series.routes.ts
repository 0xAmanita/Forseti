/**
 * Invoice Series Routes
 * POST /invoice-series            - Create a new DRAFT series
 * GET  /invoice-series/:id        - Retrieve series with computed counts
 * PATCH /invoice-series/:id       - Update series (optimistic lock + immutability)
 * POST /invoice-series/:id/issue  - Atomically issue the next invoice number
 */

import { Hono } from "hono"
import { InvoiceSeriesService } from "../services/series.service"
import { AuditService } from "../services/audit.service"
import { requireAuth, requireRole } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  validateCreateSeriesInput,
  validatePatchSeriesInput,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  HonoVariables,
  ContextUser,
  SeriesResponse,
  AuditEventType,
} from "../types"
import {
  SeriesExhaustedError,
  SeriesNotActiveError,
  SeriesNotFoundError,
} from "@ph-tax/shared"

const series = new Hono<{ Variables: HonoVariables }>()

// ─── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Assert and narrow a required query/body field.
 * Throws 400 if missing so downstream code safely uses it as `string`.
 */
function requireParam(value: string | undefined, name: string): string {
  if (!value) {
    throw new AppError(400, ErrorCode.INVALID_INPUT, `${name} is required`)
  }
  return value
}

/**
 * Strip DynamoDB key projection fields before sending to client
 */
function stripKeys(
  item: import("../types").InvoiceSeries
): Omit<import("../types").InvoiceSeries, "PK" | "SK" | "GSI1PK" | "GSI1SK"> {
  const { PK: _PK, SK: _SK, GSI1PK: _G1, GSI1SK: _G2, ...rest } = item
  return rest
}

/**
 * Unified error response handler (mirrors attachment-service pattern)
 */
function handleError(c: import("hono").Context, error: unknown) {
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
      error:
        process.env.NODE_ENV === "development"
          ? error instanceof Error
            ? error.message
            : String(error)
          : "Internal server error",
      code: ErrorCode.INTERNAL_ERROR,
    },
    500 as const
  )
}

// ─── POST /invoice-series ───────────────────────────────────────────────────────

/**
 * Create a new invoice series in DRAFT status.
 * Roles: Admin, Accountant
 */
series.post("/", requireAuth, requireRole("Admin", "Accountant"), async (c) => {
  try {
    const body = await c.req.json()
    const input = validateCreateSeriesInput(body)
    const currentUser = c.get("user") as ContextUser

    // Check for range overlap and duplicate active series
    await InvoiceSeriesService.assertNoConflict(
      input.company_id,
      input.branch_code,
      input.document_type,
      input.range_start,
      input.range_end
    )

    const created = await InvoiceSeriesService.createSeries(
      input,
      currentUser.userId
    )

    await AuditService.logSeriesCreated(
      created,
      currentUser.userId,
      currentUser.email,
      currentUser.role
    )

    logger.info("Invoice series created via API", {
      seriesId: created.id,
      companyId: created.company_id,
      branchCode: created.branch_code,
      documentType: created.document_type,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: stripKeys(created) }, 201)
  } catch (error) {
    logger.error("Failed to create invoice series", error)
    return handleError(c, error)
  }
})

// ─── GET /invoice-series ────────────────────────────────────────────────────────

/**
 * List all series for a company.
 * Query parameter: company_id (required)
 * All authenticated roles may read.
 */
series.get("/", requireAuth, async (c) => {
  try {
    const companyId = requireParam(c.req.query("company_id"), "company_id")
    const list = await InvoiceSeriesService.listSeriesByCompany(companyId)

    const data: SeriesResponse[] = list.map((found) => {
      const issued_count = found.next_number - found.range_start
      const remaining_count = found.range_end - found.next_number + 1
      return {
        ...stripKeys(found),
        issued_count,
        remaining_count,
      }
    })

    return c.json({ success: true, data })
  } catch (error) {
    logger.error("Failed to list invoice series", error)
    return handleError(c, error)
  }
})

// ─── GET /invoice-series/:seriesId ─────────────────────────────────────────────

/**
 * Retrieve a series with computed issued_count and remaining_count.
 * All authenticated roles may read.
 */
series.get("/:seriesId", requireAuth, async (c) => {
  try {
    const seriesId = requireParam(c.req.param("seriesId"), "seriesId")
    const companyId = requireParam(c.req.query("company_id"), "company_id")

    const found = await InvoiceSeriesService.getSeriesById(companyId, seriesId)

    if (!found) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice series not found")
    }

    const issued_count = found.next_number - found.range_start
    const remaining_count = found.range_end - found.next_number + 1

    const response: SeriesResponse = {
      ...stripKeys(found),
      issued_count,
      remaining_count,
    }

    return c.json({ success: true, data: response })
  } catch (error) {
    logger.error("Failed to retrieve invoice series", error)
    return handleError(c, error)
  }
})

// ─── PATCH /invoice-series/:seriesId ───────────────────────────────────────────

/**
 * Update a series. Enforces optimistic locking and field immutability.
 * Roles: Admin, Accountant
 */
series.patch(
  "/:seriesId",
  requireAuth,
  requireRole("Admin", "Accountant"),
  async (c) => {
    try {
      const seriesId = requireParam(c.req.param("seriesId"), "seriesId")
      const body = await c.req.json()
      const patch = validatePatchSeriesInput(body)
      const currentUser = c.get("user") as ContextUser
      const companyId = requireParam(c.req.query("company_id"), "company_id")

      // Fetch current to capture before-state for audit
      const before = await InvoiceSeriesService.getSeriesById(
        companyId,
        seriesId
      )
      if (!before) {
        throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice series not found")
      }

      const updated = await InvoiceSeriesService.updateSeries(
        companyId,
        seriesId,
        patch
      )

      // Determine appropriate audit event type
      let eventType: AuditEventType = "INVOICE_SERIES_UPDATED"
      if (patch.status === "ACTIVE") eventType = "INVOICE_SERIES_ACTIVATED"
      else if (patch.status === "LOCKED") eventType = "INVOICE_SERIES_LOCKED"
      else if (patch.status === "CANCELLED")
        eventType = "INVOICE_SERIES_CANCELLED"

      await AuditService.logSeriesUpdated(
        seriesId,
        {
          status: before.status,
          version: before.version,
          series_prefix: before.series_prefix,
        },
        {
          status: updated.status,
          version: updated.version,
          series_prefix: updated.series_prefix,
        },
        eventType,
        currentUser.userId,
        currentUser.email,
        currentUser.role
      )

      logger.info("Invoice series updated via API", {
        seriesId,
        newStatus: updated.status,
        newVersion: updated.version,
        updatedBy: currentUser.userId,
      })

      return c.json({ success: true, data: stripKeys(updated) })
    } catch (error) {
      logger.error("Failed to update invoice series", error)
      return handleError(c, error)
    }
  }
)

// ─── DELETE /invoice-series/:seriesId ───────────────────────────────────────────

/**
 * Delete a DRAFT invoice series (only if 0 invoices issued).
 * Roles: Admin, Accountant
 */
series.delete(
  "/:seriesId",
  requireAuth,
  requireRole("Admin", "Accountant"),
  async (c) => {
    try {
      const seriesId = requireParam(c.req.param("seriesId"), "seriesId")
      const companyId = requireParam(c.req.query("company_id"), "company_id")

      await InvoiceSeriesService.deleteDraftSeries(companyId, seriesId)

      return c.json({
        success: true,
        message: "Draft series deleted successfully",
      })
    } catch (error) {
      logger.error("Failed to delete draft invoice series", error)
      return handleError(c, error)
    }
  }
)

// ─── POST /invoice-series/:seriesId/issue ──────────────────────────────────────

/**
 * Atomically issue the next invoice number from an ACTIVE series.
 * Roles: Admin, Accountant, Encoder
 */
series.post(
  "/:seriesId/issue",
  requireAuth,
  requireRole("Admin", "Accountant", "Encoder"),
  async (c) => {
    try {
      const seriesId = requireParam(c.req.param("seriesId"), "seriesId")
      const currentUser = c.get("user") as ContextUser

      const body = (await c.req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >
      const companyId = requireParam(
        (body.company_id as string | undefined) || c.req.query("company_id"),
        "company_id"
      )
      const invoiceId = body.invoice_id as string | undefined

      const result = await InvoiceSeriesService.issueNumber(
        companyId,
        seriesId,
        invoiceId
      )

      await AuditService.logNumberIssued(
        seriesId,
        result.issuedNumber,
        result.issuanceId,
        currentUser.userId,
        currentUser.email,
        currentUser.role
      )

      logger.info("Invoice number issued", {
        seriesId,
        issuedNumber: result.issuedNumber,
        formattedNumber: result.formattedNumber,
        issuedBy: currentUser.userId,
      })

      return c.json({ success: true, data: result }, 201)
    } catch (error) {
      logger.error("Failed to issue invoice number", error)

      // Map shared series errors to domain-appropriate HTTP responses
      if (error instanceof SeriesNotFoundError) {
        return c.json(
          {
            success: false,
            error: error.message,
            code: ErrorCode.NOT_FOUND,
          },
          404
        )
      }

      if (error instanceof SeriesNotActiveError) {
        return c.json(
          {
            success: false,
            error: error.message,
            code: ErrorCode.SERIES_NOT_ACTIVE,
            details: { status: error.status },
          },
          422
        )
      }

      if (error instanceof SeriesExhaustedError) {
        return c.json(
          {
            success: false,
            error: error.message,
            code: ErrorCode.SERIES_EXHAUSTED,
          },
          422
        )
      }

      return handleError(c, error)
    }
  }
)

export default series
