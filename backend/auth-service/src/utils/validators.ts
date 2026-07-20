/**
 * Validation Utilities
 */

import { UserRole, ErrorCode, AppError } from '../types';

/**
 * Validate email format
 */
export function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Validate password strength
 */
export function validatePassword(password: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (password.length < 12) {
    errors.push('Password must be at least 12 characters long');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  if (!/[^a-zA-Z0-9]/.test(password)) {
    errors.push('Password must contain at least one special character');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Validate user role
 */
export function validateRole(role: string): role is UserRole {
  return ['Admin', 'Accountant', 'Encoder', 'ReadOnly'].includes(role);
}

/**
 * Validate required fields
 */
export function validateRequiredFields<T extends Record<string, any>>(
  data: T,
  requiredFields: (keyof T)[]
): void {
  const missing = requiredFields.filter((field) => !data[field]);

  if (missing.length > 0) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      'Missing required fields',
      { missingFields: missing }
    );
  }
}

/**
 * Validate email and throw if invalid
 */
export function assertValidEmail(email: string): void {
  if (!validateEmail(email)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      'Invalid email format',
      { field: 'email' }
    );
  }
}

/**
 * Validate password and throw if invalid
 */
export function assertValidPassword(password: string): void {
  const result = validatePassword(password);
  if (!result.valid) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      'Password does not meet requirements',
      { errors: result.errors }
    );
  }
}

/**
 * Validate role and throw if invalid
 */
export function assertValidRole(role: string): asserts role is UserRole {
  if (!validateRole(role)) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      'Invalid user role',
      { field: 'role', allowedValues: ['Admin', 'Accountant', 'Encoder', 'ReadOnly'] }
    );
  }
}

/**
 * Sanitize string input
 */
export function sanitizeString(input: string): string {
  return input.trim().replace(/\s+/g, ' ');
}

/**
 * Generate ISO timestamp in Manila timezone
 */
export function getManilaTimestamp(): string {
  return new Date().toLocaleString('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).replace(/(\d+)\/(\d+)\/(\d+),\s(\d+):(\d+):(\d+)/, '$3-$1-$2T$4:$5:$6+08:00');
}

/**
 * Get current ISO timestamp
 */
export function getCurrentTimestamp(): string {
  return new Date().toISOString();
}
