/**
 * User Management Routes
 * CRUD operations for users (Admin only)
 */

import { Hono } from "hono"
import { CognitoService } from "../services/cognito.service"
import { UserService } from "../services/user.service"
import { AuditService } from "../services/audit.service"
import { EmailService } from "../services/email.service"
import { requireAuth } from "../middleware/auth.middleware"
import { adminOnly, adminOrAccountant } from "../middleware/rbac.middleware"
import { logger } from "../utils/logger"
import {
  validateRequiredFields,
  assertValidEmail,
  assertValidRole,
  sanitizeString,
} from "../utils/validators"
import {
  AppError,
  ErrorCode,
  CreateUserRequest,
  UpdateUserRequest,
  ContextUser,
  HonoVariables,
} from "../types"

const users = new Hono<{ Variables: HonoVariables }>()

/**
 * GET /users
 * List all users (Admin, Accountant)
 */
users.get("/", requireAuth, adminOrAccountant, async (c) => {
  try {
    const role = c.req.query("role")
    const status = c.req.query("status")
    const limit = parseInt(c.req.query("limit") || "100")

    const filters: any = { limit }
    if (role) filters.role = role
    if (status) filters.status = status

    const userList = await UserService.listUsers(filters)

    logger.info("Users listed", { count: userList.length })

    return c.json({
      success: true,
      data: {
        users: userList,
        pagination: {
          total: userList.length,
          limit,
        },
      },
    })
  } catch (error: any) {
    logger.error("Failed to list users", error)

    return c.json(
      {
        success: false,
        error: "Failed to list users",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /users
 * Create a new user (Admin only)
 */
users.post("/", requireAuth, adminOnly, async (c) => {
  try {
    const body = (await c.req.json()) as CreateUserRequest
    const { email, firstName, lastName, role, department, employeeId } = body

    // Validate required fields
    validateRequiredFields(body, ["email", "firstName", "lastName", "role"])
    assertValidEmail(email)
    assertValidRole(role)

    // Get current user info
    const currentUser = c.get("user") as ContextUser

    // Check if email already exists
    const existingUser = await UserService.getUserByEmail(email)
    if (existingUser) {
      throw new AppError(
        409,
        ErrorCode.DUPLICATE_EMAIL,
        "A user with this email already exists",
        { field: "email", value: email }
      )
    }

    // Create user in Cognito
    const cognitoUser = await CognitoService.createUser(
      email,
      sanitizeString(firstName),
      sanitizeString(lastName),
      {
        employee_id: employeeId || "",
        department: department || "",
        created_by: currentUser.email,
      }
    )

    if (!cognitoUser) {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to create user in Cognito"
      )
    }

    // Add user to role group
    await CognitoService.addUserToGroup(email, role)

    // Create user profile in DynamoDB
    const user = await UserService.createUser(
      {
        email,
        firstName: sanitizeString(firstName),
        lastName: sanitizeString(lastName),
        role,
        department: department ? sanitizeString(department) : undefined,
        employeeId: employeeId ? sanitizeString(employeeId) : undefined,
      },
      cognitoUser.Username || email,
      currentUser.email
    )

    // Generate invitation token (JWT with user info)
    const invitationToken = Buffer.from(
      JSON.stringify({
        userId: user.userId,
        email: user.email,
        exp: Date.now() + 7 * 24 * 60 * 60 * 1000, // 7 days
      })
    ).toString("base64url")

    // Send invitation email
    await EmailService.sendInvitationEmail(
      email,
      firstName,
      role,
      invitationToken
    )

    // Log user creation
    await AuditService.logUserCreated(
      user.userId,
      email,
      role,
      currentUser.userId,
      currentUser.email
    )

    logger.info("User created successfully", {
      userId: user.userId,
      email,
      role,
    })

    return c.json(
      {
        success: true,
        data: {
          userId: user.userId,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
          role: user.role,
          status: user.status,
          department: user.department,
          employeeId: user.employeeId,
          createdAt: user.createdAt,
          createdBy: user.createdBy,
        },
        message: "User created successfully. Invitation email sent.",
      },
      201
    )
  } catch (error: any) {
    logger.error("Failed to create user", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        error.statusCode as any as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to create user",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * GET /users/:userId
 * Get user details (Admin, Accountant)
 */
users.get("/:userId", requireAuth, adminOrAccountant, async (c) => {
  try {
    const userId = c.req.param("userId")

    if (!userId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "User ID is required")
    }

    const user = await UserService.getUserById(userId)

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    return c.json({
      success: true,
      data: user,
    })
  } catch (error: any) {
    logger.error("Failed to get user", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        error.statusCode as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to get user",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * PATCH /users/:userId
 * Update user (Admin only)
 */
users.patch("/:userId", requireAuth, adminOnly, async (c) => {
  try {
    const userId = c.req.param("userId")

    if (!userId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "User ID is required")
    }

    const body = (await c.req.json()) as UpdateUserRequest
    const currentUser = c.get("user") as ContextUser

    // Prevent self-modification of role
    if (userId === currentUser.userId && body.role) {
      throw new AppError(
        422,
        ErrorCode.SELF_MODIFICATION_DENIED,
        "You cannot modify your own role"
      )
    }

    // Validate role if provided
    if (body.role) {
      assertValidRole(body.role)
    }

    // Get current user state
    const existingUser = await UserService.getUserById(userId)
    if (!existingUser) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    const beforeState = { ...existingUser }

    // Handle role change in Cognito
    if (body.role && body.role !== existingUser.role) {
      // Remove from old group
      await CognitoService.removeUserFromGroup(
        existingUser.email,
        existingUser.role
      )
      // Add to new group
      await CognitoService.addUserToGroup(existingUser.email, body.role)

      // Log role change
      await AuditService.logRoleChanged(
        userId,
        existingUser.email,
        existingUser.role,
        body.role,
        currentUser.userId,
        currentUser.email
      )
    }

    // Update user in DynamoDB
    const updatedUser = await UserService.updateUser(
      userId,
      body,
      currentUser.email
    )

    // Log user update
    await AuditService.logUserUpdated(
      userId,
      currentUser.userId,
      currentUser.email,
      currentUser.role,
      beforeState,
      updatedUser
    )

    logger.info("User updated", { userId, updatedBy: currentUser.email })

    return c.json({
      success: true,
      data: updatedUser,
      message: "User updated successfully",
    })
  } catch (error: any) {
    logger.error("Failed to update user", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        error.statusCode as any as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to update user",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /users/:userId/deactivate
 * Deactivate user (Admin only)
 */
users.post("/:userId/deactivate", requireAuth, adminOnly, async (c) => {
  try {
    const userId = c.req.param("userId")

    if (!userId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "User ID is required")
    }

    const body = await c.req.json()
    const reason = body.reason || "No reason provided"
    const currentUser = c.get("user") as ContextUser

    // Prevent self-deactivation
    if (userId === currentUser.userId) {
      throw new AppError(
        422,
        ErrorCode.SELF_MODIFICATION_DENIED,
        "You cannot deactivate your own account"
      )
    }

    // Get user
    const user = await UserService.getUserById(userId)
    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    // Check if this is the last admin
    if (user.role === "Admin") {
      const adminCount = await UserService.countUsersByRole("Admin")
      if (adminCount <= 1) {
        throw new AppError(
          422,
          ErrorCode.LAST_ADMIN_PROTECTION,
          "Cannot deactivate the last admin user"
        )
      }
    }

    // Disable in Cognito
    await CognitoService.disableUser(user.email)

    // Update status in DynamoDB
    await UserService.updateUserStatus(userId, "DISABLED", currentUser.email)

    // Log deactivation
    await AuditService.logUserDeactivated(
      userId,
      user.email,
      currentUser.userId,
      currentUser.email,
      reason
    )

    logger.info("User deactivated", {
      userId,
      deactivatedBy: currentUser.email,
      reason,
    })

    return c.json({
      success: true,
      message: "User deactivated successfully",
    })
  } catch (error: any) {
    logger.error("Failed to deactivate user", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        error.statusCode as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to deactivate user",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /users/:userId/reactivate
 * Reactivate user (Admin only)
 */
users.post("/:userId/reactivate", requireAuth, adminOnly, async (c) => {
  try {
    const userId = c.req.param("userId")

    if (!userId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "User ID is required")
    }

    const currentUser = c.get("user") as ContextUser

    // Get user
    const user = await UserService.getUserById(userId)
    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    // Enable in Cognito
    await CognitoService.enableUser(user.email)

    // Update status in DynamoDB
    await UserService.updateUserStatus(userId, "CONFIRMED", currentUser.email)

    // Log reactivation
    await AuditService.logUserReactivated(
      userId,
      user.email,
      currentUser.userId,
      currentUser.email
    )

    logger.info("User reactivated", {
      userId,
      reactivatedBy: currentUser.email,
    })

    return c.json({
      success: true,
      message: "User reactivated successfully",
    })
  } catch (error: any) {
    logger.error("Failed to reactivate user", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        error.statusCode as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to reactivate user",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

/**
 * POST /users/:userId/reset-password
 * Reset user password (Admin only)
 */
users.post("/:userId/reset-password", requireAuth, adminOnly, async (c) => {
  try {
    const userId = c.req.param("userId")

    if (!userId) {
      throw new AppError(400, ErrorCode.INVALID_INPUT, "User ID is required")
    }

    const currentUser = c.get("user") as ContextUser

    // Get user
    const user = await UserService.getUserById(userId)
    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "User not found")
    }

    // Reset password in Cognito
    await CognitoService.resetUserPassword(user.email)

    // Send email notification
    await EmailService.sendPasswordResetEmail(user.email, user.firstName)

    // Log password reset
    await AuditService.logPasswordReset(
      userId,
      user.email,
      currentUser.userId,
      currentUser.email
    )

    logger.info("Password reset", { userId, resetBy: currentUser.email })

    return c.json({
      success: true,
      message:
        "Password reset successfully. User will receive instructions via email.",
    })
  } catch (error: any) {
    logger.error("Failed to reset password", error)

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
        },
        error.statusCode as any
      )
    }

    return c.json(
      {
        success: false,
        error: "Failed to reset password",
        code: ErrorCode.INTERNAL_ERROR,
      },
      500 as const
    )
  }
})

export default users
