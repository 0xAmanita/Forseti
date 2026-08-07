/**
 * Attachment record / status types shared by the generic attachment service
 * (DS-03) and any service that orchestrates attachment persistence.
 */
import type { AttachmentEntityType } from "./entity-types"

export type AttachmentStatus = "PENDING" | "CONFIRMED" | "ARCHIVED"

/**
 * Shape of a row in the shared `ph-tax-attachments` table. Downstream
 * services (e.g. invoice-service for PI-05) read these rows directly through
 * the shared repository so there is no per-service divergence in the schema.
 */
export interface AttachmentRecord {
  attachmentId: string
  entityType: AttachmentEntityType
  entityId: string
  entityKey: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  s3Bucket: string
  s3Key: string
  status: AttachmentStatus
  uploadedBy: string
  uploadedByEmail: string
  createdAt: string
  confirmedAt?: string
  archivedAt?: string
  archivedBy?: string
}

export interface CreateAttachmentRecordInput {
  attachmentId: string
  entityType: AttachmentEntityType
  entityId: string
  entityKey: string
  fileName: string
  contentType: string
  fileSizeBytes: number
  s3Bucket: string
  s3Key: string
  uploadedBy: string
  uploadedByEmail: string
  createdAt: string
}
