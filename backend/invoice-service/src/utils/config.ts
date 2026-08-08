import { EnvironmentConfig } from "../types"

class Config {
  private config: EnvironmentConfig

  constructor() {
    this.config = this.loadConfig()
    this.validateConfig()
  }

  private loadConfig(): EnvironmentConfig {
    return {
      USER_POOL_ID: process.env.USER_POOL_ID || "",
      CLIENT_ID: process.env.CLIENT_ID || "",
      APP_TABLE: process.env.APP_TABLE || "",
      SALES_INVOICE_PDF_BUCKET: process.env.SALES_INVOICE_PDF_BUCKET || "",
      ATTACHMENTS_TABLE: process.env.ATTACHMENTS_TABLE || "",
      ATTACHMENTS_BUCKET: process.env.ATTACHMENTS_BUCKET || "",
      PURCHASE_INVOICE_ATTACHMENT_MAX_BYTES:
        Number(process.env.PURCHASE_INVOICE_ATTACHMENT_MAX_BYTES) ||
        10 * 1024 * 1024, // default 10 MB, configurable, never hardcoded (NF-06)
      REGION: process.env.REGION || process.env.AWS_REGION || "ap-southeast-1",
      TZ: process.env.TZ || "Asia/Manila",
      NODE_ENV: process.env.NODE_ENV || "development",
    }
  }

  private validateConfig(): void {
    const required: (keyof EnvironmentConfig)[] = [
      "USER_POOL_ID",
      "CLIENT_ID",
      "APP_TABLE",
      "SALES_INVOICE_PDF_BUCKET",
      "ATTACHMENTS_TABLE",
      "ATTACHMENTS_BUCKET",
      "REGION",
    ]

    const missing = required.filter((key) => !this.config[key])

    if (missing.length > 0) {
      throw new Error(
        `Missing required environment variables: ${missing.join(", ")}`
      )
    }
  }

  get<K extends keyof EnvironmentConfig>(key: K): EnvironmentConfig[K] {
    return this.config[key]
  }

  getAll(): EnvironmentConfig {
    return { ...this.config }
  }

  isDevelopment(): boolean {
    return this.config.NODE_ENV === "development"
  }

  isProduction(): boolean {
    return this.config.NODE_ENV === "production"
  }
}

export const config = new Config()
