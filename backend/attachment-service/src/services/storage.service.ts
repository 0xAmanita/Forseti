/**
 * Storage Service
 * S3 pre-signed upload URLs and upload verification
 */

import {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  S3ServiceException,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { config } from "../utils/config"
import { logger } from "../utils/logger"

const client = new S3Client({
  region: config.get("REGION"),
  requestChecksumCalculation: "WHEN_REQUIRED",
})

const UPLOAD_URL_EXPIRY_SECONDS = 5 * 60 // 5 minutes

export interface PresignedUpload {
  uploadUrl: string
  expiresAt: string
}

export class StorageService {
  /**
   * Generate a short-lived pre-signed PUT URL for a direct browser upload
   */
  static async createPresignedUploadUrl(
    s3Key: string,
    contentType: string,
    contentMD5?: string
  ): Promise<PresignedUpload> {
    const command = new PutObjectCommand({
      Bucket: config.get("ATTACHMENTS_BUCKET"),
      Key: s3Key,
      ContentType: contentType,
      ContentMD5: contentMD5,
    })

    // TEMP DEBUG (remove after verification): confirm the checksum field is
    // baked into the signed command.
    console.log("[StorageService] PutObjectCommand input:", command.input)

    const uploadUrl = await getSignedUrl(client, command, {
      expiresIn: UPLOAD_URL_EXPIRY_SECONDS,
    })

    const expiresAt = new Date(
      Date.now() + UPLOAD_URL_EXPIRY_SECONDS * 1000
    ).toISOString()

    return { uploadUrl, expiresAt }
  }

  /**
   * Check whether an object actually landed in S3 - the only guard against
   * confirming an upload that never happened.
   */
  static async objectExists(s3Key: string): Promise<boolean> {
    try {
      await client.send(
        new HeadObjectCommand({
          Bucket: config.get("ATTACHMENTS_BUCKET"),
          Key: s3Key,
        })
      )
      return true
    } catch (error) {
      if (
        error instanceof S3ServiceException &&
        (error.name === "NotFound" || error.$metadata.httpStatusCode === 404)
      ) {
        return false
      }

      logger.error("Failed to check object existence", error, { s3Key })
      throw error
    }
  }
}
