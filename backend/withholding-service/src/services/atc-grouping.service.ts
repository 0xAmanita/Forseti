import { round2 } from "@ph-tax/shared"
import { toRate6, ratePercent } from "../utils/atc"
import type {
  WithholdingTransaction,
  AtcGroup,
  PayeeScheduleLine,
  MonthlyRemittanceLine,
  WorksheetSummary,
} from "../types"

export class AtcGroupingService {
  static groupByAtc(
    transactions: WithholdingTransaction[],
    opts: { withMonthlyBreakdown: boolean }
  ): AtcGroup[] {
    const groupMap = new Map<string, AtcGroup>()

    for (const txn of transactions) {
      const key = `${txn.atcCode}|${toRate6(txn.taxRate)}`

      if (!groupMap.has(key)) {
        groupMap.set(key, {
          atcCode: txn.atcCode,
          taxRate: txn.taxRate,
          taxRatePercent: ratePercent(txn.taxRate),
          natureOfIncomePayment: txn.natureOfIncomePayment,
          taxBase: 0,
          taxWithheld: 0,
          transactionCount: 0,
          payeeCount: 0,
          ...(opts.withMonthlyBreakdown && {
            monthlyTaxWithheld: [0, 0, 0],
            monthlyTaxBase: [0, 0, 0],
          }),
        })
      }

      const group = groupMap.get(key)!
      group.taxBase = round2(group.taxBase + txn.taxBase)
      group.taxWithheld = round2(group.taxWithheld + txn.taxWithheld)
      group.transactionCount++

      if (opts.withMonthlyBreakdown) {
        const monthIndex = txn.monthOfQuarter - 1
        group.monthlyTaxBase![monthIndex] = round2(
          (group.monthlyTaxBase![monthIndex] || 0) + txn.taxBase
        )
        group.monthlyTaxWithheld![monthIndex] = round2(
          (group.monthlyTaxWithheld![monthIndex] || 0) + txn.taxWithheld
        )
      }
    }

    const groups = Array.from(groupMap.values())

    // Count distinct payees per group
    for (const group of groups) {
      const key = `${group.atcCode}|${toRate6(group.taxRate)}`
      const payeesInGroup = new Set<string>()

      for (const txn of transactions) {
        if (`${txn.atcCode}|${toRate6(txn.taxRate)}` === key) {
          const payeeKey = txn.payeeTin || `NO-TIN:${txn.supplierId}`
          payeesInGroup.add(payeeKey)
        }
      }

      group.payeeCount = payeesInGroup.size
    }

    // Sort by atcCode asc, then taxRate asc
    groups.sort((a, b) => {
      if (a.atcCode !== b.atcCode) {
        return a.atcCode.localeCompare(b.atcCode)
      }
      return a.taxRate - b.taxRate
    })

    return groups
  }

  static buildPayeeSchedule(
    transactions: WithholdingTransaction[]
  ): PayeeScheduleLine[] {
    const qapMap = new Map<string, PayeeScheduleLine>()

    for (const txn of transactions) {
      const payeeKey = txn.payeeTin || `NO-TIN:${txn.supplierId}`
      const key = `${payeeKey}|${txn.atcCode}|${toRate6(txn.taxRate)}`

      if (!qapMap.has(key)) {
        qapMap.set(key, {
          payeeTin: txn.payeeTin,
          payeeName: txn.payeeName,
          supplierId: txn.supplierId,
          atcCode: txn.atcCode,
          taxRate: txn.taxRate,
          natureOfIncomePayment: txn.natureOfIncomePayment,
          taxBase: 0,
          taxWithheld: 0,
          transactionCount: 0,
        })
      }

      const line = qapMap.get(key)!
      line.taxBase = round2(line.taxBase + txn.taxBase)
      line.taxWithheld = round2(line.taxWithheld + txn.taxWithheld)
      line.transactionCount++
    }

    const schedule = Array.from(qapMap.values())

    // Sort by payeeName asc, then atcCode, then taxRate
    schedule.sort((a, b) => {
      if (a.payeeName !== b.payeeName) {
        return a.payeeName.localeCompare(b.payeeName)
      }
      if (a.atcCode !== b.atcCode) {
        return a.atcCode.localeCompare(b.atcCode)
      }
      return a.taxRate - b.taxRate
    })

    return schedule
  }

  static buildMonthlyBreakdown(
    transactions: WithholdingTransaction[],
    monthCodes: string[]
  ): MonthlyRemittanceLine[] {
    const monthlyMap = new Map<string, MonthlyRemittanceLine>()

    // Initialize all three months with zero values
    for (let i = 0; i < 3; i++) {
      const monthCode = monthCodes[i] || `MONTH-${i + 1}`
      monthlyMap.set(monthCode, {
        monthCode,
        monthOfQuarter: (i + 1) as 1 | 2 | 3,
        taxBase: 0,
        taxWithheld: 0,
        transactionCount: 0,
      })
    }

    // Accumulate transactions into months
    for (const txn of transactions) {
      const monthCode = txn.monthCode
      const existing = monthlyMap.get(monthCode)
      if (existing) {
        existing.taxBase = round2(existing.taxBase + txn.taxBase)
        existing.taxWithheld = round2(existing.taxWithheld + txn.taxWithheld)
        existing.transactionCount++
      }
    }

    // Return in order (month 1, 2, 3)
    return [
      monthlyMap.get(monthCodes[0])!,
      monthlyMap.get(monthCodes[1])!,
      monthlyMap.get(monthCodes[2])!,
    ]
  }

  static summarise(
    transactions: WithholdingTransaction[],
    atcGroups: AtcGroup[]
  ): Pick<
    WorksheetSummary,
    | "totalTaxBase"
    | "totalTaxWithheld"
    | "transactionCount"
    | "payeeCount"
    | "atcCount"
  > {
    const distinctPayees = new Set<string>()

    for (const txn of transactions) {
      const payeeKey = txn.payeeTin || `NO-TIN:${txn.supplierId}`
      distinctPayees.add(payeeKey)
    }

    let totalTaxBase = 0
    let totalTaxWithheld = 0

    for (const group of atcGroups) {
      totalTaxBase = round2(totalTaxBase + group.taxBase)
      totalTaxWithheld = round2(totalTaxWithheld + group.taxWithheld)
    }

    return {
      totalTaxBase,
      totalTaxWithheld,
      transactionCount: transactions.length,
      payeeCount: distinctPayees.size,
      atcCount: atcGroups.length,
    }
  }
}
