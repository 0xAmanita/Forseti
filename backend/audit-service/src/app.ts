import { Hono } from "hono"

const app = new Hono()

app.get("/health", (c) => {
  return c.json({
    status: "healthy",
    service: "ph-tax-audit-service",
    timestamp: new Date().toISOString(),
  })
})

export default app
