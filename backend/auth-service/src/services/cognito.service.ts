/**
 * Cognito Service
 * AWS Cognito User Pool operations
 */

import {
  CognitoIdentityProviderClient,
  AdminInitiateAuthCommand,
  AdminRespondToAuthChallengeCommand,
  AssociateSoftwareTokenCommand,
  VerifySoftwareTokenCommand,
  AdminCreateUserCommand,
  AdminSetUserPasswordCommand,
  AdminAddUserToGroupCommand,
  AdminRemoveUserFromGroupCommand,
  AdminDisableUserCommand,
  AdminEnableUserCommand,
  AdminGetUserCommand,
  AdminUpdateUserAttributesCommand,
  AdminResetUserPasswordCommand,
  AdminListGroupsForUserCommand,
  GlobalSignOutCommand,
  ListUsersCommand,
  AuthFlowType,
  ChallengeNameType,
  MessageActionType,
  CognitoIdentityProviderServiceException,
} from "@aws-sdk/client-cognito-identity-provider"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { AppError, ErrorCode, UserRole } from "../types"

const client = new CognitoIdentityProviderClient({
  region: config.get("REGION"),
})

const USER_POOL_ID = config.get("USER_POOL_ID")
const CLIENT_ID = config.get("CLIENT_ID")

export class CognitoService {
  /**
   * Sign in user with email and password.
   *
   * Returns the full AdminInitiateAuth response - callers must check
   * `ChallengeName`/`Session` (NEW_PASSWORD_REQUIRED, MFA_SETUP,
   * SOFTWARE_TOKEN_MFA) before assuming `AuthenticationResult` is present.
   */
  static async signIn(email: string, password: string) {
    try {
      const command = new AdminInitiateAuthCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        AuthFlow: AuthFlowType.ADMIN_USER_PASSWORD_AUTH,
        AuthParameters: {
          USERNAME: email,
          PASSWORD: password,
        },
      })

      const response = await client.send(command)

      logger.info("User authenticated", {
        email,
        challengeName: response.ChallengeName,
      })

