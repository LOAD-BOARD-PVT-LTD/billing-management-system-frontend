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
  vehicleType: string;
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

function toWholeInteger(value: number): number {
  return Number.isFinite(value) ? Math.round(value) : 0;
}

function formatPaddedSerial(index: number): string {
  return toNepaliDigits(String(Math.trunc(index) + 1).padStart(4, '0'));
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

const MASIK_DURGHATANA_KEY = 'मासिकदुर्घटनाशुल्क';

export function isMasikDurghatanaFeeTitle(value: string | null | undefined): boolean {
  const normalized = String(value ?? '').normalize('NFKC').replace(/[\s+]+/gu, '');
  return Boolean(normalized) && normalized.includes(MASIK_DURGHATANA_KEY);
}

export function resolveAmdaniRemarks(params: {
  note?: string | null;
  branchName?: string | null;
  billingTitle?: string | null;
  itemTitles?: readonly (string | null | undefined)[];
  fallback?: string;
}): string {
  const fallback = params.fallback ?? '-';
  const rawNote = String(params.note ?? '').trim();
  const note = rawNote && rawNote !== '-' && rawNote !== '—' ? rawNote : '';
  const rawBranch = String(params.branchName ?? '').trim();
  const branch = rawBranch && rawBranch !== '-' && rawBranch !== '—' ? rawBranch : '';
  const isSpecialTitle = isMasikDurghatanaFeeTitle(params.billingTitle)
    || (params.itemTitles ?? []).some((title) => isMasikDurghatanaFeeTitle(title));

  if (isSpecialTitle) {
    if (branch && note) {
      if (note === branch || note.startsWith(`${branch} - `)) return note;
      return `${branch} - ${note}`;
    }
    return branch || note || fallback;
  }

  return note || fallback;
}

export function buildAmdaniExportRows(
  receipts: ReceiptRecord[],
  orderedReceiptIds?: string[],
  options?: { billingTitle?: string },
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
      vehicleType: receipt.bill.content.vehicle.vehicleType?.trim() || '-',
      ownerName: receipt.customerName || receipt.bill.content.vehicle.ownerName || '-',
      operatorName: receipt.bill.content.vehicle.operatorName || '',
      phone: receipt.customerPhone || receipt.bill.content.vehicle.smsPhone || receipt.bill.content.vehicle.phone || '-',
      remarks: resolveAmdaniRemarks({
        note: receipt.bill.content.note,
        branchName: receipt.branchName || receipt.bill.content.branch?.name,
        billingTitle: options?.billingTitle,
        itemTitles: receipt.bill.content.items.map((item) => item.title),
        fallback: '-',
      }),
      receiptNumber: receipt.receiptNumber,
      membershipAmount,
      otherAmount,
      totalAmount: receipt.totalAmount,
      billingMonths: toWholeInteger(receipt.bill.content.billingMonths || 0),
      paymentMethod: receipt.paymentMethod || '-',
      transactionDate,
      periodStart: receipt.bill.content.periodStart || '',
      periodEnd: receipt.bill.content.periodEnd || receipt.validUntil || '',
    };
  });
}

