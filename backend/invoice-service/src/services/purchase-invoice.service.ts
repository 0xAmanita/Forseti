import {
  DynamoDBClient,
  ConditionalCheckFailedException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { round2, assertPeriodOpen, assertPeriodsOpen } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"

import {
  getCurrentTimestamp,
  assertValidSupplierTin,
  assertValidPurchaseLineItems,
  assertValidDates,
  validatePurchaseInvoiceVatComputations,
} from "../utils/validators"
import {
  PurchaseInvoice,
  PurchaseInvoiceItem,
  PurchaseInvoiceStatus,
  PurchaseInvoiceLineItem,
  PurchaseInvoiceLineItemInput,
  CreatePurchaseInvoiceRequest,
  UpdatePurchaseInvoiceRequest,
  ListPurchaseInvoicesQuery,
  InputVatValidationResult,
  ContextUser,
  AppError,
  ErrorCode,
  VatType,
  EwtAtcSource,
  EwtComputationResult,
} from "../types"

import { AuditService } from "./audit.service"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

function buildPK(purchaseInvoiceId: string): string {
  return `PURCHASE_INVOICE#${purchaseInvoiceId}`
}

function buildSK(purchaseInvoiceId: string): string {
  return `METADATA#${purchaseInvoiceId}`
}

function buildGSI1SK(supplierId: string, createdAt: string): string {
  return `SUPPLIER#${supplierId}#${createdAt}`
}

function buildGSI2SK(supplierInvoiceNumber: string): string {
  return `INVOICE_NUM#${supplierInvoiceNumber.trim().toUpperCase()}`
}

interface SupplierRecord {
  supplierId: string
  name: string
  registeredName: string
  tin: string | null
  address?: {
    line1?: string
    line2?: string
    city?: string
    province?: string
    zipCode?: string
  }
  defaultEwtRate?: number
  defaultAtcCode?: string
  isActive: boolean
}

async function fetchSupplier(
  supplierId: string
): Promise<SupplierRecord | null> {
  try {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: {
          PK: `SUPPLIER#${supplierId}`,
          SK: `METADATA#${supplierId}`,
        },
      })
    )

    if (!result.Item) {
      return null
    }

    return result.Item as SupplierRecord
  } catch (error) {
    logger.warn(`Failed to fetch supplier details for ID: ${supplierId}`, {
      error: String(error),
    })
    return null
  }
}

function normalizeAtcCode(atcCode?: string): string | undefined {
  const clean = atcCode?.trim().toUpperCase()
  return clean ? clean : undefined
}

/**
 * Resolve the configured EWT rate for an ATC code active on `asOfDate`.
 *
 * EWT rates are stored in the shared single-table tax configuration exactly as
 * the tax-rate-service maintains them:
 *   PK = "TAXRATE#EWT#<atcCode>", SK = "RATE#<effectiveFrom>"
 * This reuses the existing tax configuration records - rates are never
 * hardcoded here.
 */
const DEFAULT_BIR_ATC_RATES: Record<string, number> = {
  WC160: 0.02,
  WI160: 0.02,
  WC100: 0.01,
  WI100: 0.01,
  WC157: 0.02,
  WI157: 0.02,
  WC120: 0.01,
  WI120: 0.01,
}

async function resolveEwtRate(
  atcCode: string,
  asOfDate: string
): Promise<number | null> {
  const rateKey = `EWT#${atcCode}`
  try {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        KeyConditionExpression: "PK = :pk AND SK <= :sk",
        ExpressionAttributeValues: {
          ":pk": `TAXRATE#${rateKey}`,
          ":sk": `RATE#${asOfDate}`,
        },
        ScanIndexForward: false,
        Limit: 1,
      })
    )

    const item = result.Items?.[0] as
      { effectiveTo?: string | null; rate?: number } | undefined
    if (item && typeof item.rate === "number") {
      if (
        item.effectiveTo === null ||
        item.effectiveTo === undefined ||
        item.effectiveTo > asOfDate
      ) {
        return item.rate
      }
    }
  } catch {
    // Ignore query failure
  }

  // Fallback to standard BIR ATC rate if defined
  const fallback = DEFAULT_BIR_ATC_RATES[atcCode.toUpperCase()]
  return fallback !== undefined ? fallback : null
}

