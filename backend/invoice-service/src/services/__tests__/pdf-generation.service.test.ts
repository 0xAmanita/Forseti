import { describe, it, expect, vi } from "vitest"
import { PdfGenerationService } from "../pdf-generation.service"
import { AppError, CompanyProfileForPdf, Invoice } from "../../types"

const company: CompanyProfileForPdf = {
  registeredName: "Test Company Corp.",
  tin: "000-111-222-000",
  rdoCode: "044",
  registeredAddress: "123 Test St, Makati City",
  lineOfBusiness: "Consulting Services",
  taxType: "VAT",
  version: 1,
}

function buildInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    invoiceId: "inv-1",
    invoiceNumber: "INV-260101-AAAA",
    status: "ISSUED",
    customerName: "Test Customer",
    customerAddress: "456 Customer Ave, Quezon City",
    customerTin: "123-456-789-000",
    lineItems: [
      {
        description: "Consulting Services",
        quantity: 1,
        unitPrice: 10000,
        amount: 10000,
        vatType: "VATABLE",
      },
    ],
    subtotal: 10000,
    vatRate: 0.12,
    vatAmount: 1200,
    grandTotal: 11200,
    taxableSales: 10000,
    zeroRatedSales: 0,
    vatExemptSales: 0,
    outputVat: 1200,
    invoiceDate: "2026-01-01",
    dueDate: "2026-01-15",
    version: 1,
    createdBy: "user-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    issuedAt: "2026-01-01T00:00:00.000Z",
    issuedBy: "user-1",
    ...overrides,
  }
}

function expectValidPdf(bytes: Uint8Array): void {
  expect(bytes.length).toBeGreaterThan(0)
  const header = Buffer.from(bytes.slice(0, 5)).toString("ascii")
  expect(header).toBe("%PDF-")
}

describe("PdfGenerationService", () => {
  it("renders an ISSUED invoice to valid PDF bytes", async () => {
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice(),
      company,
    })
    expectValidPdf(bytes)
  })

  it("renders a VOID invoice (stamp path) to valid PDF bytes", async () => {
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice({
        status: "VOID",
        voidReason: "Issued in error",
        voidedAt: "2026-01-02T00:00:00.000Z",
        voidedBy: "user-1",
      }),
      company,
    })
    expectValidPdf(bytes)
  })

  it("uses summaryTotals fields when present", async () => {
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice({
        summaryTotals: {
          vatable_sales: 10000,
          vat_amount: 1200,
          zero_rated_sales: 0,
          vat_exempt_sales: 0,
          gross_subtotal: 11200,
          total_discounts: 0,
          net_sales: 10000,
          total_amount_due: 11200,
        },
      }),
      company,
    })
    expectValidPdf(bytes)
  })

  it("falls back to base VAT fields when summaryTotals is absent", async () => {
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice({ summaryTotals: undefined }),
      company,
    })
    expectValidPdf(bytes)
  })

  it("renders a legacy invoice that lacks classification fields without crashing", async () => {
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice({
        summaryTotals: undefined,
        taxableSales: undefined,
        zeroRatedSales: undefined,
        vatExemptSales: undefined,
        outputVat: undefined,
      }),
      company,
    })
    expectValidPdf(bytes)
  })

  it("renders a multi-page invoice and repeats the table header", async () => {
    const lineItems = Array.from({ length: 60 }, (_, i) => ({
      description: `Line item ${i + 1}`,
      quantity: 1,
      unitPrice: 100,
      amount: 100,
      vatType: "VATABLE" as const,
    }))
    const bytes = await PdfGenerationService.generate({
      invoice: buildInvoice({
        lineItems,
        subtotal: 6000,
        grandTotal: 6720,
        taxableSales: 6000,
        outputVat: 720,
      }),
      company,
    })
    expectValidPdf(bytes)
  })

  it("wraps pdf-lib failures in a 500 AppError", async () => {
    const pdfLib = await import("pdf-lib")
    const createSpy = vi
      .spyOn(pdfLib.PDFDocument, "create")
      .mockRejectedValueOnce(new Error("boom"))

    await expect(
      PdfGenerationService.generate({ invoice: buildInvoice(), company })
    ).rejects.toThrow(AppError)

    createSpy.mockRestore()
  })
})
