/**
 * Authentication Middleware
 * JWT token verification using AWS JWT Verify
 */

import { Context, Next } from "hono";
import { CognitoJwtVerifier } from "aws-jwt-verify";
import { config } from "../utils/config";
import { logger } from "../utils/logger";
import {
  ErrorCode,
  JWTPayload,
  ContextUser,
  UserRole,
  HonoVariables,
} from "../types";
import { getPermissionsForRole } from "../utils/permissions";

// Create JWT verifier
const verifier = CognitoJwtVerifier.create({
  userPoolId: config.get("USER_POOL_ID"),
  tokenUse: "id",
  clientId: config.get("CLIENT_ID"),
});

/**
 * Authentication middleware - validates JWT token
 */
export const requireAuth = async (
  c: Context<{ Variables: HonoVariables }>,
  next: Next,
) => {
  const authHeader = c.req.header("Authorization");

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return c.json(
      {
        success: false,
        error: "Missing or invalid authorization header",
        code: ErrorCode.UNAUTHORIZED,
      },
      401 as const,
    )
  }

  const token = authHeader.substring(7)

  try {
    // Verify JWT token
    const payload = (await verifier.verify(token)) as unknown as JWTPayload

    // Extract user information
    const userId = payload.sub;
    const email = payload.email;
    const groups = payload["cognito:groups"] || [];

    // Get primary role (first group)
    const role = (groups[0] as UserRole) || "ReadOnly";

    // Get permissions for role
    const permissions = getPermissionsForRole(role)

    // Attach user info to context
    const contextUser: ContextUser = {
      userId,
      email,
      groups,
      role,
      permissions,
    }

    c.set("user", contextUser);
    c.set("userId", userId);
    c.set("email", email);
    c.set("role", role);
    c.set("groups", groups);
    c.set("permissions", permissions);

    logger.debug("User authenticated", { userId, email, role });

    return await next()
  } catch (error: any) {
    logger.error("Token verification failed", error);

    return c.json(
      {
        success: false,
        error: "Invalid or expired token",
        error: "Invalid or expired token",
        code: ErrorCode.UNAUTHORIZED,
      },
      401 as const,
    )
  }
}

/**
 * Optional authentication - doesn't fail if no token
 */
export const optionalAuth = async (
  c: Context<{ Variables: HonoVariables }>,
  next: Next,
) => {
  const authHeader = c.req.header("Authorization");

  if (authHeader && authHeader.startsWith("Bearer ")) {
    const token = authHeader.substring(7);

    try {
      const payload = (await verifier.verify(token)) as unknown as JWTPayload

      const userId = payload.sub;
      const email = payload.email;
      const groups = payload["cognito:groups"] || [];
      const role = (groups[0] as UserRole) || "ReadOnly";
      const permissions = getPermissionsForRole(role);

      const contextUser: ContextUser = {
        userId,
        email,
        groups,
        role,
        permissions,
      }

      c.set("user", contextUser);
      c.set("userId", userId);
      c.set("email", email);
      c.set("role", role);
      c.set("groups", groups);
      c.set("permissions", permissions);
    } catch (error) {
      // Silently fail for optional auth
      logger.debug("Optional auth token invalid");
    }
  }

  await next()
}
