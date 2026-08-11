import { describe, it, expect, vi } from "vitest"
import { Worksheet1601EQService } from "../worksheet-1601eq.service"
import {
  WithholdingTransaction,
  WithholdingAgent,
  SourceCriteria,
  WithholdingWorksheetItem,
} from "../../types"
import { round2 } from "@ph-tax/shared"

vi.mock("../atc-grouping.service", () => ({
  AtcGroupingService: {
    groupByAtc: vi.fn((transactions, _opts) => {
      if (transactions.length === 0) return []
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
            monthlyTaxWithheld: [0, 0, 0],
            monthlyTaxBase: [0, 0, 0],
          })
        }
        const group = grouped.get(key)
        group.taxBase = round2(group.taxBase + t.taxBase)
        group.taxWithheld = round2(group.taxWithheld + t.taxWithheld)
        group.transactionCount += 1
        group.payeeCount.add(t.payeeTin)
        group.monthlyTaxWithheld[t.monthOfQuarter - 1] = round2(
          group.monthlyTaxWithheld[t.monthOfQuarter - 1] + t.taxWithheld
        )
        group.monthlyTaxBase[t.monthOfQuarter - 1] = round2(
          group.monthlyTaxBase[t.monthOfQuarter - 1] + t.taxBase
        )
      })
      return Array.from(grouped.values()).map((g) => ({
        ...g,
        payeeCount: g.payeeCount.size,
        monthlyTaxWithheld: g.monthlyTaxWithheld,
        monthlyTaxBase: g.monthlyTaxBase,
      }))
    }),
    buildPayeeSchedule: vi.fn(() => []),
    buildMonthlyBreakdown: vi.fn((transactions, monthCodes) => {
      const breakdown = monthCodes.map((code, idx) => ({
        monthCode: code,
        monthOfQuarter: (idx + 1) as 1 | 2 | 3,
        taxBase: 0,
        taxWithheld: 0,
        transactionCount: 0,
      }))
      transactions.forEach((t) => {
        const idx = t.monthOfQuarter - 1
        breakdown[idx].taxBase = round2(breakdown[idx].taxBase + t.taxBase)
        breakdown[idx].taxWithheld = round2(
          breakdown[idx].taxWithheld + t.taxWithheld
        )
        breakdown[idx].transactionCount += 1
      })
      return breakdown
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
  getCurrentTimestamp: () => "2026-04-15T10:00:00Z",
}))

