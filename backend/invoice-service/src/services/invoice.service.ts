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
import {
  getCurrentTimestamp,
  generateInvoiceNumber,
} from "../utils/validators"
import {
  Invoice,
  InvoiceStatus,
  CreateInvoiceRequest,
  UpdateInvoiceRequest,
  ListInvoicesQuery,
  LineItem,
  ContextUser,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client)

const INVOICES_TABLE = config.get("INVOICES_TABLE")

function calculateTotals(
  lineItems: Omit<LineItem, "amount">[],
  vatRate: number
): { lineItems: LineItem[]; subtotal: number; vatAmount: number; grandTotal: number } {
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
    const { lineItems, subtotal, vatAmount, grandTotal } = calculateTotals(
      data.lineItems,
      data.vatRate
    )

    const invoice: Invoice = {
      invoiceId: uuidv4(),
      invoiceNumber: generateInvoiceNumber(),
      status: "DRAFT",
      customerName: data.customerName,
      customerAddress: data.customerAddress,
      customerTin: data.customerTin,
      lineItems: lineItems,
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
        TableName: INVOICES_TABLE,
        Item: invoice,
        ConditionExpression: "attribute_not_exists(invoiceId)",
      })
    )

    logger.info("Invoice created", {
      invoiceId: invoice.invoiceId,
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      grandTotal: invoice.grandTotal,
    })

    return invoice
  }

  static async getById(invoiceId: string): Promise<Invoice | null> {
    const result = await docClient.send(
      new GetCommand({
        TableName: INVOICES_TABLE,
        Key: { invoiceId },
      })
    )

    return (result.Item as Invoice) || null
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

    if (data.lineItems || data.vatRate !== undefined) {
      const currentVatRate =
        data.vatRate !== undefined ? data.vatRate : (await this.getById(invoiceId))?.vatRate ?? 0.12
      const currentLineItems = data.lineItems || (await this.getById(invoiceId))?.lineItems || []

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
          TableName: INVOICES_TABLE,
          Key: { invoiceId },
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

      return (result.Attributes as Invoice) || null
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
      return this.listByStatus(
        query.status as InvoiceStatus,
        query.limit
      )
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
    if (query.customerName) expressionAttributeNames["#customerName"] = "customerName"
    if (query.invoiceNumber) expressionAttributeNames["#invoiceNumber"] = "invoiceNumber"
    if (query.dateFrom || query.dateTo) expressionAttributeNames["#createdAt"] = "createdAt"

    const scanParams: Record<string, unknown> = {
      TableName: INVOICES_TABLE,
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

    const result = await docClient.send(new ScanCommand(scanParams as import("@aws-sdk/lib-dynamodb").ScanCommandInput))

    return (result.Items as Invoice[]) || []
  }

  private static async listByStatus(
    status: InvoiceStatus,
    limit?: number
  ): Promise<Invoice[]> {
    const queryParams: Record<string, unknown> = {
      TableName: INVOICES_TABLE,
      IndexName: "StatusIndex",
      KeyConditionExpression: "#status = :status",
      ExpressionAttributeNames: { "#status": "status" },
      ExpressionAttributeValues: { ":status": status },
      ScanIndexForward: false,
    }

    if (limit) {
      queryParams.Limit = limit
    }

    const result = await docClient.send(new QueryCommand(queryParams as import("@aws-sdk/lib-dynamodb").QueryCommandInput))

    return (result.Items as Invoice[]) || []
  }
}
