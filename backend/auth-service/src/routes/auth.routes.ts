/**
 * Authentication Routes
 * Login, logout, refresh, accept invitation, MFA challenges
 */

import { Hono } from "hono"
import { CognitoService } from "../services/cognito.service"
import { UserService } from "../services/user.service"
import { AuditService } from "../services/audit.service"
import { requireAuth } from "../middleware/auth.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidEmail,
  assertValidPassword,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  ApiResponse,
  LoginResponse,
  RefreshTokenResponse,
  User,
  HonoVariables,
} from "../types"

const auth = new Hono<{ Variables: HonoVariables }>()

/**
 * Build the client-facing challenge payload for a Cognito auth response
 * that hasn't completed (ChallengeName is set instead of AuthenticationResult).
 * MFA_SETUP additionally kicks off TOTP enrollment so the client can render a QR code.
 */
async function buildChallengeResponse(authResult: {
  ChallengeName?: string
  Session?: string
}) {
  const { ChallengeName: challengeName, Session: session } = authResult

  if (!challengeName || !session) {
    return null
  }

  if (challengeName === "MFA_SETUP") {
    const associateResult = await CognitoService.associateSoftwareToken(session)
    return {
      success: false,
      challengeName: "MFA_SETUP",
      session: associateResult.Session,
      secretCode: associateResult.SecretCode,
      message:
        "MFA setup required. Scan the secret code with an authenticator app, then verify a code.",
    }
  }

  if (challengeName === "SOFTWARE_TOKEN_MFA") {
    return {
      success: false,
      challengeName: "SOFTWARE_TOKEN_MFA",
      session,
      message: "Enter the code from your authenticator app",
    }
  }

  if (challengeName === "NEW_PASSWORD_REQUIRED") {
    return {
      success: false,
      challengeName: "NEW_PASSWORD_REQUIRED",
      session,
      message: "Password change required",
    }
  }

  return {
    success: false,
    challengeName,
    session,
    message: `Unsupported authentication challenge: ${challengeName}`,
  }
}

/**
 * Shape the successful-login API response from Cognito tokens + user profile
 */
function buildLoginResponse(
  tokens: {
    AccessToken?: string
    IdToken?: string
    RefreshToken?: string
    ExpiresIn?: number
  },
  user: User,
  message?: string
): ApiResponse<LoginResponse> {
  return {
    success: true,
    data: {
      accessToken: tokens.AccessToken!,
      idToken: tokens.IdToken!,
      refreshToken: tokens.RefreshToken!,
      expiresIn: tokens.ExpiresIn || 3600,
      user: {
        id: user.userId,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
        permissions: user.permissions,
        mfaEnabled: user.mfaEnabled,
        department: user.department,
        employeeId: user.employeeId,
      },
    },
    ...(message ? { message } : {}),
  }
}

/**
 * POST /auth/login
 * User sign-in with email and password. MFA is mandatory, so a successful
 * password check nearly always returns an MFA challenge rather than tokens.
 */
