import * as XLSX from 'xlsx';
import type { ArAgingReport, ApAgingReport } from '../types';

export type ReportInvoiceStatus = 'DRAFT' | 'ISSUED' | 'VOID';

export interface SalesReportSummary {
  totalSales: number;
  taxableSales: number;
  vatableSales: number;
  zeroRatedSales: number;
  vatExemptSales: number;
  outputVat: number;
  transactionCount: number;
}

export interface SalesTransactionLine {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  status: ReportInvoiceStatus;
  totalSales: number;
  taxableSales: number;
  vatableSales: number;
  zeroRatedSales: number;
  vatExemptSales: number;
  outputVat: number;
}

export interface SalesReport {
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  filters: {
    customerName?: string;
    status?: ReportInvoiceStatus;
  };
  summary: SalesReportSummary;
  transactions: SalesTransactionLine[];
}

export function formatCurrency(n: number): string {
  return '₱' + n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function formatDate(d: string): string {
  const parsed = new Date(d);
  return isNaN(parsed.getTime()) ? d : parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: 'numeric' });
}

const CSV_HEADERS = [
  'Invoice Number',
  'Invoice Date',
  'Customer',
  'Status',
  'Total Sales',
  'Taxable Sales',
  'VATable Sales',
  'Zero-Rated Sales',
  'VAT-Exempt Sales',
  'Output VAT',
];

