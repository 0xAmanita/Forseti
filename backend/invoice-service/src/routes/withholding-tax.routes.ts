import { Hono } from "hono"
import { Bir2307Service } from "../services/bir2307.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  GenerateBir2307Request,
} from "../types"

const withholdingTaxRoutes = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /withholding-tax/2307
 * Generates BIR Form No. 2307 Certificate from a posted purchase invoice
 */
withholdingTaxRoutes.post("/2307", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as GenerateBir2307Request

    if (!body.purchaseInvoiceId) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "purchaseInvoiceId is required"
      )
    }

    const currentUser = c.get("user") as ContextUser
    const cert = await Bir2307Service.createCertificate(body, currentUser)

    logger.info("BIR Form 2307 Certificate generated", {
      certificateId: cert.certificateId,
      certificateNumber: cert.certificateNumber,
      purchaseInvoiceId: cert.purchaseInvoiceId,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: cert }, 201)
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to generate BIR Form 2307 certificate", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate BIR Form 2307 certificate"
    )
  }
})

/**
 * GET /withholding-tax/2307
 * Lists all generated BIR Form 2307 certificates
 */
withholdingTaxRoutes.get("/2307", requireAuth, async (c) => {
  try {
    const year = c.req.query("year")
    const quarter = c.req.query("quarter")
    const supplier =
      c.req.query("supplier") ||
      c.req.query("payeeName") ||
      c.req.query("supplierName")
    const certificateNumber = c.req.query("certificateNumber")
    const dateFrom = c.req.query("dateFrom") || c.req.query("periodFrom")
    const dateTo = c.req.query("dateTo") || c.req.query("periodTo")
    const limit = c.req.query("limit")

    const certificates = await Bir2307Service.listCertificates({
      year: year ? Number(year) : undefined,
      quarter: quarter ? Number(quarter) : undefined,
      supplier: supplier?.trim(),
      certificateNumber: certificateNumber?.trim(),
      dateFrom: dateFrom?.trim(),
      dateTo: dateTo?.trim(),
      limit: limit ? Number(limit) : undefined,
    })

    return c.json({ success: true, data: certificates })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to list BIR Form 2307 certificates", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to list BIR Form 2307 certificates"
    )
  }
})

/**
 * GET /withholding-tax/2307/eligible-invoices
 * Lists posted purchase invoices eligible for 2307 generation
 */
withholdingTaxRoutes.get("/2307/eligible-invoices", requireAuth, async (c) => {
  try {
    const eligibleInvoices = await Bir2307Service.listEligiblePurchaseInvoices()
    return c.json({ success: true, data: eligibleInvoices })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to list eligible purchase invoices for 2307", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to list eligible purchase invoices"
    )
  }
})

/**
 * GET /withholding-tax/2307/:id
 * Retrieves single BIR Form 2307 certificate details by ID
 */
withholdingTaxRoutes.get("/2307/:id", requireAuth, async (c) => {
  try {
    const certificateId = c.req.param("id")
    const cert = await Bir2307Service.getCertificateById(certificateId)

    if (!cert) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `BIR Form 2307 certificate '${certificateId}' not found`
      )
    }

    return c.json({ success: true, data: cert })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to get BIR Form 2307 certificate", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to get BIR Form 2307 certificate"
    )
  }
})

/**
 * GET /withholding-tax/2307/:id/html
 * Serves printable HTML view of BIR Form No. 2307 document
 */
withholdingTaxRoutes.get("/2307/:id/html", requireAuth, async (c) => {
  try {
    const certificateId = c.req.param("id")
    const html = await Bir2307Service.generateHtmlPayload(certificateId)

    return c.html(html)
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error rendering BIR Form 2307 HTML", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to render BIR Form 2307 HTML"
    )
  }
})

/**
 * GET /withholding-tax/2307/:id/pdf
 * Serves filled-out official BIR Form No. 2307 PDF document using pdf-lib
 */
withholdingTaxRoutes.get("/2307/:id/pdf", requireAuth, async (c) => {
  try {
    const certificateId = c.req.param("id")
    const { buffer, cert } =
      await Bir2307Service.generatePdfPayload(certificateId)

    const pdfBase64 = buffer.toString("base64")
    return c.json({
      success: true,
      data: {
        certificateId,
        certificateNumber: cert.certificateNumber,
        filename: `BIR_Form_2307_${cert.certificateNumber}.pdf`,
        contentType: "application/pdf",
        pdfBase64,
      },
    })
  } catch (error: unknown) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Error generating BIR Form 2307 PDF", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to generate BIR Form 2307 PDF"
    )
  }
})

export default withholdingTaxRoutes
