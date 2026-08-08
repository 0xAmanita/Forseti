import { PDFDocument } from "pdf-lib"
import fs from "fs"
import path from "path"
import { Bir2307Cert } from "../types"
import { BIR2307_TEMPLATE_BASE64 } from "../assets/bir2307-template.base64"

export class Bir2307PdfGenerator {
  /**
   * Generates a filled-out official BIR Form No. 2307 PDF buffer using pdf-lib
   */
  static async generatePdfBuffer(cert: Bir2307Cert): Promise<Buffer> {
    const templatePath = path.join(
      __dirname,
      "../../assets/bir2307_template.pdf"
    )
    const fallbackPath = path.join(process.cwd(), "assets/bir2307_template.pdf")
    const lambdaPath = path.join(
      process.cwd(),
      "dist/assets/bir2307_template.pdf"
    )
    let templateBytes: Buffer

    if (fs.existsSync(templatePath)) {
      templateBytes = fs.readFileSync(templatePath)
    } else if (fs.existsSync(fallbackPath)) {
      templateBytes = fs.readFileSync(fallbackPath)
    } else if (fs.existsSync(lambdaPath)) {
      templateBytes = fs.readFileSync(lambdaPath)
    } else {
      // Guaranteed fallback using embedded base64 template asset
      templateBytes = Buffer.from(BIR2307_TEMPLATE_BASE64, "base64")
    }

    const pdfDoc = await PDFDocument.load(templateBytes)
    const form = pdfDoc.getForm()

    const setField = (
      name: string,
      val: string | number | undefined | null
    ) => {
      try {
        const field = form.getTextField(name)
        if (field) {
          const str = val != null ? String(val) : ""
          const maxLen = field.getMaxLength()
          field.setText(
            maxLen && str.length > maxLen ? str.slice(0, maxLen) : str
          )
        }
      } catch {
        // Field omitted or non-existent in template
      }
    }

    // 1. Period Dates (Format: MMDDYYYY for 8-char fields)
    const formatDate8 = (dateStr?: string): string => {
      if (!dateStr) return ""
      const clean = dateStr.replace(/\D/g, "")
      if (clean.length === 8) {
        // Assume YYYYMMDD -> MMDDYYYY or MMDDYYYY
        if (dateStr.includes("-")) {
          const [y, m, d] = dateStr.split("-")
          return `${m.padStart(2, "0")}${d.padStart(2, "0")}${y}`
        }
        return clean
      }
      return clean.slice(0, 8)
    }

    setField("sf-input-1", formatDate8(cert.periodFrom))
    setField("sf-input-2", formatDate8(cert.periodTo))

    // 2. Payee (Supplier) Details
    const payeeTinClean = (cert.payee?.tin || "").replace(/\D/g, "")
    const payeeTinPart1 = payeeTinClean.slice(0, 3)
    const payeeTinPart2 = payeeTinClean.slice(3, 6)
    const payeeTinPart3 = payeeTinClean.slice(6, 9)
    const payeeBranch = payeeTinClean.slice(9, 14) || "00000"

    setField("sf-input-3", payeeTinPart1)
    setField("sf-input-4", payeeTinPart2)
    setField("sf-input-5", payeeTinPart3)
    setField("sf-input-6", payeeBranch)

    setField("sf-input-26", cert.payee?.name || "")
    setField("sf-input-27", cert.payee?.address || "")
    setField("sf-input-11", cert.payee?.zipCode || "")

    // 3. Payor (Company / Purchaser) Details
    const payorTinClean = (cert.payor?.tin || "").replace(/\D/g, "")
    const payorTinPart1 = payorTinClean.slice(0, 3)
    const payorTinPart2 = payorTinClean.slice(3, 6)
    const payorTinPart3 = payorTinClean.slice(6, 9)
    const payorBranch = payorTinClean.slice(9, 14) || "00000"

    setField("sf-input-8", payorTinPart1)
    setField("sf-input-9", payorTinPart2)
    setField("sf-input-10", payorTinPart3)
    setField("sf-input-7", payorBranch)

    setField("sf-input-29", cert.payor?.name || "")
    setField("sf-input-30", cert.payor?.address || "")
    setField("sf-input-12", cert.payor?.zipCode || "")

    // 4. Schedule Items (Part III)
    const formatNum = (num?: number): string => {
      if (num == null || isNaN(num)) return ""
      return num.toLocaleString("en-PH", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    }

    const items = cert.lineItems || []

    // Field mappings for Schedule rows 1..5
    const rowFieldMappings = [
      {
        nature: "sf-input-33",
        atc: "sf-input-43",
        m1: "sf-input-54",
        m2: "sf-input-65",
        m3: "sf-input-77",
        gross: "sf-input-88",
        tax: "sf-input-99",
      },
      {
        nature: "sf-input-34",
        atc: "sf-input-44",
        m1: "sf-input-55",
        m2: "sf-input-66",
        m3: "sf-input-78",
        gross: "sf-input-90",
        tax: "sf-input-100",
      },
      {
        nature: "sf-input-35",
        atc: "sf-input-45",
        m1: "sf-input-56",
        m2: "sf-input-67",
        m3: "sf-input-79",
        gross: "sf-input-89",
        tax: "sf-input-101",
      },
      {
        nature: "sf-input-38",
        atc: "sf-input-48",
        m1: "sf-input-59",
        m2: "sf-input-70",
        m3: "sf-input-82",
        gross: "sf-input-93",
        tax: "sf-input-103",
      },
      {
        nature: "sf-input-39",
        atc: "sf-input-49",
        m1: "sf-input-60",
        m2: "sf-input-71",
        m3: "sf-input-83",
        gross: "sf-input-94",
        tax: "sf-input-104",
      },
    ]

    items.slice(0, rowFieldMappings.length).forEach((item, idx) => {
      const mapping = rowFieldMappings[idx]
      setField(mapping.nature, item.natureOfPayment || "PROFESSIONAL FEES")
      setField(mapping.atc, item.atcCode)
      setField(mapping.m1, formatNum(item.firstMonthAmount || 0))
      setField(mapping.m2, formatNum(item.secondMonthAmount || 0))
      setField(mapping.m3, formatNum(item.thirdMonthAmount || 0))
      setField(mapping.gross, formatNum(item.grossPaymentAmount))
      setField(mapping.tax, formatNum(item.taxWithheldAmount))
    })

    // Totals Row
    setField("sf-input-186", formatNum(cert.totalGrossPayment))
    setField("sf-input-187", formatNum(cert.totalTaxWithheld))

    // 5. Signatory
    setField("sf-input-31", cert.signatoryName || cert.payor?.name || "")
    setField(
      "sf-input-32",
      cert.signatoryTitle || "AUTHORIZED TAX WITHHOLDING AGENT"
    )

    // Flatten form so values become non-editable document text
    try {
      form.flatten()
    } catch {
      // Ignore if flattening unsupported
    }

    const pdfBytes = await pdfDoc.save()
    return Buffer.from(pdfBytes)
  }
}
