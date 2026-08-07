export interface TinValidationResult {
  valid: boolean
  missing: boolean
  normalized?: string
  message: string
}

export function validateTIN(
  tin: string | null | undefined
): TinValidationResult {
  // Missing value
  if (tin == null || tin.trim() === "") {
    return {
      valid: false,
      missing: true,
      message: "TIN is required.",
    }
  }

  // Remove hyphens and whitespace
  const normalized = tin.replace(/-/g, "").replace(/\s+/g, "")

  // Digits only
  if (!/^\d+$/.test(normalized)) {
    return {
      valid: false,
      missing: false,
      normalized,
      message: "TIN must contain digits only.",
    }
  }

  // Length must be between 9 and 14 digits
  if (normalized.length < 9 || normalized.length > 14) {
    return {
      valid: false,
      missing: false,
      normalized,
      message: "TIN must contain 9 to 14 digits.",
    }
  }

  // Reject placeholder TINs
  if (/^0+$/.test(normalized)) {
    return {
      valid: false,
      missing: false,
      normalized,
      message: "TIN cannot contain all zeros.",
    }
  }

  return {
    valid: true,
    missing: false,
    normalized,
    message: "Valid TIN.",
  }
}
