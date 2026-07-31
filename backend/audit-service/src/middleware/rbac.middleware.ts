/**
 * Role-Based Access Control (RBAC) Middleware for Audit Service
 *
 * Enforces fine-grained permission checks against the authenticated user context.
 */

import { Context, Next } from "hono"
import { logger } from "../utils/logger"
import { hasPermission } from "../utils/permissions"
import { Permission, ErrorCode, ContextUser, HonoVariables } from "../types"

/**
 * Middleware factory demanding a specific permission (e.g., 'audit:read')
 */
export const requirePermission = (permission: Permission) => {
  return async (c: Context<{ Variables: HonoVariables }>, next: Next) => {
    const user = c.get("user") as ContextUser

    // Ensure user was populated by prior requireAuth middleware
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

    // Verify permission against user's assigned role
    if (!hasPermission(user.role, permission)) {
      logger.warn("Permission check failed in audit-service", {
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
