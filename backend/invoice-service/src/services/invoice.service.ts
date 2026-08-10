import {
  DynamoDBClient,
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  PutCommand,
  GetCommand,
  UpdateCommand,
  QueryCommand,
  ScanCommand,
  TransactWriteCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import {
  validateTIN,
  round2,
  assertPeriodOpen,
  assertPeriodsOpen,
} from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp, generateInvoiceNumber } from "../utils/validators"
import { computeInvoiceVat } from "./vat-computation.service"
import {
  Invoice,
  InvoiceItem,
  InvoiceStatus,
  CreateInvoiceRequest,
  UpdateInvoiceRequest,
  ListInvoicesQuery,
  LineItem,
  ContextUser,
  ValidationError,
  AppError,
  ErrorCode,
  ClassifyInvoiceRequest,
  ClassifyInvoiceResponse,
  ClassifyLineItemInput,
  Payment,
  PaymentItem,
  RecordPaymentRequest,
  PaymentStatus,
  Bir2307,
} from "../types"
import { VatClassificationService } from "./vat-classification.service"
import { CompanyProfileService } from "./company-profile.service"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

function buildPK(invoiceId: string): string {
  return `INVOICE#${invoiceId}`
}

// Collections are stored as child items of the invoice, so all payments for
// an invoice live under its own partition key and are retrievable with a
// single range query (no scan, no extra GSI).
function buildPaymentSK(paymentId: string): string {
  return `PAYMENT#${paymentId}`
}

function buildGSI1PK(status: InvoiceStatus): string {
  return `INVOICE#STATUS#${status}`
}

function buildTaxRatePK(rateKey: string): string {
  return `TAXRATE#${rateKey}`
}

function buildTaxRateSK(effectiveFrom: string): string {
  return `RATE#${effectiveFrom}`
}

const VAT_RATE_KEY = "VAT"

interface ResolvedVatRate {
  rate: number
  effectiveFrom: string
  effectiveTo: string | null
}

async function resolveVatRateDetailed(
  asOfDate: string
): Promise<ResolvedVatRate | null> {
  if (!asOfDate || isNaN(new Date(asOfDate).getTime())) {
    return null
  }

  const result = await docClient.send(
    new QueryCommand({
      TableName: APP_TABLE,
      KeyConditionExpression: "PK = :pk AND SK <= :sk",
      ExpressionAttributeValues: {
        ":pk": buildTaxRatePK(VAT_RATE_KEY),
        ":sk": buildTaxRateSK(asOfDate),
      },
      ScanIndexForward: false,
      Limit: 1,
    })
  )

  const item = result.Items?.[0] as
    | { effectiveFrom: string; effectiveTo: string | null; rate: number }
    | undefined
  if (!item) {
    return null
  }

  if (item.effectiveTo !== null && item.effectiveTo <= asOfDate) {
    return null
  }

  return {
    rate: item.rate,
    effectiveFrom: item.effectiveFrom,
    effectiveTo: item.effectiveTo,
  }
}

async function resolveVatRate(asOfDate: string): Promise<number | null> {
  const resolved = await resolveVatRateDetailed(asOfDate)
  return resolved?.rate ?? null
}

function toInvoice(item: InvoiceItem): Invoice {
  return {
    invoiceId: item.invoiceId,
    invoiceNumber: item.invoiceNumber,
    status: item.status,
    customerName: item.customerName,
    customerAddress: item.customerAddress,
    customerTin: item.customerTin,
    lineItems: item.lineItems,
    subtotal: item.subtotal,
    vatRate: item.vatRate,
    vatAmount: item.vatAmount,
    grandTotal: item.grandTotal,
    taxableSales: item.taxableSales,
    zeroRatedSales: item.zeroRatedSales,
    vatExemptSales: item.vatExemptSales,
    outputVat: item.outputVat,
    vatRateEffectiveFrom: item.vatRateEffectiveFrom,
    computedAt: item.computedAt,
    computedBy: item.computedBy,
    invoiceDate: item.invoiceDate,
    dueDate: item.dueDate,
    notes: item.notes,
    version: item.version,
    createdBy: item.createdBy,
    createdAt: item.createdAt,
    updatedBy: item.updatedBy,
    updatedAt: item.updatedAt,
    issuedAt: item.issuedAt,
    issuedBy: item.issuedBy,
    voidReason: item.voidReason,
    voidedAt: item.voidedAt,
    voidedBy: item.voidedBy,
    appliedAmount: item.appliedAmount ?? 0,
    outstandingAmount: item.outstandingAmount ?? item.grandTotal,
    paymentStatus: item.paymentStatus ?? "UNPAID",
  }
}

function toPayment(item: PaymentItem): Payment {
  return {
    paymentId: item.paymentId,
    invoiceId: item.invoiceId,
    paymentDate: item.paymentDate,
    amount: item.amount,
    appliedAmount: item.appliedAmount,
    ewtAmount: item.ewtAmount,
    ...(item.ewtRate !== undefined ? { ewtRate: item.ewtRate } : {}),
    ...(item.ewtAtcCode !== undefined ? { ewtAtcCode: item.ewtAtcCode } : {}),
    paymentMethod: item.paymentMethod,
    ...(item.referenceNumber !== undefined
      ? { referenceNumber: item.referenceNumber }
      : {}),
    ...(item.notes !== undefined ? { notes: item.notes } : {}),
    ...(item.bir2307 !== undefined ? { bir2307: item.bir2307 } : {}),
    createdBy: item.createdBy,
    createdAt: item.createdAt,
  }
}

