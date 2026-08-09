export type PeriodStatus = "OPEN" | "LOCKED"
export type LockScope = "MONTH" | "QUARTER"

/** The shape actually persisted in ph-tax-table. */
export interface AccountingPeriodRecord {
  PK: string
  SK: string
  GSI1PK: string
  GSI1SK: string
  entityType: "ACCOUNTING_PERIOD"
  period: string
  year: number
  month: number
  quarter: number
  periodStart: string
  periodEnd: string
  status: PeriodStatus
  version: number
  lockedAt?: string
  lockedBy?: string
  lockedByEmail?: string
  lockReason?: string
  lockScope?: LockScope
  lockRequestCode?: string
  unlockedAt?: string
  unlockedBy?: string
  unlockedByEmail?: string
  unlockReason?: string
  lockCount: number
  unlockCount: number
  createdAt: string
  updatedAt: string
}

/** Minimal projection the enforcement guard needs. */
export interface PeriodLockState {
  period: string
  status: PeriodStatus
  lockedAt?: string
  lockedBy?: string
  lockReason?: string
}
