import { describe, it, expect, vi, beforeEach } from "vitest"
import {
  VatClassificationService,
  halfUpRound,
} from "../vat-classification.service"
import { ClassifyInvoiceRequest } from "../../types"

describe("VatClassificationService (BIR RR 7-2024 / EOPT Act)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("should correctly classify standard VATable items with VAT-Inclusive pricing", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-001",
      pricing_model: "VAT_INCLUSIVE",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "VATable Seller Inc",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-1",
          description: "Office Chair",
          quantity: 2,
          unit_price: 5600.0,
          suggested_classification: "VATABLE",
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    expect(response.classified_line_items).toHaveLength(1)

    const item = response.classified_line_items[0]
    expect(item.classification).toBe("VATABLE")
    expect(item.gross_amount).toBe(11200.0)
    expect(item.vatable_sales).toBe(10000.0)
    expect(item.vat_amount).toBe(1200.0)
    expect(item.net_line_total).toBe(11200.0)

    expect(response.summary_totals.vatable_sales).toBe(10000.0)
    expect(response.summary_totals.vat_amount).toBe(1200.0)
    expect(response.summary_totals.total_amount_due).toBe(11200.0)
  })

  it("should correctly classify standard VATable items with VAT-Exclusive pricing", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-002",
      pricing_model: "VAT_EXCLUSIVE",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "VATable Seller Inc",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-1",
          description: "Laptop Desk",
          quantity: 1,
          unit_price: 10000.0,
          suggested_classification: "VATABLE",
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    const item = response.classified_line_items[0]
    expect(item.vatable_sales).toBe(10000.0)
    expect(item.vat_amount).toBe(1200.0)
    expect(item.net_line_total).toBe(11200.0)
  })

  it("should correctly classify Zero-Rated items with valid metadata proof", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-003",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "Export Exporter Corp",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-3",
          description: "IT Services to Ecozone Entity",
          quantity: 1,
          unit_price: 50000.0,
          suggested_classification: "ZERO_RATED",
          zero_rating_metadata: {
            type: "PEZA_REE_DIRECT_ATTRIBUTABLE",
            certificate_number: "PEZA-CERT-2026-999",
            valid_until: "2026-12-31",
          },
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    const item = response.classified_line_items[0]
    expect(item.classification).toBe("ZERO_RATED")
    expect(item.vat_rate).toBe(0.0)
    expect(item.zero_rated_sales).toBe(50000.0)
    expect(item.vat_amount).toBe(0.0)
    expect(response.summary_totals.zero_rated_sales).toBe(50000.0)
  })

  it("should flag validation error if Zero-Rated item lacks certificate metadata proof", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-004",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "Export Corp",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-4",
          description: "Exported Electronics",
          quantity: 1,
          unit_price: 25000.0,
          suggested_classification: "ZERO_RATED",
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("VALIDATION_FAILED")
    expect(response.validation_results.is_valid).toBe(false)
    expect(response.validation_results.errors).toHaveLength(1)
    expect(response.validation_results.errors[0].code).toBe(
      "MISSING_ZERO_RATING_PROOF"
    )
  })

  it("should correctly classify VAT-Exempt items", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-005",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "Agri Farm Store",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-5",
          description: "Raw Coffee Beans",
          quantity: 10,
          unit_price: 350.0,
          suggested_classification: "VAT_EXEMPT",
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    const item = response.classified_line_items[0]
    expect(item.classification).toBe("VAT_EXEMPT")
    expect(item.vat_exempt_sales).toBe(3500.0)
    expect(item.vat_amount).toBe(0.0)
    expect(response.summary_totals.vat_exempt_sales).toBe(3500.0)
  })

  it("should correctly process Senior Citizen (SC) statutory 20% discount and VAT unbundling", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-006",
      pricing_model: "VAT_INCLUSIVE",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "Pharmacy / Restaurant Store",
        vat_status: "VAT_REGISTERED",
      },
      buyer: {
        id_type: "SENIOR_CITIZEN",
        id_number: "SC-98765",
      },
      line_items: [
        {
          item_id: "ITEM-6",
          description: "Senior Citizen Prescription Medicine",
          quantity: 1,
          unit_price: 1120.0,
          suggested_classification: "SPECIAL_DISCOUNT_EXEMPT",
          is_sc_pwd_eligible: true,
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    const item = response.classified_line_items[0]

    expect(item.classification).toBe("SPECIAL_DISCOUNT_EXEMPT")
    expect(item.sc_pwd_breakdown).toBeDefined()
    expect(item.sc_pwd_breakdown?.vat_inclusive_original).toBe(1120.0)
    expect(item.sc_pwd_breakdown?.vat_removed_base).toBe(1000.0)
    expect(item.sc_pwd_breakdown?.sc_pwd_discount_20pct).toBe(200.0)
    expect(item.sc_pwd_breakdown?.final_exempt_price).toBe(800.0)
    expect(item.vat_exempt_sales).toBe(800.0)
    expect(item.vat_amount).toBe(0.0)
    expect(item.discount_amount).toBe(200.0)
    expect(item.net_line_total).toBe(800.0)
  })

  it("should reject Non-VAT seller billing Output VAT as ERRONEOUS_VAT_BILLING", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-007",
      seller: {
        tin: "999-888-777-00000",
        registered_name: "Small Non-VAT Store",
        vat_status: "NON_VAT",
      },
      line_items: [
        {
          item_id: "ITEM-7",
          description: "T-Shirt",
          quantity: 1,
          unit_price: 500.0,
          suggested_classification: "VATABLE",
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("VALIDATION_FAILED")
    expect(response.validation_results.errors[0].code).toBe(
      "ERRONEOUS_VAT_BILLING"
    )
  })

  it("should correctly aggregate EOPT summary totals for a mixed sales invoice", () => {
    const request: ClassifyInvoiceRequest = {
      invoice_id: "INV-MIXED-001",
      pricing_model: "VAT_INCLUSIVE",
      seller: {
        tin: "123-456-789-00000",
        registered_name: "Acme Enterprises Philippines",
        vat_status: "VAT_REGISTERED",
      },
      line_items: [
        {
          item_id: "ITEM-001",
          description: "Office Desk",
          quantity: 2,
          unit_price: 5600.0,
          suggested_classification: "VATABLE",
        },
        {
          item_id: "ITEM-002",
          description: "Raw Agriculture Coffee",
          quantity: 10,
          unit_price: 350.0,
          suggested_classification: "VAT_EXEMPT",
        },
        {
          item_id: "ITEM-003",
          description: "IT Outsourcing Services to PEZA Entity",
          quantity: 1,
          unit_price: 50000.0,
          suggested_classification: "ZERO_RATED",
          zero_rating_metadata: {
            type: "PEZA_REE_DIRECT_ATTRIBUTABLE",
            certificate_number: "PEZA-2026-001",
          },
        },
        {
          item_id: "ITEM-004",
          description: "Senior Citizen Meal Allowance",
          quantity: 1,
          unit_price: 1120.0,
          suggested_classification: "SPECIAL_DISCOUNT_EXEMPT",
          is_sc_pwd_eligible: true,
        },
      ],
    }

    const response = VatClassificationService.classify(request, 0.12)

    expect(response.status).toBe("SUCCESS")
    const totals = response.summary_totals

    expect(totals.vatable_sales).toBe(10000.0)
    expect(totals.vat_amount).toBe(1200.0)
    expect(totals.zero_rated_sales).toBe(50000.0)
    expect(totals.vat_exempt_sales).toBe(4300.0) // 3500 + 800
    expect(totals.gross_subtotal).toBe(65820.0)
    expect(totals.total_discounts).toBe(200.0)
    expect(totals.net_sales).toBe(64300.0)
    expect(totals.total_amount_due).toBe(65500.0)
  })
})