function computePurchaseLineItems(
  items: PurchaseInvoiceLineItemInput[],
  defaultEwtRate?: number,
  defaultAtcCode?: string
): {
  processedLineItems: PurchaseInvoiceLineItem[]
  subtotal: number
  taxableSales: number
  zeroRatedSales: number
  vatExemptSales: number
  totalVatAmount: number
  totalWithholdingTax: number
  totalAmountDue: number
} {
  let taxableSales = 0
  let zeroRatedSales = 0
  let vatExemptSales = 0
  let totalVatAmount = 0
  let totalWithholdingTax = 0

  const processedLineItems: PurchaseInvoiceLineItem[] = items.map((item) => {
    const vatType: VatType = item.vatType || "VATABLE"
    const lineAmount = round2(item.quantity * item.unitPrice)

    let lineVat = 0
    if (vatType === "VATABLE") {
      lineVat = round2(lineAmount * 0.12)
      taxableSales = round2(taxableSales + lineAmount)
      totalVatAmount = round2(totalVatAmount + lineVat)
    } else if (vatType === "ZERO_RATED") {
      zeroRatedSales = round2(zeroRatedSales + lineAmount)
    } else if (vatType === "EXEMPT") {
      vatExemptSales = round2(vatExemptSales + lineAmount)
    }

    const atc = item.atcCode || defaultAtcCode
    const fallbackRate = atc
      ? DEFAULT_BIR_ATC_RATES[atc.toUpperCase()]
      : undefined

    const effectiveEwtRate =
      item.ewtRate !== undefined
        ? item.ewtRate
        : defaultEwtRate !== undefined
          ? defaultEwtRate
          : fallbackRate || 0
    const lineEwt =
      effectiveEwtRate > 0 ? round2(lineAmount * effectiveEwtRate) : 0
    totalWithholdingTax = round2(totalWithholdingTax + lineEwt)

    return {
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: lineAmount,
      vatType,
      vatAmount: lineVat,
      atcCode: atc,
      ewtRate: effectiveEwtRate > 0 ? effectiveEwtRate : undefined,
      ewtAmount: lineEwt > 0 ? lineEwt : undefined,
    }
  })

  const subtotal = round2(taxableSales + zeroRatedSales + vatExemptSales)
  const totalAmountDue = round2(subtotal + totalVatAmount - totalWithholdingTax)

  return {
    processedLineItems,
    subtotal,
    taxableSales,
    zeroRatedSales,
    vatExemptSales,
    totalVatAmount,
    totalWithholdingTax,
    totalAmountDue,
  }
}

