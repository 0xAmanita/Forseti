import { Hono } from "hono"
import { ProfileService } from "../services/profile.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidTIN,
  assertValidRdoCode,
  assertValidTaxType,
  assertValidClassification,
  assertValidEmail,
  assertValidContactNumber,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  CreateProfileRequest,
  UpdateProfileRequest,
} from "../types"

const profiles = new Hono<{ Variables: HonoVariables }>()

profiles.post("/", requireAuth, async (c) => {
  try {
    const existing = await ProfileService.getActiveProfile()
    if (existing) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "A seller profile already exists. Multiple company profiles are not permitted."
      )
    }

    const body = (await c.req.json()) as CreateProfileRequest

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
    assertValidEmail(body.email)
    assertValidContactNumber(body.contactNumber)

    const currentUser = c.get("user") as ContextUser

    const profile = await ProfileService.create(body, currentUser)

    AuditService.logProfileCreated(
      profile.profileId,
      profile.registeredName,
      profile.tin,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Profile created via API", {
      profileId: profile.profileId,
      createdBy: currentUser.userId,
    })

    return c.json({ success: true, data: profile }, 201)
  } catch (error) {
    logger.error("Failed to create profile", error)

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
        error: "Failed to create profile",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

profiles.get("/active", requireAuth, async (c) => {
  try {
    const profile = await ProfileService.getActiveProfile()

    if (!profile) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Profile not found")
    }

    return c.json({ success: true, data: profile })
  } catch (error) {
    logger.error("Failed to get active profile", error)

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
        error: "Failed to get active profile",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

profiles.get("/:profileId", requireAuth, async (c) => {
  try {
    const profileId = c.req.param("profileId")

    if (!profileId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Profile ID is required")
    }

    const profile = await ProfileService.getById(profileId)

    if (!profile) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Profile not found")
    }

    return c.json({ success: true, data: profile })
  } catch (error) {
    logger.error("Failed to get profile", error)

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
        error: "Failed to get profile",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

profiles.patch("/:profileId", requireAuth, async (c) => {
  try {
    const profileId = c.req.param("profileId")

    if (!profileId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Profile ID is required")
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

    const existing = await ProfileService.getById(profileId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Profile not found")
    }

    const body = (await c.req.json()) as UpdateProfileRequest

    if (body.taxType !== undefined) {
      assertValidTaxType(body.taxType)
    }
    if (body.taxpayerClassification !== undefined) {
      assertValidClassification(body.taxpayerClassification)
    }
    if (body.email !== undefined) {
      assertValidEmail(body.email)
    }
    if (body.contactNumber !== undefined) {
      assertValidContactNumber(body.contactNumber)
    }

    const updated = await ProfileService.update(
      profileId,
      body,
      version,
      currentUser
    )

    if (!updated) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Profile has been modified by another request. Please re-fetch and retry."
      )
    }

    AuditService.logProfileUpdated(
      profileId,
      { ...existing, version: existing.version } as Record<string, unknown>,
      { ...updated, version: updated.version } as Record<string, unknown>,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Profile updated via API", {
      profileId,
      updatedBy: currentUser.userId,
    })

    return c.json({ success: true, data: updated })
  } catch (error) {
    logger.error("Failed to update profile", error)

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
        error: "Failed to update profile",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default profiles
