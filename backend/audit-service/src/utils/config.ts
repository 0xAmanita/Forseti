/**
 * Configuration and Environment Variable Manager for Audit Service
 */

export interface AuditEnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
}

/**
 * Singleton Config class responsible for loading and querying runtime environment settings
 */
class Config {
  private config: AuditEnvironmentConfig

  constructor() {
    this.config = this.loadConfig()
  }

  /**
   * Loads environment variables with sensible defaults for local development
   */
  private loadConfig(): AuditEnvironmentConfig {
    const table = process.env.APP_TABLE || "ph-tax-table"
    return {
      USER_POOL_ID: process.env.USER_POOL_ID || "",
      CLIENT_ID: process.env.CLIENT_ID || "",
      AUDIT_LOG_TABLE: process.env.AUDIT_LOG_TABLE || table,
      REGION: process.env.REGION || process.env.AWS_REGION || "ap-southeast-1",
      TZ: process.env.TZ || "Asia/Manila",
      NODE_ENV: process.env.NODE_ENV || "development",
    }
  }

  /**
   * Retrieve specific configuration key
   */
  get<K extends keyof AuditEnvironmentConfig>(
    key: K
  ): AuditEnvironmentConfig[K] {
    return this.config[key]
  }

  /**
   * Returns entire environment configuration object
   */
  getAll(): AuditEnvironmentConfig {
    return { ...this.config }
  }

  /**
   * Helper to check if running in development environment
   */
  isDevelopment(): boolean {
    return this.config.NODE_ENV === "development"
  }

  /**
   * Helper to check if running in production environment
   */
  isProduction(): boolean {
    return this.config.NODE_ENV === "production"
  }
}

export const config = new Config()
