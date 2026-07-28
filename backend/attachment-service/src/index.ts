/**
 * Lambda Handler Entry Point
 * Exports Hono app as AWS Lambda handler
 */

import { handle } from "hono/aws-lambda"
import app from "./app"
import { logger } from "./utils/logger"

// Log startup
logger.info("Attachment service Lambda initialized", {
  nodeVersion: process.version,
  env: process.env.NODE_ENV,
  region: process.env.REGION,
})

// Export Lambda handler
export const handler = handle(app)
