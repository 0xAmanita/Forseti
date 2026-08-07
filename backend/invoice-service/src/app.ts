import { Hono } from "hono"
import { cors } from "hono/cors"
import { logger as honoLogger } from "hono/logger"
import invoicesRoutes from "./routes/invoices.routes"
import reportsRoutes from "./routes/reports.routes"
import memoRoutes from "./routes/memo.routes"
import purchaseInvoicesRoutes from "./routes/purchase-invoices.routes"
import purchasePaymentsRoutes from "./routes/purchase-payments.routes"
import reportsRoutes from "./routes/reports.routes"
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
    service: "ph-tax-invoice-service",
    timestamp: new Date().toISOString(),
    version: "1.0.0",
  })
})

app.route("/", memoRoutes)
app.route("/", purchasePaymentsRoutes)
app.route("/reports", reportsRoutes)
app.route("/sales-invoices", invoicesRoutes)
app.route("/reports", reportsRoutes)
app.route("/purchase-invoices", purchaseInvoicesRoutes)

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
  logger.error("Unhandled error", err, {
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
      err.statusCode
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