auth.post("/login", async (c) => {
  try {
    const body = await c.req.json()
    const { email, password } = body

    // Validate required fields
    validateRequiredFields(body, ["email", "password"])
    assertValidEmail(email)

    // Get request metadata
    const ipAddress =
      c.req.header("x-forwarded-for") || c.req.header("x-real-ip")
    const userAgent = c.req.header("user-agent")

    // Authenticate with Cognito
    const authResult = await CognitoService.signIn(email, password)

    if (!authResult) {
      await AuditService.logFailedSignIn(
        email,
        "Authentication failed",
        ipAddress
      )
      throw new AppError(
        401,
        ErrorCode.INVALID_CREDENTIALS,
        "Authentication failed"
      )
    }

    // Handle challenge responses (MFA_SETUP, SOFTWARE_TOKEN_MFA, NEW_PASSWORD_REQUIRED)
    const challengeResponse = await buildChallengeResponse(authResult)
    if (challengeResponse) {
      return c.json(challengeResponse, 200 as const)
    }

    const tokens = authResult.AuthenticationResult

    if (!tokens?.AccessToken) {
      await AuditService.logFailedSignIn(
        email,
        "Authentication failed",
        ipAddress
      )
      throw new AppError(
        401,
        ErrorCode.INVALID_CREDENTIALS,
        "Authentication failed"
      )
    }

    // Get user profile from DynamoDB
    const user = await UserService.getUserByEmail(email)

    if (!user) {
      await AuditService.logFailedSignIn(
        email,
        "User not found in database",
        ipAddress
      )
      throw new AppError(404, ErrorCode.NOT_FOUND, "User profile not found")
    }

    // Update last sign-in timestamp
    await UserService.updateLastSignIn(user.userId)

    // Log successful sign-in
    await AuditService.logSignIn(user.userId, email, ipAddress, userAgent)

    logger.info("User signed in successfully", { userId: user.userId, email })

    return c.json(buildLoginResponse(tokens, user), 200 as const)
  } catch (error) {
    logger.error("Login failed", error)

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
        error: "Login failed",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/new-password
 * Complete a NEW_PASSWORD_REQUIRED challenge (e.g. first sign-in with a
 * temporary/admin-set password, such as the bootstrap admin account) by
 * submitting a new permanent password. With MFA mandatory, this almost
 * always hands back an MFA_SETUP challenge rather than tokens directly.
 */
auth.post("/new-password", async (c) => {
  try {
    const body = await c.req.json()
    const { email, session, newPassword, confirmPassword } = body

    validateRequiredFields(body, [
      "email",
      "session",
      "newPassword",
      "confirmPassword",
    ])
    assertValidEmail(email)
    assertValidPassword(newPassword)

    if (newPassword !== confirmPassword) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Passwords do not match",
        { field: "confirmPassword" }
      )
    }

    const authResult = await CognitoService.respondToNewPasswordChallenge(
      email,
      session,
      newPassword
    )

    const challengeResponse = await buildChallengeResponse(authResult)
    if (challengeResponse) {
      return c.json(challengeResponse, 200 as const)
    }

    const tokens = authResult.AuthenticationResult

    if (!tokens?.AccessToken) {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to complete password change"
      )
    }

    const user = await UserService.getUserByEmail(email)

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User profile not found")
    }

    await UserService.updateLastSignIn(user.userId)

    logger.info("User completed new password challenge and signed in", {
      userId: user.userId,
      email,
    })

    return c.json(
      buildLoginResponse(tokens, user, "Password changed and login successful"),
      200
    )
  } catch (error) {
    logger.error("New password challenge failed", error)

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
        error: "Failed to complete password change",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/mfa/setup/verify
 * Complete first-time TOTP MFA enrollment (MFA_SETUP challenge) and finish login.
 */
auth.post("/mfa/setup/verify", async (c) => {
  try {
    const body = await c.req.json()
    const { email, session, code } = body

    validateRequiredFields(body, ["email", "session", "code"])
    assertValidEmail(email)

    const ipAddress =
      c.req.header("x-forwarded-for") || c.req.header("x-real-ip")
    const userAgent = c.req.header("user-agent")

    const verifyResult = await CognitoService.verifySoftwareToken(session, code)

    if (verifyResult.Status !== "SUCCESS" || !verifyResult.Session) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid MFA code")
    }

    const authResult = await CognitoService.respondToMfaSetupChallenge(
      email,
      verifyResult.Session
    )
    const tokens = authResult.AuthenticationResult

    if (!tokens?.AccessToken) {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to complete MFA setup"
      )
    }

    const user = await UserService.getUserByEmail(email)

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User profile not found")
    }

    await UserService.setMfaEnabled(user.userId, true)
    await UserService.updateLastSignIn(user.userId)

    await AuditService.logMfaEnabled(user.userId, email)
    await AuditService.logSignIn(user.userId, email, ipAddress, userAgent)

    logger.info("User completed MFA setup and signed in", {
      userId: user.userId,
      email,
    })

    return c.json(
      buildLoginResponse(
        tokens,
        { ...user, mfaEnabled: true },
        "MFA enabled and login successful"
      ),
      200
    )
  } catch (error) {
    logger.error("MFA setup verification failed", error)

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
        error: "MFA setup verification failed",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/mfa/verify
 * Submit a TOTP code to satisfy a SOFTWARE_TOKEN_MFA login challenge.
 */
auth.post("/mfa/verify", async (c) => {
  try {
    const body = await c.req.json()
    const { email, session, code } = body

    validateRequiredFields(body, ["email", "session", "code"])
    assertValidEmail(email)

    const ipAddress =
      c.req.header("x-forwarded-for") || c.req.header("x-real-ip")
    const userAgent = c.req.header("user-agent")

    const authResult = await CognitoService.respondToMfaChallenge(
      email,
      session,
      code
    )
    const tokens = authResult.AuthenticationResult

    if (!tokens?.AccessToken) {
      await AuditService.logFailedSignIn(email, "Invalid MFA code", ipAddress)
      throw new AppError(401, ErrorCode.INVALID_CREDENTIALS, "Invalid MFA code")
    }

    const user = await UserService.getUserByEmail(email)

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User profile not found")
    }

    await UserService.updateLastSignIn(user.userId)
    await AuditService.logSignIn(user.userId, email, ipAddress, userAgent)

    logger.info("User signed in successfully with MFA", {
      userId: user.userId,
      email,
    })

    return c.json(buildLoginResponse(tokens, user), 200 as const)
  } catch (error) {
    logger.error("MFA verification failed", error)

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
        error: "MFA verification failed",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/logout
 * Sign out user and revoke tokens
 */
auth.post("/logout", requireAuth, async (c) => {
  try {
    const accessToken = c.req.header("Authorization")?.substring(7)
    const userId = c.get("userId") as string
    const email = c.get("email") as string

    if (accessToken) {
      try {
        await CognitoService.signOut(accessToken)
      } catch (err) {
        logger.warn("Cognito GlobalSignOut warning", { error: err })
      }
    }

    try {
      await AuditService.logSignOut(userId, email)
    } catch (err) {
      logger.warn("Audit signout logging warning", { error: err })
    }

    logger.info("User signed out", { userId, email })

    return c.json({
      success: true,
      message: "Signed out successfully",
    })
  } catch (error) {
    logger.error("Logout failed", error)

    return c.json(
      {
        success: false,
        error: "Logout failed",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/refresh
 * Refresh access token using refresh token
 */
auth.post("/refresh", async (c) => {
  try {
    const body = await c.req.json()
    const { refreshToken } = body

    validateRequiredFields(body, ["refreshToken"])

    const tokens = await CognitoService.refreshToken(refreshToken)

    if (!tokens?.AccessToken || !tokens?.IdToken) {
      throw new AppError(
        401,
        ErrorCode.INVALID_CREDENTIALS,
        "Invalid or expired refresh token"
      )
    }

    const response: ApiResponse<RefreshTokenResponse> = {
      success: true,
      data: {
        accessToken: tokens.AccessToken,
        idToken: tokens.IdToken,
        expiresIn: tokens.ExpiresIn || 3600,
      },
    }

    return c.json(response, 200 as const)
  } catch (error) {
    logger.error("Token refresh failed", error)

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
        error: "Token refresh failed",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /auth/accept-invitation
 * Accept invitation and set password. Since MFA is mandatory, this almost
 * always hands back an MFA_SETUP challenge rather than tokens directly.
 */
auth.post("/accept-invitation", async (c) => {
  try {
    const body = await c.req.json()
    const { email, newPassword, confirmPassword } = body

    // Validate required fields
    validateRequiredFields(body, ["email", "newPassword", "confirmPassword"])
    assertValidEmail(email)
    assertValidPassword(newPassword)

    // Check passwords match
    if (newPassword !== confirmPassword) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Passwords do not match",
        { field: "confirmPassword" }
      )
    }

    // Get user from database
    const user = await UserService.getUserByEmail(email)

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    // Set permanent password in Cognito
    await CognitoService.setUserPassword(email, newPassword, true)

    // Mark invitation as accepted
    await UserService.markInvitationAccepted(user.userId)

    // Log event
    await AuditService.log({
      entityId: user.userId,
      eventType: "USER_UPDATED",
      actorId: user.userId,
      actorEmail: email,
      action: "ACCEPT_INVITATION",
      resource: "User",
      metadata: { invitationAccepted: true },
    })

    // Auto sign-in - with MFA mandatory this will almost always return an
    // MFA_SETUP challenge instead of tokens on a user's first sign-in.
    const authResult = await CognitoService.signIn(email, newPassword)

    if (!authResult) {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to sign in after password set"
      )
    }

    const challengeResponse = await buildChallengeResponse(authResult)
    if (challengeResponse) {
      return c.json(challengeResponse, 200 as const)
    }

    const tokens = authResult.AuthenticationResult

    if (!tokens?.AccessToken) {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to sign in after password set"
      )
    }

    logger.info("User accepted invitation", { userId: user.userId, email })

    return c.json(
      buildLoginResponse(tokens, user, "Account activated successfully"),
      200
    )
  } catch (error) {
    logger.error("Accept invitation failed", error)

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
        error: "Failed to accept invitation",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default auth
