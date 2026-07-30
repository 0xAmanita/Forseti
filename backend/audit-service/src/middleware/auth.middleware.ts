import { Context, Next } from "hono"
import { CognitoJwtVerifier } from "aws-jwt-verify"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { ErrorCode, UserRole, HonoVariables, ContextUser } from "../types"
import { getPermissionsForRole } from "../utils/permissions"

const verifier = CognitoJwtVerifier.create({
  userPoolId: config.get("USER_POOL_ID"),
  tokenUse: "id",
  clientId: config.get("CLIENT_ID"),
})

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
    const payload = (await verifier.verify(token)) as any

    const userId = payload.sub
    const email = payload.email
    const groups = payload["cognito:groups"] || []
    const role = (groups[0] as UserRole) || "ReadOnly"
    const permissions = getPermissionsForRole(role)

    const contextUser: ContextUser = {
      userId,
      email,
      groups,
      role,
      permissions,
    }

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
