import { describe, it, expect } from "vitest"
import { round2 } from "@ph-tax/shared"
import { AtcGroupingService } from "../atc-grouping.service"
import type { WithholdingTransaction } from "../../types"

describe("AtcGroupingService", () => {
  describe("groupByAtc", () => {
    it("should group two invoices with same ATC and rate into one group", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 2000,
          taxRate: 0.02,
          taxWithheld: 40,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })

      expect(groups).toHaveLength(1)
      expect(groups[0].transactionCount).toBe(2)
      expect(groups[0].taxBase).toBe(3000)
      expect(groups[0].taxWithheld).toBe(60)
    })

    it("should create separate groups for different rates on same ATC", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.05,
          taxWithheld: 50,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })

      expect(groups).toHaveLength(2)
      expect(groups[0].taxRate).toBe(0.02)
      expect(groups[1].taxRate).toBe(0.05)
    })

    it("should populate monthlyTaxWithheld when withMonthlyBreakdown is true", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-02-10",
          monthCode: "2026-02",
          monthOfQuarter: 2,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1500,
          taxRate: 0.02,
          taxWithheld: 30,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: true,
      })

      expect(groups[0].monthlyTaxWithheld).toEqual([20, 30, 0])
      expect(groups[0].monthlyTaxBase).toEqual([1000, 1500, 0])
    })

    it("should not populate monthlyTaxWithheld when withMonthlyBreakdown is false", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })

      expect(groups[0].monthlyTaxWithheld).toBeUndefined()
      expect(groups[0].monthlyTaxBase).toBeUndefined()
    })

    it("should count distinct payees per group", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP001B",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 500,
          taxRate: 0.02,
          taxWithheld: 10,
        },
        {
          purchaseInvoiceId: "inv3",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-25",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })

      expect(groups[0].payeeCount).toBe(2)
    })

    it("should sort by atcCode then taxRate ascending", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.05,
          taxWithheld: 50,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC157",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "RENTAL",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })

      expect(groups[0].atcCode).toBe("WC157")
      expect(groups[1].atcCode).toBe("WC160")
    })
  })

  describe("buildPayeeSchedule", () => {
    it("should create one QAP line per (payee, ATC, rate) combination", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP001B",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 500,
          taxRate: 0.02,
          taxWithheld: 10,
        },
      ]

      const schedule = AtcGroupingService.buildPayeeSchedule(transactions)

      expect(schedule).toHaveLength(1)
      expect(schedule[0].payeeTin).toBe("123456789012")
      expect(schedule[0].taxBase).toBe(1500)
      expect(schedule[0].taxWithheld).toBe(30)
      expect(schedule[0].transactionCount).toBe(2)
    })

    it("should handle TIN-less payees with NO-TIN fallback", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const schedule = AtcGroupingService.buildPayeeSchedule(transactions)

      expect(schedule).toHaveLength(2)
      expect(schedule[0].payeeTin).toBe("")
      expect(schedule[1].payeeTin).toBe("")
    })
  })

  describe("buildMonthlyBreakdown", () => {
    it("should return exactly three entries for a quarter", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const breakdown = AtcGroupingService.buildMonthlyBreakdown(transactions, [
        "2026-01",
        "2026-02",
        "2026-03",
      ])

      expect(breakdown).toHaveLength(3)
      expect(breakdown[0].monthOfQuarter).toBe(1)
      expect(breakdown[1].monthOfQuarter).toBe(2)
      expect(breakdown[2].monthOfQuarter).toBe(3)
    })

    it("should zero-fill empty months", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const breakdown = AtcGroupingService.buildMonthlyBreakdown(transactions, [
        "2026-01",
        "2026-02",
        "2026-03",
      ])

      expect(breakdown[0].taxWithheld).toBe(20)
      expect(breakdown[1].taxWithheld).toBe(0)
      expect(breakdown[2].taxWithheld).toBe(0)
    })

    it("should sum to match total when across all months", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-02-10",
          monthCode: "2026-02",
          monthOfQuarter: 2,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1500,
          taxRate: 0.02,
          taxWithheld: 30,
        },
        {
          purchaseInvoiceId: "inv3",
          supplierInvoiceNumber: "SUP003",
          invoiceDate: "2026-03-05",
          monthCode: "2026-03",
          monthOfQuarter: 3,
          supplierId: "sup3",
          payeeName: "Supplier Three",
          payeeTin: "555555555555",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 2000,
          taxRate: 0.02,
          taxWithheld: 40,
        },
      ]

      const breakdown = AtcGroupingService.buildMonthlyBreakdown(transactions, [
        "2026-01",
        "2026-02",
        "2026-03",
      ])

      const total = round2(
        breakdown[0].taxWithheld +
          breakdown[1].taxWithheld +
          breakdown[2].taxWithheld
      )
      expect(total).toBe(90)
    })
  })

  describe("summarise", () => {
    it("should compute correct totals and counts", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
        {
          purchaseInvoiceId: "inv2",
          supplierInvoiceNumber: "SUP002",
          invoiceDate: "2026-01-20",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup2",
          payeeName: "Supplier Two",
          payeeTin: "987654321012",
          atcCode: "WC157",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "RENTAL",
          taxBase: 2000,
          taxRate: 0.05,
          taxWithheld: 100,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })
      const summary = AtcGroupingService.summarise(transactions, groups)

      expect(summary.totalTaxBase).toBe(3000)
      expect(summary.totalTaxWithheld).toBe(120)
      expect(summary.transactionCount).toBe(2)
      expect(summary.payeeCount).toBe(2)
      expect(summary.atcCount).toBe(2)
    })

    it("should verify group totals equal summary total", () => {
      const transactions: WithholdingTransaction[] = [
        {
          purchaseInvoiceId: "inv1",
          supplierInvoiceNumber: "SUP001",
          invoiceDate: "2026-01-15",
          monthCode: "2026-01",
          monthOfQuarter: 1,
          supplierId: "sup1",
          payeeName: "Supplier One",
          payeeTin: "123456789012",
          atcCode: "WC160",
          atcSource: "INVOICE_EWT",
          natureOfIncomePayment: "PROFESSIONAL FEES",
          taxBase: 1000,
          taxRate: 0.02,
          taxWithheld: 20,
        },
      ]

      const groups = AtcGroupingService.groupByAtc(transactions, {
        withMonthlyBreakdown: false,
      })
      const summary = AtcGroupingService.summarise(transactions, groups)

      const groupTotal = round2(
        groups.reduce((acc, g) => acc + g.taxWithheld, 0)
      )
      expect(summary.totalTaxWithheld).toBe(groupTotal)
    })
  })
})