      return response
    } catch (error) {
      logger.error("Sign in failed", error, { email })

      if (error instanceof CognitoIdentityProviderServiceException) {
        if (error.name === "NotAuthorizedException") {
          throw new AppError(
            401,
            ErrorCode.INVALID_CREDENTIALS,
            "Invalid email or password"
          )
        }

        if (error.name === "UserNotFoundException") {
          throw new AppError(
            401,
            ErrorCode.INVALID_CREDENTIALS,
            "Invalid email or password"
          )
        }

        if (error.name === "UserNotConfirmedException") {
          throw new AppError(
            401,
            ErrorCode.ACCOUNT_DISABLED,
            "User account is not confirmed"
          )
        }
      }

      throw error
    }
  }

  /**
   * Begin TOTP MFA enrollment for a user mid-authentication (MFA_SETUP challenge)
   */
  static async associateSoftwareToken(session: string) {
    try {
      const command = new AssociateSoftwareTokenCommand({ Session: session })
      return await client.send(command)
    } catch (error) {
      logger.error("Failed to associate software token", error)
      throw error
    }
  }

  /**
   * Verify a TOTP code to complete MFA enrollment
   */
  static async verifySoftwareToken(session: string, userCode: string) {
    try {
      const command = new VerifySoftwareTokenCommand({
        Session: session,
        UserCode: userCode,
        FriendlyDeviceName: "Authenticator App",
      })
      return await client.send(command)
    } catch (error) {
      logger.error("Failed to verify software token", error)

      if (
        error instanceof CognitoIdentityProviderServiceException &&
        (error.name === "EnableSoftwareTokenMFAException" ||
          error.name === "CodeMismatchException")
      ) {
        throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid MFA code")
      }

      throw error
    }
  }

  /**
   * Complete authentication after MFA_SETUP has been verified
   */
  static async respondToMfaSetupChallenge(email: string, session: string) {
    try {
      const command = new AdminRespondToAuthChallengeCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        ChallengeName: ChallengeNameType.MFA_SETUP,
        Session: session,
        ChallengeResponses: {
          USERNAME: email,
        },
      })
      return await client.send(command)
    } catch (error) {
      logger.error("Failed to complete MFA setup challenge", error, { email })
      throw error
    }
  }

  /**
   * Submit a new password to satisfy a NEW_PASSWORD_REQUIRED login challenge
   * (e.g. first sign-in with a temporary/admin-set password)
   */
  static async respondToNewPasswordChallenge(
    email: string,
    session: string,
    newPassword: string
  ) {
    try {
      const command = new AdminRespondToAuthChallengeCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        ChallengeName: ChallengeNameType.NEW_PASSWORD_REQUIRED,
        Session: session,
        ChallengeResponses: {
          USERNAME: email,
          NEW_PASSWORD: newPassword,
        },
      })
      return await client.send(command)
    } catch (error) {
      logger.error("Failed to complete new password challenge", error, {
        email,
      })

      if (error instanceof CognitoIdentityProviderServiceException) {
        if (error.name === "InvalidPasswordException") {
          throw new AppError(
            400,
            ErrorCode.INVALID_INPUT,
            "Password does not meet requirements"
          )
        }

        if (
          error.name === "NotAuthorizedException" ||
          error.name === "CodeMismatchException"
        ) {
          throw new AppError(
            401,
            ErrorCode.INVALID_CREDENTIALS,
            "Invalid or expired session"
          )
        }
      }

      throw error
    }
  }

  /**
   * Submit a TOTP code to satisfy a SOFTWARE_TOKEN_MFA login challenge
   */
  static async respondToMfaChallenge(
    email: string,
    session: string,
    code: string
  ) {
    try {
      const command = new AdminRespondToAuthChallengeCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        ChallengeName: ChallengeNameType.SOFTWARE_TOKEN_MFA,
        Session: session,
        ChallengeResponses: {
          USERNAME: email,
          SOFTWARE_TOKEN_MFA_CODE: code,
        },
      })
      return await client.send(command)
    } catch (error) {
      logger.error("MFA challenge failed", error, { email })

      if (
        error instanceof CognitoIdentityProviderServiceException &&
        (error.name === "CodeMismatchException" ||
          error.name === "NotAuthorizedException")
      ) {
        throw new AppError(
          401,
          ErrorCode.INVALID_CREDENTIALS,
          "Invalid MFA code"
        )
      }

      throw error
    }
  }

  /**
   * Exchange a refresh token for a new access/ID token pair
   */
  static async refreshToken(refreshToken: string) {
    try {
      const command = new AdminInitiateAuthCommand({
        UserPoolId: USER_POOL_ID,
        ClientId: CLIENT_ID,
        AuthFlow: AuthFlowType.REFRESH_TOKEN_AUTH,
        AuthParameters: {
          REFRESH_TOKEN: refreshToken,
        },
      })

      const response = await client.send(command)

      logger.info("Token refreshed")

      return response.AuthenticationResult
    } catch (error) {
      logger.error("Token refresh failed", error)

      if (
        error instanceof CognitoIdentityProviderServiceException &&
        (error.name === "NotAuthorizedException" ||
          error.name === "UserNotFoundException")
      ) {
        throw new AppError(
          401,
          ErrorCode.INVALID_CREDENTIALS,
          "Invalid or expired refresh token"
        )
      }

      throw error
    }
  }

  /**
   * Create a new user
   */
  static async createUser(
    email: string,
    firstName: string,
    lastName: string,
    attributes: Record<string, string> = {}
  ) {
    try {
      const userAttributes = [
        { Name: "email", Value: email },
        { Name: "email_verified", Value: "true" },
        { Name: "given_name", Value: firstName },
        { Name: "family_name", Value: lastName },
      ]

      // Add custom attributes
      for (const [key, value] of Object.entries(attributes)) {
        const attrName = key.startsWith("custom:") ? key : `custom:${key}`
        userAttributes.push({ Name: attrName, Value: value })
      }

      const command = new AdminCreateUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        UserAttributes: userAttributes,
        DesiredDeliveryMediums: ["EMAIL"],
        MessageAction: MessageActionType.SUPPRESS, // Custom invitation email
      })

      const response = await client.send(command)

      logger.info("User created in Cognito", { email })

      return response.User
    } catch (error) {
      logger.error("Failed to create user", error, { email })

      if (
        error instanceof CognitoIdentityProviderServiceException &&
        error.name === "UsernameExistsException"
      ) {
        throw new AppError(
          409,
          ErrorCode.DUPLICATE_EMAIL,
          "A user with this email already exists",
          { field: "email", value: email }
        )
      }

      throw error
    }
  }

  /**
   * Set user password
   */
  static async setUserPassword(
    email: string,
    password: string,
    permanent: boolean = true
  ) {
    try {
      const command = new AdminSetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        Password: password,
        Permanent: permanent,
      })

      await client.send(command)

      logger.info("User password set", { email, permanent })
    } catch (error) {
      logger.error("Failed to set password", error, { email })
      throw error
    }
  }

  /**
   * Add user to group
   */
  static async addUserToGroup(email: string, groupName: UserRole) {
    try {
      const command = new AdminAddUserToGroupCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        GroupName: groupName,
      })

      await client.send(command)

      logger.info("User added to group", { email, groupName })
    } catch (error) {
      logger.error("Failed to add user to group", error, { email, groupName })
      throw error
    }
  }

  /**
   * Remove user from group
   */
  static async removeUserFromGroup(email: string, groupName: UserRole) {
    try {
      const command = new AdminRemoveUserFromGroupCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        GroupName: groupName,
      })

      await client.send(command)

      logger.info("User removed from group", { email, groupName })
    } catch (error) {
      logger.error("Failed to remove user from group", error, {
        email,
        groupName,
      })
      throw error
    }
  }

  /**
   * Disable user account
   */
  static async disableUser(email: string) {
    try {
      const command = new AdminDisableUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
      })

      await client.send(command)

      logger.info("User disabled", { email })
    } catch (error) {
      logger.error("Failed to disable user", error, { email })
      throw error
    }
  }

  /**
   * Enable user account
   */
  static async enableUser(email: string) {
    try {
      const command = new AdminEnableUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
      })

      await client.send(command)

      logger.info("User enabled", { email })
    } catch (error) {
      logger.error("Failed to enable user", error, { email })
      throw error
    }
  }

  /**
   * Get user details from Cognito
   */
  static async getUser(email: string) {
    try {
      const command = new AdminGetUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
      })

      const response = await client.send(command)

      return response
    } catch (error) {
      if (
        error instanceof CognitoIdentityProviderServiceException &&
        error.name === "UserNotFoundException"
      ) {
        throw new AppError(404, ErrorCode.NOT_FOUND, "User not found", {
          email,
        })
      }
      throw error
    }
  }

  /**
   * Update user attributes
   */
  static async updateUserAttributes(
    email: string,
    attributes: Record<string, string>
  ) {
    try {
      const userAttributes = Object.entries(attributes).map(([key, value]) => ({
        Name: key.startsWith("custom:") ? key : `custom:${key}`,
        Value: value,
      }))

      const command = new AdminUpdateUserAttributesCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
        UserAttributes: userAttributes,
      })

      await client.send(command)

      logger.info("User attributes updated", { email })
    } catch (error) {
      logger.error("Failed to update user attributes", error, { email })
      throw error
    }
  }

  /**
   * Reset user password (admin-initiated)
   */
  static async resetUserPassword(email: string) {
    try {
      const command = new AdminResetUserPasswordCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
      })

      await client.send(command)

      logger.info("User password reset", { email })
    } catch (error) {
      logger.error("Failed to reset password", error, { email })
      throw error
    }
  }

  /**
   * Get user groups
   */
  static async getUserGroups(email: string): Promise<string[]> {
    try {
      const command = new AdminListGroupsForUserCommand({
        UserPoolId: USER_POOL_ID,
        Username: email,
      })

      const response = await client.send(command)

      return response.Groups?.map((group) => group.GroupName || "") || []
    } catch (error) {
      logger.error("Failed to get user groups", error, { email })
      return []
    }
  }

  /**
   * Sign out user (revoke tokens)
   */
  static async signOut(accessToken: string) {
    try {
      const command = new GlobalSignOutCommand({
        AccessToken: accessToken,
      })

      await client.send(command)

      logger.info("User signed out")
    } catch (error) {
      logger.error("Failed to sign out", error)
      throw error
    }
  }

  /**
   * List all users (with pagination)
   */
  static async listUsers(limit: number = 60, paginationToken?: string) {
    try {
      const command = new ListUsersCommand({
        UserPoolId: USER_POOL_ID,
        Limit: limit,
        PaginationToken: paginationToken,
      })

      const response = await client.send(command)

      return {
        users: response.Users || [],
        paginationToken: response.PaginationToken,
      }
    } catch (error) {
      logger.error("Failed to list users", error)
      throw error
    }
  }
}