function csvCell(value: string | number): string {
  const text = String(value);
  if (/[",\n]/.test(text)) {
    return '"' + text.replace(/"/g, '""') + '"';
  }
  return text;
}

function reportFilename(extension: string, dateFrom?: string, dateTo?: string): string {
  const range = dateFrom && dateTo ? `${dateFrom}_to_${dateTo}` : 'period';
  return `sales-report_${range}.${extension}`;
}

function buildCsvRows(report: SalesReport): (string | number)[][] {
  const rows: (string | number)[][] = [CSV_HEADERS];
  report.transactions.forEach((t) => {
    rows.push([
      t.invoiceNumber,
      t.invoiceDate,
      t.customerName,
      t.status,
      t.totalSales,
      t.taxableSales,
      t.vatableSales,
      t.zeroRatedSales,
      t.vatExemptSales,
      t.outputVat,
    ]);
  });
  return rows;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportSalesReportCsv(report: SalesReport): void {
  const rows = buildCsvRows(report);
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, reportFilename('csv', report.dateFrom, report.dateTo));
}

export function exportSalesReportXlsx(report: SalesReport): void {
  const rows = buildCsvRows(report);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sales Report');
  XLSX.writeFile(wb, reportFilename('xlsx', report.dateFrom, report.dateTo));
}

// ---- Purchase & Input VAT Report ----

export type ReportPurchaseInvoiceStatus = 'DRAFT' | 'POSTED' | 'CANCELLED';

export interface PurchaseReportSummary {
  totalPurchases: number;
  taxablePurchases: number;
  inputVat: number;
  claimableInputVat: number;
  expandedWithholdingTax: number;
  netPayable: number;
  transactionCount: number;
}

export interface PurchaseTransactionLine {
  purchaseInvoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  supplierId: string;
  supplierName: string;
  status: ReportPurchaseInvoiceStatus;
  totalPurchases: number;
  taxablePurchases: number;
  inputVat: number;
  claimableInputVat: number;
  expandedWithholdingTax: number;
  netPayable: number;
}

export interface PurchaseReport {
  dateFrom: string;
  dateTo: string;
  generatedAt: string;
  filters: {
    supplierId?: string;
    status?: ReportPurchaseInvoiceStatus;
  };
  summary: PurchaseReportSummary;
  transactions: PurchaseTransactionLine[];
}

const PURCHASE_CSV_HEADERS = [
  'Supplier Invoice Number',
  'Invoice Date',
  'Supplier',
  'Status',
  'Total Purchases',
  'Taxable Purchases',
  'Input VAT',
  'Claimable Input VAT',
  'Expanded Withholding Tax',
  'Net Payable',
];

function purchaseFilename(extension: string, dateFrom?: string, dateTo?: string): string {
  const range = dateFrom && dateTo ? `${dateFrom}_to_${dateTo}` : 'period';
  return `purchase-report_${range}.${extension}`;
}

function buildPurchaseCsvRows(report: PurchaseReport): (string | number)[][] {
  const rows: (string | number)[][] = [PURCHASE_CSV_HEADERS];
  report.transactions.forEach((t) => {
    rows.push([
      t.invoiceNumber,
      t.invoiceDate,
      t.supplierName,
      t.status,
      t.totalPurchases,
      t.taxablePurchases,
      t.inputVat,
      t.claimableInputVat,
      t.expandedWithholdingTax,
      t.netPayable,
    ]);
  });
  return rows;
}

export function exportPurchaseReportCsv(report: PurchaseReport): void {
  const rows = buildPurchaseCsvRows(report);
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, purchaseFilename('csv', report.dateFrom, report.dateTo));
}

export function exportPurchaseReportXlsx(report: PurchaseReport): void {
  const rows = buildPurchaseCsvRows(report);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Purchase Report');
  XLSX.writeFile(wb, purchaseFilename('xlsx', report.dateFrom, report.dateTo));
}

// ---- Summary List of Sales & Purchases (SLSP) ----

export interface SlspReportData {
  period: string;
  periodStart: string;
  periodEnd: string;
  salesRecords: {
    invoiceNumber: string;
    invoiceDate: string;
    customerTin: string;
    customerName: string;
    grossSales: number;
    outputVat: number;
    taxableSales: number;
    zeroRatedSales: number;
    vatExemptSales: number;
  }[];
  purchaseRecords: {
    supplierInvoiceNumber: string;
    invoiceDate: string;
    supplierTin: string;
    supplierName: string;
    grossPurchases: number;
    inputVat: number;
  }[];
}

const SLSP_SALES_HEADERS = [
  'Document #',
  'Transaction Date',
  'Customer TIN',
  'Customer Name',
  'Gross Sales (excl. VAT)',
  'Taxable Sales',
  'Zero-Rated Sales',
  'VAT-Exempt Sales',
  'Output VAT',
];

const SLSP_PURCHASE_HEADERS = [
  'Document #',
  'Transaction Date',
  'Supplier TIN',
  'Supplier Name',
  'Gross Purchases (excl. VAT)',
  'Input VAT',
];

function slspFilename(side: string, extension: string, period: string): string {
  return `slsp-${side}_${period}.${extension}`;
}

function buildSlspSalesRows(report: SlspReportData): (string | number)[][] {
  const rows: (string | number)[][] = [SLSP_SALES_HEADERS];
  report.salesRecords.forEach((t) => {
    rows.push([
      t.invoiceNumber,
      t.invoiceDate,
      t.customerTin,
      t.customerName,
      t.grossSales,
      t.taxableSales,
      t.zeroRatedSales,
      t.vatExemptSales,
      t.outputVat,
    ]);
  });
  return rows;
}

function buildSlspPurchaseRows(report: SlspReportData): (string | number)[][] {
  const rows: (string | number)[][] = [SLSP_PURCHASE_HEADERS];
  report.purchaseRecords.forEach((t) => {
    rows.push([
      t.supplierInvoiceNumber,
      t.invoiceDate,
      t.supplierTin,
      t.supplierName,
      t.grossPurchases,
      t.inputVat,
    ]);
  });
  return rows;
}

function exportSlspCsv(report: SlspReportData, side: 'sales' | 'purchases'): void {
  const rows = side === 'sales' ? buildSlspSalesRows(report) : buildSlspPurchaseRows(report);
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, slspFilename(side, 'csv', report.period));
}

function exportSlspXlsx(report: SlspReportData, side: 'sales' | 'purchases'): void {
  const rows = side === 'sales' ? buildSlspSalesRows(report) : buildSlspPurchaseRows(report);
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `SLSP ${side === 'sales' ? 'Sales' : 'Purchases'}`);
  XLSX.writeFile(wb, slspFilename(side, 'xlsx', report.period));
}

export function exportSlspSalesCsv(report: SlspReportData): void {
  exportSlspCsv(report, 'sales');
}

export function exportSlspSalesXlsx(report: SlspReportData): void {
  exportSlspXlsx(report, 'sales');
}

export function exportSlspPurchasesCsv(report: SlspReportData): void {
  exportSlspCsv(report, 'purchases');
}

export function exportSlspPurchasesXlsx(report: SlspReportData): void {
  exportSlspXlsx(report, 'purchases');
}

// ---- AR Aging Report Exports ----

