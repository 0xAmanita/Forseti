import {
  PDFDocument,
  PDFFont,
  PDFPage,
  PageSizes,
  StandardFonts,
  rgb,
  degrees,
} from "pdf-lib"
import { round2 } from "@ph-tax/shared"
import {
  AppError,
  CompanyProfileForPdf,
  ErrorCode,
  Invoice,
  LineItem,
} from "../types"

export interface InvoicePdfInput {
  invoice: Invoice
  company: CompanyProfileForPdf
}

interface Fonts {
  regular: PDFFont
  bold: PDFFont
}

interface TableColumn {
  label: string
  width: number
  align: "left" | "right"
}

const MARGIN = 50
const FOOTER_RESERVE = 70
const ROW_HEIGHT = 18

const TABLE_COLUMNS: TableColumn[] = [
  { label: "Description", width: 220, align: "left" },
  { label: "Qty", width: 45, align: "right" },
  { label: "Unit Price", width: 90, align: "right" },
  { label: "VAT Type", width: 75, align: "left" },
  { label: "Amount", width: 90, align: "right" },
]

const TABLE_WIDTH = TABLE_COLUMNS.reduce((sum, col) => sum + col.width, 0)

const MANILA_TIME_ZONE = "Asia/Manila"

function roundNumberOr(n: number | undefined): number {
  return typeof n === "number" && !isNaN(n) ? n : 0
}

export class PdfGenerationService {
  static async generate(input: InvoicePdfInput): Promise<Uint8Array> {
    try {
      return await renderInvoicePdf(input)
    } catch {
      throw new AppError(
        500,
        ErrorCode.INTERNAL_ERROR,
        "Failed to generate invoice PDF"
      )
    }
  }
}

async function renderInvoicePdf(input: InvoicePdfInput): Promise<Uint8Array> {
  const { invoice, company } = input

  const pdfDoc = await PDFDocument.create()
  const fonts: Fonts = {
    regular: await pdfDoc.embedFont(StandardFonts.Helvetica),
    bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
  }

  let page = pdfDoc.addPage(PageSizes.A4)
  const { width: pageWidth, height: pageHeight } = page.getSize()
  const rightEdge = pageWidth - MARGIN

  let y = pageHeight - MARGIN
  y = drawHeader(page, fonts, company, y)
  y = drawTitleRow(page, fonts, invoice, y)
  y = drawDatesBlock(page, fonts, invoice, rightEdge, y)
  y = drawBillTo(page, fonts, invoice, y)

  let tableY = drawTableHeaderRow(page, fonts, MARGIN, y)
  for (const item of invoice.lineItems) {
    if (tableY - ROW_HEIGHT < MARGIN + FOOTER_RESERVE) {
      page = pdfDoc.addPage(PageSizes.A4)
      tableY = drawTableHeaderRow(page, fonts, MARGIN, pageHeight - MARGIN)
    }
    tableY = drawLineItemRow(page, fonts, item, MARGIN, tableY)
  }
  y = tableY - 20

  const vatBoxHeight = invoice.summaryTotals ? 170 : 130
  if (y - vatBoxHeight < MARGIN + FOOTER_RESERVE) {
    page = pdfDoc.addPage(PageSizes.A4)
    y = pageHeight - MARGIN
  }
  drawVatSummary(page, fonts, invoice, rightEdge, y)

  drawFooter(page, fonts, invoice)

  const pages = pdfDoc.getPages()
  if (pages.length > 1) {
    pages.forEach((p, index) => {
      drawRightAligned(
        p,
        `Page ${index + 1} of ${pages.length}`,
        fonts.regular,
        8,
        p.getWidth() - MARGIN,
        MARGIN - 20,
        rgb(0.5, 0.5, 0.5)
      )
    })
  }

  return pdfDoc.save()
}

