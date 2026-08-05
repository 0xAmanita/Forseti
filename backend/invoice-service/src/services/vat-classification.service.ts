import {
  ClassifyInvoiceRequest,
  ClassifyInvoiceResponse,
  ClassifiedLineItem,
  ClassifyLineItemInput,
  SummaryTotals,
  ClassificationValidationResults,
  ClassificationValidationErrorDetail,
  VatClassification,
  PricingModel,
  ScPwdBreakdown,
  VatStatus,
} from "../types"
import { logger } from "../utils/logger"
import { getCurrentTimestamp } from "../utils/validators"

export function halfUpRound(num: number): number {
  return Math.round((num + Number.EPSILON) * 100) / 100
}

export class VatClassificationService {
  /**
   * Main classification entrypoint according to BIR RR 7-2024 (EOPT Act).
   */
  static classify(
    request: ClassifyInvoiceRequest,
    defaultVatRate = 0.12
  ): ClassifyInvoiceResponse {
    const invoiceId = request.invoice_id || "DRAFT-INVOICE"
    const pricingModel: PricingModel = request.pricing_model || "VAT_INCLUSIVE"
    const sellerVatStatus: VatStatus =
      request.seller?.vat_status || "VAT_REGISTERED"
    const lineItemsInput = request.line_items || []

    const errors: ClassificationValidationErrorDetail[] = []
    const warnings: ClassificationValidationErrorDetail[] = []

    const classifiedItems: ClassifiedLineItem[] = []

    for (let index = 0; index < lineItemsInput.length; index++) {
      const item = lineItemsInput[index]
      const classification = item.suggested_classification || "VATABLE"

      // 1. Validate Zero-Rating Proof
      if (classification === "ZERO_RATED") {
        if (
          !item.zero_rating_metadata ||
          !item.zero_rating_metadata.certificate_number
        ) {
          errors.push({
            field: `line_items[${index}].zero_rating_metadata`,
            code: "MISSING_ZERO_RATING_PROOF",
            message:
              "Line item classified as ZERO_RATED requires a valid zero_rating_metadata block with an accreditation/certificate number.",
          })
        }
      }

      // 2. Validate Non-VAT seller rules
      if (sellerVatStatus === "NON_VAT" && classification === "VATABLE") {
        errors.push({
          field: `seller.vat_status`,
          code: "ERRONEOUS_VAT_BILLING",
          message: `Seller is registered as NON_VAT but line item ${
            item.item_id || item.description
          } has Output VAT billed.`,
        })
      }

      // 3. Compute Line Item Financials based on Classification
      const classifiedLine = this.classifySingleItem(
        item,
        pricingModel,
        defaultVatRate,
        sellerVatStatus
      )
      classifiedItems.push(classifiedLine)
    }

    // 4. Aggregate BIR EOPT Summary Totals
    const summaryTotals = this.aggregateTotals(classifiedItems)

    // 5. Verify Output VAT Rounding Tolerance Check (sum of lines vs total)
    const sumLineVat = halfUpRound(
      classifiedItems.reduce((acc, curr) => acc + curr.vat_amount, 0)
    )
    if (Math.abs(sumLineVat - summaryTotals.vat_amount) > 0.01) {
      warnings.push({
        field: "summary_totals.vat_amount",
        code: "VAT_ROUNDING_DISCREPANCY",
        message: `Sum of line item VAT amounts (${sumLineVat}) differs from aggregated VAT total (${summaryTotals.vat_amount}) by more than rounding tolerance.`,
      })
    }

    const isValid = errors.length === 0

    const response: ClassifyInvoiceResponse = {
      status: isValid ? "SUCCESS" : "VALIDATION_FAILED",
      invoice_id: invoiceId,
      classified_at: getCurrentTimestamp(),
      summary_totals: summaryTotals,
      classified_line_items: classifiedItems,
      validation_results: {
        is_valid: isValid,
        warnings,
        errors,
      },
    }

    logger.info("Invoice line items classified", {
      invoiceId,
      lineCount: classifiedItems.length,
      isValid,
      totalAmountDue: summaryTotals.total_amount_due,
    })

    return response
  }

