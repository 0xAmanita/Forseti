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
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { getCurrentTimestamp, generateInvoiceNumber } from "../utils/validators"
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
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const APP_TABLE = config.get("APP_TABLE")

function buildPK(invoiceId: string): string {
  return `INVOICE#${invoiceId}`
}

function buildGSI1PK(status: InvoiceStatus): string {
  return `INVOICE#STATUS#${status}`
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
  }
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
    const now = getCurrentTimestamp()
    const invoiceId = uuidv4()
    const { lineItems, subtotal, vatAmount, grandTotal } = calculateTotals(
      data.lineItems,
      data.vatRate
    )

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
      lineItems,
      subtotal,
      vatRate: data.vatRate,
      vatAmount,
      grandTotal,
      invoiceDate: data.invoiceDate,
      dueDate: data.dueDate,
      notes: data.notes,
      version: 1,
      createdBy: currentUser.userId,
      createdAt: now,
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

  static async update(
    invoiceId: string,
    data: UpdateInvoiceRequest,
    version: number,
    currentUser: ContextUser
  ): Promise<Invoice | null> {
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

    let newStatus: InvoiceStatus | undefined
    if (data.lineItems || data.vatRate !== undefined) {
      const currentVatRate =
        data.vatRate !== undefined
          ? data.vatRate
          : ((await this.getById(invoiceId))?.vatRate ?? 0.12)
      const currentLineItems =
        data.lineItems || (await this.getById(invoiceId))?.lineItems || []

      const lineItemsForCalc = currentLineItems.map((li) => ({
        description: li.description,
        quantity: li.quantity,
        unitPrice: li.unitPrice,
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

    if (updateExpressions.length === 0 && newStatus === undefined) {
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

  static async list(query: ListInvoicesQuery): Promise<Invoice[]> {
    if (query.status) {
      return this.listByStatus(query.status as InvoiceStatus, query.limit)
    }

    const expressionAttributeValues: Record<string, string> = {}
    const filterExpressions: string[] = []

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

    const expressionAttributeNames: Record<string, string> = {}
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
      if (Object.keys(expressionAttributeNames).length > 0) {
        scanParams.ExpressionAttributeNames = expressionAttributeNames
      }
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

    if (!invoice.lineItems || invoice.lineItems.length === 0) {
      errors.push({
        field: "lineItems",
        message: "At least one line item is required",
      })
    } else {
      invoice.lineItems.forEach((li, idx) => {
        if (!li.description?.trim()) {
          errors.push({
            field: `lineItems[${idx}].description`,
            message: `Line item ${idx + 1} description is required`,
          })
        }
        if (li.quantity <= 0) {
          errors.push({
            field: `lineItems[${idx}].quantity`,
            message: `Line item ${idx + 1} quantity must be greater than 0`,
          })
        }
        if (li.unitPrice < 0) {
          errors.push({
            field: `lineItems[${idx}].unitPrice`,
            message: `Line item ${idx + 1} unit price cannot be negative`,
          })
        }
      })
    }

    if (invoice.vatRate < 0 || invoice.vatRate > 1) {
      errors.push({
        field: "vatRate",
        message: "VAT rate must be between 0 and 1",
      })
    }

    const computedSubtotal = invoice.lineItems.reduce(
      (sum, li) => sum + li.quantity * li.unitPrice,
      0
    )
    if (Math.abs(invoice.subtotal - computedSubtotal) > 0.01) {
      errors.push({
        field: "subtotal",
        message: "Subtotal does not match line item totals",
      })
    }

    const expectedVat =
      Math.round(computedSubtotal * invoice.vatRate * 100) / 100
    if (Math.abs(invoice.vatAmount - expectedVat) > 0.01) {
      errors.push({
        field: "vatAmount",
        message: `VAT amount should be ${expectedVat.toFixed(2)}`,
      })
    }

    const expectedTotal =
      Math.round((computedSubtotal + expectedVat) * 100) / 100
    if (Math.abs(invoice.grandTotal - expectedTotal) > 0.01) {
      errors.push({
        field: "grandTotal",
        message: "Grand total does not match subtotal + VAT",
      })
    }

    return errors
  }
}
