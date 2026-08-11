import { DynamoDBClient } from "@aws-sdk/client-dynamodb"
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  ScanCommand,
} from "@aws-sdk/lib-dynamodb"
import { v4 as uuidv4 } from "uuid"
import { config } from "../utils/config"
import { logger } from "../utils/logger"
import { Bir2307PdfGenerator } from "../utils/pdf-2307.generator"
import { PurchaseInvoiceService } from "./purchase-invoice.service"
import { AuditService } from "./audit.service"
import { CompanyProfileService } from "./company-profile.service"
import {
  Bir2307Cert,
  Bir2307CertItem,
  GenerateBir2307Request,
  ListBir2307Query,
  ContextUser,
  AppError,
  ErrorCode,
  PurchaseInvoice,
} from "../types"

const client = new DynamoDBClient({ region: config.get("REGION") })
const docClient = DynamoDBDocumentClient.from(client, {
  marshallOptions: { removeUndefinedValues: true },
})

const APP_TABLE = config.get("APP_TABLE")

function buildPK(id: string): string {
  return `BIR_2307#${id}`
}

function buildSK(id: string): string {
  return `METADATA#${id}`
}

export class Bir2307Service {
  /**
   * Generates a new BIR Form 2307 certificate from a posted purchase invoice
   */
  static async createCertificate(
    payload: GenerateBir2307Request,
    currentUser: ContextUser
  ): Promise<Bir2307Cert> {
    const { purchaseInvoiceId, signatoryName, signatoryTitle, notes } = payload

    const invoice = await PurchaseInvoiceService.getById(purchaseInvoiceId)
    if (!invoice) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `Purchase invoice '${purchaseInvoiceId}' not found`
      )
    }

    if (invoice.status !== "POSTED") {
      throw new AppError(
        400,
        ErrorCode.INVALID_STATUS,
        `BIR Form 2307 can only be generated for POSTED purchase invoices. Current status is '${invoice.status}'`
      )
    }

    if (!invoice.totalWithholdingTax || invoice.totalWithholdingTax <= 0) {
      throw new AppError(
        400,
        ErrorCode.INVALID_INPUT,
        `Purchase invoice '${invoice.supplierInvoiceNumber}' has ₱0 withholding tax (EWT). Cannot generate BIR 2307.`
      )
    }

    // Duplicate Certificate Check for the same Purchase Invoice
    const existingCerts = await this.listCertificates()
    const duplicate = existingCerts.find(
      (c) => c.purchaseInvoiceId === purchaseInvoiceId
    )
    if (duplicate) {
      throw new AppError(
        409,
        ErrorCode.DUPLICATE_RECORD,
        `BIR Form 2307 Certificate '${duplicate.certificateNumber}' already exists for purchase invoice '${invoice.supplierInvoiceNumber}'`
      )
    }

    // Determine Period Dates (Quarter / Year)
    const invDate = new Date(invoice.invoiceDate)
    const year = payload.year || invDate.getFullYear()
    const month = invDate.getMonth() + 1 // 1-indexed
    const quarter = payload.quarter || Math.ceil(month / 3)

    const qStarts = ["01-01", "04-01", "07-01", "10-01"]
    const qEnds = ["03-31", "06-30", "09-30", "12-31"]

    const periodFrom = payload.periodFrom || `${year}-${qStarts[quarter - 1]}`
    const periodTo = payload.periodTo || `${year}-${qEnds[quarter - 1]}`

    // Fetch Seller / Payor Profile Details
    const payorProfile = await this.getCompanyProfile()

    const certificateId = uuidv4()
    const randomSuffix = Math.floor(100000 + Math.random() * 900000)
    const certificateNumber = `2307-${year}-${randomSuffix}`
    const now = new Date().toISOString()

    // Determine monthly breakdown within quarter
    const monthInQuarter = ((month - 1) % 3) + 1
    const grossPayment = invoice.subtotal || invoice.taxableSales || 0
    const taxWithheld = invoice.totalWithholdingTax || 0

    const atcNatureMap: Record<string, string> = {
      WC160: "PROFESSIONAL FEES",
      WI160: "PROFESSIONAL FEES",
      WC157: "RENTAL - REAL PROPERTY",
      WI157: "RENTAL - REAL PROPERTY",
      WC100: "PAYMENTS TO CONTRACTORS",
      WI100: "PAYMENTS TO CONTRACTORS",
    }
    const lineItemDesc = invoice.lineItems?.[0]?.description?.trim()
    const defaultNature =
      (invoice.atcCode && atcNatureMap[invoice.atcCode]) || "PROFESSIONAL FEES"
    const natureOfPayment = lineItemDesc
      ? lineItemDesc.toUpperCase()
      : defaultNature

    const lineItem = {
      atcCode: invoice.atcCode || "WC160",
      natureOfPayment,
      firstMonthAmount: monthInQuarter === 1 ? grossPayment : 0,
      secondMonthAmount: monthInQuarter === 2 ? grossPayment : 0,
      thirdMonthAmount: monthInQuarter === 3 ? grossPayment : 0,
      grossPaymentAmount: grossPayment,
      taxRate:
        invoice.totalWithholdingTax && grossPayment
          ? (invoice.totalWithholdingTax / grossPayment) * 100
          : 2,
      taxWithheldAmount: taxWithheld,
    }

    const certItem: Bir2307CertItem = {
      PK: buildPK(certificateId),
      SK: buildSK(certificateId),
      GSI1PK: "BIR_2307_CERTIFICATES",
      GSI1SK: `YEAR#${year}#${now}`,
      entityType: "BIR_2307_CERTIFICATE",
      certificateId,
      certificateNumber,
      purchaseInvoiceId: invoice.purchaseInvoiceId,
      supplierInvoiceNumber: invoice.supplierInvoiceNumber,
      quarter,
      year,
      periodFrom,
      periodTo,
      payee: {
        tin: invoice.supplierTin,
        name: invoice.supplierName,
        address: invoice.supplierAddress || "",
        zipCode: "",
      },
      payor: {
        tin: payorProfile.tin || "987-654-321-00000",
        name:
          payorProfile.registeredName ||
          payorProfile.name ||
          "MY COMPANY PHILIPPINES INC.",
        address:
          payorProfile.address || "100 Bonifacio High Street, BGC, Taguig City",
        zipCode: payorProfile.zipCode || "1634",
      },
      lineItems: [lineItem],
      totalGrossPayment: grossPayment,
      totalTaxWithheld: taxWithheld,
      signatoryName:
        signatoryName || payorProfile.registeredName || "JUAN DELA CRUZ",
      signatoryTitle: signatoryTitle || "CHIEF FINANCIAL OFFICER",
      notes: notes || "",
      createdAt: now,
      createdBy: currentUser.userId,
    }

    await docClient.send(
      new PutCommand({
        TableName: APP_TABLE,
        Item: certItem,
        ConditionExpression: "attribute_not_exists(PK)",
      })
    )

    await AuditService.log({
      userId: currentUser.userId,
      userEmail: currentUser.email,
      action: "GENERATE_BIR_2307",
      resource: `BIR_2307#${certificateId}`,
      afterState: certItem as unknown as Record<string, unknown>,
      metadata: {
        certificateNumber,
        purchaseInvoiceId,
        supplierInvoiceNumber: invoice.supplierInvoiceNumber,
        totalTaxWithheld: taxWithheld,
      },
    })

    const { PK, SK, GSI1PK, GSI1SK, entityType, ...certData } = certItem
    return certData as Bir2307Cert
  }

  /**
   * Retrieves single certificate by ID
   */
  static async getCertificateById(
    certificateId: string
  ): Promise<Bir2307Cert | null> {
    const res = await docClient.send(
      new GetCommand({
        TableName: APP_TABLE,
        Key: {
          PK: buildPK(certificateId),
          SK: buildSK(certificateId),
        },
      })
    )

    if (!res.Item) return null
    const { PK, SK, GSI1PK, GSI1SK, entityType, ...cert } =
      res.Item as Bir2307CertItem
    return cert as Bir2307Cert
  }

  /**
   * Lists all BIR 2307 certificates
   */
  static async listCertificates(
    query?: ListBir2307Query
  ): Promise<Bir2307Cert[]> {
    const res = await docClient.send(
      new ScanCommand({
        TableName: APP_TABLE,
        FilterExpression: "entityType = :entityType",
        ExpressionAttributeValues: {
          ":entityType": "BIR_2307_CERTIFICATE",
        },
      })
    )

    const items = (res.Items || []) as Bir2307CertItem[]
    let certs = items.map(
      ({ PK, SK, GSI1PK, GSI1SK, entityType, ...c }) => c as Bir2307Cert
    )

    if (query?.year) {
      certs = certs.filter((c) => c.year === Number(query.year))
    }
    if (query?.quarter) {
      certs = certs.filter((c) => c.quarter === Number(query.quarter))
    }
    if (query?.supplier) {
      const q = query.supplier.toLowerCase().trim()
      certs = certs.filter(
        (c) =>
          c.payee?.name?.toLowerCase().includes(q) ||
          c.payee?.tin?.includes(q) ||
          c.payor?.name?.toLowerCase().includes(q)
      )
    }
    if (query?.certificateNumber) {
      const q = query.certificateNumber.toLowerCase().trim()
      certs = certs.filter(
        (c) =>
          c.certificateNumber.toLowerCase().includes(q) ||
          c.supplierInvoiceNumber?.toLowerCase().includes(q)
      )
    }
    if (query?.dateFrom) {
      certs = certs.filter(
        (c) => (c.periodFrom || c.createdAt.substring(0, 10)) >= query.dateFrom!
      )
    }
    if (query?.dateTo) {
      certs = certs.filter(
        (c) => (c.periodTo || c.createdAt.substring(0, 10)) <= query.dateTo!
      )
    }

    certs.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))

    if (query?.limit && query.limit > 0) {
      certs = certs.slice(0, query.limit)
    }

    return certs
  }

  /**
   * Lists eligible posted purchase invoices that have withholding tax applied
   */
  static async listEligiblePurchaseInvoices(): Promise<PurchaseInvoice[]> {
    const res = await PurchaseInvoiceService.search({ limit: 100 })
    const invoices = res.items || []

    const eligible = invoices.filter(
      (inv) =>
        inv.status === "POSTED" &&
        inv.totalWithholdingTax &&
        inv.totalWithholdingTax > 0
    )

    return eligible
  }

  /**
   * Generates filled official BIR Form No. 2307 PDF buffer
   */
  static async generatePdfPayload(
    certificateId: string
  ): Promise<{ buffer: Buffer; cert: Bir2307Cert }> {
    const cert = await this.getCertificateById(certificateId)
    if (!cert) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `BIR Form 2307 certificate '${certificateId}' not found`
      )
    }

    const buffer = await Bir2307PdfGenerator.generatePdfBuffer(cert)
    return { buffer, cert }
  }

  /**
   * Generates printable HTML payload for BIR Form No. 2307
   */
  static async generateHtmlPayload(certificateId: string): Promise<string> {
    const cert = await this.getCertificateById(certificateId)
    if (!cert) {
      throw new AppError(
        404,
        ErrorCode.NOT_FOUND,
        `BIR Form 2307 certificate '${certificateId}' not found`
      )
    }

    const lineRows = (cert.lineItems || [])
      .map(
        (li) => `
      <tr>
        <td style="border:1px solid #000;padding:6px;font-size:11px;">${li.atcCode}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;">${li.natureOfPayment}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:right;">₱${(li.firstMonthAmount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:right;">₱${(li.secondMonthAmount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:right;">₱${(li.thirdMonthAmount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:right;font-weight:bold;">₱${(li.grossPaymentAmount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:center;">${li.taxRate}%</td>
        <td style="border:1px solid #000;padding:6px;font-size:11px;text-align:right;font-weight:bold;color:#1e3a8a;">₱${(li.taxWithheldAmount || 0).toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
      </tr>
    `
      )
      .join("")

    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>BIR Form No. 2307 - ${cert.certificateNumber}</title>
        <style>
          body { font-family: Arial, sans-serif; margin: 20px; color: #000; }
          .cert-box { border: 2px solid #000; padding: 20px; max-width: 800px; margin: 0 auto; }
          h2 { text-align: center; margin: 5px 0; text-transform: uppercase; font-size: 16px; }
          table { width: 100%; border-collapse: collapse; margin-top: 15px; }
        </style>
      </head>
      <body>
        <div class="cert-box">
          <div style="text-align:center;font-size:12px;font-weight:bold;">REPUBLIC OF THE PHILIPPINES — BUREAU OF INTERNAL REVENUE</div>
          <h2>Certificate of Creditable Tax Withheld at Source</h2>
          <div style="text-align:center;font-size:12px;">BIR Form No. 2307 (January 2018 ENCS)</div>
          <div style="text-align:center;font-size:14px;font-weight:bold;margin-top:10px;color:#1e40af;">Certificate No: ${cert.certificateNumber}</div>
          
          <div style="margin-top:20px;font-size:12px;">
            <strong>Period From:</strong> ${cert.periodFrom} &nbsp;&nbsp;&nbsp; <strong>To:</strong> ${cert.periodTo} (Q${cert.quarter} ${cert.year})
          </div>

          <table style="margin-top:15px;">
            <tr style="background:#f1f5f9;">
              <th style="border:1px solid #000;padding:6px;" width="50%">PAYEE (Supplier)</th>
              <th style="border:1px solid #000;padding:6px;" width="50%">PAYOR (Withholding Agent)</th>
            </tr>
            <tr>
              <td style="border:1px solid #000;padding:10px;vertical-align:top;font-size:12px;">
                <strong>Name:</strong> ${cert.payee.name}<br/>
                <strong>TIN:</strong> ${cert.payee.tin}<br/>
                <strong>Address:</strong> ${cert.payee.address || "N/A"}
              </td>
              <td style="border:1px solid #000;padding:10px;vertical-align:top;font-size:12px;">
                <strong>Name:</strong> ${cert.payor.name}<br/>
                <strong>TIN:</strong> ${cert.payor.tin}<br/>
                <strong>Address:</strong> ${cert.payor.address || "N/A"}
              </td>
            </tr>
          </table>

          <table>
            <thead>
              <tr style="background:#f1f5f9;font-size:11px;">
                <th style="border:1px solid #000;padding:6px;">ATC</th>
                <th style="border:1px solid #000;padding:6px;">Nature of Payment</th>
                <th style="border:1px solid #000;padding:6px;">1st Month</th>
                <th style="border:1px solid #000;padding:6px;">2nd Month</th>
                <th style="border:1px solid #000;padding:6px;">3rd Month</th>
                <th style="border:1px solid #000;padding:6px;">Total Gross</th>
                <th style="border:1px solid #000;padding:6px;">Rate</th>
                <th style="border:1px solid #000;padding:6px;">Tax Withheld</th>
              </tr>
            </thead>
            <tbody>
              ${lineRows}
              <tr style="font-weight:bold;background:#f8fafc;">
                <td colspan="5" style="border:1px solid #000;padding:6px;text-align:right;">TOTALS:</td>
                <td style="border:1px solid #000;padding:6px;text-align:right;">₱${cert.totalGrossPayment.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
                <td style="border:1px solid #000;padding:6px;"></td>
                <td style="border:1px solid #000;padding:6px;text-align:right;color:#1e3a8a;">₱${cert.totalTaxWithheld.toLocaleString("en-PH", { minimumFractionDigits: 2 })}</td>
              </tr>
            </tbody>
          </table>

          <div style="margin-top:40px;display:flex;justify-content:space-between;font-size:12px;">
            <div>
              _______________________________________<br/>
              <strong>${cert.payee.name}</strong><br/>
              Payee / Authorized Representative
            </div>
            <div>
              _______________________________________<br/>
              <strong>${cert.signatoryName}</strong><br/>
              ${cert.signatoryTitle}
            </div>
          </div>
        </div>
      </body>
      </html>
    `
  }

  private static async getCompanyProfile(): Promise<{
    tin: string
    name: string
    registeredName: string
    address: string
    zipCode: string
  }> {
    try {
      const activeProfile = await CompanyProfileService.getActive()
      if (activeProfile && activeProfile.registeredName) {
        return {
          tin: activeProfile.tin || "987-654-321-00000",
          name: activeProfile.registeredName,
          registeredName: activeProfile.registeredName,
          address:
            activeProfile.registeredAddress ||
            "100 Bonifacio High Street, BGC, Taguig City",
          zipCode: activeProfile.zipCode || "1634",
        }
      }
    } catch (error) {
      logger.warn(
        "Failed to load active seller profile for BIR 2307, using fallback",
        { error }
      )
    }

    return {
      tin: "987-654-321-00000",
      name: "MY COMPANY PHILIPPINES INC.",
      registeredName: "MY COMPANY PHILIPPINES INC.",
      address: "100 Bonifacio High Street, BGC, Taguig City",
      zipCode: "1634",
    }
  }
}