export function buildAmdaniExportRowsFromIncomeRows(
  rows: readonly IncomeReportRow[],
  options?: { billingTitle?: string },
): AmdaniExportRow[] {
  return rows.map((row) => ({
    id: row.receiptId,
    vehicleNumber: row.vehicleNumber || '-',
    finalDigits: resolveVehicleFinalDigits(row.vehicleNumber, row.finalDigits),
    vehicleType: row.vehicleType?.trim() || '-',
    ownerName: row.customerName || '-',
    operatorName: row.operatorName,
    phone: row.customerPhone || '-',
    remarks: resolveAmdaniRemarks({
      note: row.note,
      branchName: row.branchName,
      billingTitle: options?.billingTitle,
      itemTitles: row.feeTitle ? row.feeTitle.split(',').map((title) => title.trim()) : [],
      fallback: '-',
    }),
    receiptNumber: row.receiptNumber,
    membershipAmount: row.membershipIncome,
    otherAmount: row.otherIncome,
    totalAmount: row.receiptTotal,
    billingMonths: toWholeInteger(row.billingMonths),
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
      cellFontSize: 6.6,
      cellLineHeight: 8.2,
      cellPaddingX: 2.0,
      cellPaddingY: 1.7,
      minRowHeight: 13.5,
      headerFontSize: 7.0,
      headerLineHeight: 8.6,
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
      metaAlign: 'center',
      continuationLine: `${header.organizationName} | दैनिक आम्दानी | ${dateLine}`,
    },
    columns: [
      {
        id: 'serial',
        label: 'क्र.सं.',
        width: 24,
        align: 'center',
        excelNumFmt: 'integer',
        pdfValue: (_row, index) => formatPaddedSerial(Math.trunc(index)),
        excelValue: (_row, index) => Math.trunc(index) + 1,
      },
      {
        id: 'vehicleNumber',
        label: 'गाडी नं.',
        width: 84,
        align: 'left',
        pdfValue: (row) => row.vehicleNumber,
        excelValue: (row) => formatVehicleNumberWithoutFinalDigits(row.vehicleNumber, row.finalDigits),
      },
      {
        id: 'finalDigits',
        label: 'अन्तिम अंक',
        width: 34,
        align: 'center',
        pdfValue: (row) => toEnglishDigits(row.finalDigits || '') || '-',
        excelValue: (row) => toEnglishDigits(row.finalDigits || '') || '-',
      },
      {
        id: 'vehicleType',
        label: 'सवारी प्रकार',
        width: 50,
        align: 'left',
        pdfValue: (row) => row.vehicleType || '-',
      },
      {
        id: 'ownerName',
        label: 'सवारी धनीको नाम',
        width: 92,
        align: 'left',
        pdfValue: (row) => buildOwnerLines(row).join(' / '),
        excelValue: (row) => buildOwnerLines(row).join('\n'),
      },
      {
        id: 'phone',
        label: 'धनीको फोन',
        width: 52,
        align: 'left',
        pdfValue: (row) => row.phone,
      },
      {
        id: 'remarks',
        label: 'कैफियत',
        width: 54,
        align: 'left',
        pdfValue: (row) => row.remarks,
      },
      {
        id: 'receiptNumber',
        label: 'बिल नं.',
        width: 46,
        align: 'left',
        pdfValue: (row) => row.receiptNumber,
      },
      {
        id: 'membershipAmount',
        label: 'सदस्यता',
        group: 'आम्दानी शिर्षक',
        width: 54,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.membershipAmount),
        excelValue: (row) => row.membershipAmount,
      },
      {
        id: 'otherAmount',
        label: 'अन्य',
        group: 'आम्दानी शिर्षक',
        width: 48,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.otherAmount),
        excelValue: (row) => row.otherAmount,
      },
      {
        id: 'totalAmount',
        label: 'जम्मा रु.',
        group: 'आम्दानी शिर्षक',
        width: 56,
        align: 'right',
        pdfValue: (row) => formatFixedNepaliAmount(row.totalAmount),
        excelValue: (row) => row.totalAmount,
      },
      {
        id: 'billingMonths',
        label: 'अवधी (महिना)',
        width: 28,
        align: 'center',
        excelNumFmt: 'integer',
        pdfValue: (row) => {
          const months = toWholeInteger(row.billingMonths);
          return months > 0 ? toNepaliDigits(months) : '-';
        },
        excelValue: (row) => toWholeInteger(row.billingMonths),
      },
      {
        id: 'paymentMethod',
        label: 'भुक्तानी तरिका',
        width: 36,
        align: 'center',
        pdfValue: (row) => row.paymentMethod,
      },
      {
        id: 'transactionDate',
        label: 'कारोबार मिति',
        group: 'कारोबार मिति',
        width: 48,
        align: 'center',
        pdfValue: (row) => formatDateSlash(row.transactionDate),
      },
      {
        id: 'periodStart',
        label: 'मिति देखि',
        group: 'कारोबार मिति',
        width: 48,
        align: 'center',
        pdfValue: (row) => formatDateSlash(row.periodStart),
      },
      {
        id: 'periodEnd',
        label: 'मिति सम्म',
        group: 'कारोबार मिति',
        width: 48,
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
