import { Hono } from "hono"
import { cors } from "hono/cors"
import { logger as honoLogger } from "hono/logger"
import { PeriodLockedError } from "@ph-tax/shared"
import invoicesRoutes from "./routes/invoices.routes"
import reportsRoutes from "./routes/reports.routes"
import memoRoutes from "./routes/memo.routes"
import purchaseInvoicesRoutes from "./routes/purchase-invoices.routes"
import purchasePaymentsRoutes from "./routes/purchase-payments.routes"
import withholdingTaxRoutes from "./routes/withholding-tax.routes"
import vat2550qRoutes from "./routes/vat-2550q.routes"
import { logger } from "./utils/logger"
import { ErrorCode, AppError, HonoVariables } from "./types"

const app = new Hono<{ Variables: HonoVariables }>()

app.use("*", honoLogger())

app.options("*", (c) => c.text("", 204))

app.use(
  "*",
  cors({
    origin: (origin) => {
      if (!origin) return "*"
      return origin
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: [
      "Content-Type",
      "Authorization",
      "If-Match",
      "X-Requested-With",
      "X-Api-Key",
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

app.route("/sales-invoices", invoicesRoutes)
app.route("/purchase-invoices", purchaseInvoicesRoutes)
app.route("/reports", reportsRoutes)
app.route("/withholding-tax", withholdingTaxRoutes)
app.route("/tax/vat/2550q", vat2550qRoutes)
app.route("/", memoRoutes)
app.route("/", purchasePaymentsRoutes)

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

  if (err instanceof PeriodLockedError) {
    return c.json(
      {
        success: false,
        error: `Accounting period ${err.period} is locked; cannot ${err.action}`,
        code: ErrorCode.PERIOD_LOCKED,
        details: {
          period: err.period,
          attemptedDate: err.attemptedDate,
          action: err.action,
          lockedAt: err.lockedAt,
          lockedBy: err.lockedBy,
          lockReason: err.lockReason,
        },
      },
      423
    )
  }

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
