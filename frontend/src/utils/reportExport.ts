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