function drawHeader(
  page: PDFPage,
  fonts: Fonts,
  company: CompanyProfileForPdf,
  startY: number
): number {
  let y = startY

  page.drawText(company.registeredName, {
    x: MARGIN,
    y,
    size: 16,
    font: fonts.bold,
  })
  y -= 20

  page.drawText(`TIN: ${company.tin}`, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 14

  page.drawText(company.registeredAddress, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 14

  page.drawText(company.lineOfBusiness, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 14

  page.drawText(`RDO Code: ${company.rdoCode}`, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 16

  const badge = company.taxType === "VAT" ? "VAT REGISTERED" : "NON-VAT"
  page.drawText(badge, { x: MARGIN, y, size: 10, font: fonts.bold })
  y -= 16

  page.drawLine({
    start: { x: MARGIN, y },
    end: { x: page.getWidth() - MARGIN, y },
    thickness: 1,
    color: rgb(0.7, 0.7, 0.7),
  })
  y -= 20

  return y
}

function drawTitleRow(
  page: PDFPage,
  fonts: Fonts,
  invoice: Invoice,
  startY: number
): number {
  let y = startY

  page.drawText(`SALES INVOICE   ${invoice.invoiceNumber}`, {
    x: MARGIN,
    y,
    size: 14,
    font: fonts.bold,
  })
  y -= 18

  if (invoice.status === "VOID") {
    drawVoidStamp(page, fonts)

    if (invoice.voidReason) {
      page.drawText(`Void Reason: ${invoice.voidReason}`, {
        x: MARGIN,
        y,
        size: 10,
        font: fonts.regular,
        color: rgb(0.6, 0, 0),
      })
      y -= 14
    }
    if (invoice.voidedAt) {
      page.drawText(`Voided At: ${formatManilaDateTime(invoice.voidedAt)}`, {
        x: MARGIN,
        y,
        size: 10,
        font: fonts.regular,
        color: rgb(0.6, 0, 0),
      })
      y -= 14
    }
  } else if (invoice.status === "ISSUED" && invoice.issuedAt) {
    page.drawText(`Issued: ${formatManilaDateTime(invoice.issuedAt)}`, {
      x: MARGIN,
      y,
      size: 10,
      font: fonts.regular,
    })
    y -= 14
  }

  y -= 6
  return y
}

function drawVoidStamp(page: PDFPage, fonts: Fonts): void {
  const { width, height } = page.getSize()
  const text = "VOID"
  const size = 72
  const textWidth = fonts.bold.widthOfTextAtSize(text, size)

  page.drawText(text, {
    x: width / 2 - textWidth / 2,
    y: height / 2,
    size,
    font: fonts.bold,
    color: rgb(0.8, 0, 0),
    opacity: 0.25,
    rotate: degrees(-30),
  })
}

function drawDatesBlock(
  page: PDFPage,
  fonts: Fonts,
  invoice: Invoice,
  rightEdge: number,
  startY: number
): number {
  let y = startY

  drawRightAligned(
    page,
    `Invoice Date: ${formatManilaDate(invoice.invoiceDate)}`,
    fonts.regular,
    10,
    rightEdge,
    y
  )
  y -= 14
  drawRightAligned(
    page,
    `Due Date: ${formatManilaDate(invoice.dueDate)}`,
    fonts.regular,
    10,
    rightEdge,
    y
  )
  y -= 20

  return y
}

function drawBillTo(
  page: PDFPage,
  fonts: Fonts,
  invoice: Invoice,
  startY: number
): number {
  let y = startY

  page.drawText("Bill To", { x: MARGIN, y, size: 11, font: fonts.bold })
  y -= 16

  page.drawText(invoice.customerName, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 14

  page.drawText(invoice.customerAddress, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 14

  page.drawText(`TIN: ${invoice.customerTin}`, {
    x: MARGIN,
    y,
    size: 10,
    font: fonts.regular,
  })
  y -= 24

  return y
}

function columnX(startX: number, index: number): number {
  let x = startX
  for (let i = 0; i < index; i++) {
    x += TABLE_COLUMNS[i].width
  }
  return x
}

// Draws one table row (header or data) inside the [y, y - ROW_HEIGHT] band:
// cell text near the row's bottom, a bottom border, and column separators
// spanning the row's height. Stacked across rows this produces a full grid
// without the table's total height needing to be known up front.
function drawTableRow(
  page: PDFPage,
  x: number,
  y: number,
  cells: string[],
  font: PDFFont,
  size: number
): number {
  const yBottom = y - ROW_HEIGHT
  const textY = yBottom + 5

  TABLE_COLUMNS.forEach((col, index) => {
    const colX = columnX(x, index)
    const text = cells[index]
    if (col.align === "right") {
      drawRightAligned(page, text, font, size, colX + col.width - 4, textY)
    } else {
      page.drawText(text, { x: colX + 4, y: textY, size, font })
    }
  })

  const boundaries = [
    x,
    ...TABLE_COLUMNS.map((_, index) => columnX(x, index + 1)),
  ]
  boundaries.forEach((boundaryX) => {
    page.drawLine({
      start: { x: boundaryX, y },
      end: { x: boundaryX, y: yBottom },
      thickness: 0.5,
      color: rgb(0.75, 0.75, 0.75),
    })
  })

  page.drawLine({
    start: { x, y: yBottom },
    end: { x: x + TABLE_WIDTH, y: yBottom },
    thickness: 0.5,
    color: rgb(0.75, 0.75, 0.75),
  })

  return yBottom
}

function drawTableHeaderRow(
  page: PDFPage,
  fonts: Fonts,
  x: number,
  y: number
): number {
  page.drawLine({
    start: { x, y },
    end: { x: x + TABLE_WIDTH, y },
    thickness: 0.75,
    color: rgb(0.3, 0.3, 0.3),
  })

  const headerCells = TABLE_COLUMNS.map((col) => col.label)
  return drawTableRow(page, x, y, headerCells, fonts.bold, 9)
}

function drawLineItemRow(
  page: PDFPage,
  fonts: Fonts,
  item: LineItem,
  x: number,
  y: number
): number {
  const cells = [
    item.description,
    String(item.quantity),
    formatPeso(item.unitPrice),
    item.vatType || "VATABLE",
    formatPeso(item.amount),
  ]
  return drawTableRow(page, x, y, cells, fonts.regular, 9)
}

function drawVatSummary(
  page: PDFPage,
  fonts: Fonts,
  invoice: Invoice,
  rightEdge: number,
  startY: number
): number {
  let y = startY
  const summary = invoice.summaryTotals

  const vatableSales = summary
    ? roundNumberOr(summary.vatable_sales)
    : roundNumberOr(invoice.taxableSales ?? invoice.subtotal)
  const zeroRatedSales = summary
    ? roundNumberOr(summary.zero_rated_sales)
    : roundNumberOr(invoice.zeroRatedSales)
  const vatExemptSales = summary
    ? roundNumberOr(summary.vat_exempt_sales)
    : roundNumberOr(invoice.vatExemptSales)
  const vatAmount = summary
    ? roundNumberOr(summary.vat_amount)
    : roundNumberOr(invoice.outputVat ?? invoice.vatAmount)
  const totalAmountDue = summary
    ? roundNumberOr(summary.total_amount_due)
    : roundNumberOr(invoice.grandTotal)

  const rows: { label: string; value: number; bold?: boolean }[] = [
    { label: "VATable Sales", value: vatableSales },
    { label: "Zero-Rated Sales", value: zeroRatedSales },
    { label: "VAT-Exempt Sales", value: vatExemptSales },
  ]

  // Prefer summaryTotals (the more BIR-EOPT-accurate output of /classify)
  // when present; otherwise fall back to the base VAT fields written by
  // /compute. See D6/Phase 3 spec — never recomputed here, only displayed.
  if (summary) {
    rows.push({ label: "Gross Subtotal", value: summary.gross_subtotal })
    rows.push({ label: "Total Discounts", value: summary.total_discounts })
    rows.push({ label: "Net Sales", value: summary.net_sales })
  } else {
    rows.push({
      label: "Total Sales (VAT-exclusive)",
      value: invoice.subtotal,
    })
  }

  rows.push({
    label: `VAT (${round2(invoice.vatRate * 100)}%)`,
    value: vatAmount,
  })
  rows.push({ label: "Total Amount Due", value: totalAmountDue, bold: true })

  const boxLeft = rightEdge - 260

  page.drawLine({
    start: { x: boxLeft, y },
    end: { x: rightEdge, y },
    thickness: 0.75,
    color: rgb(0.3, 0.3, 0.3),
  })
  y -= 16

  for (const row of rows) {
    const font = row.bold ? fonts.bold : fonts.regular
    const size = row.bold ? 11 : 10
    page.drawText(row.label, { x: boxLeft, y, size, font })
    drawRightAligned(page, formatPeso(row.value), font, size, rightEdge, y)
    y -= 16
  }

  return y
}

function drawFooter(page: PDFPage, fonts: Fonts, invoice: Invoice): void {
  let y = MARGIN + 16

  const generatedAt = formatManilaDateTime(new Date().toISOString())
  page.drawText(
    `This document was electronically generated by the PH Tax system on ${generatedAt}`,
    { x: MARGIN, y, size: 8, font: fonts.regular, color: rgb(0.5, 0.5, 0.5) }
  )

  if (invoice.notes) {
    y += 14
    page.drawText(`Notes: ${invoice.notes}`, {
      x: MARGIN,
      y,
      size: 9,
      font: fonts.regular,
      color: rgb(0.3, 0.3, 0.3),
    })
  }
}

function drawRightAligned(
  page: PDFPage,
  text: string,
  font: PDFFont,
  size: number,
  rightEdgeX: number,
  y: number,
  color = rgb(0, 0, 0)
): void {
  const width = font.widthOfTextAtSize(text, size)
  page.drawText(text, { x: rightEdgeX - width, y, size, font, color })
}

// invoiceDate/dueDate are stored as bare YYYY-MM-DD strings with no time
// component. Parsed as UTC midnight and re-rendered in Asia/Manila (UTC+8),
// the calendar date only ever advances within the same day - it never rolls
// back - so this is safe despite the UTC/PH timezone gap.
function formatManilaDate(dateOnly: string): string {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
  }).format(new Date(dateOnly))
}

// issuedAt/voidedAt/generatedAt are full UTC timestamps (getCurrentTimestamp()
// stores `new Date().toISOString()`, same as the rest of invoice-service).
// Storage stays UTC; only this PDF's display is converted to Asia/Manila,
// since the document is printed for a Philippines-based reader.
function formatManilaDateTime(isoTimestamp: string): string {
  return new Intl.DateTimeFormat("en-PH", {
    timeZone: MANILA_TIME_ZONE,
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(new Date(isoTimestamp))
}

// pdf-lib's standard-14 fonts use WinAnsiEncoding, which cannot encode the
// peso sign (U+20B1) - drawText throws if asked to render it. Format as a
// plain decimal with a literal "PHP " prefix instead of Intl's currency
// style (which emits the glyph this font encoding rejects).
function formatPeso(amount: number): string {
  const formatted = new Intl.NumberFormat("en-PH", {
    style: "decimal",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(round2(amount))
  return `PHP ${formatted}`
}
