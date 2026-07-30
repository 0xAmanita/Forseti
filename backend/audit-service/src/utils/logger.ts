/**
 * Structured Logger Utility for Audit Service
 *
 * Provides pretty printing in development and structured JSON output in production
 * for AWS CloudWatch Log Insights parsing.
 */

import { config } from "./config"

type LogLevel = "debug" | "info" | "warn" | "error"

interface LogContext {
  [key: string]: unknown
}

class Logger {
  private isDevelopment = config.isDevelopment()

  /**
   * Internal log formatter dispatching formatted output to console
   */
  private log(level: LogLevel, message: string, context?: LogContext): void {
    const logEntry = {
      timestamp: new Date().toISOString(),
      level: level.toUpperCase(),
      message,
      ...context,
    }

    if (this.isDevelopment) {
      // Human-readable output for local development terminal
      console[level === "error" ? "error" : "log"](
        `[${logEntry.level}] ${logEntry.message}`,
        context ? context : ""
      )
    } else {
      // Structured JSON logging for CloudWatch Log Insights ingestion
      console.log(JSON.stringify(logEntry))
    }
  }

  debug(message: string, context?: LogContext): void {
    if (this.isDevelopment) {
      this.log("debug", message, context)
    }
  }

  info(message: string, context?: LogContext): void {
    this.log("info", message, context)
  }

  warn(message: string, context?: LogContext): void {
    this.log("warn", message, context)
  }

  error(message: string, error?: unknown, context?: LogContext): void {
    const err = error instanceof Error ? error : undefined

    this.log("error", message, {
      ...context,
      ...(err ? { ...err, error: err.message, stack: err.stack } : { error }),
    })
  }
}

export const logger = new Logger()