const AR_AGING_HEADERS = [
  'Invoice Number',
  'Customer Name',
  'Customer TIN',
  'Invoice Date',
  'Due Date',
  'Grand Total',
  'Outstanding Balance',
  'Days Past Due',
  'Aging Bucket',
];

export function exportArAgingReportCsv(report: ArAgingReport): void {
  const rows: (string | number)[][] = [AR_AGING_HEADERS];
  report.invoices.forEach((inv) => {
    rows.push([
      inv.invoiceNumber,
      inv.customerName,
      inv.customerTin,
      inv.invoiceDate,
      inv.dueDate,
      inv.grandTotal,
      inv.outstandingBalance,
      inv.daysPastDue,
      inv.bucket,
    ]);
  });
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `ar-aging-report_${report.asOfDate}.csv`);
}

export function exportArAgingReportXlsx(report: ArAgingReport): void {
  const rows: (string | number)[][] = [AR_AGING_HEADERS];
  report.invoices.forEach((inv) => {
    rows.push([
      inv.invoiceNumber,
      inv.customerName,
      inv.customerTin,
      inv.invoiceDate,
      inv.dueDate,
      inv.grandTotal,
      inv.outstandingBalance,
      inv.daysPastDue,
      inv.bucket,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'AR Aging Report');
  XLSX.writeFile(wb, `ar-aging-report_${report.asOfDate}.xlsx`);
}

// ---- AP Aging Report Exports ----

const AP_AGING_HEADERS = [
  'Supplier Name',
  'Supplier TIN',
  'Invoice Count',
  'Current (0-30 Days)',
  '1-30 Days Past Due',
  '31-60 Days Past Due',
  '61-90 Days Past Due',
  'Over 90 Days Past Due',
  'Total Outstanding',
];

export function exportApAgingReportCsv(report: ApAgingReport): void {
  const rows: (string | number)[][] = [AP_AGING_HEADERS];
  report.bySupplier.forEach((sup) => {
    rows.push([
      sup.supplierName,
      sup.supplierTin || '',
      sup.invoiceCount,
      sup.current,
      sup.days1To30,
      sup.days31To60,
      sup.days61To90,
      sup.days90Plus,
      sup.totalOutstanding,
    ]);
  });
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `ap-aging-report_${report.asOfDate}.csv`);
}

export function exportApAgingReportXlsx(report: ApAgingReport): void {
  const rows: (string | number)[][] = [AP_AGING_HEADERS];
  report.bySupplier.forEach((sup) => {
    rows.push([
      sup.supplierName,
      sup.supplierTin || '',
      sup.invoiceCount,
      sup.current,
      sup.days1To30,
      sup.days31To60,
      sup.days61To90,
      sup.days90Plus,
      sup.totalOutstanding,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'AP Aging Report');
  XLSX.writeFile(wb, `ap-aging-report_${report.asOfDate}.xlsx`);
}

// Consolidated Tax Register Export Utilities (RP-04)
const TAX_REGISTER_HEADERS = [
  'Transaction Date',
  'Document Number',
  'Tax Type',
  'Counterparty Name',
  'Counterparty TIN',
  'Net Base Amount',
  'VAT Amount',
  'EWT Amount',
  'Gross Amount',
  'Status',
];

export function exportTaxRegisterCsv(items: any[], filename = 'tax-register-report.csv'): void {
  const rows: (string | number)[][] = [TAX_REGISTER_HEADERS];
  items.forEach((item) => {
    rows.push([
      item.transactionDate,
      item.documentNumber,
      item.taxType,
      item.counterpartyName,
      item.counterpartyTin || '',
      item.netAmount,
      item.vatAmount,
      item.ewtAmount,
      item.totalAmount,
      item.status,
    ]);
  });
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename);
}

export function exportTaxRegisterXlsx(items: any[], filename = 'tax-register-report.xlsx'): void {
  const rows: (string | number)[][] = [TAX_REGISTER_HEADERS];
  items.forEach((item) => {
    rows.push([
      item.transactionDate,
      item.documentNumber,
      item.taxType,
      item.counterpartyName,
      item.counterpartyTin || '',
      item.netAmount,
      item.vatAmount,
      item.ewtAmount,
      item.totalAmount,
      item.status,
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Tax Register');
  XLSX.writeFile(wb, filename);
}

