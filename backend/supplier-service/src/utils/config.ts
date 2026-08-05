/**
 * Configuration and Environment Variable Manager for Supplier Service
 */

export interface SupplierEnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  APP_TABLE: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
}

class Config {
  private config: SupplierEnvironmentConfig

  constructor() {
    this.config = this.loadConfig()
  }

  private loadConfig(): SupplierEnvironmentConfig {
    return {
      USER_POOL_ID: process.env.USER_POOL_ID || "",
      CLIENT_ID: process.env.CLIENT_ID || "",
      APP_TABLE:
        process.env.APP_TABLE || process.env.TABLE_NAME || "ph-tax-table",
      AUDIT_LOG_TABLE: process.env.AUDIT_LOG_TABLE || "ph-tax-audit-log",
      REGION: process.env.REGION || process.env.AWS_REGION || "ap-southeast-1",
      TZ: process.env.TZ || "Asia/Manila",
      NODE_ENV: process.env.NODE_ENV || "development",
    }
  }

  get<K extends keyof SupplierEnvironmentConfig>(
    key: K
  ): SupplierEnvironmentConfig[K] {
    return this.config[key]
  }

  getAll(): SupplierEnvironmentConfig {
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
