import { Hono } from "hono"
import { PurchaseInvoiceService } from "../services/purchase-invoice.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidSupplierTin,
  assertValidPurchaseLineItems,
  assertValidDates,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  CreatePurchaseInvoiceRequest,
  UpdatePurchaseInvoiceRequest,
  ListPurchaseInvoicesQuery,
} from "../types"

const purchaseInvoices = new Hono<{ Variables: HonoVariables }>()

purchaseInvoices.post("/", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as CreatePurchaseInvoiceRequest

    validateRequiredFields(body, [
      "supplierId",
      "supplierInvoiceNumber",
      "supplierTin",
      "lineItems",
      "invoiceDate",
      "dueDate",
    ])

    assertValidSupplierTin(body.supplierTin)
    assertValidPurchaseLineItems(body.lineItems)
    assertValidDates(body.invoiceDate, body.dueDate)

    const currentUser = c.get("user") as ContextUser

    const purchaseInvoice = await PurchaseInvoiceService.create(
      body,
      currentUser
    )

    logger.info("Purchase invoice created via API", {
      purchaseInvoiceId: purchaseInvoice.purchaseInvoiceId,
      supplierInvoiceNumber: purchaseInvoice.supplierInvoiceNumber,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: purchaseInvoice }, 201)
  } catch (error) {
    logger.error("Failed to create purchase invoice", error)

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
        error: "Failed to create purchase invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

purchaseInvoices.get("/", requireAuth, async (c) => {
  try {
    const query: ListPurchaseInvoicesQuery = {
      supplierId: c.req.query("supplierId"),
      invoiceNumber: c.req.query("invoiceNumber"),
      status: c.req.query("status") as ListPurchaseInvoicesQuery["status"],
      limit: c.req.query("limit")
        ? parseInt(c.req.query("limit")!, 10)
        : undefined,
    }

    const result = await PurchaseInvoiceService.search(query)

    return c.json(
      {
        success: true,
        data: result.items,
        count: result.count,
      },
      200
    )
  } catch (error) {
    logger.error("Failed to search purchase invoices", error)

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
        error: "Failed to search purchase invoices",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

purchaseInvoices.get("/:id", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")

    if (!id) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Purchase invoice ID is required"
      )
    }

    const purchaseInvoice = await PurchaseInvoiceService.getById(id)

    if (!purchaseInvoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    return c.json({ success: true, data: purchaseInvoice }, 200)
  } catch (error) {
    logger.error("Failed to retrieve purchase invoice", error)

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
        error: "Failed to retrieve purchase invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

purchaseInvoices.patch("/:id", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")
    const body = (await c.req.json()) as UpdatePurchaseInvoiceRequest

    if (!id) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Purchase invoice ID is required"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const updatedInvoice = await PurchaseInvoiceService.update(
      id,
      body,
      currentUser
    )

    logger.info("Purchase invoice updated via API", {
      purchaseInvoiceId: id,
      updatedBy: currentUser.userId,
      status: updatedInvoice.status,
    })

    return c.json({ success: true, data: updatedInvoice }, 200)
  } catch (error) {
    logger.error("Failed to update purchase invoice", error)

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
        error: "Failed to update purchase invoice",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

purchaseInvoices.post("/:id/compute-ewt", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")

    if (!id) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Purchase invoice ID is required"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const result = await PurchaseInvoiceService.computeEwt(id, currentUser)

    logger.info("Purchase invoice EWT computed via API", {
      purchaseInvoiceId: id,
      atcCode: result.atcCode,
      atcSource: result.atcSource,
      withholdingAmount: result.withholdingAmount,
      computedBy: currentUser.userId,
    })

    return c.json({ success: true, data: result }, 200)
  } catch (error) {
    logger.error("Failed to compute purchase invoice EWT", error)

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
        error: "Failed to compute purchase invoice EWT",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

purchaseInvoices.post("/:id/validate-vat", requireAuth, async (c) => {
  try {
    const id = c.req.param("id")

    if (!id) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Purchase invoice ID is required"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const result = await PurchaseInvoiceService.validateVat(id, currentUser)

    logger.info("Purchase invoice Input VAT validated via API", {
      purchaseInvoiceId: id,
      isValid: result.isValid,
      claimableInputVat: result.totalClaimableInputVat,
      nonClaimableInputVat: result.totalNonClaimableInputVat,
      validatedBy: currentUser.userId,
    })

    return c.json({ success: true, data: result }, 200)
  } catch (error) {
    logger.error("Failed to validate purchase invoice VAT", error)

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
        error: "Failed to validate purchase invoice VAT",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default purchaseInvoices
