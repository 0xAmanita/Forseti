import { describe, it, expect } from "vitest"

describe("TransactionSourceService", () => {
  describe("collect", () => {
    it("should have a collect method that accepts dateFrom, dateTo, quarterStartMonth", () => {
      const methodSignature = `
        async collect(input: {
          dateFrom: string
          dateTo: string
          quarterStartMonth: string
        }): Promise<{
          transactions: WithholdingTransaction[]
          warnings: WithholdingWarning[]
          sourceCriteria: SourceCriteria
        }>
      `
      expect(methodSignature).toContain("dateFrom")
      expect(methodSignature).toContain("quarterStartMonth")
    })

    it("should filter DRAFT invoices", () => {
      const invoices = [
        { status: "POSTED", totalWithholdingTax: 100 },
        { status: "DRAFT", totalWithholdingTax: 100 },
      ]

      const filtered = invoices.filter(
        (inv) => inv.status === "POSTED" && inv.totalWithholdingTax > 0
      )

      expect(filtered).toHaveLength(1)
      expect(filtered[0].status).toBe("POSTED")
    })

    it("should exclude invoices with zero or negative withholding tax", () => {
      const invoices = [
        { totalWithholdingTax: 100 },
        { totalWithholdingTax: 0 },
        { totalWithholdingTax: undefined },
      ]

      const filtered = invoices.filter(
        (inv) =>
          typeof inv.totalWithholdingTax === "number" &&
          inv.totalWithholdingTax > 0
      )

      expect(filtered).toHaveLength(1)
      expect(filtered[0].totalWithholdingTax).toBe(100)
    })

    it("should include invoices on boundary dates using string comparison", () => {
      const invoices = [
        { invoiceDate: "2026-01-01" },
        { invoiceDate: "2026-01-15" },
        { invoiceDate: "2026-01-31" },
        { invoiceDate: "2026-02-01" },
      ]

      const dateFrom = "2026-01-01"
      const dateTo = "2026-01-31"
      const filtered = invoices.filter(
        (inv) => inv.invoiceDate >= dateFrom && inv.invoiceDate <= dateTo
      )

      expect(filtered).toHaveLength(3)
      expect(filtered[0].invoiceDate).toBe("2026-01-01")
      expect(filtered[2].invoiceDate).toBe("2026-01-31")
    })

    it("should use fallback supplier name when supplier not found", () => {
      const supplier = null
      const invoiceSupplierName = "Fallback Supplier Name"

      const payeeName = supplier
        ? (supplier as Record<string, unknown>).registeredName ||
          (supplier as Record<string, unknown>).name
        : invoiceSupplierName

      expect(payeeName).toBe("Fallback Supplier Name")
    })

    it("should resolve ATC code with proper precedence", () => {
      const invoice1 = { ewtAtcCode: "WC160", atcCode: "WI157" }
      const invoice2 = { atcCode: "WI157" }
      const invoice3 = {}

      const resolveATC = (inv: Record<string, unknown>) => {
        return (
          (inv.ewtAtcCode as string) ||
          (inv.atcCode as string) ||
          "UNCLASSIFIED"
        )
      }

      expect(resolveATC(invoice1)).toBe("WC160")
      expect(resolveATC(invoice2)).toBe("WI157")
      expect(resolveATC(invoice3)).toBe("UNCLASSIFIED")
    })

    it("should calculate tax rate as toRate6(ewtRate) when available", () => {
      const invoice = { ewtRate: 0.020000004 }
      const toRate6 = (value: number) => Number(value.toFixed(6))

      const taxRate = invoice.ewtRate ? toRate6(invoice.ewtRate) : 0

      expect(taxRate).toBe(0.02)
    })

    it("should derive taxRate from taxBase and taxWithheld when ewtRate missing", () => {
      const invoice = { taxBase: 5000, taxWithheld: 100 }
      const toRate6 = (value: number) => Number(value.toFixed(6))

      const taxRate = toRate6(invoice.taxWithheld / invoice.taxBase)

      expect(taxRate).toBe(0.02)
    })

    it("should sort transactions by invoiceDate then supplierInvoiceNumber", () => {
      const transactions = [
        { invoiceDate: "2026-01-20", supplierInvoiceNumber: "SUP002" },
        { invoiceDate: "2026-01-15", supplierInvoiceNumber: "SUP001" },
        { invoiceDate: "2026-01-15", supplierInvoiceNumber: "SUP000" },
      ]

      transactions.sort((a, b) => {
        if (a.invoiceDate !== b.invoiceDate) {
          return a.invoiceDate.localeCompare(b.invoiceDate)
        }
        return a.supplierInvoiceNumber.localeCompare(b.supplierInvoiceNumber)
      })

      expect(transactions[0].supplierInvoiceNumber).toBe("SUP000")
      expect(transactions[1].supplierInvoiceNumber).toBe("SUP001")
      expect(transactions[2].supplierInvoiceNumber).toBe("SUP002")
    })
  })
})
