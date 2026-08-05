/**
 * Lambda Handler Entry Point
 * Exports Hono app as AWS Lambda handler
 */

import { handle } from "hono/aws-lambda"
import app from "./app"
import { logger } from "./utils/logger"

logger.info("Invoice series service Lambda initialized", {
  nodeVersion: process.version,
  env: process.env.NODE_ENV,
  region: process.env.REGION,
})

export const handler = handle(app)
