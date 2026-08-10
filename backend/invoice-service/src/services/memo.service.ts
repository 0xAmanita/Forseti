/**
 * Credit & Debit Memo Domain Service
 *
 * Compliant with Philippine BIR Revenue Regulations (RR) No. 7-2024 (EOPT Act).
 * Manages Supplementary Tax Documents (Credit & Debit Memos) linked to Sales Invoices.
 */

import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { assertPeriodsOpen } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  Memo,
  MemoItem,
  CreateCreditMemoInput,
  CreateDebitMemoInput,
  InvoiceItem,
  AppError,
  ErrorCode,
} from "../types"
import {
  validateAndCalculateMemoInput,
  halfUpRound,
} from "../utils/memo-validators"
import { AuditService } from "./audit.service"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const TABLE_NAME = config.get("APP_TABLE")

export class MemoService {
  /**
   * Helper method to fetch target Sales Invoice by ID
   */
  private static async getInvoice(invoiceId: string): Promise<InvoiceItem> {
    const response = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: {
          PK: `INVOICE#${invoiceId}`,
          SK: `METADATA#${invoiceId}`,
        },
      })
    )

    if (!response.Item) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Sales Invoice with ID '${invoiceId}' was not found`
      )
    }

    return response.Item as InvoiceItem
  }

  /**
   * Creates a Credit Memo against an issued Sales Invoice.
   *
   * BIR Compliance & Business Rules:
   * 1. Target invoice MUST be in ISSUED status.
   * 2. Over-Crediting Guard: Cumulative total of all active credit memos linked to an invoice
   *    must not exceed the original invoice's net payable total.
   * 3. Emits CREDIT_MEMO_CREATED audit event.
   */
  static async createCreditMemo(
    input: CreateCreditMemoInput,
    createdBy: string,
    creatorEmail: string,
    creatorRole?: string
  ): Promise<Memo> {
    const invoice = await this.getInvoice(input.originalInvoiceId)

    // Rule 1: Invoice State Check (ISSUED status required)
    if (invoice.status !== "ISSUED") {
      throw new AppError(
        422,
        ErrorCode.INVOICE_NOT_ISSUED,
        `Credit Memos can only be issued against invoices with 'ISSUED' status. Current invoice status is '${invoice.status}'.`
      )
    }

    const now = new Date().toISOString()
    const issuedDate = input.issuedDate || now.split("T")[0]

    await assertPeriodsOpen(
      [issuedDate, invoice.invoiceDate],
      "create credit memo"
    )

    // Rule 2: Input & Financial Math Validation
    const financials = validateAndCalculateMemoInput(
      input.originalInvoiceId,
      input.adjustedBaseAmount,
      input.adjustedVatAmount,
      invoice.vatRate || 0.12,
      input.reasonCode,
      input.reasonDescription
    )

    // Rule 3: Over-Crediting Protection
    const existingMemos = await this.listMemosForInvoice(
      input.originalInvoiceId
    )
    const existingCreditTotal = existingMemos
      .filter((m) => m.type === "CREDIT")
      .reduce((sum, m) => sum + m.totalAdjustmentAmount, 0)

    const invoiceTotal = invoice.grandTotal ?? invoice.subtotal ?? 0
    const newCumulativeCredit = halfUpRound(
      existingCreditTotal + financials.totalAdjustmentAmount
    )

    if (newCumulativeCredit > invoiceTotal) {
      throw new AppError(
        422,
        ErrorCode.INVOICE_OVER_CREDIT_EXCEEDED,
        `Credit Memo amount (${financials.totalAdjustmentAmount}) exceeds remaining invoice balance. ` +
          `Cumulative credits (${newCumulativeCredit}) cannot exceed invoice total (${invoiceTotal}).`,
        {
          existingCreditTotal,
          newAdjustmentAmount: financials.totalAdjustmentAmount,
          invoiceTotal,
        }
      )
    }

    const memoId = uuidv4()
    const memoNumber = `CM-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`

    const memoItem: MemoItem = {
      PK: `MEMO#${memoId}`,
      SK: `METADATA#${memoId}`,
      GSI1PK: `INVOICE_MEMOS#${input.originalInvoiceId}`,
      GSI1SK: `MEMO#${now}`,
      GSI2PK: "MEMOS",
      GSI2SK: `TYPE#CREDIT#${now}`,
      entityType: "MEMO",
      memoId,
      memoNumber,
      type: "CREDIT",
      originalInvoiceId: invoice.invoiceId,
      originalInvoiceNumber: invoice.invoiceNumber,
      customerTin: invoice.customerTin,
      customerName: invoice.customerName,
      reasonCode: input.reasonCode,
      reasonDescription: input.reasonDescription.trim(),
      adjustedBaseAmount: financials.adjustedBaseAmount,
      adjustedVatAmount: financials.adjustedVatAmount,
      totalAdjustmentAmount: financials.totalAdjustmentAmount,
      vatRate: invoice.vatRate || 0.12,
      issuedDate,
      createdBy,
      createdAt: now,
      notes: input.notes?.trim(),
    }

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: memoItem,
          ConditionExpression: "attribute_not_exists(PK)",
        })
      )

      // Update invoice balances on target Sales Invoice in DynamoDB
      const netPayableBalance = halfUpRound(invoiceTotal - newCumulativeCredit)
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: {
            PK: `INVOICE#${invoice.invoiceId}`,
            SK: `METADATA#${invoice.invoiceId}`,
          },
          UpdateExpression:
            "SET totalCreditMemos = :cm, netPayableBalance = :balance, updatedAt = :updatedAt",
          ExpressionAttributeValues: {
            ":cm": newCumulativeCredit,
            ":balance": netPayableBalance,
            ":updatedAt": now,
          },
        })
      )

      logger.info("Credit Memo created successfully", {
        memoId,
        memoNumber,
        originalInvoiceId: invoice.invoiceId,
        totalAdjustmentAmount: financials.totalAdjustmentAmount,
      })

      // Emit domain audit event
      await AuditService.log({
        entityId: memoId,
        eventType: "CREDIT_MEMO_CREATED",
        actorId: createdBy,
        actorEmail: creatorEmail,
        actorRole: creatorRole,
        action: "POST /credit-memos",
        resource: `/credit-memos/${memoId}`,
        afterState: memoItem as unknown as Record<string, unknown>,
        success: true,
        metadata: {
          memoNumber,
          originalInvoiceId: invoice.invoiceId,
          originalInvoiceNumber: invoice.invoiceNumber,
          reasonCode: input.reasonCode,
          totalAdjustmentAmount: financials.totalAdjustmentAmount,
        },
      })

      return memoItem
    } catch (error: unknown) {
      logger.error("Failed to persist Credit Memo in DynamoDB", error, {
        memoId,
      })
      throw error
    }
  }

  /**
   * Creates a Debit Memo against an issued Sales Invoice.
   *
   * BIR Compliance & Business Rules:
   * 1. Target invoice MUST be in ISSUED status.
   * 2. Increases Output VAT liability for underbilling/additional charges.
   * 3. Emits DEBIT_MEMO_CREATED audit event.
   */
  static async createDebitMemo(
    input: CreateDebitMemoInput,
    createdBy: string,
    creatorEmail: string,
    creatorRole?: string
  ): Promise<Memo> {
    const invoice = await this.getInvoice(input.originalInvoiceId)

    // Rule 1: Invoice State Check (ISSUED status required)
    if (invoice.status !== "ISSUED") {
      throw new AppError(
        422,
        ErrorCode.INVOICE_NOT_ISSUED,
        `Debit Memos can only be issued against invoices with 'ISSUED' status. Current invoice status is '${invoice.status}'.`
      )
    }

    const now = new Date().toISOString()
    const issuedDate = input.issuedDate || now.split("T")[0]

    await assertPeriodsOpen(
      [issuedDate, invoice.invoiceDate],
      "create debit memo"
    )

    // Rule 2: Input & Financial Math Validation
    const financials = validateAndCalculateMemoInput(
      input.originalInvoiceId,
      input.adjustedBaseAmount,
      input.adjustedVatAmount,
      invoice.vatRate || 0.12,
      input.reasonCode,
      input.reasonDescription
    )

    const memoId = uuidv4()
    const memoNumber = `DM-${Date.now().toString().slice(-6)}-${Math.floor(1000 + Math.random() * 9000)}`

    const memoItem: MemoItem = {
      PK: `MEMO#${memoId}`,
      SK: `METADATA#${memoId}`,
      GSI1PK: `INVOICE_MEMOS#${input.originalInvoiceId}`,
      GSI1SK: `MEMO#${now}`,
      GSI2PK: "MEMOS",
      GSI2SK: `TYPE#DEBIT#${now}`,
      entityType: "MEMO",
      memoId,
      memoNumber,
      type: "DEBIT",
      originalInvoiceId: invoice.invoiceId,
      originalInvoiceNumber: invoice.invoiceNumber,
      customerTin: invoice.customerTin,
      customerName: invoice.customerName,
      reasonCode: input.reasonCode,
      reasonDescription: input.reasonDescription.trim(),
      adjustedBaseAmount: financials.adjustedBaseAmount,
      adjustedVatAmount: financials.adjustedVatAmount,
      totalAdjustmentAmount: financials.totalAdjustmentAmount,
      vatRate: invoice.vatRate || 0.12,
      issuedDate,
      createdBy,
      createdAt: now,
      notes: input.notes?.trim(),
    }

    try {
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: memoItem,
          ConditionExpression: "attribute_not_exists(PK)",
        })
      )

      // Query existing memos to calculate updated net payable balance
      const existingMemos = await this.listMemosForInvoice(
        input.originalInvoiceId
      )
      const existingCreditTotal = existingMemos
        .filter((m) => m.type === "CREDIT")
        .reduce((sum, m) => sum + m.totalAdjustmentAmount, 0)
      const newDebitTotal = existingMemos
        .filter((m) => m.type === "DEBIT")
        .reduce((sum, m) => sum + m.totalAdjustmentAmount, 0)

      const invoiceTotal = invoice.grandTotal ?? invoice.subtotal ?? 0
      const netPayableBalance = halfUpRound(
        invoiceTotal - existingCreditTotal + newDebitTotal
      )

      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: {
            PK: `INVOICE#${invoice.invoiceId}`,
            SK: `METADATA#${invoice.invoiceId}`,
          },
          UpdateExpression:
            "SET totalDebitMemos = :dm, netPayableBalance = :balance, updatedAt = :updatedAt",
          ExpressionAttributeValues: {
            ":dm": newDebitTotal,
            ":balance": netPayableBalance,
            ":updatedAt": now,
          },
        })
      )

      logger.info("Debit Memo created successfully", {
        memoId,
        memoNumber,
        originalInvoiceId: invoice.invoiceId,
        totalAdjustmentAmount: financials.totalAdjustmentAmount,
      })

      // Emit domain audit event
      await AuditService.log({
        entityId: memoId,
        eventType: "DEBIT_MEMO_CREATED",
        actorId: createdBy,
        actorEmail: creatorEmail,
        actorRole: creatorRole,
        action: "POST /debit-memos",
        resource: `/debit-memos/${memoId}`,
        afterState: memoItem as unknown as Record<string, unknown>,
        success: true,
        metadata: {
          memoNumber,
          originalInvoiceId: invoice.invoiceId,
          originalInvoiceNumber: invoice.invoiceNumber,
          reasonCode: input.reasonCode,
          totalAdjustmentAmount: financials.totalAdjustmentAmount,
        },
      })

      return memoItem
    } catch (error: unknown) {
      logger.error("Failed to persist Debit Memo in DynamoDB", error, {
        memoId,
      })
      throw error
    }
  }

  /**
   * Retrieves a specific Credit or Debit Memo by ID
   */
  static async getMemo(memoId: string): Promise<Memo | null> {
    try {
      const response = await docClient.send(
        new GetCommand({
          TableName: TABLE_NAME,
          Key: {
            PK: `MEMO#${memoId}`,
            SK: `METADATA#${memoId}`,
          },
        })
      )

      if (!response.Item) {
        return null
      }

      return response.Item as Memo
    } catch (error: unknown) {
      logger.error("Failed to retrieve Memo by ID", error, { memoId })
      throw error
    }
  }

  /**
   * Lists all Credit and Debit Memos linked to a specific Sales Invoice
   */
  static async listMemosForInvoice(invoiceId: string): Promise<Memo[]> {
    try {
      const response = await docClient.send(
        new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :gsi1pk",
          ExpressionAttributeValues: {
            ":gsi1pk": `INVOICE_MEMOS#${invoiceId}`,
          },
        })
      )

      return (response.Items as Memo[]) || []
    } catch (error: unknown) {
      logger.error("Failed to query Memos for invoice", error, { invoiceId })
      throw error
    }
  }
}
