/**
 * Supplier API Routes
 *
 * REST Endpoints:
 * - POST /suppliers (Create supplier, requires suppliers:write)
 * - GET /suppliers (Search/List suppliers, requires suppliers:read)
 * - GET /suppliers/:id (Get supplier by ID, requires suppliers:read)
 * - PATCH /suppliers/:id (Update supplier, requires suppliers:write)
 */

import { Hono } from "hono"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { SupplierService } from "../services/supplier.service"
import { AuditService } from "../services/audit.service"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, HonoVariables } from "../types"

const suppliers = new Hono<{ Variables: HonoVariables }>()

/**
 * POST /suppliers
 * Create a new supplier master record
 */
suppliers.post(
  "/",
  requireAuth,
  requirePermission("suppliers:write"),
  async (c) => {
    try {
      const body = await c.req.json()
      const userId = c.get("userId")
      const userEmail = c.get("email")
      const userRole = c.get("role")

      const supplier = await SupplierService.createSupplier(body, userId)

      // Audit log event
      await AuditService.logEvent({
        entityId: supplier.supplierId,
        eventType: "SUPPLIER_CREATED",
        actorId: userId,
        actorEmail: userEmail,
        actorRole: userRole,
        action: "POST /suppliers",
        resource: `/suppliers/${supplier.supplierId}`,
        afterState: supplier,
        success: true,
        metadata: {
          supplierName: supplier.name,
          tin: supplier.tin,
          missingTin: supplier.missingTin,
        },
      })

      return c.json(
        {
          success: true,
          data: supplier,
        },
        201 as const
      )
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error
      }

      logger.error("Error creating supplier in route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to create supplier record"
      )
    }
  }
)

/**
 * GET /suppliers
 * List and search suppliers by name, TIN, missing TIN status, or active status
 */
suppliers.get(
  "/",
  requireAuth,
  requirePermission("suppliers:read"),
  async (c) => {
    try {
      const name = c.req.query("name")
      const tin = c.req.query("tin")
      const missingTinQuery = c.req.query("missingTin")
      const isActiveQuery = c.req.query("isActive")
      const limitQuery = c.req.query("limit")
      const nextToken = c.req.query("nextToken")

      let missingTin: boolean | undefined
      if (missingTinQuery !== undefined) {
        missingTin = missingTinQuery.toLowerCase() === "true"
      }

      let isActive: boolean | undefined
      if (isActiveQuery !== undefined) {
        isActive = isActiveQuery.toLowerCase() === "true"
      }

      let limit = 50
      if (limitQuery) {
        const parsed = parseInt(limitQuery, 10)
        if (!isNaN(parsed) && parsed > 0) {
          limit = Math.min(parsed, 100)
        } else {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Limit must be a positive integer"
          )
        }
      }

      let exclusiveStartKey: Record<string, unknown> | undefined
      if (nextToken) {
        try {
          exclusiveStartKey = JSON.parse(
            Buffer.from(nextToken, "base64").toString("utf-8")
          )
        } catch {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Invalid pagination token (nextToken)"
          )
        }
      }

      const result = await SupplierService.listSuppliers({
        name,
        tin,
        missingTin,
        isActive,
        limit,
        exclusiveStartKey,
      })

      return c.json({
        success: true,
        data: {
          items: result.items,
          nextToken: result.nextToken,
        },
      })
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error
      }

      logger.error("Error listing suppliers in route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to list suppliers"
      )
    }
  }
)

/**
 * GET /suppliers/:id
 * Get single supplier record details by ID
 */
suppliers.get(
  "/:id",
  requireAuth,
  requirePermission("suppliers:read"),
  async (c) => {
    try {
      const id = c.req.param("id")
      const supplier = await SupplierService.getSupplier(id)

      if (!supplier) {
        throw new AppError(
          404,
          ErrorCode.NOT_FOUND,
          `Supplier with ID '${id}' not found`
        )
      }

      return c.json({
        success: true,
        data: supplier,
      })
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error
      }

      logger.error("Error getting supplier in route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to retrieve supplier details"
      )
    }
  }
)

/**
 * PATCH /suppliers/:id
 * Update supplier details with optimistic locking check
 */
suppliers.patch(
  "/:id",
  requireAuth,
  requirePermission("suppliers:write"),
  async (c) => {
    try {
      const id = c.req.param("id")
      const body = await c.req.json()
      const userId = c.get("userId")
      const userEmail = c.get("email")
      const userRole = c.get("role")

      // Read expected version from If-Match header if present
      const ifMatchHeader = c.req.header("If-Match")
      let expectedVersion: number | undefined
      if (ifMatchHeader) {
        expectedVersion = parseInt(ifMatchHeader, 10)
      } else if (body.version !== undefined) {
        expectedVersion = body.version
      }

      const previousState = await SupplierService.getSupplier(id)

      const updatedSupplier = await SupplierService.updateSupplier(
        id,
        body,
        userId,
        expectedVersion
      )

      // Audit log event
      await AuditService.logEvent({
        entityId: id,
        eventType: "SUPPLIER_UPDATED",
        actorId: userId,
        actorEmail: userEmail,
        actorRole: userRole,
        action: "PATCH /suppliers/:id",
        resource: `/suppliers/${id}`,
        beforeState: previousState || undefined,
        afterState: updatedSupplier,
        success: true,
        metadata: {
          previousVersion: previousState?.version,
          newVersion: updatedSupplier.version,
          isActive: updatedSupplier.isActive,
        },
      })

      return c.json({
        success: true,
        data: updatedSupplier,
      })
    } catch (error: unknown) {
      if (error instanceof AppError) {
        throw error
      }

      logger.error("Error updating supplier in route", error)
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to update supplier record"
      )
    }
  }
)

export default suppliers
