import { Hono } from "hono"
import { cors } from "hono/cors"
import { logger as honoLogger } from "hono/logger"
import taxRateRoutes from "./routes/tax-rate.routes"
import { HonoVariables } from "./types"

const app = new Hono<{ Variables: HonoVariables }>()

// Global middleware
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
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    exposeHeaders: ["Content-Length", "X-Request-Id"],
    maxAge: 86400, // 24 hours
  })
)

// Health check endpoint
app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    service: "ph-tax-tax-rate-service",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  })
})

// API routes
app.route("/tax-rates", taxRateRoutes)

// 404 handler
app.notFound((c) => {
  return c.json(
    {
      success: false,
      error: "Resource not found",
      path: c.req.path,
    },
    404
  )
})

// Global error handler
app.onError((err, c) => {
  console.error("Unhandled error in tax-rate-service", err)

  return c.json(
    {
      success: false,
      error:
        process.env.NODE_ENV === "development"
          ? err.message
          : "Internal server error",
    },
    500
  )
})

export default app
