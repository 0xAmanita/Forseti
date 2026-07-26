import { Hono } from "hono"
import { requireAuth } from "../../../auth-service/src/middleware/auth.middleware"
import { requirePermission } from "../../../auth-service/src/middleware/rbac.middleware"
import { AuditService } from "../services/audit.service"
import { logger } from "../../../auth-service/src/utils/logger"
import {
  AppError,
  ErrorCode,
  HonoVariables,
} from "../../../auth-service/src/types"

const audit = new Hono<{ Variables: HonoVariables }>()

/**
 * GET /audit-log
 * List and query audit logs with pagination and filters.
 * Restricted to users with 'audit:read' permission (Admin and Accountant).
 */
audit.get("/", requireAuth, requirePermission("audit:read"), async (c) => {
  try {
    const actorId = c.req.query("actorId")
    const eventType = c.req.query("eventType")
    const resource = c.req.query("resource")
    const entityId = c.req.query("entityId")
    const startDate = c.req.query("startDate")
    const endDate = c.req.query("endDate")
    const limitQuery = c.req.query("limit")
    const nextToken = c.req.query("nextToken")

    // Parse limit
    let limit = 50
    if (limitQuery) {
      const parsedLimit = parseInt(limitQuery, 10)
      if (!isNaN(parsedLimit) && parsedLimit > 0) {
        limit = Math.min(parsedLimit, 100) // Cap at 100 max
      } else {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Limit must be a positive integer"
        )
      }
    }

    // Decode pagination token (nextToken)
    let exclusiveStartKey: Record<string, any> | undefined
    if (nextToken) {
      try {
        exclusiveStartKey = JSON.parse(
          Buffer.from(nextToken, "base64").toString("utf-8")
        )
      } catch (error) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Invalid pagination token (nextToken)"
        )
      }
    }

    // Query audit logs
    const result = await AuditService.listAuditLogs({
      actorId,
      eventType,
      resource,
      entityId,
      startDate,
      endDate,
      limit,
      exclusiveStartKey,
    })

    // Encode lastEvaluatedKey to nextToken
    let nextTokenResponse: string | undefined
    if (result.lastEvaluatedKey) {
      nextTokenResponse = Buffer.from(
        JSON.stringify(result.lastEvaluatedKey)
      ).toString("base64")
    }

    logger.info("Audit logs retrieved", {
      count: result.items.length,
      hasMore: !!nextTokenResponse,
      actorId: c.get("userId"),
    })

    return c.json({
      success: true,
      data: {
        items: result.items,
        nextToken: nextTokenResponse,
      },
    })
  } catch (error: any) {
    if (error instanceof AppError) {
      throw error
    }

    logger.error("Failed to query audit logs in controller", error)
    throw new AppError(
      500,
      ErrorCode.INTERNAL_ERROR,
      "Failed to retrieve audit logs"
    )
  }
})

export default audit
