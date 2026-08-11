/**
 * Attachment Storage (DS-03)
 *
 * S3 pre-signed URL helpers used to generate upload URLs and short-lived read
 * (GET) URLs for objects in the shared ph-tax-attachments bucket. Placed in
 * the shared package so any orchestrating service can sign URLs without
 * duplicating the S3 wiring.
 *
 * Environment-driven config (shared with the consuming Lambda services):
 *   - ATTACHMENTS_BUCKET
 *   - REGION / AWS_REGION
 */

import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"

const UPLOAD_URL_EXPIRY_SECONDS = 5 * 60 // 5 minutes
const GET_URL_EXPIRY_SECONDS = 5 * 60 // 5 minutes

export interface PresignedUrl {
  url: string
  expiresIn: number
  expiresAt: string
}

function getBucket(): string {
  return process.env.ATTACHMENTS_BUCKET || ""
}

function getRegion(): string {
  return process.env.REGION || process.env.AWS_REGION || "ap-southeast-1"
}

const client = new S3Client({
  region: getRegion(),
  requestChecksumCalculation: "WHEN_REQUIRED",
})

function toPresignedUrl(url: string, expiresIn: number): PresignedUrl {
  return {
    url,
    expiresIn,
    expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
  }
}

export class AttachmentStorage {
  /**
   * Generate a short-lived pre-signed PUT URL for a direct browser upload.
   */
  static async createPresignedUploadUrl(
    s3Key: string,
    contentType: string,
    contentMD5?: string
  ): Promise<PresignedUrl> {
    const command = new PutObjectCommand({
      Bucket: getBucket(),
      Key: s3Key,
      ContentType: contentType,
      ContentMD5: contentMD5,
    })

    // TEMP DEBUG (remove after verification): confirm the checksum field is
    // baked into the signed command.
    console.log("[AttachmentStorage] PutObjectCommand input:", command.input)

    const url = await getSignedUrl(client, command, {
      expiresIn: UPLOAD_URL_EXPIRY_SECONDS,
    })

    return toPresignedUrl(url, UPLOAD_URL_EXPIRY_SECONDS)
  }

  /**
   * Generate a short-lived pre-signed GET (read) URL for an object.
   */
  static async createPresignedGetUrl(s3Key: string): Promise<PresignedUrl> {
    const command = new GetObjectCommand({
      Bucket: getBucket(),
      Key: s3Key,
    })

    const url = await getSignedUrl(client, command, {
      expiresIn: GET_URL_EXPIRY_SECONDS,
    })

    return toPresignedUrl(url, GET_URL_EXPIRY_SECONDS)
  }
}
