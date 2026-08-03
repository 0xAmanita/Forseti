/**
 * Role-Based Access Control Middleware for Supplier Service
 */

import { Context, Next } from "hono"
import { logger } from "../utils/logger"
import { hasPermission } from "../utils/permissions"
import { Permission, ErrorCode, ContextUser, HonoVariables } from "../types"

export const requirePermission = (permission: Permission) => {
  return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
    const user = c.get("user") as ContextUser

    if (!user) {
      return c.json(
        {
          success: false,
          error: "Authentication required",
          code: ErrorCode.UNAUTHORIZED,
        },
        401 as const
      )
    }

    if (!hasPermission(user.role, permission)) {
      logger.warn("Permission check failed in supplier-service", {
        userId: user.userId,
        userRole: user.role,
        requiredPermission: permission,
      })

      return c.json(
        {
          success: false,
          error: "Insufficient permissions",
          code: ErrorCode.FORBIDDEN,
          details: { required: permission },
        },
        403 as const
      )
    }

    return await next()
  }
}
