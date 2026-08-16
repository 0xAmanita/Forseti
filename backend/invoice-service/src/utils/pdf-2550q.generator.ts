import { PDFDocument, StandardFonts, rgb } from "pdf-lib"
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
      return num.toFixed(2)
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
            maxLen && maxLen > 0 && str.length > maxLen
              ? str.slice(0, maxLen)
              : str
          )
        }
      } catch {
        // Field not present in AcroForm schema - safely ignore
      }
    }

    // Header & Year/Quarter Selection
    const yearStr = String(worksheet.year)
    const qStr = String(worksheet.quarter)
    const periodFromDate = worksheet.periodFrom || `${worksheet.year}-01-01`
    const periodToDate = worksheet.periodTo || `${worksheet.year}-03-31`
    const monthEndStr = periodToDate.slice(5, 7) || "12"
    const periodRange = `${periodFromDate.replace(/-/g, "")} to ${periodToDate.replace(/-/g, "")}`

    const cleanStr = (s: string) => s.toUpperCase().replace(/[,-\/]/g, "")
    const cleanAddr = (s: string) => s.toUpperCase().replace(/[,-\/]/g, " ")

    // Taxpayer Profile Attributes
    const tinStr = cleanStr(profile?.tin || "")
    const rawTinDigits = tinStr.replace(/[^0-9]/g, "")
    const tinP1 = rawTinDigits.slice(0, 3) || ""
    const tinP2 = rawTinDigits.slice(3, 6) || ""
    const tinP3 = rawTinDigits.slice(6, 9) || ""
    const tinBranch = rawTinDigits.slice(9, 14) || "00000"

    const rdoStr = cleanStr(profile?.rdoCode || "")
    const lobStr = cleanStr(profile?.lineOfBusiness || "")
    const nameStr = cleanStr(profile?.registeredName || profile?.name || "")
    const addrStr = cleanAddr(
      profile?.registeredAddress || profile?.address || ""
    )
    const zipStr = cleanStr(profile?.zipCode || "")
    const contactStr = cleanStr(profile?.contactNumber || profile?.phone || "")
    let emailStr = cleanStr(profile?.email || "")
    if (
      emailStr === "X" ||
      emailStr === "NA" ||
      emailStr === "N/A" ||
      emailStr === "NONE"
    ) {
      emailStr = ""
    }
    const classification = (
      profile?.taxpayerClassification || "Small"
    ).toUpperCase()

    // 1. Year Ended & Quarter Selection
    setField("Calendar", "X")
    setField("4 Return Period MMDDYYYY", `${monthEndStr}${yearStr}`)

    if (worksheet.quarter === 1) setField("1st", "X")
    if (worksheet.quarter === 2) setField("2nd", "X")
    if (worksheet.quarter === 3) setField("3rd", "X")
    if (worksheet.quarter === 4) setField("4th", "X")

    const fromStr = `${periodFromDate.substring(5, 7)}${periodFromDate.substring(8, 10)}${periodFromDate.substring(0, 4)}`
    const toStr = `${periodToDate.substring(5, 7)}${periodToDate.substring(8, 10)}${periodToDate.substring(0, 4)}`
    setField("1", fromStr)
    setField("u", toStr)

    // 2. Taxpayer Identification & Background Information (Part I)
    setField("u0", tinP1)
    setField("u1", tinP2)
    setField("u2", tinP3)
    setField("u3", rdoStr) // RDO Code is physically far right

    setField(
      "10 Registered Address Indicate complete address If branch indicate the branch address If the registered address is different from the current address go to the RDO to update registered address by using BIR Form No 1905",
      nameStr
    )
    setField("10A ZIP Code", addrStr)
    setField("2", zipStr)

    // Line 11: Contact Number (placed in input box below label at y=718)
    setField("Micro", contactStr)

    // Line 12: Email Address (placed in input box below label at y=718)
    setField("Small", emailStr)

    // Line 13: Taxpayer Classification Checkboxes (placed in square boxes at y=702)
    if (classification.includes("MICRO")) {
      setField("3", "X")
    } else if (classification.includes("MEDIUM")) {
      setField("Medium", "X")
    } else if (classification.includes("LARGE")) {
      setField("Large", "X")
    } else {
      setField("4", "X")
    }

    // Line 14: Are you availing of tax relief? (Default to No)
    setField("No 2", "X")

    const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold)
    const page2 = pdfDoc.getPages()[1]
    const fontSize = 10.5

    const drawDigitsInBox = (
      fieldName: string,
      text: string | undefined,
      numSlots = 3
    ) => {
      const field = form.getTextField(fieldName)
      if (!field) return
      const rect = field.acroField.getWidgets()[0]?.getRectangle()
      if (!rect) return
      field.setText("") // Clear default AcroForm text

      const cleanStr = String(text || "").trim()
      if (!cleanStr) return

      const padded = cleanStr.padStart(numSlots, " ")
      const slotWidth = rect.width / numSlots

      for (let i = 0; i < numSlots; i++) {
        const char = padded[i]
        if (char && char !== " ") {
          const charWidth = font.widthOfTextAtSize(char, fontSize)
          const slotCenter = rect.x + i * slotWidth + slotWidth / 2
          page2.drawText(char, {
            x: slotCenter - charWidth / 2,
            y: rect.y + 2.8,
            size: fontSize,
            font: font,
            color: rgb(0, 0, 0),
          })
        }
      }
    }

    const setAmountBoxes = (boxes: string[], num: number | undefined) => {
      if (boxes.length !== 5) return
      if (num == null) num = 0

      const fixed = num.toFixed(2) // e.g. "707100.00"
      const [whole, cents] = fixed.split(".")

      const groups = []
      let w = whole
      while (w.length > 0) {
        groups.unshift(w.slice(-3))
        w = w.slice(0, -3)
      }

      while (groups.length < 4) {
        groups.unshift("")
      }
      if (num === 0) {
        groups[3] = "0"
      }

      // 4 whole number boxes (3 visual character slots each)
      drawDigitsInBox(boxes[0], groups[0], 3) // Billions
      drawDigitsInBox(boxes[1], groups[1], 3) // Millions
      drawDigitsInBox(boxes[2], groups[2], 3) // Thousands
      drawDigitsInBox(boxes[3], groups[3], 3) // Ones

      // 1 cents box (2 visual character slots)
      drawDigitsInBox(boxes[4], cents, 2) // Cents (Tenths & Hundredths)
    }

    // Page 2 - Part IV Sales & Output VAT Breakdown
    // Line 31 VATable Sales
    setAmountBoxes(
      ["03", "04", "05", "06", "19"],
      worksheet.salesSummary.vatableSales
    )
    setAmountBoxes(
      ["27", "26", "25", "24", "23"],
      worksheet.salesSummary.outputVat
    )

    // Line 32 Zero Rated Sales
    setAmountBoxes(
      ["7", "8", "9", "10", "20"],
      worksheet.salesSummary.zeroRatedSales
    )

    // Line 33 Exempt Sales
    setAmountBoxes(
      ["11", "13", "14", "15", "21"],
      worksheet.salesSummary.vatExemptSales
    )

    // Line 34 Total Sales & Output Tax Due
    setAmountBoxes(
      ["12", "18", "17", "16", "22"],
      worksheet.salesSummary.totalSales
    )
    setAmountBoxes(
      ["28", "29", "30", "31", "32"],
      worksheet.salesSummary.outputVat
    )

    // Text labels for totals
    setField("31 VATable Sales", formatNum(worksheet.salesSummary.vatableSales))
    setField(
      "32 ZeroRated Sales",
      formatNum(worksheet.salesSummary.zeroRatedSales)
    )
    setField(
      "34 Total Sales  Output Tax Due",
      formatNum(worksheet.salesSummary.totalSales)
    )

    // Part IV Purchases & Allowable Input VAT
    // Line 44 Domestic Purchases
    setAmountBoxes(
      ["78", "79", "80", "81", "82"],
      worksheet.purchaseSummary.vatablePurchases
    )
    setAmountBoxes(
      ["113", "114", "115", "116", "117"],
      worksheet.purchaseSummary.inputVat
    )

    // Line 45 Services Rendered by Non-Residents
    setAmountBoxes(["83", "84", "85", "86", "87"], 0)
    setAmountBoxes(["118", "119", "120", "121", "122"], 0)

    // Line 46 Importations
    setAmountBoxes(["88", "89", "90", "91", "92"], 0)
    setAmountBoxes(["123", "124", "125", "126", "127"], 0)

    // Line 47 Others
    setAmountBoxes(["93", "94", "95", "96", "97"], 0)
    setAmountBoxes(["128", "129", "130", "131", "132"], 0)

    // Line 48 Domestic Purchases with No Input Tax
    setAmountBoxes(
      ["98", "99", "100", "101", "102"],
      worksheet.purchaseSummary.zeroRatedPurchases
    )

    // Line 49 VAT-Exempt Importations
    setAmountBoxes(
      ["103", "104", "105", "106", "107"],
      worksheet.purchaseSummary.vatExemptPurchases
    )

    // Line 50 Total Current Purchases/Input Tax
    setAmountBoxes(
      ["108", "109", "110", "111", "112"],
      worksheet.purchaseSummary.totalPurchases
    )
    setAmountBoxes(
      ["133", "134", "135", "136", "137"],
      worksheet.purchaseSummary.inputVat
    )

    // Line 51 Total Available Input Tax
    setAmountBoxes(
      ["138", "139", "140", "141", "142"],
      worksheet.purchaseSummary.claimableInputVat
    )
    setField(
      "51 Total Available Input Tax Sum of Items 43B and 50B",
      formatNum(worksheet.purchaseSummary.claimableInputVat)
    )

    // Line 60 Total Allowable Input Tax
    setAmountBoxes(
      ["178", "179", "180", "181", "182"],
      worksheet.purchaseSummary.claimableInputVat
    )

    // Line 61 Net VAT Payable
    setAmountBoxes(["183", "184", "185", "186", "187"], worksheet.netVatPayable)

    // Page 1 - Part II Net Tax Payable & Penalties Summary
    const netVatPayableStr = formatNum(worksheet.netVatPayable)
    setField(
      "21 Tax Still PayableExcess Credits Item 15 Less Item 20",
      netVatPayableStr
    )
    setField(
      "61 Net VAT PayableExcess Input Tax Item 37B Less Item 60B To Part II Item 15",
      netVatPayableStr
    )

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
