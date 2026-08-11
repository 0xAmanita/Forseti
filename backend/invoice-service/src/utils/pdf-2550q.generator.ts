import { PDFDocument } from "pdf-lib"
import fs from "fs"
import path from "path"
import { Vat2550QWorksheet, CompanyProfileForPdf } from "../types"
import { BIR2550Q_TEMPLATE_BASE64 } from "../assets/bir2550q-template.base64"
import { CompanyProfileService } from "../services/company-profile.service"

export class Vat2550QPdfGenerator {
  /**
   * Generates a filled-out official BIR Form No. 2550Q PDF buffer using pdf-lib
   */
  static async generatePdfBuffer(
    worksheet: Vat2550QWorksheet,
    profileOverride?: CompanyProfileForPdf | null
  ): Promise<Buffer> {
    const profile = profileOverride ?? (await CompanyProfileService.getActive())

    const templatePath = path.join(
      __dirname,
      "../../assets/bir2550q_template.pdf"
    )
    const fallbackPath = path.join(
      process.cwd(),
      "assets/bir2550q_template.pdf"
    )
    const srcAssetPath = path.join(
      process.cwd(),
      "src/assets/bir2550q_template.pdf"
    )
    const lambdaPath = path.join(
      process.cwd(),
      "dist/assets/bir2550q_template.pdf"
    )

    let templateBytes: Buffer

    if (fs.existsSync(templatePath)) {
      templateBytes = fs.readFileSync(templatePath)
    } else if (fs.existsSync(fallbackPath)) {
      templateBytes = fs.readFileSync(fallbackPath)
    } else if (fs.existsSync(srcAssetPath)) {
      templateBytes = fs.readFileSync(srcAssetPath)
    } else if (fs.existsSync(lambdaPath)) {
      templateBytes = fs.readFileSync(lambdaPath)
    } else {
      templateBytes = Buffer.from(BIR2550Q_TEMPLATE_BASE64, "base64")
    }

    const pdfDoc = await PDFDocument.load(templateBytes)
    const form = pdfDoc.getForm()

    const formatNum = (num?: number): string => {
      if (num == null) return "0.00"
      return num.toLocaleString("en-US", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    }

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
        // Field not present in AcroForm schema - safely ignore
      }
    }

    // Header & Taxpayer Identification
    setField("01", worksheet.year)
    setField("02", worksheet.quarter)
    setField("03", `${worksheet.periodFrom} to ${worksheet.periodTo}`)
    setField("06", profile?.tin || "")
    setField("07", profile?.rdoCode || "")
    setField("08", profile?.lineOfBusiness || "")
    setField("09", profile?.registeredName || "")
    setField("10", profile?.registeredAddress || "")
    setField("11", profile?.zipCode || "")

    // Part II: Sales & Output VAT
    setField("16A", formatNum(worksheet.salesSummary.vatableSales))
    setField("16B", formatNum(worksheet.salesSummary.outputVat))
    setField("18A", formatNum(worksheet.salesSummary.zeroRatedSales))
    setField("19A", formatNum(worksheet.salesSummary.vatExemptSales))
    setField("20A", formatNum(worksheet.salesSummary.totalSales))
    setField("20B", formatNum(worksheet.salesSummary.outputVat))

    // Part II: Purchases & Allowable Input VAT
    setField("22A", formatNum(worksheet.purchaseSummary.vatablePurchases))
    setField("22B", formatNum(worksheet.purchaseSummary.inputVat))
    setField("25", formatNum(worksheet.purchaseSummary.claimableInputVat))
    setField("27", formatNum(worksheet.purchaseSummary.claimableInputVat))

    // Part II: Tax Payable / Overpayment
    setField("28", formatNum(worksheet.netVatPayable))

    // Flatten form so fields become permanent rendered PDF content
    try {
      form.flatten()
    } catch {
      // In case form flattening is unavailable, continue with filled fields
    }

    const pdfBytes = await pdfDoc.save()
    return Buffer.from(pdfBytes)
  }

  /**
   * Generates a base64 encoded PDF string
   */
  static async generatePdfBase64(
    worksheet: Vat2550QWorksheet,
    profileOverride?: CompanyProfileForPdf | null
  ): Promise<string> {
    const buffer = await this.generatePdfBuffer(worksheet, profileOverride)
    return buffer.toString("base64")
  }
}
