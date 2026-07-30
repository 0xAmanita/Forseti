export interface AuditEnvironmentConfig {
  USER_POOL_ID: string
  CLIENT_ID: string
  AUDIT_LOG_TABLE: string
  REGION: string
  TZ: string
  NODE_ENV: string
}

class Config {
  private config: AuditEnvironmentConfig

  constructor() {
    this.config = this.loadConfig()
  }

  private loadConfig(): AuditEnvironmentConfig {
    return {
      USER_POOL_ID: process.env.USER_POOL_ID || "",
      CLIENT_ID: process.env.CLIENT_ID || "",
      AUDIT_LOG_TABLE: process.env.AUDIT_LOG_TABLE || "ph-tax-audit-log",
      REGION: process.env.REGION || process.env.AWS_REGION || "ap-southeast-1",
      TZ: process.env.TZ || "Asia/Manila",
      NODE_ENV: process.env.NODE_ENV || "development",
    }
  }

  get<K extends keyof AuditEnvironmentConfig>(key: K): AuditEnvironmentConfig[K] {
    return this.config[key]
  }

  getAll(): AuditEnvironmentConfig {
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
