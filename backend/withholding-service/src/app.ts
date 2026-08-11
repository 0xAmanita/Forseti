import { Hono } from "hono"
import { cors } from "hono/cors"
import { logger as honoLogger } from "hono/logger"
import withholdingRoutes from "./routes/withholding.routes"
import { AppError, ErrorCode, HonoVariables } from "./types"

const app = new Hono<{ Variables: HonoVariables }>()

// Global middleware
app.use("*", honoLogger())

app.options("*", (c) => c.body(null, 204))

app.use(
  "*",
  cors({
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization", "X-Requested-With"],
    exposeHeaders: ["Content-Length", "X-Request-Id"],
    credentials: true,
    maxAge: 86400, // 24 hours
  })
)

// Health check endpoint
app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    service: "ph-tax-withholding-service",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  })
})

// API routes
app.route("/tax/withholding", withholdingRoutes)

// 404 handler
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

// Global error handler
// No PeriodLockedError branch here, deliberately: this service never calls
// the period guard - generation is allowed on LOCKED periods (AD-7); the
// lock is surfaced via dataStability, not enforced.
app.onError((err, c) => {
  if (err instanceof AppError) {
    return c.json(
      {
        success: false,
        error: err.message,
        code: err.code,
        details: err.details,
      },
      err.statusCode
    )
  }

  console.error("Unhandled error in withholding-service", err)

  return c.json(
    {
      success: false,
      error:
        process.env.NODE_ENV === "development"
          ? err.message
          : "Internal server error",
      code: ErrorCode.INTERNAL_ERROR,
    },
    500
  )
})

export default app
