/**
 * Authentication Routes
 * Login, logout, refresh, accept invitation
 */

import { Hono } from 'hono';
import { CognitoService } from '../services/cognito.service';
import { UserService } from '../services/user.service';
import { AuditService } from '../services/audit.service';
import { requireAuth } from '../middleware/auth.middleware';
import { logger } from '../utils/logger';
import {
  validateRequiredFields,
  assertValidEmail,
  assertValidPassword,
} from '../utils/validators';
import { AppError, ErrorCode, ApiResponse, LoginResponse } from '../types';

const auth = new Hono();

/**
 * POST /auth/login
 * User sign-in with email and password
 */
auth.post('/login', async (c) => {
  try {
    const body = await c.req.json();
    const { email, password } = body;

    // Validate required fields
    validateRequiredFields(body, ['email', 'password']);
    assertValidEmail(email);

    // Get request metadata
    const ipAddress = c.req.header('x-forwarded-for') || c.req.header('x-real-ip');
    const userAgent = c.req.header('user-agent');

    // Authenticate with Cognito
    const authResult = await CognitoService.signIn(email, password);

    if (!authResult) {
      await AuditService.logFailedSignIn(email, 'Authentication failed', ipAddress);
      throw new AppError(401, ErrorCode.INVALID_CREDENTIALS, 'Authentication failed');
    }

    // Handle challenge responses
    if (!authResult.AccessToken) {
      // TODO: Handle challenges (NEW_PASSWORD_REQUIRED, MFA, etc.)
      return c.json({
        success: false,
        challengeName: 'NEW_PASSWORD_REQUIRED',
        message: 'Password change required',
      });
    }

    // Get user profile from DynamoDB
    let user = await UserService.getUserByEmail(email);

    if (!user) {
      await AuditService.logFailedSignIn(email, 'User not found in database', ipAddress);
      throw new AppError(404, ErrorCode.NOT_FOUND, 'User profile not found');
    }

    // Update last sign-in timestamp
    await UserService.updateLastSignIn(user.userId);

    // Log successful sign-in
    await AuditService.logSignIn(user.userId, email, ipAddress, userAgent);

    const response: ApiResponse<LoginResponse> = {
      success: true,
      data: {
        accessToken: authResult.AccessToken!,
        idToken: authResult.IdToken!,
        refreshToken: authResult.RefreshToken!,
        expiresIn: authResult.ExpiresIn || 3600,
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
    };

    logger.info('User signed in successfully', { userId: user.userId, email });

    return c.json(response, 200);
  } catch (error: any) {
    logger.error('Login failed', error);

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        error.statusCode
      );
    }

    return c.json(
      {
        success: false,
        error: 'Login failed',
        code: ErrorCode.INTERNAL_ERROR,
      },
      500
    );
  }
});

/**
 * POST /auth/logout
 * Sign out user and revoke tokens
 */
auth.post('/logout', requireAuth, async (c) => {
  try {
    const accessToken = c.req.header('Authorization')?.substring(7);
    const userId = c.get('userId') as string;
    const email = c.get('email') as string;

    if (accessToken) {
      await CognitoService.signOut(accessToken);
    }

    // Log sign-out event
    await AuditService.logSignOut(userId, email);

    logger.info('User signed out', { userId, email });

    return c.json({
      success: true,
      message: 'Signed out successfully',
    });
  } catch (error: any) {
    logger.error('Logout failed', error);

    return c.json(
      {
        success: false,
        error: 'Logout failed',
        code: ErrorCode.INTERNAL_ERROR,
      },
      500
    );
  }
});

/**
 * POST /auth/refresh
 * Refresh access token using refresh token
 */
auth.post('/refresh', async (c) => {
  try {
    const body = await c.req.json();
    const { refreshToken } = body;

    validateRequiredFields(body, ['refreshToken']);

    // TODO: Implement refresh token logic using Cognito
    // This requires AdminInitiateAuth with REFRESH_TOKEN_AUTH flow

    return c.json({
      success: false,
      error: 'Refresh token endpoint not yet implemented',
      code: ErrorCode.SERVICE_UNAVAILABLE,
    }, 503);
  } catch (error: any) {
    logger.error('Token refresh failed', error);

    return c.json(
      {
        success: false,
        error: 'Token refresh failed',
        code: ErrorCode.INTERNAL_ERROR,
      },
      500
    );
  }
});

/**
 * POST /auth/accept-invitation
 * Accept invitation and set password
 */
auth.post('/accept-invitation', async (c) => {
  try {
    const body = await c.req.json();
    const { email, newPassword, confirmPassword } = body;

    // Validate required fields
    validateRequiredFields(body, ['email', 'newPassword', 'confirmPassword']);
    assertValidEmail(email);
    assertValidPassword(newPassword);

    // Check passwords match
    if (newPassword !== confirmPassword) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        'Passwords do not match',
        { field: 'confirmPassword' }
      );
    }

    // Get user from database
    const user = await UserService.getUserByEmail(email);

    if (!user) {
      throw new AppError(404, ErrorCode.NOT_FOUND, 'User not found');
    }

    // Set permanent password in Cognito
    await CognitoService.setUserPassword(email, newPassword, true);

    // Mark invitation as accepted
    await UserService.markInvitationAccepted(user.userId);

    // Auto sign-in
    const authResult = await CognitoService.signIn(email, newPassword);

    if (!authResult || !authResult.AccessToken) {
      throw new AppError(500, ErrorCode.INTERNAL_ERROR, 'Failed to sign in after password set');
    }

    // Log event
    await AuditService.log({
      entityId: user.userId,
      eventType: 'USER_UPDATED',
      actorId: user.userId,
      actorEmail: email,
      action: 'ACCEPT_INVITATION',
      resource: 'User',
      metadata: { invitationAccepted: true },
    });

    const response: ApiResponse<LoginResponse> = {
      success: true,
      data: {
        accessToken: authResult.AccessToken,
        idToken: authResult.IdToken!,
        refreshToken: authResult.RefreshToken!,
        expiresIn: authResult.ExpiresIn || 3600,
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
      message: 'Account activated successfully',
    };

    logger.info('User accepted invitation', { userId: user.userId, email });

    return c.json(response, 200);
  } catch (error: any) {
    logger.error('Accept invitation failed', error);

    if (error instanceof AppError) {
      return c.json(
        {
          success: false,
          error: error.message,
          code: error.code,
          details: error.details,
        },
        error.statusCode
      );
    }

    return c.json(
      {
        success: false,
        error: 'Failed to accept invitation',
        code: ErrorCode.INTERNAL_ERROR,
      },
      500
    );
  }
});

export default auth;
