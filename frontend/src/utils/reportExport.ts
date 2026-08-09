import * as XLSX from 'xlsx';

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
