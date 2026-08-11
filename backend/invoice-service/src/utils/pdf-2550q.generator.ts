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
            maxLen && maxLen > 0 && str.length > maxLen ? str.slice(0, maxLen) : str
          )
        }
      } catch {
        // Field not present in AcroForm schema - safely ignore
      }
    }

    // Header & Taxpayer Identification
    const yearStr = String(worksheet.year)
    const qStr = String(worksheet.quarter)
    const periodRange = `${worksheet.periodFrom} to ${worksheet.periodTo}`
    const tinStr = profile?.tin || ""
    const rdoStr = profile?.rdoCode || ""
    const lobStr = profile?.lineOfBusiness || ""
    const nameStr = profile?.registeredName || ""
    const addrStr = profile?.registeredAddress || ""
    const zipStr = profile?.zipCode || ""

    // Year & Quarter
    setField("01", yearStr)
    setField("001", yearStr)
    setField("4 Return Period MMDDYYYY", periodRange)

    setField("02", qStr)
    setField("002", qStr)

    if (worksheet.quarter === 1) setField("1st", "X")
    if (worksheet.quarter === 2) setField("2nd", "X")
    if (worksheet.quarter === 3) setField("3rd", "X")
    if (worksheet.quarter === 4) setField("4th", "X")

    setField("03", periodRange)
    setField("003", periodRange)

    // Taxpayer Information
    setField("06", tinStr)
    setField("006", tinStr)

    setField("07", rdoStr)
    setField("007", rdoStr)

    setField("08", lobStr)
    setField("008", lobStr)

    setField("09", nameStr)
    setField("009", nameStr)
    setField("Taxpayers Last Name if Individual Registered Name if NonIndividual", nameStr)

    setField("10", addrStr)
    setField("010", addrStr)
    setField("10 Registered Address Indicate complete address If branch indicate the branch address If the registered address is different from the current address go to the RDO to update registered address by using BIR Form No 1905", addrStr)

    setField("11", zipStr)
    setField("011", zipStr)
    setField("10A ZIP Code", zipStr)

    // Part II: Sales & Output VAT
    const vatableSalesStr = formatNum(worksheet.salesSummary.vatableSales)
    const outputVatStr = formatNum(worksheet.salesSummary.outputVat)
    const zeroRatedSalesStr = formatNum(worksheet.salesSummary.zeroRatedSales)
    const vatExemptSalesStr = formatNum(worksheet.salesSummary.vatExemptSales)
    const totalSalesStr = formatNum(worksheet.salesSummary.totalSales)

    setField("16A", vatableSalesStr)
    setField("016A", vatableSalesStr)
    setField("31 VATable Sales", vatableSalesStr)
    setField("a1", vatableSalesStr)

    setField("16B", outputVatStr)
    setField("016B", outputVatStr)
    setField("r1", outputVatStr)

    setField("18A", zeroRatedSalesStr)
    setField("018A", zeroRatedSalesStr)
    setField("32 ZeroRated Sales", zeroRatedSalesStr)
    setField("a3", zeroRatedSalesStr)

    setField("19A", vatExemptSalesStr)
    setField("019A", vatExemptSalesStr)
    setField("a4", vatExemptSalesStr)

    setField("20A", totalSalesStr)
    setField("020A", totalSalesStr)
    setField("34 Total Sales  Output Tax Due", totalSalesStr)
    setField("a5", totalSalesStr)

    setField("20B", outputVatStr)
    setField("020B", outputVatStr)
    setField("r5", outputVatStr)

    // Part II: Purchases & Allowable Input VAT
    const vatablePurchasesStr = formatNum(worksheet.purchaseSummary.vatablePurchases)
    const inputVatStr = formatNum(worksheet.purchaseSummary.inputVat)
    const claimableInputVatStr = formatNum(worksheet.purchaseSummary.claimableInputVat)

    setField("22A", vatablePurchasesStr)
    setField("022A", vatablePurchasesStr)
    setField("a7", vatablePurchasesStr)

    setField("22B", inputVatStr)
    setField("022B", inputVatStr)
    setField("r7", inputVatStr)

    setField("25", claimableInputVatStr)
    setField("025", claimableInputVatStr)
    setField("r10", claimableInputVatStr)

    setField("27", claimableInputVatStr)
    setField("027", claimableInputVatStr)
    setField("r12", claimableInputVatStr)

    // Part II: Tax Payable / Overpayment
    const netVatPayableStr = formatNum(worksheet.netVatPayable)
    setField("28", netVatPayableStr)
    setField("028", netVatPayableStr)
    setField("r13", netVatPayableStr)
    setField("21 Tax Still PayableExcess Credits Item 15 Less Item 20", netVatPayableStr)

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
