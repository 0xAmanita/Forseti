import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  ScanCommand,
  BatchGetCommand,
  QueryCommand,
} from "@aws-sdk/lib-dynamodb"
import { toPeriodCode, monthRange, validateTIN, round2 } from "@ph-tax/shared"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import {
  resolveAtcForInvoice,
  resolveNatureOfPayment,
  toRate6,
  UNCLASSIFIED_ATC,
} from "../utils/atc"
import type {
  WithholdingTransaction,
  WithholdingWarning,
  SourceCriteria,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

interface PurchaseInvoiceRecord {
  purchaseInvoiceId: string
  invoiceDate: string
  supplierId: string
  supplierName: string
  supplierTin?: string | null
  supplierInvoiceNumber: string
  status: string
  totalWithholdingTax?: number
  ewtTaxBase?: number
  ewtRate?: number
  subtotal?: number
  ewtAtcCode?: string
  atcCode?: string
  ewtAtcSource?: string
}

interface SupplierRecord {
  supplierId: string
  registeredName?: string
  name?: string
  tin?: string | null
  defaultAtcCode?: string
  address?: {
    line1?: string
    city?: string
    province?: string
  }
}

interface TaxRateRecord {
  atcCode: string
  description?: string
  rate?: number
  effectiveFrom?: string
  effectiveTo?: string | null
}

export class TransactionSourceService {
  static async collect(input: {
    dateFrom: string
    dateTo: string
    quarterStartMonth: string
  }): Promise<{
    transactions: WithholdingTransaction[]
    warnings: WithholdingWarning[]
    sourceCriteria: SourceCriteria
  }> {
    const { dateFrom, dateTo, quarterStartMonth } = input
    const warnings: WithholdingWarning[] = []
    const transactions: WithholdingTransaction[] = []

    // Step 1: Scan purchase invoices with pagination
    const invoices = await this.scanPurchaseInvoices()

    // Step 2: Filter by criteria
    const filtered = invoices.filter((inv) => {
      if (inv.status !== "POSTED") return false
      if (inv.invoiceDate < dateFrom || inv.invoiceDate > dateTo) return false
      if (
        typeof inv.totalWithholdingTax !== "number" ||
        inv.totalWithholdingTax <= 0
      )
        return false
      return true
    })

    if (filtered.length === 0) {
      return {
        transactions: [],
        warnings: [],
        sourceCriteria: {
          entityType: "PURCHASE_INVOICE",
          status: "POSTED",
          dateField: "invoiceDate",
          dateFrom,
          dateTo,
          minTaxWithheld: 0,
        },
      }
    }

    // Step 3: Resolve payees via batch get
    const supplierIds = [...new Set(filtered.map((inv) => inv.supplierId))]
    const suppliers = await this.batchGetSuppliers(supplierIds)

    // Step 4 & 5: Memoized rate lookup
    const rateCache = new Map<string, TaxRateRecord | null>()

    // Process each invoice into a transaction
    for (const inv of filtered) {
      const supplier = suppliers.get(inv.supplierId)

      // Resolve payee details
      let payeeName: string
      let payeeTin: string
      let payeeAddress: string | undefined

      if (supplier) {
        payeeName = supplier.registeredName || supplier.name || inv.supplierName
        payeeTin = supplier.tin ?? ""
        if (supplier.address) {
          const parts = [
            supplier.address.line1,
            supplier.address.city,
            supplier.address.province,
          ].filter(Boolean)
          payeeAddress = parts.join(", ")
        }
      } else {
        payeeName = inv.supplierName
        payeeTin = inv.supplierTin ?? ""
        warnings.push({
          code: "SUPPLIER_NOT_FOUND",
          message: `Supplier '${inv.supplierId}' not found in master data`,
          purchaseInvoiceId: inv.purchaseInvoiceId,
          supplierInvoiceNumber: inv.supplierInvoiceNumber,
        })
      }

      // Check TIN validity
      if (!payeeTin || !validateTIN(payeeTin)) {
        warnings.push({
          code: "MISSING_PAYEE_TIN",
          message: `Payee TIN is missing or invalid for '${payeeName}'`,
          purchaseInvoiceId: inv.purchaseInvoiceId,
          supplierInvoiceNumber: inv.supplierInvoiceNumber,
          details: { payeeName, supplierId: inv.supplierId },
        })
      }

      // Resolve ATC
      const { atcCode, atcSource } = resolveAtcForInvoice(
        inv as unknown as Record<string, unknown>,
        supplier as unknown as Record<string, unknown> | undefined
      )

      if (atcCode === UNCLASSIFIED_ATC) {
        warnings.push({
          code: "MISSING_ATC",
          message: `ATC code could not be resolved for supplier '${inv.supplierName}'`,
          purchaseInvoiceId: inv.purchaseInvoiceId,
          supplierInvoiceNumber: inv.supplierInvoiceNumber,
          details: { supplierId: inv.supplierId },
        })
      }

      // Derive month info
      const monthCode = toPeriodCode(inv.invoiceDate)
      const monthsInQuarter = monthRange(quarterStartMonth, monthCode)
      const monthOfQuarter = monthsInQuarter.length as 1 | 2 | 3

      // Calculate tax base and rate
      const taxBase = inv.ewtTaxBase ?? inv.subtotal ?? 0
      const taxWithheld = inv.totalWithholdingTax!

      let taxRate: number
      if (typeof inv.ewtRate === "number" && inv.ewtRate > 0) {
        taxRate = toRate6(inv.ewtRate)
      } else {
        taxRate = taxBase > 0 ? toRate6(taxWithheld / taxBase) : 0
      }

      // Lookup configured rate for comparison
      const rateCacheKey = `${atcCode}|${monthCode}`
      let configuredRate: TaxRateRecord | null
      if (!rateCache.has(rateCacheKey)) {
        configuredRate = await this.resolveEwtRateFor(atcCode, inv.invoiceDate)
        rateCache.set(rateCacheKey, configuredRate)
      } else {
        configuredRate = rateCache.get(rateCacheKey) ?? null
      }

      if (!configuredRate && atcCode !== UNCLASSIFIED_ATC) {
        warnings.push({
          code: "ATC_RATE_NOT_CONFIGURED",
          message: `No tax rate configured for ATC code '${atcCode}' as of ${inv.invoiceDate}`,
          purchaseInvoiceId: inv.purchaseInvoiceId,
          supplierInvoiceNumber: inv.supplierInvoiceNumber,
          atcCode,
          details: { invoiceDate: inv.invoiceDate },
        })
      }

      if (configuredRate && configuredRate.rate !== undefined) {
        const configuredRateNumber = toRate6(configuredRate.rate)
        const expected = round2(taxBase * configuredRateNumber)
        if (expected !== taxWithheld && configuredRateNumber > 0) {
          warnings.push({
            code: "RATE_MISMATCH",
            message: `Computed tax differs from withholding tax on invoice '${inv.supplierInvoiceNumber}'`,
            purchaseInvoiceId: inv.purchaseInvoiceId,
            supplierInvoiceNumber: inv.supplierInvoiceNumber,
            atcCode,
            details: {
              configuredRate: configuredRateNumber,
              effectiveRate: taxRate,
              expected,
              actual: taxWithheld,
            },
          })
        }
      }

      if (taxBase <= 0) {
        warnings.push({
          code: "ZERO_TAX_BASE",
          message: `Tax base is zero or negative for invoice '${inv.supplierInvoiceNumber}'`,
          purchaseInvoiceId: inv.purchaseInvoiceId,
          supplierInvoiceNumber: inv.supplierInvoiceNumber,
        })
        taxRate = 0
      }

      const natureOfPayment = resolveNatureOfPayment(
        atcCode,
        configuredRate?.description
      )

      transactions.push({
        purchaseInvoiceId: inv.purchaseInvoiceId,
        supplierInvoiceNumber: inv.supplierInvoiceNumber,
        invoiceDate: inv.invoiceDate,
        monthCode,
        monthOfQuarter,
        supplierId: inv.supplierId,
        payeeName,
        payeeTin,
        payeeAddress,
        atcCode,
        atcSource,
        natureOfIncomePayment: natureOfPayment,
        taxBase,
        taxRate,
        taxWithheld,
      })
    }

    // Step 6: Sort by invoiceDate, then supplierInvoiceNumber
    transactions.sort((a, b) => {
      if (a.invoiceDate !== b.invoiceDate) {
        return a.invoiceDate.localeCompare(b.invoiceDate)
      }
      return a.supplierInvoiceNumber.localeCompare(b.supplierInvoiceNumber)
    })

    return {
      transactions,
      warnings,
      sourceCriteria: {
        entityType: "PURCHASE_INVOICE",
        status: "POSTED",
        dateField: "invoiceDate",
        dateFrom,
        dateTo,
        minTaxWithheld: 0,
      },
    }
  }

  private static async scanPurchaseInvoices(): Promise<
    PurchaseInvoiceRecord[]
  > {
    const items: PurchaseInvoiceRecord[] = []
    let pageCount = 0
    const maxPages = 50

    let lastEvaluatedKey: Record<string, unknown> | undefined

    do {
      pageCount++
      if (pageCount > maxPages) {
        logger.warn(
          `Scan pagination exceeded ${maxPages} pages; results may be incomplete`
        )
        break
      }

      const response = await docClient.send(
        new ScanCommand({
          TableName: APP_TABLE,
          FilterExpression: "entityType = :entityType",
          ExpressionAttributeValues: {
            ":entityType": "PURCHASE_INVOICE",
          },
          ExclusiveStartKey: lastEvaluatedKey,
        })
      )

      if (response.Items) {
        items.push(...(response.Items as PurchaseInvoiceRecord[]))
      }

      lastEvaluatedKey = response.LastEvaluatedKey
    } while (lastEvaluatedKey)

    return items
  }

  private static async batchGetSuppliers(
    supplierIds: string[]
  ): Promise<Map<string, SupplierRecord>> {
    const result = new Map<string, SupplierRecord>()

    if (supplierIds.length === 0) {
      return result
    }

    const chunkSize = 100
    let unprocessedKeys: Array<{ PK: string; SK: string }> = []

    for (let i = 0; i < supplierIds.length; i += chunkSize) {
      const chunk = supplierIds.slice(i, i + chunkSize)
      const keys = chunk.map((id) => ({
        PK: `SUPPLIER#${id}`,
        SK: `METADATA#${id}`,
      }))

      unprocessedKeys.push(...keys)
    }

    let retryCount = 0
    while (unprocessedKeys.length > 0 && retryCount < 2) {
      const response = await docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [APP_TABLE]: {
              Keys: unprocessedKeys,
            },
          },
        })
      )

      if (response.Responses?.[APP_TABLE]) {
        for (const item of response.Responses[APP_TABLE]) {
          const supplier = item as SupplierRecord
          result.set(supplier.supplierId, supplier)
        }
      }

      unprocessedKeys =
        (response.UnprocessedKeys?.[APP_TABLE] as unknown as Array<{
          PK: string
          SK: string
        }>) ?? []
      retryCount++
    }

    return result
  }

  private static async resolveEwtRateFor(
    atcCode: string,
    asOfDate: string
  ): Promise<TaxRateRecord | null> {
    try {
      const response = await docClient.send(
        new QueryCommand({
          TableName: APP_TABLE,
          KeyConditionExpression: "PK = :pk AND SK <= :sk",
          ExpressionAttributeValues: {
            ":pk": `TAXRATE#EWT#${atcCode}`,
            ":sk": `RATE#${asOfDate}`,
          },
          ScanIndexForward: false,
          Limit: 1,
        })
      )

      if (!response.Items || response.Items.length === 0) {
        return null
      }

      const row = response.Items[0] as Record<string, unknown>
      if (
        (row.effectiveTo as string | null) !== null &&
        (row.effectiveTo as string) <= asOfDate
      ) {
        return null
      }

      return {
        atcCode,
        description: row.description as string | undefined,
        rate: row.rate as number | undefined,
        effectiveFrom: row.effectiveFrom as string | undefined,
        effectiveTo: row.effectiveTo as string | null | undefined,
      }
    } catch (error) {
      logger.error(`Failed to resolve EWT rate for ATC ${atcCode}`, {
        error,
      })
      return null
    }
  }
}
