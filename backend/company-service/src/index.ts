import { handle } from "hono/aws-lambda"
import app from "./app"
import { logger } from "./utils/logger"

logger.info("Company service Lambda initialized", {
  nodeVersion: process.version,
  env: process.env.NODE_ENV,
  region: process.env.REGION,
})

export const handler = handle(app)
