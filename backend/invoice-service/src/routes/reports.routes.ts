/**
 * Tax, Accounts Receivable (AR) & Accounts Payable (AP) Reporting Routes
 *
 * Endpoints:
 * - GET /reports/ar-aging (Accounts Receivable Aging Report)
 * - GET /reports/ap-aging (Accounts Payable Aging Report)
 * - GET /reports/sales (Sales & VAT Report)
 */

import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { ArAgingService } from "../services/ar-aging.service"
import { ApAgingService } from "../services/ap-aging.service"
import { SalesReportService } from "../services/sales-report.service"
import { PurchaseReportService } from "../services/purchase-report.service"
import { DashboardService } from "../services/dashboard.service"
import { TaxRegisterService } from "../services/tax-register.service"
import { logger } from "../utils/logger"
import {
  AppError,
  ErrorCode,
  HonoVariables,
  InvoiceStatus,
  PurchaseInvoiceStatus,
  TaxType,
} from "../types"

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
 * GET /reports/sales
 * Generate the Sales & VAT Report for a reporting period.
 * Filters: dateFrom, dateTo, customerName, status (DRAFT | ISSUED | VOID).
 */
reportsRoutes.get("/sales", requireAuth, async (c) => {
  try {
    const dateFrom = c.req.query("dateFrom") ?? ""
    const dateTo = c.req.query("dateTo") ?? ""
    const customerName = c.req.query("customerName")?.trim()
    const rawStatus = c.req.query("status")

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Start date cannot be later than the end date",
        { field: "dateFrom" }
      )
    }

    let status: InvoiceStatus | undefined
    if (rawStatus) {
      if (!["DRAFT", "ISSUED", "VOID"].includes(rawStatus)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invalid invoice status filter",
          { field: "status" }
        )
      }
      status = rawStatus as InvoiceStatus
    }

    const report = await SalesReportService.generate({
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
      ...(customerName ? { customerName } : {}),
      ...(status ? { status } : {}),
    })

    return c.json({ success: true, data: report })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate sales report", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate sales report"
    )
  }
})

/**
 * GET /reports/purchases
 * Generate the Purchase & Input VAT report for a reporting period.
 * Filters: dateFrom, dateTo, supplierId, status (DRAFT | POSTED | CANCELLED).
 */
reportsRoutes.get("/purchases", requireAuth, async (c) => {
  try {
    const dateFrom = c.req.query("dateFrom") ?? ""
    const dateTo = c.req.query("dateTo") ?? ""
    const supplierId = c.req.query("supplierId")?.trim()
    const rawStatus = c.req.query("status")

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Start date cannot be later than the end date",
        { field: "dateFrom" }
      )
    }

    let status: PurchaseInvoiceStatus | undefined
    if (rawStatus) {
      if (!["DRAFT", "POSTED", "CANCELLED"].includes(rawStatus)) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invalid purchase invoice status filter",
          { field: "status" }
        )
      }
      status = rawStatus as PurchaseInvoiceStatus
    }

    const report = await PurchaseReportService.generate({
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
      ...(supplierId ? { supplierId } : {}),
      ...(status ? { status } : {}),
    })

    return c.json({ success: true, data: report })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate purchase report", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate purchase report"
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

/**
 * GET /reports/dashboard
 * Executive Landing Dashboard Summary API
 * Query params: dateFrom (optional YYYY-MM-DD), dateTo (optional YYYY-MM-DD)
 */
reportsRoutes.get("/dashboard", requireAuth, async (c) => {
  try {
    const dateFrom = c.req.query("dateFrom")
    const dateTo = c.req.query("dateTo")

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Start date cannot be later than the end date",
        { field: "dateFrom" }
      )
    }

    const summary = await DashboardService.generate({
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
    })

    return c.json({ success: true, data: summary })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate dashboard summary", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate dashboard summary"
    )
  }
})

/**
 * GET /reports/tax-register
 * Consolidated Tax Register API
 * Query params: dateFrom (optional YYYY-MM-DD), dateTo (optional YYYY-MM-DD), taxType (optional OUTPUT_VAT|INPUT_VAT|EWT)
 */
reportsRoutes.get("/tax-register", requireAuth, async (c) => {
  try {
    const dateFrom = c.req.query("dateFrom")
    const dateTo = c.req.query("dateTo")
    const taxTypeParam = c.req.query("taxType")

    if (dateFrom && dateTo && dateFrom > dateTo) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Start date cannot be later than the end date",
        { field: "dateFrom" }
      )
    }

    let taxType: TaxType | undefined
    if (taxTypeParam) {
      if (
        taxTypeParam !== "OUTPUT_VAT" &&
        taxTypeParam !== "INPUT_VAT" &&
        taxTypeParam !== "EWT"
      ) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "taxType must be OUTPUT_VAT, INPUT_VAT, or EWT",
          { field: "taxType", value: taxTypeParam }
        )
      }
      taxType = taxTypeParam as TaxType
    }

    const report = await TaxRegisterService.generate({
      ...(dateFrom ? { dateFrom } : {}),
      ...(dateTo ? { dateTo } : {}),
      ...(taxType ? { taxType } : {}),
    })

    return c.json({ success: true, data: report })
  } catch (error) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate tax register report", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate tax register report"
    )
  }
})

export default reportsRoutes
