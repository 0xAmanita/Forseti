import { Hono } from "hono"
import { CompanyService } from "../services/company.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidTIN,
  assertValidRdoCode,
  assertValidTaxType,
  assertValidClassification,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  CreateCompanyRequest,
  UpdateCompanyRequest,
} from "../types"

const companies = new Hono<{ Variables: HonoVariables }>()

companies.post("/", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as CreateCompanyRequest

    validateRequiredFields(body, [
      "registeredName",
      "tin",
      "rdoCode",
      "registeredAddress",
      "lineOfBusiness",
      "taxType",
      "taxpayerClassification",
    ])

    assertValidTIN(body.tin)
    assertValidRdoCode(body.rdoCode)
    assertValidTaxType(body.taxType)
    assertValidClassification(body.taxpayerClassification)

    const currentUser = c.get("user") as ContextUser

    const company = await CompanyService.create(body, currentUser)

    AuditService.logCompanyCreated(
      company.companyId,
      company.registeredName,
      company.tin,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Company created via API", {
      companyId: company.companyId,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: company }, 201)
  } catch (error) {
    logger.error("Failed to create company", error)

    if (error instanceof AppError) {
      return c.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        error.statusCode
      )
    }

    return c.json(
      { success: false, error: "Failed to create company", code: ErrorCode.INTERNAL_ERROR },
      500 as const
    )
  }
})

companies.get("/:companyId", requireAuth, async (c) => {
  try {
    const companyId = c.req.param("companyId")

    if (!companyId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Company ID is required")
    }

    const company = await CompanyService.getById(companyId)

    if (!company) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Company not found")
    }

    return c.json({ success: true, data: company })
  } catch (error) {
    logger.error("Failed to get company", error)

    if (error instanceof AppError) {
      return c.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        error.statusCode
      )
    }

    return c.json(
      { success: false, error: "Failed to get company", code: ErrorCode.INTERNAL_ERROR },
      500 as const
    )
  }
})

companies.patch("/:companyId", requireAuth, async (c) => {
  try {
    const companyId = c.req.param("companyId")

    if (!companyId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Company ID is required")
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

    const existing = await CompanyService.getById(companyId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Company not found")
    }

    const body = (await c.req.json()) as UpdateCompanyRequest

    if (body.taxType !== undefined) {
      assertValidTaxType(body.taxType)
    }
    if (body.taxpayerClassification !== undefined) {
      assertValidClassification(body.taxpayerClassification)
    }

    const updated = await CompanyService.update(companyId, body, version, currentUser)

    if (!updated) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Company has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logCompanyUpdated(
      companyId,
      { ...existing, version: existing.version } as Record<string, unknown>,
      { ...updated, version: updated.version } as Record<string, unknown>,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Company updated via API", {
      companyId,
      updatedBy: currentUser.userId,
    })

    return c.json({ success: true, data: updated })
  } catch (error) {
    logger.error("Failed to update company", error)

    if (error instanceof AppError) {
      return c.json(
        { success: false, error: error.message, code: error.code, details: error.details },
        error.statusCode
      )
    }

    return c.json(
      { success: false, error: "Failed to update company", code: ErrorCode.INTERNAL_ERROR },
      500 as const
    )
  }
})

export default companies
