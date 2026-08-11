import { Hono } from "hono"
import { PeriodLockedError } from "@ph-tax/shared"
import { InvoiceService } from "../services/invoice.service"
import { AuditService } from "../services/audit.service"
import { CompanyProfileService } from "../services/company-profile.service"
import { PdfGenerationService } from "../services/pdf-generation.service"
import { PdfStorageService } from "../services/pdf-storage.service"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidCustomerTin,
  assertValidVatRate,
  assertValidLineItems,
  assertValidDates,
  assertValidVoidReason,
  assertValidPaymentDate,
  assertValidPaymentAmount,
  assertValidEwtAmount,
  assertValidEwtRate,
  assertValidPaymentMethod,
  assertValidBir2307Status,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  CreateInvoiceRequest,
  UpdateInvoiceRequest,
  ClassifyInvoiceRequest,
  RecordPaymentRequest,
  ValidationError,
  VoidInvoiceRequest,
} from "../types"

const invoices = new Hono<{ Variables: HonoVariables }>()

invoices.post("/", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as CreateInvoiceRequest

    validateRequiredFields(body, [
      "customerName",
      "customerAddress",
      "customerTin",
      "lineItems",
      "vatRate",
      "invoiceDate",
      "dueDate",
    ])

    assertValidCustomerTin(body.customerTin)
    assertValidVatRate(body.vatRate)
    assertValidLineItems(body.lineItems)
    assertValidDates(body.invoiceDate, body.dueDate)

    const currentUser = c.get("user") as ContextUser

    const invoice = await InvoiceService.create(body, currentUser)

    AuditService.logInvoiceCreated(
      invoice.invoiceId,
      invoice.invoiceNumber,
      invoice.customerName,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice created via API", {
      invoiceId: invoice.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: invoice }, 201)
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to create invoice", error)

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
        error: "Failed to create invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.get("/", requireAuth, async (c) => {
  try {
    const status = c.req.query("status")
    const customerName = c.req.query("customerName")
    const invoiceNumber = c.req.query("invoiceNumber")
    const dateFrom = c.req.query("dateFrom")
    const dateTo = c.req.query("dateTo")
    const limit = c.req.query("limit")

    const items = await InvoiceService.list({
      status: status as "DRAFT" | "ISSUED" | "VOID" | undefined,
      customerName,
      invoiceNumber,
      dateFrom,
      dateTo,
      limit: limit ? parseInt(limit, 10) : undefined,
    })

    logger.info("Listed invoices", { count: items.length, status })

    return c.json({ success: true, data: { invoices: items } })
  } catch (error) {
    logger.error("Failed to list invoices", error)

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
        error: "Failed to list invoices",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.get("/:invoiceId", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const invoice = await InvoiceService.getById(invoiceId)

    if (!invoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    return c.json({ success: true, data: invoice })
  } catch (error) {
    logger.error("Failed to get invoice", error)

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
        error: "Failed to get invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.patch("/:invoiceId", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const versionHeader = c.req.header("If-Match")
    if (!versionHeader) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header with current version is required for updates"
      )
    }

    const version = parseInt(versionHeader, 10)
    if (isNaN(version) || version < 1) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header must contain a valid positive integer version"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    if (existing.status !== "DRAFT") {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Cannot edit invoice in ${existing.status} status`
      )
    }

    const body = (await c.req.json()) as UpdateInvoiceRequest

    if (body.customerTin !== undefined) {
      assertValidCustomerTin(body.customerTin)
    }
    if (body.vatRate !== undefined) {
      assertValidVatRate(body.vatRate)
    }
    if (body.lineItems !== undefined) {
      assertValidLineItems(body.lineItems)
    }
    if (body.invoiceDate !== undefined && body.dueDate !== undefined) {
      assertValidDates(body.invoiceDate, body.dueDate)
    } else if (body.invoiceDate !== undefined) {
      assertValidDates(body.invoiceDate, existing.dueDate)
    } else if (body.dueDate !== undefined) {
      assertValidDates(existing.invoiceDate, body.dueDate)
    }

    const updated = await InvoiceService.update(
      invoiceId,
      body,
      version,
      currentUser
    )

    if (!updated) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Invoice has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logInvoiceUpdated(
      invoiceId,
      { ...existing, version: existing.version } as Record<string, unknown>,
      { ...updated, version: updated.version } as Record<string, unknown>,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice updated via API", {
      invoiceId,
      updatedBy: currentUser.userId,
    })

    return c.json({ success: true, data: updated })
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to update invoice", error)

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
        error: "Failed to update invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/validate", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    const errors: ValidationError[] = await InvoiceService.validate(invoiceId)

    if (errors.length > 0) {
      logger.warn("Invoice validation failed", {
        invoiceId,
        errorCount: errors.length,
      })

      return c.json(
        {
          success: false,
          errors,
          message: "Invoice validation failed",
        },
        422
      )
    }

    logger.info("Invoice validation passed", { invoiceId })

    return c.json({ success: true, data: existing })
  } catch (error) {
    logger.error("Failed to validate invoice", error)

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
        error: "Failed to validate invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/compute", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const versionHeader = c.req.header("If-Match")
    if (!versionHeader) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header with current version is required"
      )
    }

    const version = parseInt(versionHeader, 10)
    if (isNaN(version) || version < 1) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header must contain a valid positive integer version"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    const computed = await InvoiceService.computeVat(
      invoiceId,
      version,
      currentUser
    )
    if (!computed) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Invoice has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logInvoiceComputed(
      invoiceId,
      computed.outputVat,
      computed.grandTotal,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice VAT computed via API", {
      invoiceId,
      outputVat: computed.outputVat,
      grandTotal: computed.grandTotal,
    })

    return c.json({ success: true, data: computed })
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to compute invoice VAT", error)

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
        error: "Failed to compute invoice VAT",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/issue", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const versionHeader = c.req.header("If-Match")
    if (!versionHeader) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header with current version is required"
      )
    }

    const version = parseInt(versionHeader, 10)
    if (isNaN(version) || version < 1) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header must contain a valid positive integer version"
      )
    }

    const currentUser = c.get("user") as ContextUser

    let body: { invoiceNumber?: string } = {}
    try {
      body = (await c.req.json()) as { invoiceNumber?: string }
    } catch {
      // Body is optional
    }

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    const issued = await InvoiceService.issue(
      invoiceId,
      version,
      currentUser,
      body.invoiceNumber
    )
    if (!issued) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Invoice has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logInvoiceIssued(
      invoiceId,
      issued.invoiceNumber,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice issued via API", {
      invoiceId,
      issuedBy: currentUser.userId,
    })

    return c.json({ success: true, data: issued })
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to issue invoice", error)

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
        error: "Failed to issue invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/void", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const versionHeader = c.req.header("If-Match")
    if (!versionHeader) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header with current version is required"
      )
    }

    const version = parseInt(versionHeader, 10)
    if (isNaN(version) || version < 1) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "If-Match header must contain a valid positive integer version"
      )
    }

    const body = (await c.req.json()) as VoidInvoiceRequest

    validateRequiredFields(body, ["reason"])
    assertValidVoidReason(body.reason)

    const currentUser = c.get("user") as ContextUser

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    const voided = await InvoiceService.void(
      invoiceId,
      body.reason,
      version,
      currentUser
    )
    if (!voided) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Invoice has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logInvoiceVoided(
      invoiceId,
      body.reason,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice voided via API", {
      invoiceId,
      voidedBy: currentUser.userId,
    })

    return c.json({ success: true, data: voided })
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to void invoice", error)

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
        error: "Failed to void invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/classify", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    let payload: ClassifyInvoiceRequest = {}
    try {
      payload = (await c.req.json()) as ClassifyInvoiceRequest
    } catch {
      payload = {}
    }

    const currentUser = c.get("user") as ContextUser

    const response = await InvoiceService.classifyInvoice(
      invoiceId,
      payload,
      currentUser
    )

    if (response.status === "VALIDATION_FAILED") {
      logger.warn("Invoice VAT classification validation failed", {
        invoiceId,
        errorCount: response.validation_results.errors.length,
      })

      return c.json(response, 422)
    }

    logger.info("Invoice VAT classification succeeded", {
      invoiceId,
      totalAmountDue: response.summary_totals.total_amount_due,
    })

    return c.json(response, 200)
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to classify invoice VAT line items", error)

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
        status: "VALIDATION_FAILED",
        error: "Failed to classify invoice line items",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.post("/:invoiceId/payments", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const body = (await c.req.json()) as RecordPaymentRequest

    validateRequiredFields(body, ["paymentDate", "amount", "paymentMethod"])
    assertValidPaymentDate(body.paymentDate)
    assertValidPaymentAmount(body.amount)
    assertValidPaymentMethod(body.paymentMethod)
    if (body.ewtAmount !== undefined) {
      assertValidEwtAmount(body.ewtAmount)
    }
    if (body.ewtRate !== undefined) {
      assertValidEwtRate(body.ewtRate)
    }
    if (body.bir2307Status !== undefined) {
      assertValidBir2307Status(body.bir2307Status)
    }

    const currentUser = c.get("user") as ContextUser

    const result = await InvoiceService.recordPayment(
      invoiceId,
      body,
      currentUser
    )

    if (!result) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Invoice has been modified by another request. Please re-fetch and retry."
      )
    }

    await AuditService.logPaymentRecorded(
      result.payment.paymentId,
      invoiceId,
      result.payment.amount,
      result.payment.ewtAmount,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Invoice payment recorded via API", {
      invoiceId,
      paymentId: result.payment.paymentId,
      recordedBy: currentUser.userId,
      paymentStatus: result.invoice.paymentStatus,
    })

    return c.json(
      {
        success: true,
        data: { payment: result.payment, invoice: result.invoice },
      },
      201
    )
  } catch (error) {
    if (error instanceof PeriodLockedError) {
      throw error
    }

    logger.error("Failed to record invoice payment", error)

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
        error: "Failed to record invoice payment",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.get("/:invoiceId/payments", requireAuth, async (c) => {
  try {
    const invoiceId = c.req.param("invoiceId")

    if (!invoiceId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invoice ID is required")
    }

    const existing = await InvoiceService.getById(invoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    const payments = await InvoiceService.listPayments(invoiceId)

    return c.json({ success: true, data: { payments } })
  } catch (error) {
    logger.error("Failed to list invoice payments", error)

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
        error: "Failed to list invoice payments",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

invoices.get(
  "/:invoiceId/pdf",
  requireAuth,
  requirePermission("invoices:read"),
  async (c) => {
    try {
      const invoiceId = c.req.param("invoiceId")
      if (!invoiceId) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invoice ID is required"
        )
      }

      const invoice = await InvoiceService.getById(invoiceId)
      if (!invoice) {
        throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
      }

      if (invoice.status === "DRAFT") {
        throw new AppError(
          422,
          ErrorCode.INVOICE_NOT_ISSUED,
          "Cannot generate a PDF for a DRAFT invoice; issue the invoice first"
        )
      }

      const company = await CompanyProfileService.getActive()
      if (!company) {
        throw new AppError(
          422,
          ErrorCode.COMPANY_PROFILE_NOT_CONFIGURED,
          "Company profile is not configured. Create the company profile before generating invoice PDFs"
        )
      }

      const cachedVersions =
        await PdfStorageService.getCachedVersions(invoiceId)
      if (
        cachedVersions.invoiceVersion !== invoice.version ||
        cachedVersions.profileVersion !== company.version
      ) {
        const pdfBytes = await PdfGenerationService.generate({
          invoice,
          company,
        })
        await PdfStorageService.putGeneratedPdf(
          invoiceId,
          pdfBytes,
          invoice.version,
          company.version
        )
      }

      const fileName = `${invoice.invoiceNumber}.pdf`
      const { downloadUrl, expiresAt } =
        await PdfStorageService.createPresignedDownloadUrl(invoiceId, fileName)

      const currentUser = c.get("user") as ContextUser
      await AuditService.logInvoicePdfGenerated(
        invoiceId,
        invoice.invoiceNumber,
        currentUser.userId,
        currentUser.email
      )

      logger.info("Invoice PDF download URL issued", {
        invoiceId,
        issuedBy: currentUser.userId,
      })

      return c.json({
        success: true,
        data: {
          invoiceId,
          invoiceNumber: invoice.invoiceNumber,
          fileName,
          downloadUrl,
          expiresAt,
        },
      })
    } catch (error) {
      logger.error("Failed to generate invoice PDF", error)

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
          error: "Failed to generate invoice PDF",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

export default invoices
