/**
 * Supplier Payment Domain Service
 *
 * Manages Accounts Payable (AP) payments, withholding tax (EWT) tracking,
 * and purchase invoice balance settlements.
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
import { round2, assertPeriodsOpen } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  SupplierPayment,
  SupplierPaymentItem,
  RecordSupplierPaymentRequest,
  PurchaseInvoiceItem,
  AppError,
  ErrorCode,
} from "../types"
import {
  validateRecordSupplierPaymentInput,
  evaluatePaymentStatus,
} from "../utils/payment-validators"
import { AuditService } from "./audit.service"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})
const TABLE_NAME = config.get("APP_TABLE")

export class SupplierPaymentService {
  /**
   * Helper method to fetch Purchase Invoice by ID
   */
  private static async getPurchaseInvoice(
    purchaseInvoiceId: string
  ): Promise<PurchaseInvoiceItem> {
    const response = await docClient.send(
      new GetCommand({
        TableName: TABLE_NAME,
        Key: {
          PK: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
          SK: `METADATA#${purchaseInvoiceId}`,
        },
      })
    )

    if (!response.Item) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Purchase Invoice with ID '${purchaseInvoiceId}' was not found`
      )
    }

    return response.Item as PurchaseInvoiceItem
  }

  /**
   * Records a payment against a Purchase Invoice.
   * Supports partial and full payments.
   */
  static async recordPayment(
    purchaseInvoiceId: string,
    input: RecordSupplierPaymentRequest,
    createdBy: string,
    creatorEmail: string,
    creatorRole?: string
  ): Promise<SupplierPayment> {
    const invoice = await this.getPurchaseInvoice(purchaseInvoiceId)

    await assertPeriodsOpen(
      [input.paymentDate, invoice.invoiceDate],
      "record supplier payment"
    )

    // Invoice Status Guard (Cannot record payment against DRAFT or CANCELLED invoice)
    if (invoice.status === "DRAFT" || invoice.status === "CANCELLED") {
      throw new AppError(
        422,
        ErrorCode.UNPROCESSABLE_ENTITY,
        `Payments cannot be recorded against purchase invoices with status '${invoice.status}'.`
      )
    }

    // Input Validation
    const financials = validateRecordSupplierPaymentInput(input)

    // Calculate current outstanding balance
    const existingPayments =
      await this.listPaymentsForPurchaseInvoice(purchaseInvoiceId)
    const existingTotalPaid = existingPayments.reduce(
      (sum, p) => sum + (p.amount || 0),
      0
    )
    const existingEwtWithheld = existingPayments.reduce(
      (sum, p) => sum + (p.ewtAmount || 0),
      0
    )
    const existingSettled = round2(existingTotalPaid + existingEwtWithheld)

    const totalInvoiceDue = round2(
      invoice.totalAmountDue || invoice.subtotal || 0
    )
    const currentOutstandingBalance = round2(
      Math.max(0, totalInvoiceDue - existingSettled)
    )

    // Overpayment Guard
    if (financials.totalSettlementAmount > currentOutstandingBalance) {
      throw new AppError(
        422,
        ErrorCode.INVOICE_OVERPAYMENT_EXCEEDED,
        `Payment settlement amount (${financials.totalSettlementAmount}) exceeds current outstanding balance (${currentOutstandingBalance}).`,
        {
          currentOutstandingBalance,
          attemptedSettlement: financials.totalSettlementAmount,
          totalInvoiceDue,
        }
      )
    }

    const newTotalPaid = round2(existingTotalPaid + financials.amount)
    const newTotalEwtWithheld = round2(
      existingEwtWithheld + financials.ewtAmount
    )
    const newTotalSettled = round2(newTotalPaid + newTotalEwtWithheld)

    const {
      outstandingBalance: newOutstandingBalance,
      paymentStatus: newPaymentStatus,
    } = evaluatePaymentStatus(totalInvoiceDue, newTotalSettled)

    const paymentId = uuidv4()
    const now = new Date().toISOString()

    const paymentItem: SupplierPaymentItem = {
      PK: `PURCHASE_PAYMENT#${paymentId}`,
      SK: `METADATA#${paymentId}`,
      GSI1PK: `PURCHASE_INVOICE_PAYMENTS#${purchaseInvoiceId}`,
      GSI1SK: `PAYMENT#${now}`,
      entityType: "PURCHASE_PAYMENT",
      paymentId,
      purchaseInvoiceId: invoice.purchaseInvoiceId,
      supplierInvoiceNumber: invoice.supplierInvoiceNumber,
      supplierId: invoice.supplierId,
      supplierName: invoice.supplierName,
      paymentDate: input.paymentDate,
      amount: financials.amount,
      ewtAmount: financials.ewtAmount,
      totalPaid: financials.totalSettlementAmount,
      paymentMethod: input.paymentMethod,
      referenceNumber: input.referenceNumber?.trim(),
      notes: input.notes?.trim(),
      createdBy,
      createdAt: now,
    }

    try {
      // Save Payment Item
      await docClient.send(
        new PutCommand({
          TableName: TABLE_NAME,
          Item: paymentItem,
          ConditionExpression: "attribute_not_exists(PK)",
        })
      )

      // Update Purchase Invoice balances in DynamoDB
      await docClient.send(
        new UpdateCommand({
          TableName: TABLE_NAME,
          Key: {
            PK: `PURCHASE_INVOICE#${purchaseInvoiceId}`,
            SK: `METADATA#${purchaseInvoiceId}`,
          },
          UpdateExpression:
            "SET totalAmountPaid = :paid, totalEwtWithheld = :ewt, outstandingBalance = :bal, paymentStatus = :status, updatedAt = :updatedAt",
          ExpressionAttributeValues: {
            ":paid": newTotalPaid,
            ":ewt": newTotalEwtWithheld,
            ":bal": newOutstandingBalance,
            ":status": newPaymentStatus,
            ":updatedAt": now,
          },
        })
      )

      logger.info("Supplier payment recorded successfully", {
        paymentId,
        purchaseInvoiceId,
        amount: financials.amount,
        newPaymentStatus,
        newOutstandingBalance,
      })

      // Emit domain audit event
      await AuditService.logEvent({
        entityId: paymentId,
        eventType: "SUPPLIER_PAYMENT_RECORDED",
        actorId: createdBy,
        actorEmail: creatorEmail,
        actorRole: creatorRole,
        action: "POST /purchase-invoices/:id/payments",
        resource: `/purchase-invoices/${purchaseInvoiceId}/payments`,
        afterState: paymentItem as unknown as Record<string, unknown>,
        success: true,
        metadata: {
          purchaseInvoiceId,
          supplierInvoiceNumber: invoice.supplierInvoiceNumber,
          supplierId: invoice.supplierId,
          amount: financials.amount,
          ewtAmount: financials.ewtAmount,
          newPaymentStatus,
          newOutstandingBalance,
        },
      })

      return paymentItem
    } catch (error: unknown) {
      logger.error("Failed to record supplier payment in DynamoDB", error, {
        purchaseInvoiceId,
        paymentId,
      })
      throw error
    }
  }

  /**
   * Retrieves all payment history records for a Purchase Invoice
   */
  static async listPaymentsForPurchaseInvoice(
    purchaseInvoiceId: string
  ): Promise<SupplierPayment[]> {
    try {
      const response = await docClient.send(
        new QueryCommand({
          TableName: TABLE_NAME,
          IndexName: "GSI1",
          KeyConditionExpression: "GSI1PK = :gsi1pk",
          ExpressionAttributeValues: {
            ":gsi1pk": `PURCHASE_INVOICE_PAYMENTS#${purchaseInvoiceId}`,
          },
        })
      )

      return (response.Items as SupplierPayment[]) || []
    } catch (error: unknown) {
      logger.error("Failed to query payments for purchase invoice", error, {
        purchaseInvoiceId,
      })
      throw error
    }
  }
}
