/**
 * Configuration and Environment Variable Management
 */

import { EnvironmentConfig } from "../types"

class Config {
  private config: EnvironmentConfig

  constructor() {
    this.config = this.loadConfig()
    this.validateConfig()
  }

  private loadConfig(): EnvironmentConfig {
    const table = process.env.APP_TABLE || "ph-tax-table"
    return {
      USER_POOL_ID: process.env.USER_POOL_ID || "",
      CLIENT_ID: process.env.CLIENT_ID || "",
      INVOICE_SERIES_TABLE: process.env.INVOICE_SERIES_TABLE || table,
      INVOICE_ISSUANCE_TABLE: process.env.INVOICE_ISSUANCE_TABLE || table,
      AUDIT_LOG_TABLE: process.env.AUDIT_LOG_TABLE || table,
      REGION: process.env.REGION || process.env.AWS_REGION || "ap-southeast-1",
      TZ: process.env.TZ || "Asia/Manila",
      NODE_ENV: process.env.NODE_ENV || "development",
    }
  }

  private validateConfig(): void {
    const required: (keyof EnvironmentConfig)[] = [
      "USER_POOL_ID",
      "CLIENT_ID",
      "INVOICE_SERIES_TABLE",
      "INVOICE_ISSUANCE_TABLE",
      "AUDIT_LOG_TABLE",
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