describe("Worksheet1601EQService", () => {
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
    dateTo: "2026-03-31",
    minTaxWithheld: 0,
  }

  it("builds valid 1601-EQ worksheet with transactions from all 3 months", () => {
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
        invoiceDate: "2026-02-20",
        monthCode: "2026-02",
        monthOfQuarter: 2,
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
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
    ]

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map(),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.formType).toBe("1601EQ")
    expect(result.periodCode).toBe("2026-Q1")
    expect(result.quarter).toBe(1)
    expect(result.summary.totalTaxWithheld).toBe(600)
    expect(result.summary.transactionCount).toBe(3)
    expect(result.dataStability).toBe("PROVISIONAL")
  })

  it("monthlyBreakdown has exactly 3 entries even with zero transactions in a month", () => {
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
      // No transactions for month 2
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
    ]

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map(),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.monthlyBreakdown?.length).toBe(3)
    expect(result.monthlyBreakdown?.[1].taxWithheld).toBe(0)
    expect(result.monthlyBreakdown?.[1].transactionCount).toBe(0)
  })

  it("lessRemittedPreviousMonths sums 0619-E worksheets for months 1 and 2", () => {
    const worksheet0619EMon1: WithholdingWorksheetItem = {
      worksheetId: "ws-0619E-2026-01",
      formType: "0619E",
      formName: "BIR Form No. 0619-E",
      formRevision: "January 2018 (ENCS)",
      periodCode: "2026-01",
      periodScope: "MONTH",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      year: 2026,
      quarter: 1,
      month: 1,
      monthOfQuarter: 1,
      basis: "ACCRUAL",
      status: "GENERATED",
      revision: 1,
      withholdingAgent: agent,
      summary: {
        totalTaxBase: 10000,
        totalTaxWithheld: 200,
        transactionCount: 1,
        payeeCount: 1,
        atcCount: 1,
      },
      atcGroups: [],
      formLines: [],
      warnings: [],
      sourceCriteria,
      sourceTransactionIds: [],
      sourceTransactionCount: 0,
      sourcePeriodLocks: [],
      dataStability: "PROVISIONAL",
      truncated: false,
      generatedAt: "2026-02-01T00:00:00Z",
      generatedBy: "user-1",
      generatedByEmail: "user@example.com",
      createdAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-02-01T00:00:00Z",
      version: 1,
      PK: "WHTAX#0619E#2026-01",
      SK: "WORKSHEET#METADATA",
      entityType: "WITHHOLDING_WORKSHEET",
    }

    const worksheet0619EMon2: WithholdingWorksheetItem = {
      ...worksheet0619EMon1,
      worksheetId: "ws-0619E-2026-02",
      periodCode: "2026-02",
      periodStart: "2026-02-01",
      periodEnd: "2026-02-28",
      month: 2,
      monthOfQuarter: 2,
      summary: {
        ...worksheet0619EMon1.summary,
        totalTaxWithheld: 100,
      },
      PK: "WHTAX#0619E#2026-02",
    }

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
        invoiceDate: "2026-02-20",
        monthCode: "2026-02",
        monthOfQuarter: 2,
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
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
    ]

    const month0619EWorksheets = new Map([
      ["2026-01", worksheet0619EMon1],
      ["2026-02", worksheet0619EMon2],
    ])

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets,
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.summary.lessRemittedPreviousMonths).toBe(300)
  })

  it("taxStillDue = totalTaxWithheld - lessRemittedPreviousMonths", () => {
    const worksheet0619EMon1: WithholdingWorksheetItem = {
      worksheetId: "ws-0619E-2026-01",
      formType: "0619E",
      formName: "BIR Form No. 0619-E",
      formRevision: "January 2018 (ENCS)",
      periodCode: "2026-01",
      periodScope: "MONTH",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      year: 2026,
      quarter: 1,
      month: 1,
      monthOfQuarter: 1,
      basis: "ACCRUAL",
      status: "GENERATED",
      revision: 1,
      withholdingAgent: agent,
      summary: {
        totalTaxBase: 10000,
        totalTaxWithheld: 200,
        transactionCount: 1,
        payeeCount: 1,
        atcCount: 1,
      },
      atcGroups: [],
      formLines: [],
      warnings: [],
      sourceCriteria,
      sourceTransactionIds: [],
      sourceTransactionCount: 0,
      sourcePeriodLocks: [],
      dataStability: "PROVISIONAL",
      truncated: false,
      generatedAt: "2026-02-01T00:00:00Z",
      generatedBy: "user-1",
      generatedByEmail: "user@example.com",
      createdAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-02-01T00:00:00Z",
      version: 1,
      PK: "WHTAX#0619E#2026-01",
      SK: "WORKSHEET#METADATA",
      entityType: "WITHHOLDING_WORKSHEET",
    }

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
        invoiceDate: "2026-02-20",
        monthCode: "2026-02",
        monthOfQuarter: 2,
        supplierId: "supp-2",
        payeeName: "Supplier B",
        payeeTin: "222-222-222-00000",
        atcCode: "WC100",
        atcSource: "SUPPLIER_DEFAULT",
        natureOfIncomePayment: "PAYMENTS TO CONTRACTORS",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 25000,
        taxRate: 0.02,
        taxWithheld: 500,
      },
    ]

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map([["2026-01", worksheet0619EMon1]]),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    const expected = 1000 - 200
    expect(result.summary.taxStillDue).toBe(expected)
  })

  it("detects MONTHLY_REMITTANCE_MISMATCH when 0619-E amount differs", () => {
    const worksheet0619EMon1: WithholdingWorksheetItem = {
      worksheetId: "ws-0619E-2026-01",
      formType: "0619E",
      formName: "BIR Form No. 0619-E",
      formRevision: "January 2018 (ENCS)",
      periodCode: "2026-01",
      periodScope: "MONTH",
      periodStart: "2026-01-01",
      periodEnd: "2026-01-31",
      year: 2026,
      quarter: 1,
      month: 1,
      monthOfQuarter: 1,
      basis: "ACCRUAL",
      status: "GENERATED",
      revision: 1,
      withholdingAgent: agent,
      summary: {
        totalTaxBase: 10000,
        totalTaxWithheld: 200, // Original amount
        transactionCount: 1,
        payeeCount: 1,
        atcCount: 1,
      },
      atcGroups: [],
      formLines: [],
      warnings: [],
      sourceCriteria,
      sourceTransactionIds: [],
      sourceTransactionCount: 0,
      sourcePeriodLocks: [],
      dataStability: "PROVISIONAL",
      truncated: false,
      generatedAt: "2026-02-01T00:00:00Z",
      generatedBy: "user-1",
      generatedByEmail: "user@example.com",
      createdAt: "2026-02-01T00:00:00Z",
      updatedAt: "2026-02-01T00:00:00Z",
      version: 1,
      PK: "WHTAX#0619E#2026-01",
      SK: "WORKSHEET#METADATA",
      entityType: "WITHHOLDING_WORKSHEET",
    }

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
        taxWithheld: 250, // Different from 0619-E's 200
      },
      {
        purchaseInvoiceId: "inv-2",
        supplierInvoiceNumber: "SUPP-002",
        invoiceDate: "2026-02-20",
        monthCode: "2026-02",
        monthOfQuarter: 2,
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
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
    ]

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map([["2026-01", worksheet0619EMon1]]),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    const mismatchWarning = result.warnings.find(
      (w) => w.code === "MONTHLY_REMITTANCE_MISMATCH"
    )
    expect(mismatchWarning).toBeDefined()
    expect(mismatchWarning?.details?.monthCode).toBe("2026-01")
    expect(mismatchWarning?.details?.form0619EAmount).toBe(200)
    expect(mismatchWarning?.details?.recomputedAmount).toBe(250)
  })

  it("sets dataStability to STABLE when all 3 months are LOCKED", () => {
    const transactions: WithholdingTransaction[] = []

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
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
        {
          period: "2026-02",
          status: "LOCKED",
          lockedAt: "2026-03-01",
          lockedBy: "user-1",
        },
        {
          period: "2026-03",
          status: "LOCKED",
          lockedAt: "2026-04-01",
          lockedBy: "user-1",
        },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map(),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    expect(result.dataStability).toBe("STABLE")
  })

  it("Schedule 1 monthly columns sum to totalTaxWithheld", () => {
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
        invoiceDate: "2026-02-20",
        monthCode: "2026-02",
        monthOfQuarter: 2,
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
      {
        purchaseInvoiceId: "inv-3",
        supplierInvoiceNumber: "SUPP-003",
        invoiceDate: "2026-03-10",
        monthCode: "2026-03",
        monthOfQuarter: 3,
        supplierId: "supp-3",
        payeeName: "Supplier C",
        payeeTin: "333-333-333-00000",
        atcCode: "WC160",
        atcSource: "INVOICE_EWT",
        natureOfIncomePayment: "PROFESSIONAL FEES",
        taxBase: 15000,
        taxRate: 0.02,
        taxWithheld: 300,
      },
    ]

    const result = Worksheet1601EQService.build({
      periodCode: "2026-Q1",
      transactions,
      warnings: [],
      agent,
      sourceCriteria,
      sourcePeriodLocks: [
        { period: "2026-01", status: "OPEN" },
        { period: "2026-02", status: "OPEN" },
        { period: "2026-03", status: "OPEN" },
      ],
      monthCodes: ["2026-01", "2026-02", "2026-03"],
      month0619EWorksheets: new Map(),
      actor: { userId: "user-1", email: "user@example.com" },
      basis: "ACCRUAL",
    })

    const monthlySum = result.monthlyBreakdown?.reduce(
      (acc, m) => round2(acc + m.taxWithheld),
      0
    )
    expect(monthlySum).toBe(result.summary.totalTaxWithheld)
  })
})
