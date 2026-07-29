/**
 * Authentication Middleware
 * JWT token verification using AWS JWT Verify (Cognito)
 */

import { Context, Next } from "hono"
import { CognitoJwtVerifier } from "aws-jwt-verify"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  ErrorCode,
  JWTPayload,
  ContextUser,
  UserRole,
  HonoVariables,
} from "../types"

// Create JWT verifier singleton
const verifier = CognitoJwtVerifier.create({
  userPoolId: config.get("USER_POOL_ID"),
  tokenUse: "id",
  clientId: config.get("CLIENT_ID"),
})

/**
 * Authentication middleware - validates Cognito ID token
 */
export const requireAuth = async (
  c: Context<{ Variables: HonoVariables }>,
  next: Next
) => {
  const authHeader = c.req.header("Authorization")

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return c.json(
      {
        success: false,
        error: "Missing or invalid authorization header",
        code: ErrorCode.UNAUTHORIZED,
      },
      401 as const
    )
  }

  const token = authHeader.substring(7)

  try {
    const payload = (await verifier.verify(token)) as unknown as JWTPayload

    const userId = payload.sub
    const email = payload.email
    const groups = payload["cognito:groups"] || []
    const role = (groups[0] as UserRole) || "ReadOnly"

    const contextUser: ContextUser = { userId, email, groups, role }

    c.set("user", contextUser)
    c.set("userId", userId)
    c.set("email", email)
    c.set("role", role)
    c.set("groups", groups)

    logger.debug("User authenticated", { userId, email, role })

    return await next()
  } catch (error) {
    logger.error("Token verification failed", error)

    return c.json(
      {
        success: false,
        error: "Invalid or expired token",
        code: ErrorCode.UNAUTHORIZED,
      },
      401 as const
    )
  }
}

/**
 * Role-based access guard factory.
 * Usage: requireRole("Admin", "Accountant")
 */
export const requireRole = (...allowedRoles: UserRole[]) => {
  return async (
    c: Context<{ Variables: HonoVariables }>,
    next: Next
  ) => {
    const role = c.get("role")

    if (!allowedRoles.includes(role)) {
      return c.json(
        {
          success: false,
          error: "Insufficient permissions",
          code: ErrorCode.FORBIDDEN,
          details: { required: allowedRoles, current: role },
        },
        403 as const
      )
    }

    return await next()
  }
}
