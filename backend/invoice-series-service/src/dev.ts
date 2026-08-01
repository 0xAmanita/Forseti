/**
 * Local HTTP Development Server Entrypoint
 * Runs Hono app locally using @hono/node-server
 */

import "dotenv/config"
import { serve } from "@hono/node-server"
import app from "./app"
import { logger } from "./utils/logger"

const port = Number(process.env.PORT) || 3001

logger.info(`Starting invoice series service locally on port ${port}...`, {
  env: process.env.NODE_ENV,
  dynamoEndpoint: process.env.DYNAMODB_ENDPOINT || "AWS Cloud",
  userPoolId: process.env.USER_POOL_ID || "Not Set",
})

serve(
  {
    fetch: app.fetch,
    port,
  },
  (info: { port: number }) => {
    logger.info(
      `🚀 Local Hono Server is running at http://localhost:${info.port}`
    )
  }
)
