/**
 * Cursor-based pagination helpers for GET /customers.
 *
 * DynamoDB Query pagination is LastEvaluatedKey-based, not offset-based, so
 * the API exposes an opaque `cursor` (base64url of the raw key) rather than
 * a page number - an offset would require scanning-and-discarding.
 */

import { ErrorCode, AppError } from "../types"

const DEFAULT_LIMIT = 20
const MAX_LIMIT = 100

export function parseLimit(raw: string | undefined): number {
  if (raw === undefined) {
    return DEFAULT_LIMIT
  }

  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_LIMIT) {
    throw new AppError(
      400,
      ErrorCode.INVALID_INPUT,
      `limit must be an integer between 1 and ${MAX_LIMIT}`,
      { field: "limit", value: raw }
    )
  }

  return parsed
}

export function encodeCursor(key: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(key)).toString("base64url")
}

export function decodeCursor(
  cursor: string | undefined
): Record<string, unknown> | undefined {
  if (cursor === undefined) {
    return undefined
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf-8")
    ) as Record<string, unknown>

    if (typeof decoded !== "object" || decoded === null) {
      throw new Error("cursor did not decode to an object")
    }

    return decoded
  } catch {
    throw new AppError(400, ErrorCode.INVALID_INPUT, "Invalid cursor", {
      field: "cursor",
    })
  }
}