function derivePaymentStatus(
  grandTotal: number,
  appliedAmount: number
): PaymentStatus {
  const outstanding = round2(grandTotal - appliedAmount)
  if (outstanding <= 0.005) {
    return "PAID"
  }
  if (appliedAmount > 0) {
    return "PARTIALLY_PAID"
  }
  return "UNPAID"
}

function calculateTotals(
  lineItems: Omit<LineItem, "amount">[],
  vatRate: number
): {
  lineItems: LineItem[]
  subtotal: number
  vatAmount: number
  grandTotal: number
} {
  const items: LineItem[] = lineItems.map((item) => ({
    ...item,
    amount: item.quantity * item.unitPrice,
  }))
  const subtotal = items.reduce((sum, item) => sum + item.amount, 0)
  const vatAmount = Math.round(subtotal * vatRate * 100) / 100
  const grandTotal = Math.round((subtotal + vatAmount) * 100) / 100

  return { lineItems: items, subtotal, vatAmount, grandTotal }
}

export class InvoiceService {
  static async create(
    data: CreateInvoiceRequest,
    currentUser: ContextUser
  ): Promise<Invoice> {
    await assertPeriodOpen(data.invoiceDate, "create sales invoice")

    const now = getCurrentTimestamp()
    const invoiceId = uuidv4()
    const result = computeInvoiceVat(data.lineItems, data.vatRate)

    const item: InvoiceItem = {
      PK: buildPK(invoiceId),
      SK: buildPK(invoiceId),
      GSI1PK: buildGSI1PK("DRAFT"),
      GSI1SK: now,
      entityType: "INVOICE",
      invoiceId,
      invoiceNumber: generateInvoiceNumber(),
      status: "DRAFT",
      customerName: data.customerName,
      customerAddress: data.customerAddress,
      customerTin: data.customerTin,
      lineItems: result.lineItems,
      subtotal: result.subtotal,
      vatRate: data.vatRate,
      vatAmount: result.outputVat,
      grandTotal: result.grandTotal,
      taxableSales: result.taxableSales,
      zeroRatedSales: result.zeroRatedSales,
      vatExemptSales: result.vatExemptSales,
      outputVat: result.outputVat,
      invoiceDate: data.invoiceDate,
      dueDate: data.dueDate,
      notes: data.notes,
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
      appliedAmount: 0,
      outstandingAmount: result.grandTotal,
      paymentStatus: "UNPAID",
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: item,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    logger.info("Invoice created", {
      invoiceId,
      invoiceNumber: item.invoiceNumber,
      customerName: item.customerName,
      grandTotal: item.grandTotal,
    })

    return toInvoice(item)
  }

  static async getById(invoiceId: string): Promise<Invoice | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
      })
    )

    return result.Item ? toInvoice(result.Item as InvoiceItem) : null
  }

  /**
   * Records a customer collection against an invoice and, atomically,
   * updates the invoice's applied/outstanding amounts and derived payment
   * status. The payment row and the invoice balance/status update run in a
   * single TransactWriteItems so a payment can never be persisted without
   * its corresponding balance/status change.
   *
   * `amount` is the cash actually received; `ewtAmount` (when the buyer
   * withholds EWT) settles that portion of the invoice too, so the amount
   * applied to the invoice is `amount + ewtAmount`. Overpayments are
   * rejected up front (422) and optimistically locked via the invoice's
   * `version` attribute (returns null on a race so the caller can 409).
   */
  static async recordPayment(
    invoiceId: string,
    data: RecordPaymentRequest,
    currentUser: ContextUser
  ): Promise<{ payment: Payment; invoice: Invoice } | null> {
    const invoice = await this.getById(invoiceId)
    if (!invoice) {
      throw new AppError(404, ErrorCode.NOT_FOUND, "Invoice not found")
    }

    await assertPeriodsOpen(
      [data.paymentDate, invoice.invoiceDate],
      "record customer payment"
    )

    const amount = round2(data.amount)
    const ewtAmount = round2(data.ewtAmount ?? 0)
    const appliedAmount = round2(amount + ewtAmount)

    if (ewtAmount > amount) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "EWT amount cannot exceed the cash payment amount",
        { field: "ewtAmount" }
      )
    }

    const currentApplied = round2(invoice.appliedAmount ?? 0)
    const outstanding = round2(invoice.grandTotal - currentApplied)
    if (appliedAmount > outstanding) {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Payment exceeds the outstanding balance of ${outstanding.toFixed(2)}`,
        {
          field: "amount",
          outstandingAmount: outstanding,
          appliedAmount,
        }
      )
    }

    const bir2307 = this.validateAndBuildBir2307(data, ewtAmount)

    const paymentId = uuidv4()
    const now = getCurrentTimestamp()

    const paymentItem: PaymentItem = {
      PK: buildPK(invoiceId),
      SK: buildPaymentSK(paymentId),
      entityType: "PAYMENT",
      paymentId,
      invoiceId,
      paymentDate: data.paymentDate,
      amount,
      appliedAmount,
      ewtAmount,
      ...(data.ewtRate !== undefined ? { ewtRate: data.ewtRate } : {}),
      ...(data.ewtAtcCode !== undefined ? { ewtAtcCode: data.ewtAtcCode } : {}),
      paymentMethod: data.paymentMethod,
      ...(data.referenceNumber !== undefined && data.referenceNumber.trim()
        ? { referenceNumber: data.referenceNumber.trim() }
        : {}),
      ...(data.notes !== undefined && data.notes.trim()
        ? { notes: data.notes.trim() }
        : {}),
      ...(bir2307 !== undefined ? { bir2307 } : {}),
      createdBy: currentUser.userId,
      createdAt: now,
    }

    const newApplied = round2(currentApplied + appliedAmount)
    const newOutstanding = round2(Math.max(0, invoice.grandTotal - newApplied))
    const newPaymentStatus = derivePaymentStatus(invoice.grandTotal, newApplied)

    try {
      await docClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: APP_TABLE,
                Item: paymentItem,
                ConditionExpression: "attribute_not_exists(PK)",
              },
            },
            {
              Update: {
                TableName: APP_TABLE,
                Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
                UpdateExpression:
                  "SET #appliedAmount = :appliedAmount, " +
                  "#outstandingAmount = :outstandingAmount, " +
                  "#paymentStatus = :paymentStatus, " +
                  "#version = :newVersion, " +
                  "#updatedBy = :updatedBy, " +
                  "#updatedAt = :updatedAt",
                ConditionExpression: "#version = :expectedVersion",
                ExpressionAttributeNames: {
                  "#appliedAmount": "appliedAmount",
                  "#outstandingAmount": "outstandingAmount",
                  "#paymentStatus": "paymentStatus",
                  "#version": "version",
                  "#updatedBy": "updatedBy",
                  "#updatedAt": "updatedAt",
                },
                ExpressionAttributeValues: {
                  ":appliedAmount": newApplied,
                  ":outstandingAmount": newOutstanding,
                  ":paymentStatus": newPaymentStatus,
                  ":newVersion": invoice.version + 1,
                  ":updatedBy": currentUser.userId,
                  ":updatedAt": now,
                  ":expectedVersion": invoice.version,
                },
              },
            },
          ],
        })
      )
    } catch (error) {
      if (
        error instanceof TransactionCanceledException ||
        error instanceof ConditionalCheckFailedException
      ) {
        logger.warn("Payment optimistic lock conflict", {
          invoiceId,
          expectedVersion: invoice.version,
        })
        return null
      }
      throw error
    }

    logger.info("Payment recorded", {
      paymentId,
      invoiceId,
      amount,
      ewtAmount,
      appliedAmount,
      newOutstanding,
      paymentStatus: newPaymentStatus,
      recordedBy: currentUser.userId,
    })

    const updatedInvoice: Invoice = {
      ...invoice,
      appliedAmount: newApplied,
      outstandingAmount: newOutstanding,
      paymentStatus: newPaymentStatus,
      version: invoice.version + 1,
      updatedBy: currentUser.userId,
      updatedAt: now,
    }

    return { payment: toPayment(paymentItem), invoice: updatedInvoice }
  }

  /** Lists all collections for an invoice, most recent first. */
  static async listPayments(invoiceId: string): Promise<Payment[]> {
    const result = await docClient.send(
      new QueryCommand({
        TableName: APP_TABLE,
        KeyConditionExpression: "PK = :pk AND begins_with(#sk, :skPrefix)",
        ExpressionAttributeNames: { "#sk": "SK" },
        ExpressionAttributeValues: {
          ":pk": buildPK(invoiceId),
          ":skPrefix": "PAYMENT#",
        },
        ScanIndexForward: false,
      })
    )

    const payments = ((result.Items as PaymentItem[]) || []).map(toPayment)
    payments.sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    )
    return payments
  }

  /**
   * Validates the BIR Form 2307 fields supplied on a collection and returns
   * the normalized record to persist, or undefined when no EWT was withheld.
   * 2307 information is only meaningful when EWT applies; a RECEIVED 2307
   * requires a reference number, and an EXPECTED 2307 must not yet have one.
   */
  private static validateAndBuildBir2307(
    data: RecordPaymentRequest,
    ewtAmount: number
  ): Bir2307 | undefined {
    const hasBir2307Fields =
      data.bir2307Status !== undefined ||
      data.bir2307ReferenceNumber !== undefined ||
      data.bir2307TaxPeriod !== undefined ||
      data.bir2307IssuedAt !== undefined

    if (hasBir2307Fields && ewtAmount <= 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "BIR Form 2307 information requires an EWT amount on the payment",
        { field: "bir2307Status" }
      )
    }

    if (ewtAmount <= 0) {
      return undefined
    }

    const status = data.bir2307Status
    if (status === undefined && data.bir2307ReferenceNumber === undefined) {
      // EWT withheld but no 2307 details supplied - default to expected.
      return { status: "EXPECTED" }
    }

    if (status === undefined && data.bir2307ReferenceNumber !== undefined) {
      return {
        status: "RECEIVED",
        ...(data.bir2307ReferenceNumber !== undefined
          ? { referenceNumber: data.bir2307ReferenceNumber.trim() }
          : {}),
        ...(data.bir2307TaxPeriod !== undefined
          ? { taxPeriod: data.bir2307TaxPeriod }
          : {}),
        ...(data.bir2307IssuedAt !== undefined
          ? { issuedAt: data.bir2307IssuedAt }
          : {}),
      }
    }

    if (status === "EXPECTED") {
      if (data.bir2307ReferenceNumber !== undefined) {
        throw new AppError(
          400,
          ErrorCode.INVALID_INPUT,
          "A reference number cannot be provided while the 2307 is still EXPECTED",
          { field: "bir2307ReferenceNumber" }
        )
      }
      return {
        status: "EXPECTED",
        ...(data.bir2307TaxPeriod !== undefined
          ? { taxPeriod: data.bir2307TaxPeriod }
          : {}),
      }
    }

    // status === "RECEIVED"
    if (
      data.bir2307ReferenceNumber === undefined ||
      !data.bir2307ReferenceNumber.trim()
    ) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        "bir2307ReferenceNumber is required when the 2307 is RECEIVED",
        { field: "bir2307ReferenceNumber" }
      )
    }
    return {
      status: "RECEIVED",
      referenceNumber: data.bir2307ReferenceNumber.trim(),
      ...(data.bir2307TaxPeriod !== undefined
        ? { taxPeriod: data.bir2307TaxPeriod }
        : {}),
      ...(data.bir2307IssuedAt !== undefined
        ? { issuedAt: data.bir2307IssuedAt }
        : {}),
    }
  }

  static async update(
    invoiceId: string,
    data: UpdateInvoiceRequest,
    version: number,
    currentUser: ContextUser
  ): Promise<Invoice | null> {
    const existing = await this.getById(invoiceId)
    if (!existing) {
      return null
    }

    // Period-lock guard (TX-05). Both the period the invoice currently sits
    // in and the period it is being moved to must be open - moving a
    // transaction out of a filed period is as damaging as editing it in place.
    await assertPeriodsOpen(
      [existing.invoiceDate, data.invoiceDate],
      "update sales invoice"
    )

    const now = getCurrentTimestamp()

    const updateExpressions: string[] = []
    const expressionAttributeNames: Record<string, string> = {}
    const expressionAttributeValues: Record<string, unknown> = {}

    const scalarFields: (keyof UpdateInvoiceRequest)[] = [
      "customerName",
      "customerAddress",
      "customerTin",
      "vatRate",
      "invoiceDate",
      "dueDate",
      "notes",
    ]

    for (const field of scalarFields) {
      if (data[field] !== undefined) {
        const nameKey = `#${field}`
        const valueKey = `:${field}`
        updateExpressions.push(`${nameKey} = ${valueKey}`)
        expressionAttributeNames[nameKey] = field
        expressionAttributeValues[valueKey] = data[field]
      }
    }

    if (data.lineItems || data.vatRate !== undefined) {
      const currentVatRate =
        data.vatRate !== undefined ? data.vatRate : (existing.vatRate ?? 0.12)
      const currentLineItems = data.lineItems || existing.lineItems || []

      const lineItemsForCalc = currentLineItems.map((li) => ({
        description: li.description,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
        vatType: li.vatType ?? "VATABLE",
      }))

      const { lineItems, subtotal, vatAmount, grandTotal } = calculateTotals(
        lineItemsForCalc,
        currentVatRate
      )

      updateExpressions.push("#lineItems = :lineItems")
      expressionAttributeNames["#lineItems"] = "lineItems"
      expressionAttributeValues[":lineItems"] = lineItems

      updateExpressions.push("#subtotal = :subtotal")
      expressionAttributeNames["#subtotal"] = "subtotal"
      expressionAttributeValues[":subtotal"] = subtotal

      updateExpressions.push("#vatAmount = :vatAmount")
      expressionAttributeNames["#vatAmount"] = "vatAmount"
      expressionAttributeValues[":vatAmount"] = vatAmount

      updateExpressions.push("#grandTotal = :grandTotal")
      expressionAttributeNames["#grandTotal"] = "grandTotal"
      expressionAttributeValues[":grandTotal"] = grandTotal
    }

    if (updateExpressions.length === 0) {
      return null
    }

    updateExpressions.push("#version = :newVersion")
    expressionAttributeNames["#version"] = "version"
    expressionAttributeValues[":newVersion"] = version + 1

    updateExpressions.push("#updatedBy = :updatedBy")
    expressionAttributeNames["#updatedBy"] = "updatedBy"
    expressionAttributeValues[":updatedBy"] = currentUser.userId

    updateExpressions.push("#updatedAt = :updatedAt")
    expressionAttributeNames["#updatedAt"] = "updatedAt"
    expressionAttributeValues[":updatedAt"] = now

    expressionAttributeValues[":expectedVersion"] = version

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
          UpdateExpression: `SET ${updateExpressions.join(", ")}`,
          ConditionExpression: "#version = :expectedVersion",
          ExpressionAttributeNames: expressionAttributeNames,
          ExpressionAttributeValues: expressionAttributeValues,
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Invoice updated", {
        invoiceId,
        updatedBy: currentUser.userId,
        previousVersion: version,
        newVersion: version + 1,
      })

      return result.Attributes
        ? toInvoice(result.Attributes as InvoiceItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          invoiceId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }

  static async computeVat(
    invoiceId: string,
    version: number,
    currentUser: ContextUser
  ): Promise<Invoice | null> {
    const invoice = await this.getById(invoiceId)
    if (!invoice) {
      return null
    }

    await assertPeriodOpen(invoice.invoiceDate, "compute VAT")

    if (invoice.status !== "DRAFT") {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot compute VAT for a non-draft invoice"
      )
    }
    if (!invoice.lineItems || invoice.lineItems.length === 0) {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "At least one line item is required to compute VAT"
      )
    }

    const resolvedRate = await resolveVatRateDetailed(invoice.invoiceDate)
    if (!resolvedRate) {
      throw new AppError(
        422,
        ErrorCode.TAX_RATE_NOT_CONFIGURED,
        `No VAT rate is configured for invoice date ${invoice.invoiceDate}`
      )
    }

    const result = computeInvoiceVat(invoice.lineItems, resolvedRate.rate)
    const now = getCurrentTimestamp()

    try {
      const updated = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
          UpdateExpression:
            "SET #lineItems = :lineItems, #subtotal = :subtotal, #vatRate = :vatRate, " +
            "#vatAmount = :vatAmount, #grandTotal = :grandTotal, #taxableSales = :taxableSales, " +
            "#zeroRatedSales = :zeroRatedSales, #vatExemptSales = :vatExemptSales, " +
            "#outputVat = :outputVat, #vatRateEffectiveFrom = :vatRateEffectiveFrom, " +
            "#computedAt = :computedAt, #computedBy = :computedBy, #version = :newVersion",
          ConditionExpression: "#version = :expectedVersion",
          ExpressionAttributeNames: {
            "#lineItems": "lineItems",
            "#subtotal": "subtotal",
            "#vatRate": "vatRate",
            "#vatAmount": "vatAmount",
            "#grandTotal": "grandTotal",
            "#taxableSales": "taxableSales",
            "#zeroRatedSales": "zeroRatedSales",
            "#vatExemptSales": "vatExemptSales",
            "#outputVat": "outputVat",
            "#vatRateEffectiveFrom": "vatRateEffectiveFrom",
            "#computedAt": "computedAt",
            "#computedBy": "computedBy",
            "#version": "version",
          },
          ExpressionAttributeValues: {
            ":lineItems": result.lineItems,
            ":subtotal": result.subtotal,
            ":vatRate": resolvedRate.rate,
            ":vatAmount": result.outputVat,
            ":grandTotal": result.grandTotal,
            ":taxableSales": result.taxableSales,
            ":zeroRatedSales": result.zeroRatedSales,
            ":vatExemptSales": result.vatExemptSales,
            ":outputVat": result.outputVat,
            ":vatRateEffectiveFrom": resolvedRate.effectiveFrom,
            ":computedAt": now,
            ":computedBy": currentUser.userId,
            ":newVersion": version + 1,
            ":expectedVersion": version,
          },
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Invoice VAT computed", {
        invoiceId,
        computedBy: currentUser.userId,
        outputVat: result.outputVat,
        grandTotal: result.grandTotal,
      })

      return updated.Attributes
        ? toInvoice(updated.Attributes as InvoiceItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          invoiceId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }

  static async issue(
    invoiceId: string,
    version: number,
    currentUser: ContextUser,
    invoiceNumber?: string
  ): Promise<Invoice | null> {
    const invoice = await this.getById(invoiceId)
    if (!invoice) {
      return null
    }

    await assertPeriodOpen(invoice.invoiceDate, "issue sales invoice")

    if (invoice.status !== "DRAFT") {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Cannot issue invoice in ${invoice.status} status; only DRAFT invoices can be issued`
      )
    }

    const errors = await this.validate(invoiceId)
    if (errors.length > 0) {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        "Cannot issue invoice: validation failed",
        { errors }
      )
    }

    const now = getCurrentTimestamp()
    const updateExpr =
      "SET #status = :newStatus, #issuedAt = :issuedAt, #issuedBy = :issuedBy, " +
      "#gsi1pk = :gsi1pk, #version = :newVersion" +
      (invoiceNumber ? ", #invoiceNumber = :invoiceNumber" : "")

    const names: Record<string, string> = {
      "#status": "status",
      "#issuedAt": "issuedAt",
      "#issuedBy": "issuedBy",
      "#gsi1pk": "GSI1PK",
      "#version": "version",
    }
    if (invoiceNumber) {
      names["#invoiceNumber"] = "invoiceNumber"
    }

    const values: Record<string, unknown> = {
      ":newStatus": "ISSUED",
      ":issuedAt": now,
      ":issuedBy": currentUser.userId,
      ":gsi1pk": buildGSI1PK("ISSUED"),
      ":newVersion": version + 1,
      ":expectedVersion": version,
      ":expectedStatus": "DRAFT",
    }
    if (invoiceNumber) {
      values[":invoiceNumber"] = invoiceNumber
    }

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
          UpdateExpression: updateExpr,
          ConditionExpression:
            "#version = :expectedVersion AND #status = :expectedStatus",
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Invoice issued", {
        invoiceId,
        issuedBy: currentUser.userId,
      })

      return result.Attributes
        ? toInvoice(result.Attributes as InvoiceItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          invoiceId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }

  static async void(
    invoiceId: string,
    reason: string,
    version: number,
    currentUser: ContextUser
  ): Promise<Invoice | null> {
    const invoice = await this.getById(invoiceId)
    if (!invoice) {
      return null
    }

    await assertPeriodOpen(invoice.invoiceDate, "void sales invoice")

    if (invoice.status !== "ISSUED") {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Cannot void invoice in ${invoice.status} status; only ISSUED invoices can be voided`
      )
    }

    const now = getCurrentTimestamp()

    try {
      const result = await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
          UpdateExpression:
            "SET #status = :newStatus, #voidReason = :voidReason, #voidedAt = :voidedAt, " +
            "#voidedBy = :voidedBy, #gsi1pk = :gsi1pk, #version = :newVersion",
          ConditionExpression:
            "#version = :expectedVersion AND #status = :expectedStatus",
          ExpressionAttributeNames: {
            "#status": "status",
            "#voidReason": "voidReason",
            "#voidedAt": "voidedAt",
            "#voidedBy": "voidedBy",
            "#gsi1pk": "GSI1PK",
            "#version": "version",
          },
          ExpressionAttributeValues: {
            ":newStatus": "VOID",
            ":voidReason": reason.trim(),
            ":voidedAt": now,
            ":voidedBy": currentUser.userId,
            ":gsi1pk": buildGSI1PK("VOID"),
            ":newVersion": version + 1,
            ":expectedVersion": version,
            ":expectedStatus": "ISSUED",
          },
          ReturnValues: "ALL_NEW",
        })
      )

      logger.info("Invoice voided", {
        invoiceId,
        voidedBy: currentUser.userId,
      })

      return result.Attributes
        ? toInvoice(result.Attributes as InvoiceItem)
        : null
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) {
        logger.warn("Optimistic lock conflict", {
          invoiceId,
          expectedVersion: version,
        })
        return null
      }
      throw error
    }
  }

  static async list(query: ListInvoicesQuery): Promise<Invoice[]> {
    if (query.status) {
      return this.listByStatus(query.status as InvoiceStatus, query.limit)
    }

    const expressionAttributeValues: Record<string, string> = {}
    const filterExpressions: string[] = []

    filterExpressions.push("#entityType = :entityType")
    expressionAttributeValues[":entityType"] = "INVOICE"

    if (query.customerName) {
      filterExpressions.push("contains(#customerName, :customerName)")
      expressionAttributeValues[":customerName"] = query.customerName
    }

    if (query.invoiceNumber) {
      filterExpressions.push("#invoiceNumber = :invoiceNumber")
      expressionAttributeValues[":invoiceNumber"] = query.invoiceNumber
    }

    if (query.dateFrom) {
      filterExpressions.push("#createdAt >= :dateFrom")
      expressionAttributeValues[":dateFrom"] = query.dateFrom
    }

    if (query.dateTo) {
      filterExpressions.push("#createdAt <= :dateTo")
      expressionAttributeValues[":dateTo"] = query.dateTo
    }

    const expressionAttributeNames: Record<string, string> = {
      "#entityType": "entityType",
    }
    if (query.customerName)
      expressionAttributeNames["#customerName"] = "customerName"
    if (query.invoiceNumber)
      expressionAttributeNames["#invoiceNumber"] = "invoiceNumber"
    if (query.dateFrom || query.dateTo)
      expressionAttributeNames["#createdAt"] = "createdAt"

    const scanParams: Record<string, unknown> = {
      TableName: APP_TABLE,
    }

    if (filterExpressions.length > 0) {
      scanParams.FilterExpression = filterExpressions.join(" AND ")
      scanParams.ExpressionAttributeValues = expressionAttributeValues
      scanParams.ExpressionAttributeNames = expressionAttributeNames
    }

    if (query.limit) {
      scanParams.Limit = query.limit
    }

    const result = await docClient.send(
      new ScanCommand(
        scanParams as import("@aws-sdk/lib-dynamodb").ScanCommandInput
      )
    )

    return ((result.Items as InvoiceItem[]) || []).map(toInvoice)
  }

  private static async listByStatus(
    status: InvoiceStatus,
    limit?: number
  ): Promise<Invoice[]> {
    const queryParams: Record<string, unknown> = {
      TableName: APP_TABLE,
      IndexName: "GSI1",
      KeyConditionExpression: "#gsi1pk = :gsi1pk",
      ExpressionAttributeNames: { "#gsi1pk": "GSI1PK" },
      ExpressionAttributeValues: { ":gsi1pk": buildGSI1PK(status) },
      ScanIndexForward: false,
    }

    if (limit) {
      queryParams.Limit = limit
    }

    const result = await docClient.send(
      new QueryCommand(
        queryParams as import("@aws-sdk/lib-dynamodb").QueryCommandInput
      )
    )

    return ((result.Items as InvoiceItem[]) || []).map(toInvoice)
  }

  static async classifyInvoice(
    invoiceId: string,
    payload: ClassifyInvoiceRequest,
    currentUser: ContextUser
  ): Promise<ClassifyInvoiceResponse> {
    const existing = await this.getById(invoiceId)

    if (existing) {
      await assertPeriodOpen(existing.invoiceDate, "reclassify sales invoice")
    }

    const sellerProfile = await CompanyProfileService.getActive()
    const activeVatRate =
      (await resolveVatRate(
        payload.issue_date ||
          existing?.invoiceDate ||
          getCurrentTimestamp().split("T")[0]
      )) ?? 0.12

    let lineItemsToClassify: ClassifyLineItemInput[] = payload.line_items || []

    if (lineItemsToClassify.length === 0 && existing) {
      lineItemsToClassify = existing.lineItems.map((item, index) => ({
        item_id: item.item_id || `ITEM-${index + 1}`,
        description: item.description,
        quantity: item.quantity,
        unit_price: item.unitPrice,
        suggested_classification: item.classification || "VATABLE",
        zero_rating_metadata: item.zero_rating_metadata,
        is_sc_pwd_eligible: item.is_sc_pwd_eligible,
        discount_amount: item.discount_amount || 0,
      }))
    }

    const classifyRequest: ClassifyInvoiceRequest = {
      invoice_id: invoiceId,
      issue_date:
        payload.issue_date ||
        existing?.invoiceDate ||
        getCurrentTimestamp().split("T")[0],
      pricing_model:
        payload.pricing_model || existing?.pricingModel || "VAT_INCLUSIVE",
      seller: payload.seller || {
        tin: sellerProfile?.tin || "000-000-000-00000",
        registered_name: sellerProfile?.registeredName || "Company Seller",
        vat_status:
          sellerProfile?.taxType === "VAT" ? "VAT_REGISTERED" : "NON_VAT",
      },
      buyer: payload.buyer || {
        tin: existing?.customerTin,
        name: existing?.customerName,
      },
      line_items: lineItemsToClassify,
    }

    const response = VatClassificationService.classify(
      classifyRequest,
      activeVatRate
    )

    if (
      response.status === "SUCCESS" &&
      existing &&
      existing.status === "DRAFT"
    ) {
      const updatedLineItems: LineItem[] = response.classified_line_items.map(
        (item) => ({
          item_id: item.item_id,
          description: item.description,
          quantity:
            lineItemsToClassify.find((l) => l.description === item.description)
              ?.quantity || 1,
          unitPrice:
            lineItemsToClassify.find((l) => l.description === item.description)
              ?.unit_price || item.gross_amount,
          amount: item.net_line_total,
          classification: item.classification,
          discount_amount: item.discount_amount,
        })
      )

      await docClient.send(
        new UpdateCommand({
          TableName: APP_TABLE,
          Key: { PK: buildPK(invoiceId), SK: buildPK(invoiceId) },
          UpdateExpression:
            "SET #lineItems = :lineItems, #subtotal = :subtotal, #vatAmount = :vatAmount, #grandTotal = :grandTotal, #summaryTotals = :summaryTotals, #updatedBy = :updatedBy, #updatedAt = :updatedAt",
          ExpressionAttributeNames: {
            "#lineItems": "lineItems",
            "#subtotal": "subtotal",
            "#vatAmount": "vatAmount",
            "#grandTotal": "grandTotal",
            "#summaryTotals": "summaryTotals",
            "#updatedBy": "updatedBy",
            "#updatedAt": "updatedAt",
          },
          ExpressionAttributeValues: {
            ":lineItems": updatedLineItems,
            ":subtotal": response.summary_totals.net_sales,
            ":vatAmount": response.summary_totals.vat_amount,
            ":grandTotal": response.summary_totals.total_amount_due,
            ":summaryTotals": response.summary_totals,
            ":updatedBy": currentUser.userId,
            ":updatedAt": getCurrentTimestamp(),
          },
        })
      )
    }

    return response
  }

  static async validate(invoiceId: string): Promise<ValidationError[]> {
    const errors: ValidationError[] = []
    const invoice = await this.getById(invoiceId)

    if (!invoice) {
      errors.push({ field: "invoiceId", message: "Invoice not found" })
      return errors
    }

    if (invoice.status !== "DRAFT") {
      errors.push({
        field: "status",
        message: "Only DRAFT invoices can be validated",
      })
    }

    this.validateMandatoryFields(invoice, errors)
    this.validateCustomer(invoice, errors)
    this.validateDates(invoice, errors)
    this.validateLineItems(invoice, errors)
    await this.validateSeller(invoice, errors)
    await this.validateVatRate(invoice, errors)
    this.validateAmounts(invoice, errors)
    this.validateInvoiceNumber(invoice, errors)

    return errors
  }

  private static validateMandatoryFields(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    if (!invoice.invoiceNumber?.trim()) {
      errors.push({
        field: "invoiceNumber",
        message: "Invoice number is required",
      })
    }

    if (!invoice.customerName?.trim()) {
      errors.push({
        field: "customerName",
        message: "Customer name is required",
      })
    }

    if (!invoice.customerAddress?.trim()) {
      errors.push({
        field: "customerAddress",
        message: "Customer address is required",
      })
    }

    if (!invoice.customerTin?.trim()) {
      errors.push({ field: "customerTin", message: "Customer TIN is required" })
    }
  }

  private static validateCustomer(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    if (!invoice.customerTin?.trim()) {
      return
    }

    const tin = validateTIN(invoice.customerTin)
    if (!tin.valid) {
      errors.push({ field: "customerTin", message: tin.message })
    }
  }

  private static validateDates(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    if (!invoice.invoiceDate) {
      errors.push({ field: "invoiceDate", message: "Invoice date is required" })
    } else if (isNaN(new Date(invoice.invoiceDate).getTime())) {
      errors.push({
        field: "invoiceDate",
        message: "Invoice date is not a valid date",
      })
    }

    if (!invoice.dueDate) {
      errors.push({ field: "dueDate", message: "Due date is required" })
    } else if (isNaN(new Date(invoice.dueDate).getTime())) {
      errors.push({ field: "dueDate", message: "Due date is not a valid date" })
    }

    if (invoice.invoiceDate && invoice.dueDate) {
      const invDate = new Date(invoice.invoiceDate)
      const dueDate = new Date(invoice.dueDate)
      if (
        !isNaN(invDate.getTime()) &&
        !isNaN(dueDate.getTime()) &&
        dueDate < invDate
      ) {
        errors.push({
          field: "dueDate",
          message: "Due date must be on or after the invoice date",
        })
      }
    }
  }

  private static validateLineItems(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    if (!invoice.lineItems || invoice.lineItems.length === 0) {
      errors.push({
        field: "lineItems",
        message: "At least one line item is required",
      })
      return
    }

    invoice.lineItems.forEach((li, idx) => {
      if (!li.description?.trim()) {
        errors.push({
          field: `lineItems[${idx}].description`,
          message: `Line item ${idx + 1} description is required`,
        })
      }
      if (typeof li.quantity !== "number" || isNaN(li.quantity)) {
        errors.push({
          field: `lineItems[${idx}].quantity`,
          message: `Line item ${idx + 1} quantity is required`,
        })
      } else if (li.quantity <= 0) {
        errors.push({
          field: `lineItems[${idx}].quantity`,
          message: `Line item ${idx + 1} quantity must be greater than 0`,
        })
      }
      if (typeof li.unitPrice !== "number" || isNaN(li.unitPrice)) {
        errors.push({
          field: `lineItems[${idx}].unitPrice`,
          message: `Line item ${idx + 1} unit price is required`,
        })
      } else if (li.unitPrice < 0) {
        errors.push({
          field: `lineItems[${idx}].unitPrice`,
          message: `Line item ${idx + 1} unit price cannot be negative`,
        })
      }
      if (
        typeof li.amount === "number" &&
        !isNaN(li.amount) &&
        Math.abs(li.amount - li.quantity * li.unitPrice) > 0.01
      ) {
        errors.push({
          field: `lineItems[${idx}].amount`,
          message: `Line item ${idx + 1} amount does not match quantity times unit price`,
        })
      }
    })
  }

  private static async validateSeller(
    invoice: Invoice,
    errors: ValidationError[]
  ): Promise<void> {
    const profile = await CompanyProfileService.getActive()

    if (!profile) {
      errors.push({
        field: "seller",
        message:
          "Seller profile is not configured. Create the company profile before issuing invoices",
      })
      return
    }

    if (!profile.registeredName?.trim()) {
      errors.push({
        field: "seller.registeredName",
        message: "Seller registered name is required",
      })
    }

    if (!profile.registeredAddress?.trim()) {
      errors.push({
        field: "seller.registeredAddress",
        message: "Seller registered address is required",
      })
    }

    if (!profile.tin?.trim()) {
      errors.push({ field: "seller.tin", message: "Seller TIN is required" })
    } else {
      const tin = validateTIN(profile.tin)
      if (!tin.valid) {
        errors.push({ field: "seller.tin", message: tin.message })
      }
    }

    if (profile.taxType === "VAT" && invoice.vatRate <= 0) {
      errors.push({
        field: "vatRate",
        message: "Seller is VAT-registered; the invoice must charge VAT",
      })
    }

    if (profile.taxType === "Non-VAT" && invoice.vatRate > 0) {
      errors.push({
        field: "vatRate",
        message: "Seller is non-VAT; the invoice cannot charge VAT",
      })
    }
  }

  private static async validateVatRate(
    invoice: Invoice,
    errors: ValidationError[]
  ): Promise<void> {
    if (
      typeof invoice.vatRate !== "number" ||
      isNaN(invoice.vatRate) ||
      invoice.vatRate < 0 ||
      invoice.vatRate > 1
    ) {
      errors.push({
        field: "vatRate",
        message: "VAT rate must be a number between 0 and 1",
      })
      return
    }

    if (invoice.vatRate <= 0) {
      return
    }

    const configuredRate = await resolveVatRate(invoice.invoiceDate)
    if (configuredRate === null) {
      errors.push({
        field: "vatRate",
        message: "No VAT rate is configured for the invoice date",
      })
    } else if (Math.abs(invoice.vatRate - configuredRate) > 0.0001) {
      errors.push({
        field: "vatRate",
        message: `VAT rate should match the configured rate for the invoice date (${configuredRate})`,
      })
    }
  }

  private static validateAmounts(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    const computedSubtotal = (invoice.lineItems || []).reduce(
      (sum, li) => sum + li.quantity * li.unitPrice,
      0
    )
    const hasLineItems =
      Array.isArray(invoice.lineItems) && invoice.lineItems.length > 0

    if (typeof invoice.subtotal !== "number" || isNaN(invoice.subtotal)) {
      errors.push({ field: "subtotal", message: "Subtotal is required" })
    } else if (
      hasLineItems &&
      Math.abs(invoice.subtotal - computedSubtotal) > 0.01
    ) {
      errors.push({
        field: "subtotal",
        message: "Subtotal does not match line item totals",
      })
    }

    if (typeof invoice.vatRate !== "number" || isNaN(invoice.vatRate)) {
      return
    }

    const expectedVat =
      Math.round(computedSubtotal * invoice.vatRate * 100) / 100
    if (typeof invoice.vatAmount !== "number" || isNaN(invoice.vatAmount)) {
      errors.push({ field: "vatAmount", message: "VAT amount is required" })
    } else if (
      hasLineItems &&
      Math.abs(invoice.vatAmount - expectedVat) > 0.01
    ) {
      errors.push({
        field: "vatAmount",
        message: `VAT amount should be ${expectedVat.toFixed(2)}`,
      })
    }

    const expectedTotal =
      Math.round((computedSubtotal + expectedVat) * 100) / 100
    if (typeof invoice.grandTotal !== "number" || isNaN(invoice.grandTotal)) {
      errors.push({ field: "grandTotal", message: "Grand total is required" })
    } else if (
      hasLineItems &&
      Math.abs(invoice.grandTotal - expectedTotal) > 0.01
    ) {
      errors.push({
        field: "grandTotal",
        message: "Grand total does not match subtotal + VAT",
      })
    }
  }

  private static validateInvoiceNumber(
    invoice: Invoice,
    errors: ValidationError[]
  ): void {
    if (!invoice.invoiceNumber?.trim()) {
      return
    }

    if (!/^INV-\d{6}-[A-Z0-9]{4}$/.test(invoice.invoiceNumber)) {
      errors.push({
        field: "invoiceNumber",
        message: "Invoice number must follow the INV-YYMMDD-XXXX format",
      })
    }
  }
}
