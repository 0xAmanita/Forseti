import { describe, it, expect, vi } from "vitest"
import { Worksheet0619EService } from "../worksheet-0619e.service"
import {
  WithholdingTransaction,
  WithholdingAgent,
  SourceCriteria,
} from "../../types"
import { round2 } from "@ph-tax/shared"

vi.mock("../atc-grouping.service", () => ({
  AtcGroupingService: {
    groupByAtc: vi.fn((transactions, _opts) => {
      if (transactions.length === 0) return []
      // Simple grouping by ATC for testing
      const grouped = new Map()
      transactions.forEach((t) => {
        const key = `${t.atcCode}|${t.taxRate.toFixed(6)}`
        if (!grouped.has(key)) {
          grouped.set(key, {
            atcCode: t.atcCode,
            taxRate: t.taxRate,
            taxRatePercent: t.taxRate * 100,
            natureOfIncomePayment: t.natureOfIncomePayment,
            taxBase: 0,
            taxWithheld: 0,
            transactionCount: 0,
            payeeCount: new Set(),
          })
        }
        const group = grouped.get(key)
        group.taxBase = round2(group.taxBase + t.taxBase)
        group.taxWithheld = round2(group.taxWithheld + t.taxWithheld)
        group.transactionCount += 1
        group.payeeCount.add(t.payeeTin)
      })
      return Array.from(grouped.values()).map((g) => ({
        ...g,
        payeeCount: g.payeeCount.size,
      }))
    }),
    summarise: vi.fn((transactions, atcGroups) => ({
      totalTaxBase: transactions.reduce((acc, t) => round2(acc + t.taxBase), 0),
      totalTaxWithheld: transactions.reduce(
        (acc, t) => round2(acc + t.taxWithheld),
        0
      ),
      transactionCount: transactions.length,
      payeeCount: new Set(transactions.map((t) => t.payeeTin)).size,
      atcCount: atcGroups.length,
    })),
  },
}))

vi.mock("../../utils/validators", () => ({
  getCurrentTimestamp: () => "2026-02-01T10:00:00Z",
}))

describe("Worksheet0619EService", () => {
  const agent: WithholdingAgent = {
    registeredName: "TEST COMPANY INC.",
    tin: "123-456-789-00000",
    rdoCode: "CAG",
    registeredAddress: "123 Main St, Manila",
    zipCode: "1000",
    categoryOfWithholdingAgent: "PRIVATE",
  }

  const sourceCriteria: SourceCriteria = {
    entityType: "PURCHASE_INVOICE",
    status: "POSTED",
    dateField: "invoiceDate",
    dateFrom: "2026-01-01",
    dateTo: "2026-01-31",
    minTaxWithheld: 0,
  }

  it("builds valid 0619-E worksheet with transactions", () => {
    const transactions: WithholdingTransaction[] = [
      {
        purchaseInvoiceId: "inv-1",
        supplierInvoiceNumber: "SUPP-001",
        invoiceDate: "2026-01-15",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-1",
        payeeName: "Supplier A",
        payeeTin: "111-111-111-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 10000,
        taxRate: 0.02,
        taxWithheld: 200,
      },
      {
        purchaseInvoiceId: "inv-2",
        supplierInvoiceNumber: "SUPP-002",
        invoiceDate: "2026-01-20",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-2",
        payeeName: "Supplier B",
        payeeTin: "222-222-222-00000",
        atcCode: "WC100",
        atcSource: "SUPPLIER_DEFAULT",
        natureOfIncomePayment: "PAYMENTS TO CONTRACTORS",
        taxBase: 5000,
        taxRate: 0.02,
        taxWithheld: 100,
      },
    ]

    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.formType).toBe("0619E")
    expect(result.periodCode).toBe("2026-01")
    expect(result.month).toBe(1)
    expect(result.monthOfQuarter).toBe(1)
    expect(result.summary.totalTaxWithheld).toBe(300)
    expect(result.summary.totalTaxBase).toBe(15000)
    expect(result.summary.transactionCount).toBe(2)
    expect(result.dataStability).toBe("PROVISIONAL")
  })

  it("handles zero transactions", () => {
    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions: [],
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.summary.totalTaxWithheld).toBe(0)
    expect(result.summary.transactionCount).toBe(0)
    expect(result.atcGroups).toEqual([])
    // Should have NO_WITHHOLDING_TRANSACTIONS warning
    const hasWarning = result.warnings.some(
      (w) => w.code === "NO_WITHHOLDING_TRANSACTIONS"
    )
    expect(hasWarning).toBe(true)
  })

  it("does not include payeeSchedule or monthlyBreakdown", () => {
    const transactions: WithholdingTransaction[] = [
      {
        purchaseInvoiceId: "inv-1",
        supplierInvoiceNumber: "SUPP-001",
        invoiceDate: "2026-01-15",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-1",
        payeeName: "Supplier A",
        payeeTin: "111-111-111-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 10000,
        taxRate: 0.02,
        taxWithheld: 200,
      },
    ]

    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.payeeSchedule).toBeUndefined()
    expect(result.monthlyBreakdown).toBeUndefined()
  })

  it("formLines line 12 equals summary.totalTaxWithheld", () => {
    const transactions: WithholdingTransaction[] = [
      {
        purchaseInvoiceId: "inv-1",
        supplierInvoiceNumber: "SUPP-001",
        invoiceDate: "2026-01-15",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-1",
        payeeName: "Supplier A",
        payeeTin: "111-111-111-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 10000,
        taxRate: 0.02,
        taxWithheld: 200,
      },
    ]

    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    const line12 = result.formLines.find((l) => l.line === "12")
    expect(line12?.value).toBe(result.summary.totalTaxWithheld)
  })

  it("formLines line 16 equals line 12 plus penalties (all zero)", () => {
    const transactions: WithholdingTransaction[] = [
      {
        purchaseInvoiceId: "inv-1",
        supplierInvoiceNumber: "SUPP-001",
        invoiceDate: "2026-01-15",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-1",
        payeeName: "Supplier A",
        payeeTin: "111-111-111-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 10000,
        taxRate: 0.02,
        taxWithheld: 200,
      },
    ]

    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    const line12 = result.formLines.find((l) => l.line === "12")
    const line16 = result.formLines.find((l) => l.line === "16")
    expect(line16?.value).toBe(line12?.value)
  })

  it("sets dataStability to STABLE when period is LOCKED", () => {
    const transactions: WithholdingTransaction[] = [
      {
        purchaseInvoiceId: "inv-1",
        supplierInvoiceNumber: "SUPP-001",
        invoiceDate: "2026-01-15",
        monthCode: "2026-01",
        monthOfQuarter: 1,
        supplierId: "supp-1",
        payeeName: "Supplier A",
        payeeTin: "111-111-111-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 10000,
        taxRate: 0.02,
        taxWithheld: 200,
      },
    ]

    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        {
          period: "2026-01",
          status: "LOCKED",
          lockedAt: "2026-02-01",
          lockedBy: "user-1",
        },
      ],
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.dataStability).toBe("STABLE")
  })

  it("includes generatedAt and actor info", () => {
    const result = Worksheet0619EService.build({
      periodCode: "2026-01",
      transactions: [],
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [{ period: "2026-01", status: "OPEN" }],
      actor: { userId: "user-123", email: "john@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.generatedAt).toBe("2026-02-01T10:00:00Z")
    expect(result.generatedBy).toBe("user-123")
    expect(result.generatedByEmail).toBe("john@example.com")
  })
})
