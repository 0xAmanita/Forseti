/**
 * Business entities allowed to hold attachments via the generic attachment
 * service (DS-03). Mirrors the entity-scoped permissions already defined
 * for RBAC (`invoices:*`, `purchases:*`, `returns:*`, `users:*`) - anything
 * with individually addressable records a role can act on.
 *
 * `periods:lock`, `reports:*`, `audit:read`, and `system:configure` are
 * deliberately excluded: they're actions or generated outputs, not
 * individually addressable records a file attaches to.
 */
export const ATTACHMENT_ENTITY_TYPES = [
  "INVOICE",
  "PURCHASE",
  "RETURN",
  "PURCHASE_INVOICE",
  "USER",
] as const

export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number]

export function isAttachmentEntityType(
  value: string
): value is AttachmentEntityType {
  return (ATTACHMENT_ENTITY_TYPES as readonly string[]).includes(value)
}