  private static classifySingleItem(
    item: ClassifyLineItemInput,
    pricingModel: PricingModel,
    activeVatRate: number,
    sellerVatStatus: VatStatus
  ): ClassifiedLineItem {
    let classification: VatClassification =
      item.suggested_classification || "VATABLE"

    if (sellerVatStatus === "NON_VAT") {
      classification = "VAT_EXEMPT"
    }

    const quantity = item.quantity || 0
    const unitPrice = item.unit_price || 0
    const baseDiscount = item.discount_amount || 0
    const grossAmount = halfUpRound(quantity * unitPrice)

    let vatableSales = 0
    let vatAmount = 0
    let zeroRatedSales = 0
    let vatExemptSales = 0
    let lineVatRate = 0
    let totalDiscount = baseDiscount
    let scPwdBreakdown: ScPwdBreakdown | undefined

    if (
      classification === "SPECIAL_DISCOUNT_EXEMPT" ||
      item.is_sc_pwd_eligible
    ) {
      classification = "SPECIAL_DISCOUNT_EXEMPT"
      lineVatRate = 0

      // Senior Citizen / PWD statutory discount (RA 9994 / RA 10754):
      // 1. Unbundle 12% VAT
      const vatRemovedBase = halfUpRound(grossAmount / (1 + activeVatRate))
      // 2. Apply 20% statutory discount
      const scDiscount20pct = halfUpRound(vatRemovedBase * 0.2)
      // 3. Compute final net exempt price
      const finalExemptPrice = halfUpRound(vatRemovedBase - scDiscount20pct)

      vatExemptSales = finalExemptPrice
      vatAmount = 0
      totalDiscount = halfUpRound(baseDiscount + scDiscount20pct)

      scPwdBreakdown = {
        vat_inclusive_original: grossAmount,
        vat_removed_base: vatRemovedBase,
        sc_pwd_discount_20pct: scDiscount20pct,
        final_exempt_price: finalExemptPrice,
      }
    } else if (classification === "VATABLE") {
      lineVatRate = activeVatRate
      if (pricingModel === "VAT_INCLUSIVE") {
        const netBase = halfUpRound(
          (grossAmount - baseDiscount) / (1 + activeVatRate)
        )
        vatableSales = netBase
        vatAmount = halfUpRound(grossAmount - baseDiscount - netBase)
      } else {
        vatableSales = halfUpRound(grossAmount - baseDiscount)
        vatAmount = halfUpRound(vatableSales * activeVatRate)
      }
    } else if (classification === "ZERO_RATED") {
      lineVatRate = 0
      zeroRatedSales = halfUpRound(grossAmount - baseDiscount)
      vatAmount = 0
    } else if (classification === "VAT_EXEMPT") {
      lineVatRate = 0
      vatExemptSales = halfUpRound(grossAmount - baseDiscount)
      vatAmount = 0
    }

    const netLineTotal = halfUpRound(
      vatableSales + zeroRatedSales + vatExemptSales + vatAmount
    )

    return {
      item_id: item.item_id,
      description: item.description,
      classification,
      vat_rate: lineVatRate,
      gross_amount: grossAmount,
      vatable_sales: vatableSales,
      vat_amount: vatAmount,
      zero_rated_sales: zeroRatedSales,
      vat_exempt_sales: vatExemptSales,
      discount_amount: totalDiscount,
      net_line_total: netLineTotal,
      ...(scPwdBreakdown ? { sc_pwd_breakdown: scPwdBreakdown } : {}),
    }
  }

  private static aggregateTotals(items: ClassifiedLineItem[]): SummaryTotals {
    const vatable_sales = halfUpRound(
      items.reduce((acc, curr) => acc + curr.vatable_sales, 0)
    )
    const vat_amount = halfUpRound(
      items.reduce((acc, curr) => acc + curr.vat_amount, 0)
    )
    const zero_rated_sales = halfUpRound(
      items.reduce((acc, curr) => acc + curr.zero_rated_sales, 0)
    )
    const vat_exempt_sales = halfUpRound(
      items.reduce((acc, curr) => acc + curr.vat_exempt_sales, 0)
    )
    const gross_subtotal = halfUpRound(
      items.reduce((acc, curr) => acc + curr.gross_amount, 0)
    )
    const total_discounts = halfUpRound(
      items.reduce((acc, curr) => acc + curr.discount_amount, 0)
    )

    const net_sales = halfUpRound(
      vatable_sales + zero_rated_sales + vat_exempt_sales
    )
    const total_amount_due = halfUpRound(net_sales + vat_amount)

    return {
      vatable_sales,
      vat_amount,
      zero_rated_sales,
      vat_exempt_sales,
      gross_subtotal,
      total_discounts,
      net_sales,
      total_amount_due,
    }
  }
}