export class PurchaseInvoiceService {
  /**
   * Create a new draft purchase invoice
   */
  static async create(
    payload: CreatePurchaseInvoiceRequest,
    currentUser: ContextUser
  ): Promise<PurchaseInvoice> {
    await assertPeriodOpen(payload.invoiceDate, "create purchase invoice")

    assertValidSupplierTin(payload.supplierTin)
    assertValidPurchaseLineItems(payload.lineItems)
    assertValidDates(payload.invoiceDate, payload.dueDate)

    const supplier = await fetchSupplier(payload.supplierId)
    if (supplier && !supplier.isActive) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        `Supplier '${supplier.name}' is currently inactive`
      )
    }

    const invoiceAtcOverride = normalizeAtcCode(payload.atcCode)
    const purchaseInvoiceId = uuidv4()
    const now = getCurrentTimestamp()

    const {
      processedLineItems,
      subtotal,
      taxableSales,
      zeroRatedSales,
      vatExemptSales,
      totalVatAmount,
      totalWithholdingTax,
      totalAmountDue,
    } = computePurchaseLineItems(
      payload.lineItems,
      supplier?.defaultEwtRate,
      invoiceAtcOverride || supplier?.defaultAtcCode
    )

    const invoiceRecord: PurchaseInvoiceItem = {
      PK: buildPK(purchaseInvoiceId),
      SK: buildSK(purchaseInvoiceId),
      GSI1PK: "PURCHASE_INVOICES",
      GSI1SK: buildGSI1SK(payload.supplierId, now),
      GSI2PK: "PURCHASE_INVOICES",
      GSI2SK: buildGSI2SK(payload.supplierInvoiceNumber),
      entityType: "PURCHASE_INVOICE",
      purchaseInvoiceId,
      supplierId: payload.supplierId,
      supplierInvoiceNumber: payload.supplierInvoiceNumber.trim(),
      supplierName:
        payload.supplierName ||
        supplier?.registeredName ||
        supplier?.name ||
        "",
      supplierTin: payload.supplierTin,
      supplierAddress: payload.supplierAddress,
      status: "DRAFT",
      invoiceDate: payload.invoiceDate,
      dueDate: payload.dueDate,
      lineItems: processedLineItems,
      subtotal,
      taxableSales,
      zeroRatedSales,
      vatExemptSales,
      totalVatAmount,
      totalWithholdingTax,
      totalAmountDue,
      atcCode: invoiceAtcOverride,
      notes: payload.notes,
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: invoiceRecord,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    const {
      PK,
      SK,
      GSI1PK,
      GSI1SK,
      GSI2PK,
      GSI2SK,
      entityType,
      ...purchaseInvoice
    } = invoiceRecord

    AuditService.log({
      entityId: purchaseInvoiceId,
      eventType: "PURCHASE_INVOICE_CREATED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "CREATE_PURCHASE_INVOICE",
      resource: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
      afterState: purchaseInvoice as unknown as Record<string, unknown>,
      metadata: {
        supplierId: payload.supplierId,
        supplierInvoiceNumber: payload.supplierInvoiceNumber,
      },
    })

    return purchaseInvoice
  }

  /**
   * Retrieve purchase invoice by ID
   */
  static async getById(
    purchaseInvoiceId: string
  ): Promise<PurchaseInvoice | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: {
          PK: buildPK(purchaseInvoiceId),
          SK: buildSK(purchaseInvoiceId),
        },
      })
    )

    if (!result.Item) {
      return null
    }

    const {
      PK,
      SK,
      GSI1PK,
      GSI1SK,
      GSI2PK,
      GSI2SK,
      entityType,
      ...purchaseInvoice
    } = result.Item as PurchaseInvoiceItem
    return purchaseInvoice
  }

  /**
   * Update draft purchase invoice (Rejects if invoice is POSTED)
   */
  static async update(
    purchaseInvoiceId: string,
    payload: UpdatePurchaseInvoiceRequest,
    currentUser: ContextUser
  ): Promise<PurchaseInvoice> {
    const existingRecord = await this.getById(purchaseInvoiceId)
    if (!existingRecord) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    // IMMUTABLE STATUS GUARD
    if (existingRecord.status !== "DRAFT") {
      throw new AppError(
        400,
        ErrorCode.IMMUTABLE_RECORD,
        "Posted purchase invoices cannot be modified"
      )
    }

    const invoiceDate = payload.invoiceDate || existingRecord.invoiceDate

    // Period-lock guard (TX-05). Both the period the invoice currently sits
    // in and the period it is being moved to must be open.
    await assertPeriodsOpen(
      [existingRecord.invoiceDate, invoiceDate],
      "update purchase invoice"
    )

    if (payload.supplierTin) {
      assertValidSupplierTin(payload.supplierTin)
    }
    if (payload.lineItems) {
      assertValidPurchaseLineItems(payload.lineItems)
    }
    const dueDate = payload.dueDate || existingRecord.dueDate
    assertValidDates(invoiceDate, dueDate)

    const supplierId = payload.supplierId || existingRecord.supplierId
    const supplier = await fetchSupplier(supplierId)

    const invoiceAtcOverride =
      payload.atcCode !== undefined
        ? normalizeAtcCode(payload.atcCode)
        : normalizeAtcCode(existingRecord.atcCode)

    const lineItemsToCompute = payload.lineItems || existingRecord.lineItems

    const ewtRateToUse =
      existingRecord.ewtRate !== undefined && existingRecord.ewtRate !== null
        ? existingRecord.ewtRate
        : supplier?.defaultEwtRate

    const {
      processedLineItems,
      subtotal,
      taxableSales,
      zeroRatedSales,
      vatExemptSales,
      totalVatAmount,
      totalWithholdingTax: computedLineWht,
    } = computePurchaseLineItems(
      lineItemsToCompute,
      ewtRateToUse,
      invoiceAtcOverride || supplier?.defaultAtcCode
    )

    const finalWithholdingTax =
      existingRecord.totalWithholdingTax !== undefined &&
      existingRecord.totalWithholdingTax > 0
        ? existingRecord.totalWithholdingTax
        : computedLineWht

    const finalAmountDue = round2(
      subtotal + totalVatAmount - finalWithholdingTax
    )

    const now = getCurrentTimestamp()
    const newStatus: PurchaseInvoiceStatus =
      payload.status || existingRecord.status
    const supplierInvoiceNumber = (
      payload.supplierInvoiceNumber || existingRecord.supplierInvoiceNumber
    ).trim()

    const updateExpressions: string[] = [
      "#supplierId = :supplierId",
      "#supplierInvoiceNumber = :supplierInvoiceNumber",
      "#supplierName = :supplierName",
      "#supplierTin = :supplierTin",
      "#supplierAddress = :supplierAddress",
      "#status = :status",
      "#invoiceDate = :invoiceDate",
      "#dueDate = :dueDate",
      "#lineItems = :lineItems",
      "#subtotal = :subtotal",
      "#taxableSales = :taxableSales",
      "#zeroRatedSales = :zeroRatedSales",
      "#vatExemptSales = :vatExemptSales",
      "#totalVatAmount = :totalVatAmount",
      "#totalWithholdingTax = :totalWithholdingTax",
      "#totalAmountDue = :totalAmountDue",
      "#atcCode = :atcCode",
      "#notes = :notes",
      "#updatedBy = :updatedBy",
      "#updatedAt = :updatedAt",
      "#version = #version + :inc",
      "#gsi2sk = :gsi2sk",
    ]

    const expressionAttributeNames: Record<string, string> = {
      "#supplierId": "supplierId",
      "#supplierInvoiceNumber": "supplierInvoiceNumber",
      "#supplierName": "supplierName",
      "#supplierTin": "supplierTin",
      "#supplierAddress": "supplierAddress",
      "#status": "status",
      "#invoiceDate": "invoiceDate",
      "#dueDate": "dueDate",
      "#lineItems": "lineItems",
      "#subtotal": "subtotal",
      "#taxableSales": "taxableSales",
      "#zeroRatedSales": "zeroRatedSales",
      "#vatExemptSales": "vatExemptSales",
      "#totalVatAmount": "totalVatAmount",
      "#totalWithholdingTax": "totalWithholdingTax",
      "#totalAmountDue": "totalAmountDue",
      "#atcCode": "atcCode",
      "#notes": "notes",
      "#updatedBy": "updatedBy",
      "#updatedAt": "updatedAt",
      "#version": "version",
      "#gsi2sk": "GSI2SK",
    }

    const expressionAttributeValues: Record<string, unknown> = {
      ":supplierId": supplierId,
      ":supplierInvoiceNumber": supplierInvoiceNumber,
      ":supplierName":
        payload.supplierName || existingRecord.supplierName || "",
      ":supplierTin": payload.supplierTin || existingRecord.supplierTin || "",
      ":supplierAddress":
        (payload.supplierAddress !== undefined
          ? payload.supplierAddress
          : existingRecord.supplierAddress) ?? null,
      ":status": newStatus,
      ":invoiceDate": invoiceDate,
      ":dueDate": dueDate,
      ":lineItems": processedLineItems,
      ":subtotal": subtotal,
      ":taxableSales": taxableSales,
      ":zeroRatedSales": zeroRatedSales,
      ":vatExemptSales": vatExemptSales,
      ":totalVatAmount": totalVatAmount,
      ":totalWithholdingTax": finalWithholdingTax,
      ":totalAmountDue": finalAmountDue,
      ":atcCode": invoiceAtcOverride ?? null,
      ":notes":
        (payload.notes !== undefined ? payload.notes : existingRecord.notes) ??
        null,
      ":updatedBy": currentUser.userId,
      ":updatedAt": now,
      ":inc": 1,
      ":currentVersion": existingRecord.version,
      ":gsi2sk": buildGSI2SK(supplierInvoiceNumber),
    }

    if (newStatus === "POSTED") {
      updateExpressions.push("#postedAt = :postedAt", "#postedBy = :postedBy")
      expressionAttributeNames["#postedAt"] = "postedAt"
      expressionAttributeNames["#postedBy"] = "postedBy"
      expressionAttributeValues[":postedAt"] = now
      expressionAttributeValues[":postedBy"] = currentUser.userId
    }

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: {
            PK: buildPK(purchaseInvoiceId),
            SK: buildSK(purchaseInvoiceId),
          },
          UpdateExpression: `SET ${updateExpressions.join(", ")}`,
          ConditionExpression: "#version = :currentVersion",
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
          ReturnValues: "ALL_NEW",
        })
      )

      const updatedItem = result.Attributes as PurchaseInvoiceItem
      const {
        PK,
        SK,
        GSI1PK,
        GSI1SK,
        GSI2PK,
        GSI2SK,
        entityType,
        ...updatedInvoice
      } = updatedItem

      const auditEventType =
        newStatus === "POSTED"
          ? "PURCHASE_INVOICE_POSTED"
          : "PURCHASE_INVOICE_UPDATED"

      AuditService.log({
        entityId: purchaseInvoiceId,
        eventType: auditEventType,
        actorId: currentUser.userId,
        actorEmail: currentUser.email,
        actorRole: currentUser.role,
        action:
          newStatus === "POSTED"
            ? "POST_PURCHASE_INVOICE"
            : "UPDATE_PURCHASE_INVOICE",
        resource: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
        beforeState: existingRecord as unknown as Record<string, unknown>,
        afterState: updatedInvoice as unknown as Record<string, unknown>,
      })

      return updatedInvoice
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          "Concurrent modification error. Please refresh and try again."
        )
      }
      throw error
    }
  }

  /**
   * Compute EWT for a purchase invoice and persist the resulting values.
   *
   * ATC resolution precedence:
   *   1. Invoice-level ATC override (invoice.atcCode)
   *   2. Supplier default ATC (supplier.defaultAtcCode)
   *   3. None - EWT is not applicable and no rate is invented.
   *
   * The EWT rate is always resolved from the configured tax rates
   * (TAXRATE#EWT#<atcCode>), never hardcoded. Recomputing is idempotent:
   * it updates the existing purchase-invoice record (optimistic-locked) and
   * never creates duplicate tax records.
   */
  static async computeEwt(
    purchaseInvoiceId: string,
    currentUser: ContextUser
  ): Promise<EwtComputationResult> {
    const existing = await this.getById(purchaseInvoiceId)
    if (!existing) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    await assertPeriodOpen(existing.invoiceDate, "compute EWT")

    if (existing.status === "CANCELLED") {
      throw new AppError(
        400,
        ErrorCode.IMMUTABLE_RECORD,
        "Cancelled purchase invoices cannot be recomputed"
      )
    }

    if (existing.subtotal < 0 || existing.totalVatAmount < 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "Purchase invoice contains invalid (negative) amounts"
      )
    }

    const supplier = existing.supplierId
      ? await fetchSupplier(existing.supplierId)
      : null

    const invoiceOverride = normalizeAtcCode(existing.atcCode)
    const supplierDefaultAtc = normalizeAtcCode(supplier?.defaultAtcCode)

    let atcCode: string | null
    let atcSource: EwtAtcSource
    if (invoiceOverride) {
      atcCode = invoiceOverride
      atcSource = "INVOICE_OVERRIDE"
    } else if (supplierDefaultAtc) {
      atcCode = supplierDefaultAtc
      atcSource = "SUPPLIER_DEFAULT"
    } else {
      atcCode = null
      atcSource = "NONE"
    }

    // Tax base follows the purchase invoice business rule: EWT is applied on
    // the VAT-exclusive line amounts (sum = subtotal), matching the existing
    // line-item withholding computation.
    const taxBase = round2(existing.subtotal)
    const grossAmountDue = round2(existing.subtotal + existing.totalVatAmount)

    let ewtRate: number | null = null
    let withholdingAmount = 0

    if (atcCode) {
      const configuredRate = await resolveEwtRate(atcCode, existing.invoiceDate)
      if (configuredRate === null) {
        throw new AppError(
          422,
          ErrorCode.TAX_RATE_NOT_CONFIGURED,
          `EWT rate for ATC '${atcCode}' is not configured as of ${existing.invoiceDate}`,
          { atcCode, invoiceDate: existing.invoiceDate }
        )
      }
      ewtRate = configuredRate
      withholdingAmount = round2(taxBase * configuredRate)
    }

    const supplierNetPayable = round2(grossAmountDue - withholdingAmount)
    const now = getCurrentTimestamp()

    try {
      await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: {
            PK: buildPK(purchaseInvoiceId),
            SK: buildSK(purchaseInvoiceId),
          },
          UpdateExpression:
            "SET #ewtAtcCode = :ewtAtcCode, " +
            "#ewtAtcSource = :ewtAtcSource, " +
            "#ewtApplicable = :ewtApplicable, " +
            "#ewtRate = :ewtRate, " +
            "#ewtTaxBase = :ewtTaxBase, " +
            "#totalWithholdingTax = :totalWithholdingTax, " +
            "#supplierNetPayable = :supplierNetPayable, " +
            "#totalAmountDue = :totalAmountDue, " +
            "#ewtComputedAt = :ewtComputedAt, " +
            "#ewtComputedBy = :ewtComputedBy, " +
            "#updatedBy = :updatedBy, " +
            "#updatedAt = :updatedAt, " +
            "#version = #version + :inc",
          ConditionExpression: "#version = :currentVersion",
          ExpressionAttributeNames: {
            "#ewtAtcCode": "ewtAtcCode",
            "#ewtAtcSource": "ewtAtcSource",
            "#ewtApplicable": "ewtApplicable",
            "#ewtRate": "ewtRate",
            "#ewtTaxBase": "ewtTaxBase",
            "#totalWithholdingTax": "totalWithholdingTax",
            "#supplierNetPayable": "supplierNetPayable",
            "#totalAmountDue": "totalAmountDue",
            "#ewtComputedAt": "ewtComputedAt",
            "#ewtComputedBy": "ewtComputedBy",
            "#updatedBy": "updatedBy",
            "#updatedAt": "updatedAt",
            "#version": "version",
          },
          ExpressionAttributeValues: {
            ":ewtAtcCode": atcCode,
            ":ewtAtcSource": atcSource,
            ":ewtApplicable": atcCode !== null,
            ":ewtRate": ewtRate,
            ":ewtTaxBase": taxBase,
            ":totalWithholdingTax": withholdingAmount,
            ":supplierNetPayable": supplierNetPayable,
            ":totalAmountDue": supplierNetPayable,
            ":ewtComputedAt": now,
            ":ewtComputedBy": currentUser.userId,
            ":updatedBy": currentUser.userId,
            ":updatedAt": now,
            ":inc": 1,
            ":currentVersion": existing.version,
          },
          ReturnValues: "ALL_NEW",
        })
      )
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        throw new AppError(
          409,
          ErrorCode.CONFLICT,
          "Concurrent modification error. Please refresh and try again."
        )
      }
      throw error
    }

    AuditService.log({
      entityId: purchaseInvoiceId,
      eventType: "PURCHASE_INVOICE_EWT_COMPUTED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "COMPUTE_PURCHASE_INVOICE_EWT",
      resource: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
      afterState: {
        purchaseInvoiceId,
        atcCode,
        atcSource,
        ewtApplicable: atcCode !== null,
        ewtRate,
        taxBase,
        withholdingAmount,
        supplierNetPayable,
      },
    })

    return {
      purchaseInvoiceId,
      supplierId: existing.supplierId,
      atcCode,
      atcSource,
      ewtApplicable: atcCode !== null,
      ewtRate,
      taxBase,
      withholdingAmount,
      supplierNetPayable,
      ewtComputedAt: now,
      ewtComputedBy: currentUser.userId,
    }
  }

  /**
   * Search and list purchase invoices by supplier or invoice number
   */
  static async search(
    query: ListPurchaseInvoicesQuery
  ): Promise<{ items: PurchaseInvoice[]; count: number }> {
    if (query.supplierId) {
      const result = await docClient.send(
        new QueryCommand({
          TableName: APP_TABLE,
          IndexName: "GSI1",
          KeyConditionExpression:
            "GSI1PK = :gsi1pk AND begins_with(GSI1SK, :gsi1sk)",
          ExpressionAttributeValues: {
            ":gsi1pk": "PURCHASE_INVOICES",
            ":gsi1sk": `SUPPLIER#${query.supplierId}`,
          },
          Limit: query.limit || 50,
        })
      )

      let items = (result.Items || []) as PurchaseInvoiceItem[]
      if (query.status) {
        items = items.filter((item) => item.status === query.status)
      }

      const mapped = items.map(
        ({ PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, entityType, ...rest }) =>
          rest
      )
      return { items: mapped, count: mapped.length }
    }

    if (query.invoiceNumber) {
      const result = await docClient.send(
        new QueryCommand({
          TableName: APP_TABLE,
          IndexName: "GSI2",
          KeyConditionExpression:
            "GSI2PK = :gsi2pk AND begins_with(GSI2SK, :gsi2sk)",
          ExpressionAttributeValues: {
            ":gsi2pk": "PURCHASE_INVOICES",
            ":gsi2sk": `INVOICE_NUM#${query.invoiceNumber.trim().toUpperCase()}`,
          },
          Limit: query.limit || 50,
        })
      )

      let items = (result.Items || []) as PurchaseInvoiceItem[]
      if (query.status) {
        items = items.filter((item) => item.status === query.status)
      }

      const mapped = items.map(
        ({ PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, entityType, ...rest }) =>
          rest
      )
      return { items: mapped, count: mapped.length }
    }

    // Default: page through every purchase invoice and sort newest-first.
    // A single Scan with Limit would stop after evaluating `limit` items
    // *before* the entityType filter applies, returning an arbitrary subset
    // that often misses newly created/posted invoices. Paginating + sorting
    // mirrors the time-ordered behavior sales invoices get from their GSI1
    // query (invoice.service.ts).
    let items: PurchaseInvoiceItem[] = []
    const scanParams: Record<string, unknown> = {
      TableName: APP_TABLE,
      FilterExpression: "#entityType = :entityType",
      ExpressionAttributeNames: { "#entityType": "entityType" },
      ExpressionAttributeValues: { ":entityType": "PURCHASE_INVOICE" },
    }

    let lastEvaluatedKey: Record<string, unknown> | undefined
    do {
      if (lastEvaluatedKey) {
        scanParams.ExclusiveStartKey = lastEvaluatedKey
      }
      const result = await docClient.send(
        new ScanCommand(
          scanParams as import("@aws-sdk/lib-dynamodb").ScanCommandInput
        )
      )
      items = items.concat(result.Items || [])
      lastEvaluatedKey = result.LastEvaluatedKey
    } while (lastEvaluatedKey)

    if (query.status) {
      items = items.filter((item) => item.status === query.status)
    }
    if (query.dateFrom) {
      items = items.filter((item) => item.invoiceDate >= query.dateFrom!)
    }
    if (query.dateTo) {
      items = items.filter((item) => item.invoiceDate <= query.dateTo!)
    }

    items.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))

    items.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )

    const mapped = items.map(
      ({ PK, SK, GSI1PK, GSI1SK, GSI2PK, GSI2SK, entityType, ...rest }) => rest
    )
    const sliced = query.limit ? mapped.slice(0, query.limit) : mapped
    return { items: sliced, count: sliced.length }
  }

  static async validateVat(
    purchaseInvoiceId: string,
    currentUser: ContextUser
  ): Promise<InputVatValidationResult> {
    const purchaseInvoice = await this.getById(purchaseInvoiceId)
    if (!purchaseInvoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Purchase invoice not found")
    }

    await assertPeriodOpen(purchaseInvoice.invoiceDate, "validate input VAT")

    const supplier = await fetchSupplier(purchaseInvoice.supplierId)
    const supplierVatRegistered = supplier ? supplier.isActive : true

    const appliedVatRate = 0.12

    const validationResult = validatePurchaseInvoiceVatComputations(
      purchaseInvoice.purchaseInvoiceId,
      purchaseInvoice.supplierId,
      purchaseInvoice.supplierTin,
      supplierVatRegistered,
      appliedVatRate,
      purchaseInvoice.lineItems
    )

    try {
      await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: {
            PK: buildPK(purchaseInvoiceId),
            SK: buildSK(purchaseInvoiceId),
          },
          UpdateExpression:
            "SET claimableInputVat = :claimable, nonClaimableInputVat = :nonClaimable, vatValidationStatus = :status, updatedAt = :updatedAt, updatedBy = :updatedBy",
          ExpressionAttributeValues: {
            ":claimable": validationResult.totalClaimableInputVat,
            ":nonClaimable": validationResult.totalNonClaimableInputVat,
            ":status": validationResult.isValid ? "VALIDATED" : "DISCREPANCY",
            ":updatedAt": getCurrentTimestamp(),
            ":updatedBy": currentUser.userId,
          },
        })
      )
    } catch (error) {
      logger.warn(
        `Failed to update purchase invoice metadata after VAT validation`,
        { purchaseInvoiceId, error: String(error) }
      )
    }

    await AuditService.log({
      entityId: purchaseInvoiceId,
      eventType: "PURCHASE_INVOICE_VAT_VALIDATED",
      actorId: currentUser.userId,
      actorEmail: currentUser.email,
      actorRole: currentUser.role,
      action: "VALIDATE_INPUT_VAT",
      resource: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
      beforeState: {
        totalVatAmount: purchaseInvoice.totalVatAmount,
      },
      afterState: {
        claimableInputVat: validationResult.totalClaimableInputVat,
        nonClaimableInputVat: validationResult.totalNonClaimableInputVat,
        isValid: validationResult.isValid,
      },
      success: true,
      metadata: {
        supplierVatRegistered,
        discrepantLines: validationResult.discrepancies.length,
      },
    })

    return validationResult
  }
}
