import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import type { ReportHeaderDetails } from '@/features/reports/types/report-header';
import type { IncomeReportRow } from '@/features/reports/types/income-report';
import {
  formatReportDate,
  formatVehicleNumberWithoutFinalDigits,
  resolveVehicleFinalDigits,
} from '@/features/reports/utils/report-format';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import type { ReportExportTemplate } from '@/shared/report-export';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

export interface AmdaniExportRow {
  id: string;
  vehicleNumber: string;
  finalDigits: string;
  ownerName: string;
  operatorName: string;
  phone: string;
  remarks: string;
  receiptNumber: string;
  membershipAmount: number;
  otherAmount: number;
  totalAmount: number;
  billingMonths: number;
  paymentMethod: string;
  transactionDate: string;
  periodStart: string;
  periodEnd: string;
}

function roundCurrency(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100) / 100;
}

function formatFixedNepaliAmount(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return toNepaliDigits(safe.toFixed(2));
}

function formatPaddedSerial(index: number): string {
  return toNepaliDigits(String(index + 1).padStart(4, '0'));
}

function formatDateSlash(value: string): string {
  if (!value) return '-';
  const formatted = formatReportDate(value);
  return formatted === '—' ? '-' : formatted;
}

function buildOwnerLines(row: AmdaniExportRow): string[] {
  const lines = getMemberOwnerDisplayLines(row.ownerName, row.operatorName);
  if (lines.length === 0) return ['-'];
  return lines.map((line) => `${line.label ? `${line.label} ` : ''}${line.name}${line.suffix}`.trim());
}

export function buildAmdaniExportRows(
  receipts: ReceiptRecord[],
  orderedReceiptIds?: string[],
): AmdaniExportRow[] {
  const byId = new Map(receipts.map((receipt) => [receipt.id, receipt]));
  const orderedReceipts: ReceiptRecord[] = [];
  const seen = new Set<string>();

  if (orderedReceiptIds && orderedReceiptIds.length > 0) {
    for (const id of orderedReceiptIds) {
      if (seen.has(id)) continue;
      const receipt = byId.get(id);
      if (receipt) {
        seen.add(id);
        orderedReceipts.push(receipt);
      }
    }
  } else {
    for (const receipt of receipts) {
      if (seen.has(receipt.id)) continue;
      seen.add(receipt.id);
      orderedReceipts.push(receipt);
    }
  }

  return orderedReceipts.map((receipt) => {
    const isGeneral = receipt.billingType === 'GENERAL';
    const membershipAmount = isGeneral ? 0 : receipt.totalAmount;
    const otherAmount = isGeneral ? receipt.totalAmount : 0;
    const transactionDate = receipt.bill.content.paidAt?.slice(0, 10) || receipt.paymentDate || receipt.billingDate;

    return {
      id: receipt.id,
      vehicleNumber: receipt.vehicleNumber || '-',
      finalDigits: resolveVehicleFinalDigits(receipt.vehicleNumber, receipt.finalDigits),
      ownerName: receipt.customerName || receipt.bill.content.vehicle.ownerName || '-',
      operatorName: receipt.bill.content.vehicle.operatorName || '',
      phone: receipt.customerPhone || receipt.bill.content.vehicle.smsPhone || receipt.bill.content.vehicle.phone || '-',
      remarks: receipt.bill.content.note?.trim() || '-',
      receiptNumber: receipt.receiptNumber,
      membershipAmount,
      otherAmount,
      totalAmount: receipt.totalAmount,
      billingMonths: receipt.bill.content.billingMonths || 0,
      paymentMethod: receipt.paymentMethod || '-',
      transactionDate,
      periodStart: receipt.bill.content.periodStart || '',
      periodEnd: receipt.bill.content.periodEnd || receipt.validUntil || '',
    };
  });
}

export function buildAmdaniExportRowsFromIncomeRows(rows: readonly IncomeReportRow[]): AmdaniExportRow[] {
  return rows.map((row) => ({
    id: row.receiptId,
    vehicleNumber: row.vehicleNumber || '-',
    finalDigits: resolveVehicleFinalDigits(row.vehicleNumber, row.finalDigits),
    ownerName: row.customerName || '-',
    operatorName: row.operatorName,
    phone: row.customerPhone || '-',
    remarks: row.note || '-',
    receiptNumber: row.receiptNumber,
    membershipAmount: row.membershipIncome,
    otherAmount: row.otherIncome,
    totalAmount: row.receiptTotal,
    billingMonths: row.billingMonths,
    paymentMethod: row.paymentMethod || '-',
    transactionDate: row.paymentDate || row.billingDate,
    periodStart: row.periodStart,
    periodEnd: row.periodEnd,
  }));
}

