/**
 * Attachment Routes
 * Pre-signed uploads, confirmation, and multi-entity listing
 */

import { Hono } from "hono"
import { v4 as uuidv4 } from "uuid"
import { buildAttachmentS3Key } from "@ph-tax/shared"
import { AttachmentService } from "../services/attachment.service"
import { StorageService } from "../services/storage.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import { config } from "../utils/config"
import {
  validateRequiredFields,
  assertValidEntityType,
  assertValidEntityId,
  assertValidContentType,
  assertValidFileSize,
  getCurrentTimestamp,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  UploadUrlRequest,
} from "../types"

const attachments = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /attachments/upload-url
 * Generate a pre-signed S3 upload URL and create the PENDING record
 */
attachments.post("/upload-url", requireAuth, async (c) => {
  try {
    const body = (await c.req.json()) as UploadUrlRequest
    const {
      entityType,
      entityId,
      fileName,
      contentType,
      fileSizeBytes,
      contentMD5,
    } = body

    validateRequiredFields(body, [
      "entityType",
      "entityId",
      "fileName",
      "contentType",
      "fileSizeBytes",
    ])
    assertValidEntityType(entityType)
    assertValidEntityId(entityId)
    assertValidContentType(contentType)
    assertValidFileSize(fileSizeBytes)

    const currentUser = c.get("user") as ContextUser
    const attachmentId = uuidv4()
    const s3Key = buildAttachmentS3Key({
      entityType,
      entityId,
      attachmentId,
      fileName,
    })
    const createdAt = getCurrentTimestamp()

    await AttachmentService.createPendingAttachment({
      attachmentId,
      entityType,
      entityId,
      fileName,
      contentType,
      fileSizeBytes,
      s3Bucket: config.get("ATTACHMENTS_BUCKET"),
      s3Key,
      uploadedBy: currentUser.userId,
      uploadedByEmail: currentUser.email,
      createdAt,
    })

    const { uploadUrl, expiresAt } =
      await StorageService.createPresignedUploadUrl(
        s3Key,
        contentType,
        contentMD5
      )

    await AuditService.logUploadUrlCreated(
      attachmentId,
      entityType,
      entityId,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Attachment upload URL generated", {
      attachmentId,
      entityType,
      entityId,
      uploadedBy: currentUser.userId,
    })

    return c.json(
      {
        success: true,
        data: { attachmentId, uploadUrl, s3Key, expiresAt },
      },
      201
    )
  } catch (error) {
    logger.error("Failed to generate attachment upload URL", error)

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
        error: "Failed to generate upload URL",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /attachments/:attachmentId/confirm
 * Confirm a completed upload after verifying the object actually landed in S3
 */
attachments.post("/:attachmentId/confirm", requireAuth, async (c) => {
  try {
    const attachmentId = c.req.param("attachmentId")
    if (!attachmentId) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Attachment ID is required"
      )
    }

    const currentUser = c.get("user") as ContextUser

    const attachment = await AttachmentService.getAttachmentById(attachmentId)
    if (!attachment) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Attachment not found")
    }

    const isOwner = attachment.uploadedBy === currentUser.userId
    const isAdmin = currentUser.role === "Admin"
    if (!isOwner && !isAdmin) {
      throw new AppError(
        403,
        ErrorCode.FORBIDDEN,
        "Only the uploader or an admin can confirm this attachment"
      )
    }

    if (attachment.status !== "PENDING") {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        `Attachment is already ${attachment.status.toLowerCase()}`
      )
    }

    const uploaded = await StorageService.objectExists(attachment.s3Key)
    if (!uploaded) {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Uploaded file was not found in storage"
      )
    }

    const confirmedAt = getCurrentTimestamp()
    const updated = await AttachmentService.confirmAttachment(
      attachmentId,
      confirmedAt
    )

    if (!updated) {
      throw new AppError(
        409,
        ErrorCode.CONFLICT,
        "Attachment status changed before it could be confirmed"
      )
    }

    await AuditService.logConfirmed(
      attachmentId,
      attachment.entityType,
      attachment.entityId,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Attachment confirmed", {
      attachmentId,
      confirmedBy: currentUser.userId,
    })

    return c.json({
      success: true,
      data: {
        attachmentId,
        status: updated.status,
        confirmedAt: updated.confirmedAt,
      },
    })
  } catch (error) {
    logger.error("Failed to confirm attachment", error)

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
        error: "Failed to confirm attachment",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * GET /attachments?entityType=&entityId=&includePending=
 * List attachments for an entity. Confirmed only by default - unconfirmed
 * (PENDING/ARCHIVED) rows are hidden unless the caller is the uploader or
 * an admin explicitly opts in via includePending=true.
 */
attachments.get("/", requireAuth, async (c) => {
  try {
    const entityType = c.req.query("entityType")
    const entityId = c.req.query("entityId")
    const includePending = c.req.query("includePending") === "true"

    if (!entityType || !entityId) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "entityType and entityId are both required"
      )
    }

    assertValidEntityType(entityType)
    assertValidEntityId(entityId)

    const currentUser = c.get("user") as ContextUser

    const items = await AttachmentService.listByEntity({
      entityType,
      entityId,
      includePending,
      requesterId: currentUser.userId,
      isAdmin: currentUser.role === "Admin",
    })

    return c.json({
      success: true,
      data: { attachments: items },
    })
  } catch (error) {
    logger.error("Failed to list attachments", error)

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
        error: "Failed to list attachments",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default attachments
