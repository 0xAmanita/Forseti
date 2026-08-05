/**
 * Customer Routes
 * Create, retrieve, search, and update customer master data (MD-01)
 */

import { Hono } from "hono"
import { CustomerService } from "../services/customer.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { requirePermission } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidCustomerName,
  assertValidEmail,
  assertValidPhone,
  assertMaxLength,
} from "../utils/validators"
import { parseLimit } from "../utils/pagination"
import {
  AppError,
  ErrorCode,
  ContextUser,
  HonoVariables,
  CreateCustomerRequest,
  UpdateCustomerRequest,
} from "../types"

const customers = new Hono<{ Variables: HonoVariables }>()

/** Shared optional-field length/format checks for POST body and PATCH body. */
function assertValidOptionalFields(
  body: CreateCustomerRequest | UpdateCustomerRequest
): void {
  if (body.registeredAddress !== undefined) {
    assertMaxLength(body.registeredAddress, 500, "registeredAddress")
  }
  if (body.businessStyle !== undefined) {
    assertMaxLength(body.businessStyle, 255, "businessStyle")
  }
  if (body.contactPerson !== undefined) {
    assertMaxLength(body.contactPerson, 255, "contactPerson")
  }
  if (body.email !== undefined) {
    assertValidEmail(body.email)
  }
  if (body.phone !== undefined) {
    assertValidPhone(body.phone)
  }
}

/**
 * POST /customers
 * Body: { customerName, tin?, registeredAddress?, businessStyle?, email?, phone?, contactPerson? }
 *
 * TIN format is validated inside CustomerService.create (it also decides
 * the missingTinFlag), not here - this route only validates request-shape
 * concerns (required fields, string lengths, email/phone format).
 */
customers.post(
  "/",
  requireAuth,
  requirePermission("customers:write"),
  async (c) => {
    try {
      const body = (await c.req.json()) as CreateCustomerRequest

      validateRequiredFields(body, ["customerName"])
      assertValidCustomerName(body.customerName)
      assertValidOptionalFields(body)

      const currentUser = c.get("user") as ContextUser

      const customer = await CustomerService.create(body, currentUser)

      await AuditService.logCustomerCreated(
        customer,
        currentUser.userId,
        currentUser.email
      )

      logger.info("Customer created via API", {
        customerId: customer.customerId,
        createdBy: currentUser.userId,
      })

      return c.json({ success: true, data: customer }, 201)
    } catch (error) {
      logger.error("Failed to create customer", error)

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
          error: "Failed to create customer",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * GET /customers?search=&missingTin=&limit=&cursor=
 *
 * A single Query against whichever GSI the filters call for - see
 * CustomerService.list / SPECIFICATIONS.md §3. Empty results are `200`
 * with `items: []`, never `404` - a query with no matches isn't a missing
 * resource.
 */
customers.get(
  "/",
  requireAuth,
  requirePermission("customers:read"),
  async (c) => {
    try {
      const searchParam = c.req.query("search")
      const missingTinParam = c.req.query("missingTin")

      let missingTin: boolean | undefined
      if (missingTinParam !== undefined) {
        if (missingTinParam !== "true" && missingTinParam !== "false") {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "missingTin must be 'true' or 'false'",
            { field: "missingTin", value: missingTinParam }
          )
        }
        missingTin = missingTinParam === "true"
      }

      const limit = parseLimit(c.req.query("limit"))
      const cursorParam = c.req.query("cursor")

      const result = await CustomerService.list({
        ...(searchParam !== undefined ? { search: searchParam } : {}),
        ...(missingTin !== undefined ? { missingTin } : {}),
        limit,
        ...(cursorParam !== undefined ? { cursor: cursorParam } : {}),
      })

      return c.json({ success: true, data: result })
    } catch (error) {
      logger.error("Failed to list customers", error)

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
          error: "Failed to list customers",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * GET /customers/:customerId
 */
customers.get(
  "/:customerId",
  requireAuth,
  requirePermission("customers:read"),
  async (c) => {
    try {
      const customerId = c.req.param("customerId")

      if (!customerId) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Customer ID is required"
        )
      }

      const customer = await CustomerService.getById(customerId)

      if (!customer) {
        throw new AppError(404, ErrorCode.NOT_FOUND, "Customer not found")
      }

      return c.json({ success: true, data: customer })
    } catch (error) {
      logger.error("Failed to get customer", error)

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
          error: "Failed to get customer",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

/**
 * PATCH /customers/:customerId
 * Header: If-Match: <current version> (required, optimistic locking)
 * Body: any subset of CreateCustomerRequest's fields; `tin: null | ""`
 * explicitly clears the TIN (handled inside CustomerService.update).
 */
customers.patch(
  "/:customerId",
  requireAuth,
  requirePermission("customers:write"),
  async (c) => {
    try {
      const customerId = c.req.param("customerId")

      if (!customerId) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "Customer ID is required"
        )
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

      const existing = await CustomerService.getById(customerId)
      if (!existing) {
        throw new AppError(404, ErrorCode.NOT_FOUND, "Customer not found")
      }

      const body = (await c.req.json()) as UpdateCustomerRequest

      if (body.customerName !== undefined) {
        assertValidCustomerName(body.customerName)
      }
      assertValidOptionalFields(body)

      const updated = await CustomerService.update(
        customerId,
        body,
        version,
        currentUser
      )

      if (!updated) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          "Customer has been modified by another request. Please re-fetch and retry."
        )
      }

      await AuditService.logCustomerUpdated(
        customerId,
        { ...existing, version: existing.version } as Record<string, unknown>,
        { ...updated, version: updated.version } as Record<string, unknown>,
        currentUser.userId,
        currentUser.email
      )

      logger.info("Customer updated via API", {
        customerId,
        updatedBy: currentUser.userId,
      })

      return c.json({ success: true, data: updated })
    } catch (error) {
      logger.error("Failed to update customer", error)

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
          error: "Failed to update customer",
          code: ErrorCode.INTERNAL_ERROR,
        },
        500 as const
      )
    }
  }
)

export default customers