export function createAmdaniReportTemplate(options: {
  header: ReportHeaderDetails;
  filename: string;
  includeHeader?: boolean;
}): ReportExportTemplate<AmdaniExportRow> {
  const { header, filename, includeHeader = true } = options;
  const branchLine = `शाखा: ${header.branchName}`;
  const officeLine = `कार्यालय: ${header.officeAddress}`;
  const dateLine = `मिति: ${header.reportDateLine}`;

  return {
    id: 'amdani-report',
    filename: filename || 'dainik-amdani-report',
    sheetName: 'दैनिक आम्दानी',
    orientation: 'landscape',
    includeHeader,
    pdfLayout: {
      marginX: 16,
      marginTop: 16,
      marginBottom: 18,
      cellFontSize: 7.0,
      cellLineHeight: 8.6,
      cellPaddingX: 2.5,
      cellPaddingY: 1.8,
      minRowHeight: 13.5,
      headerFontSize: 7.4,
      headerLineHeight: 9,
      groupHeaderHeight: 13,
      minSubHeaderHeight: 17,
      rowBorders: 'vertical-only',
      headerFill: 'none',
      compactHeader: true,
      pageNumbers: true,
    },
    header: {
      organizationName: header.organizationName,
      subtitle: branchLine,
      title: 'दैनिक आम्दानी',
      leftMeta: officeLine,
      rightMeta: dateLine,
      continuationLine: `${header.organizationName} | दैनिक आम्दानी | ${dateLine}`,
    },
    columns: [
      {
        id: 'serial',
        label: 'क्र.सं.',
        width: 28,
        align: 'center',
        pdfValue: (_row, index) => formatPaddedSerial(index),
        excelValue: (_row, index) => index + 1,
      },
      {
        id: 'vehicleNumber',
        label: 'गाडी नं.',
        width: 108,
        align: 'left',
        pdfValue: (row) => row.vehicleNumber,
        excelValue: (row) => formatVehicleNumberWithoutFinalDigits(row.vehicleNumber, row.finalDigits),
      },
      {
        id: 'finalDigits',
        label: 'अन्तिम अंक',
        width: 44,
        align: 'center',
        pdfHidden: true,
        pdfValue: (row) => toEnglishDigits(row.finalDigits || '') || '-',
        excelValue: (row) => toEnglishDigits(row.finalDigits || '') || '-',
      },
      {
        id: 'ownerName',
        label: 'सवारी धनीको नाम',
        width: 116,
        align: 'left',
        pdfValue: (row) => buildOwnerLines(row).join(' / '),
        excelValue: (row) => buildOwnerLines(row).join('\n'),
      },
      {
        id: 'phone',
        label: 'धनीको फोन',
        width: 64,
        align: 'left',
        pdfHidden: true,
        pdfValue: (row) => row.phone,
      },
      {
        id: 'remarks',
        label: 'विवरण',
        width: 70,
        align: 'left',
        pdfValue: (row) => row.remarks,
      },
      {
        id: 'receiptNumber',
        label: 'बिल नं.',
        width: 52,
        align: 'left',
        pdfValue: (row) => row.receiptNumber,
      },
      {
        id: 'membershipAmount',
        label: 'सदस्यता',
        group: 'आम्दानी शिर्षक',
        width: 60,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.membershipAmount),
        excelValue: (row) => row.membershipAmount,
      },
      {
        id: 'otherAmount',
        label: 'अन्य',
        group: 'आम्दानी शिर्षक',
        width: 60,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.otherAmount),
        excelValue: (row) => row.otherAmount,
      },
      {
        id: 'totalAmount',
        label: 'जम्मा रु.',
        group: 'आम्दानी शिर्षक',
        width: 64,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.totalAmount),
        excelValue: (row) => row.totalAmount,
      },
      {
        id: 'billingMonths',
        label: 'अवधी (महिना)',
        width: 32,
        align: 'center',
        pdfValue: (row) => (row.billingMonths > 0 ? toNepaliDigits(row.billingMonths) : '-'),
        excelValue: (row) => row.billingMonths,
      },
      {
        id: 'paymentMethod',
        label: 'भुक्तानी तरिका',
        width: 40,
        align: 'center',
        pdfValue: (row) => row.paymentMethod,
      },
      {
        id: 'transactionDate',
        label: 'कारोबार मिति',
        group: 'कारोबार मिति',
        width: 54,
        align: 'center',
        pdfValue: (row) => formatDateSlash(row.transactionDate),
      },
      {
        id: 'periodStart',
        label: 'मिति देखि',
        group: 'कारोबार मिति',
        width: 54,
        align: 'center',
        pdfValue: (row) => formatDateSlash(row.periodStart),
      },
      {
        id: 'periodEnd',
        label: 'मिति सम्म',
        group: 'कारोबार मिति',
        width: 54,
        align: 'center',
        pdfValue: (row) => formatDateSlash(row.periodEnd),
      },
    ],
    totalsRow: (rows) => {
      if (rows.length === 0) return null;
      const totalMembership = roundCurrency(rows.reduce((sum, row) => sum + row.membershipAmount, 0));
      const totalOther = roundCurrency(rows.reduce((sum, row) => sum + row.otherAmount, 0));
      const grandTotal = roundCurrency(rows.reduce((sum, row) => sum + row.totalAmount, 0));
      return {
        label: `जम्मा (${toNepaliDigits(rows.length)} वटा)`,
        labelAlign: 'right',
        cells: {
          membershipAmount: {
            pdfValue: formatFixedNepaliAmount(totalMembership),
            excelValue: totalMembership,
            align: 'right',
          },
          otherAmount: {
            pdfValue: formatFixedNepaliAmount(totalOther),
            excelValue: totalOther,
            align: 'right',
          },
          totalAmount: {
            pdfValue: formatFixedNepaliAmount(grandTotal),
            excelValue: grandTotal,
            align: 'right',
          },
        },
      };
    },
    emptyMessage: 'छानिएको अवधिमा कुनै आम्दानी विवरण भेटिएन।',
  };
}
