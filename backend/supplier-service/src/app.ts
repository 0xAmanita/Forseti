/**
 * Supplier Service Hono Application Entry Point
 */

import { Hono } from "hono"
import type { ContentfulStatusCode } from "hono/utils/http-status"
import { cors } from "hono/cors"
import { logger as honoLogger } from "hono/logger"
import supplierRoutes from "./routes/supplier.routes"
import { logger } from "./utils/logger"
import { ErrorCode, AppError, HonoVariables } from "./types"

const app = new Hono<{ Variables: HonoVariables }>()

app.use("*", honoLogger())

app.use(
  "*",
  cors({
    origin: (origin) => {
      const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(",") || [
        "http://localhost:3000",
        "http://localhost:5173",
      ]

      if (process.env.NODE_ENV === "development") {
        return origin
      }

      return allowedOrigins.includes(origin) ? origin : allowedOrigins[0]
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "If-Match",
      "X-Requested-With",
    ],
    exposeHeaders: ["Content-Length", "X-Request-Id"],
    maxAge: 86400,
  })
)

app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    service: "ph-tax-supplier-service",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  })
})

app.route("/suppliers", supplierRoutes)

app.notFound((c) => {
  return c.json(
    {
      success: false,
      error: "Resource not found",
      code: ErrorCode.NOT_FOUND,
      path: c.req.path,
    },
    404
  )
})

app.onError((err, c) => {
  logger.error("Unhandled error in supplier-service", err, {
    path: c.req.path,
    method: c.req.method,
  })

  if (err instanceof AppError) {
    return c.json(
      {
        success: false,
        error: err.message,
        code: err.code,
        details: err.details,
      },
      err.statusCode as ContentfulStatusCode
    )
  }

  return c.json(
    {
      success: false,
      error:
        process.env.NODE_ENV === "development"
          ? err.message
          : "Internal server error",
      code: ErrorCode.INTERNAL_ERROR,
    },
    500 as const
  )
})

export default app
