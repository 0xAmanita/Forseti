import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    exclude: ["node_modules", "dist"],
    env: {
      USER_POOL_ID: "us-east-1_TestPool",
      CLIENT_ID: "test-client-id",
      APP_TABLE: "ph-tax-table-test",
      AUDIT_LOG_TABLE: "ph-tax-audit-log-test",
      SALES_INVOICE_PDF_BUCKET: "ph-tax-sales-invoice-pdfs-test",
      ATTACHMENTS_TABLE: "ph-tax-attachments-test",
      ATTACHMENTS_BUCKET: "ph-tax-attachments-bucket-test",
      REGION: "us-east-1",
      TZ: "Asia/Manila",
      NODE_ENV: "test",
    },
  },
})
