/**
 * Authentication Middleware for Audit Service
 *
 * Verifies Bearer JWT tokens using AWS Cognito JWT Verifier and attaches the
 * authenticated user profile and role permissions to the Hono request context.
 */

import { Context, Next } from "hono"
import { CognitoJwtVerifier } from "aws-jwt-verify"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  ErrorCode,
  UserRole,
  HonoVariables,
  ContextUser,
  JWTPayload,
} from "../types"
import { getPermissionsForRole } from "../utils/permissions"

// Create Cognito JWT Verifier instance configured with UserPool and Client IDs
const verifier = CognitoJwtVerifier.create({
  userPoolId: config.get("USER_POOL_ID"),
  tokenUse: "id",
  clientId: config.get("CLIENT_ID"),
})

/**
 * Hono middleware requiring a valid Cognito JWT Bearer token in the Authorization header
 */
export const requireAuth = async (
  c: Context<{ Variables: HonoVariables }>,
  next: Next
) => {
  const authHeader = c.req.header("Authorization")

  // Enforce presence of Bearer scheme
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
    // Validate JWT signature, expiration, and audience claims
    const payload = (await verifier.verify(token)) as unknown as JWTPayload

    const userId = payload.sub
    const email = payload.email
    const groups = payload["cognito:groups"] || []
    const role = (groups[0] as UserRole) || "ReadOnly"
    const permissions = getPermissionsForRole(role)

    // Assemble user context object
    const contextUser: ContextUser = {
      userId,
      email,
      groups,
      role,
      permissions,
    }

    // Attach identity properties to Hono context variables
    c.set("user", contextUser)
    c.set("userId", userId)
    c.set("email", email)
    c.set("role", role)
    c.set("groups", groups)
    c.set("permissions", permissions)

    logger.debug("User authenticated in audit-service", { userId, email, role })

    return await next()
  } catch (error) {
    logger.error("Token verification failed in audit-service", error)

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
