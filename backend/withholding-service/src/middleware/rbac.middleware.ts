/**
 * RBAC Middleware
 * Permission-based access control, scoped to this service's own three routes
 */

import { Context, Next } from "hono"
import { logger } from "../utils/logger"
import {
  ErrorCode,
  ContextUser,
  HonoVariables,
  WithholdingPermission,
  ROLE_PERMISSIONS,
} from "../types"

/**
 * Require a specific withholding permission
 */
export const requirePermission = (permission: WithholdingPermission) => {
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

    const allowed = ROLE_PERMISSIONS[user.role]?.includes(permission)

    if (!allowed) {
      logger.warn("Permission check failed", {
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
