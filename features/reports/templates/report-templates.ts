import type { FeeHead } from '@/features/billing-rules/model/types';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { getMemberOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import type { ReportHeaderDetails } from '@/features/reports/types/report-header';
import type { MahasangReportRow } from '@/features/reports/types/summary-reports';
import {
  DEFAULT_FEE_HEAD_REPORT_COLUMNS,
  type FeeHeadReportColumnId,
} from '@/features/reports/utils/fee-head-report-columns';
import type { MahasangReportColumnId } from '@/features/reports/utils/mahasang-report-columns';
import {
  VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS,
  type VehicleCategoryReportColumnId,
} from '@/features/reports/utils/vehicle-category-report-columns';
import {
  formatReportAmount,
  formatReportDate,
  formatVehicleNumberWithoutFinalDigits,
  resolveVehicleFinalDigits,
} from '@/features/reports/utils/report-format';
import type { ReportExportColumn, ReportExportTemplate } from '@/shared/report-export';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

function buildStandardHeader(header: ReportHeaderDetails) {
  const branchLine = `शाखा: ${header.branchName}`;
  const officeLine = `कार्यालय: ${header.officeAddress}`;
  const dateLine = `मिति: ${header.reportDateLine}`;
  return {
    organizationName: header.organizationName,
    subtitle: branchLine,
    title: header.reportTitle,
    leftMeta: officeLine,
    rightMeta: dateLine,
    metaAlign: 'center' as const,
    continuationLine: `${header.organizationName} | ${header.reportTitle} | ${dateLine}`,
  };
}

const EXCLUDED_FEE_HEAD_BILL_STATUSES = new Set(['CANCELLED', 'CANCELED', 'AMENDED', 'VOID']);

export function isFeeHeadWiseBillExcluded(receipt: ReceiptRecord): boolean {
  const status = String(receipt.status ?? '').trim().toUpperCase();
  if (EXCLUDED_FEE_HEAD_BILL_STATUSES.has(status)) return true;
  const rawBillStatus = String((receipt.bill as { status?: unknown })?.status ?? '').trim().toUpperCase();
  if (rawBillStatus && EXCLUDED_FEE_HEAD_BILL_STATUSES.has(rawBillStatus)) return true;
  const contentStatus = String(
    (receipt.resourceContent as { status?: unknown } | undefined)?.status ?? '',
  ).trim().toUpperCase();
  return Boolean(contentStatus && EXCLUDED_FEE_HEAD_BILL_STATUSES.has(contentStatus));
}

export function getFeeHeadWiseVatExcludedTotal(receipt: ReceiptRecord): number {
  if (isFeeHeadWiseBillExcluded(receipt)) return 0;
  const rawVat = Number(receipt.bill?.content?.vatAmount ?? 0);
  const vatAmount = Number.isFinite(rawVat) && rawVat > 0 ? rawVat : 0;
  if (vatAmount > 0) {
    return Math.max(0, receipt.totalAmount - vatAmount);
  }
  const items = receipt.bill?.content?.items ?? [];
  if (items.length > 0) {
    const itemsSum = items.reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0);
    const rawDiscount = Number(receipt.bill?.content?.discount ?? 0);
    const discount = Number.isFinite(rawDiscount) && rawDiscount > 0 ? rawDiscount : 0;
    return Math.max(0, itemsSum - discount);
  }
  return Math.max(0, Number.isFinite(receipt.totalAmount) ? receipt.totalAmount : 0);
}

export function formatFeeHeadWiseRemark(receipt: ReceiptRecord): string {
  const rawNote = receipt.bill.content.note?.trim() || '';
  const note = rawNote && rawNote !== '-' && rawNote !== '—' ? rawNote : '';
  const rawBranch = receipt.branchName?.trim() || receipt.bill.content.branch?.name?.trim() || '';
  const branchName = rawBranch && rawBranch !== '-' && rawBranch !== '—' ? rawBranch : '';
  if (branchName && note) {
    if (note === branchName || note.startsWith(`${branchName} - `)) return note;
    return `${branchName} - ${note}`;
  }
  return branchName || note;
}

export interface FeeHeadWiseExportRow {
  receipt: ReceiptRecord;
  rowNumber: number;
  amounts: Record<string, number>;
  operatorName: string;
}

export function createFeeHeadWiseReportTemplate(options: {
  header: ReportHeaderDetails;
  visibleFeeHeads: FeeHead[];
  allFeeHeads: FeeHead[];
  visibleColumns?: FeeHeadReportColumnId[];
  includeHeader?: boolean;
  legendTitle?: string;
}): ReportExportTemplate<FeeHeadWiseExportRow> {
  const {
    header,
    visibleFeeHeads,
    allFeeHeads,
    visibleColumns,
    includeHeader = true,
    legendTitle = 'सबै शुल्क शीर्षक',
  } = options;
  const visibleColumnSet = new Set(visibleColumns ?? DEFAULT_FEE_HEAD_REPORT_COLUMNS);

  const feeHeadColumns: ReportExportColumn<FeeHeadWiseExportRow>[] = visibleFeeHeads.map((feeHead, visibleIndex) => {
    const legendIndex = allFeeHeads.findIndex((configuredHead) => configuredHead.id === feeHead.id);
    const num = (legendIndex >= 0 ? legendIndex : visibleIndex) + 1;
    return {
      id: `fh-${feeHead.id}`,
      label: `${toNepaliDigits(num)}. ${feeHead.name}`,
      group: 'आम्दानी शीर्षक',
      width: 52,
      align: 'right',
      pdfValue: (row) => formatReportAmount(row.amounts[feeHead.id] ?? 0),
      excelValue: (row) => row.amounts[feeHead.id] ?? 0,
    };
  });

  const legendItems = allFeeHeads.map((feeHead, index) => `${toNepaliDigits(index + 1)}. ${feeHead.name}`);
  const columns: ReportExportColumn<FeeHeadWiseExportRow>[] = [
    {
      id: 'serial',
      label: 'क्र.सं.',
      width: 34,
      align: 'center',
      excelNumFmt: 'integer',
      pdfValue: (_row, index) => toNepaliDigits(index + 1),
      excelValue: (_row, index) => index + 1,
    },
  ];
  if (visibleColumnSet.has('receiptNumber')) {
    columns.push({
      id: 'receiptNumber',
      label: 'रसिद नं.',
      width: 56,
      align: 'left',
      pdfValue: (row) => row.receipt.receiptNumber,
    });
  }
  if (visibleColumnSet.has('vehicleNumber')) {
    columns.push({
      id: 'vehicleNumber',
      label: 'सवारी नं.',
      width: 78,
      align: 'left',
      pdfValue: (row) => row.receipt.vehicleNumber || '-',
    });
  }
  if (visibleColumnSet.has('finalDigits')) {
    columns.push({
      id: 'finalDigits',
      label: 'अन्तिम अङ्क',
      width: 44,
      align: 'center',
      pdfValue: (row) => resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits) || '-',
      excelValue: (row) => resolveVehicleFinalDigits(row.receipt.vehicleNumber, row.receipt.finalDigits) || '-',
    });
  }
  if (visibleColumnSet.has('vehicleType')) {
    columns.push({
      id: 'vehicleType',
      label: 'सवारी प्रकार',
      width: 60,
      align: 'left',
      pdfValue: (row) => row.receipt.bill.content.vehicle.vehicleType || '-',
    });
  }
  if (visibleColumnSet.has('ownerName')) {
    columns.push({
      id: 'owner',
      label: 'धनीको नाम',
      width: 112,
      align: 'left',
      pdfValue: (row) => {
        const lines = getMemberOwnerDisplayLines(row.receipt.customerName, row.operatorName)
          .map((line) => `${line.label ? `${line.label} ` : ''}${line.name}${line.suffix}`.trim());
        return lines.length ? lines : ['-'];
      },
    });
  }
  if (visibleColumnSet.has('feeHeadAmounts')) {
    columns.push(...feeHeadColumns);
  }
  if (visibleColumnSet.has('total')) {
    columns.push({
      id: 'total',
      label: 'जम्मा',
      width: 56,
      align: 'right',
      pdfValue: (row) => formatReportAmount(getFeeHeadWiseVatExcludedTotal(row.receipt)),
      excelValue: (row) => getFeeHeadWiseVatExcludedTotal(row.receipt),
    });
  }
  if (visibleColumnSet.has('note')) {
    columns.push({
      id: 'note',
      label: 'कैफियत',
      width: 72,
      align: 'left',
      pdfValue: (row) => formatFeeHeadWiseRemark(row.receipt) || '-',
    });
  }

  return {
    id: 'fee-head-wise-report',
    filename: 'sirsak-anusar-report',
    sheetName: 'शीर्षक अनुसार रिपोर्ट',
    orientation: 'landscape',
    includeHeader,
    header: buildStandardHeader(header),
    columns,
    summaryFooter: (rows) => {
      const activeRows = rows.filter((row) => !isFeeHeadWiseBillExcluded(row.receipt));
      const grandTotal = activeRows.reduce((sum, row) => sum + getFeeHeadWiseVatExcludedTotal(row.receipt), 0);
      return [
        { label: `जम्मा रसिद: ${toNepaliDigits(activeRows.length)} वटा` },
        { label: 'कुल रकम', value: `रु ${formatReportAmount(grandTotal)}` },
      ];
    },
    ...(legendItems.length > 0
      ? {
          footerLegend: {
            title: legendTitle,
            items: legendItems,
            columns: 3,
          },
        }
      : {}),
  };
}

export function createMahasangReportTemplate(options: {
  header: ReportHeaderDetails;
  visibleColumns: MahasangReportColumnId[];
  columnLabels: Record<MahasangReportColumnId, string>;
  includeHeader?: boolean;
}): ReportExportTemplate<MahasangReportRow> {
  const { header, visibleColumns, columnLabels, includeHeader = true } = options;

  const columnMap: Record<MahasangReportColumnId, ReportExportColumn<MahasangReportRow>> = {
    vehicleNumber: {
      id: 'vehicleNumber',
      label: columnLabels.vehicleNumber,
      width: 86,
      pdfValue: (r) => r.vehicleNumber || '-',
      excelValue: (r) => formatVehicleNumberWithoutFinalDigits(r.vehicleNumber, r.finalDigits) || '-',
    },
    finalDigits: {
      id: 'finalDigits',
      label: columnLabels.finalDigits,
      width: 44,
      align: 'center',
      pdfValue: (r) => toEnglishDigits(r.finalDigits || '') || '-',
      excelValue: (r) => toEnglishDigits(r.finalDigits || '') || '-',
    },
    previousVehicleNumber: { id: 'previousVehicleNumber', label: columnLabels.previousVehicleNumber, width: 72, pdfValue: (r) => r.previousVehicleNumber || '-' },
    vehicleType: { id: 'vehicleType', label: columnLabels.vehicleType, width: 62, pdfValue: (r) => r.vehicleType || '-' },
    ownerName: {
      id: 'ownerName',
      label: columnLabels.ownerName,
      width: 112,
      pdfValue: (r) => getMemberOwnerDisplayLines(r.ownerName, r.operatorName)
        .map((line) => `${line.label ? `${line.label} ` : ''}${line.name}${line.suffix}`.trim()),
    },
    ownerPhone: { id: 'ownerPhone', label: columnLabels.ownerPhone, width: 60, align: 'center', pdfValue: (r) => r.ownerPhone || '-' },
    note: { id: 'note', label: columnLabels.note, width: 64, pdfValue: (r) => r.note || '-' },
    receiptNumber: { id: 'receiptNumber', label: columnLabels.receiptNumber, width: 52, align: 'center', pdfValue: (r) => r.receiptNumber },
    membershipIncome: {
      id: 'membershipIncome',
      label: columnLabels.membershipIncome,
      group: 'आम्दानी शिर्षक',
      width: 52,
      align: 'right',
      pdfValue: (r) => formatReportAmount(r.membershipIncome),
      excelValue: (r) => r.membershipIncome,
    },
    otherIncome: {
      id: 'otherIncome',
      label: columnLabels.otherIncome,
      group: 'आम्दानी शिर्षक',
      width: 48,
      align: 'right',
      pdfValue: (r) => formatReportAmount(r.otherIncome),
      excelValue: (r) => r.otherIncome,
    },
    total: {
      id: 'total',
      label: columnLabels.total,
      group: 'आम्दानी शिर्षक',
      width: 52,
      align: 'right',
      pdfValue: (r) => formatReportAmount(r.total),
      excelValue: (r) => r.total,
    },
    periodMonths: {
      id: 'periodMonths',
      label: columnLabels.periodMonths,
      width: 38,
      align: 'center',
      excelNumFmt: 'integer',
      pdfValue: (r) => toNepaliDigits(Math.round(r.periodMonths || 0)),
      excelValue: (r) => Math.round(Number.isFinite(r.periodMonths) ? r.periodMonths : 0),
    },
    paymentMethod: { id: 'paymentMethod', label: columnLabels.paymentMethod, width: 46, align: 'center', pdfValue: (r) => r.paymentMethod || '-' },
    billingDate: { id: 'billingDate', label: columnLabels.billingDate, group: 'कारोबार मिति', width: 56, align: 'center', pdfValue: (r) => formatReportDate(r.billingDate) },
    periodStart: { id: 'periodStart', label: columnLabels.periodStart, group: 'कारोबार मिति', width: 56, align: 'center', pdfValue: (r) => formatReportDate(r.periodStart) },
    periodEnd: { id: 'periodEnd', label: columnLabels.periodEnd, group: 'कारोबार मिति', width: 56, align: 'center', pdfValue: (r) => formatReportDate(r.periodEnd) },
  };

  return {
    id: 'mahasang-report',
    filename: 'mahasang-report',
    sheetName: 'महासंघ रिपोर्ट',
    orientation: 'landscape',
    includeHeader,
    pdfLayout: {
      marginX: 16,
      marginTop: 18,
      marginBottom: 18,
      cellFontSize: 6.8,
      cellLineHeight: 8.6,
      cellPaddingX: 2.2,
      cellPaddingY: 2.2,
      minRowHeight: 14,
      headerFontSize: 7.0,
      headerLineHeight: 8.8,
      pageNumbers: true,
    },
    header: buildStandardHeader(header),
    columns: [
      {
        id: 'serial',
        label: 'सि.नं.',
        width: 34,
        align: 'center',
        excelNumFmt: 'integer',
        pdfValue: (_r, idx) => toNepaliDigits(idx + 1),
        excelValue: (_r, idx) => idx + 1,
      },
      ...visibleColumns.map((colId) => columnMap[colId]),
    ],
    summaryFooter: (rows) => {
      const membership = rows.reduce((sum, r) => sum + r.membershipIncome, 0);
      const other = rows.reduce((sum, r) => sum + r.otherIncome, 0);
      const total = rows.reduce((sum, r) => sum + r.total, 0);
      return [
        { label: `${toNepaliDigits(rows.length)} वटा` },
        { label: 'सदस्यताबाट', value: formatReportAmount(membership) },
        { label: 'अन्य आम्दानी', value: formatReportAmount(other) },
        { label: 'जम्मा रू.', value: formatReportAmount(total) },
      ];
    },
  };
}

export interface VehicleCategoryExportRow {
  vehicleNumber: string;
  finalDigits: string;
  vehicleType: string;
  route: string;
  routePermitExpiry: string;
  ownerName: string;
  ownerPhone?: string;
  operatorName: string;
  note: string;
  receiptNumber: string;
  membershipIncome: number;
  otherIncome: number;
  total: number;
  periodMonths: number;
  paymentMethod: string;
  billingDate: string;
  periodStart: string;
  periodEnd: string;
}

export function createVehicleCategoryReportTemplate(options: {
  header: ReportHeaderDetails;
  visibleColumns?: VehicleCategoryReportColumnId[];
  includeHeader?: boolean;
  includeFinalDigits?: boolean;
}): ReportExportTemplate<VehicleCategoryExportRow> {
  const { header, visibleColumns, includeHeader = true, includeFinalDigits = true } = options;

  const finalDigitsColumn: ReportExportColumn<VehicleCategoryExportRow> = {
    id: 'finalDigits',
    label: 'अन्तिम अङ्क',
    width: 44,
    align: 'center',
    pdfValue: (r) => toEnglishDigits(r.finalDigits || '') || '-',
    excelValue: (r) => toEnglishDigits(r.finalDigits || '') || '-',
  };

  const columnMap: Record<VehicleCategoryReportColumnId, ReportExportColumn<VehicleCategoryExportRow>> = {
    serial: {
      id: 'serial',
      label: 'सि.नं.',
      width: 32,
      align: 'center',
      excelNumFmt: 'integer',
      pdfValue: (_r, i) => toNepaliDigits(i + 1),
      excelValue: (_r, i) => i + 1,
    },
    vehicleNumber: { id: 'vehicleNumber', label: 'गाडी नं.', width: 72, pdfValue: (r) => r.vehicleNumber || '-' },
    vehicleType: { id: 'vehicleType', label: 'सवारी प्रकार', width: 56, pdfValue: (r) => r.vehicleType || '-' },
    route: { id: 'route', label: 'रुट परमिट', width: 64, pdfValue: (r) => r.route || '-' },
    routePermitExpiry: {
      id: 'routePermitExpiry',
      label: 'रुट परमिट म्याद समाप्ति मिति',
      width: 56,
      align: 'center',
      pdfValue: (r) => (!r.routePermitExpiry || r.routePermitExpiry === '—' ? '-' : formatReportDate(r.routePermitExpiry)),
    },
    ownerName: {
      id: 'ownerName',
      label: 'धनीको नाम',
      width: 100,
      pdfValue: (r) => getMemberOwnerDisplayLines(r.ownerName, r.operatorName)
        .map((line) => `${line.label ? `${line.label} ` : ''}${line.name}${line.suffix}`.trim()),
    },
    ownerPhone: { id: 'ownerPhone', label: 'धनीको फोन', width: 56, align: 'center', pdfValue: (r) => r.ownerPhone || '-' },
    note: { id: 'note', label: 'कैफियत', width: 60, pdfValue: (r) => r.note || '-' },
    receiptNumber: { id: 'receiptNumber', label: 'रसिद नं.', width: 48, pdfValue: (r) => r.receiptNumber },
    membershipIncome: { id: 'membershipIncome', label: 'सदस्यताबाट', group: 'आम्दानी शिर्षक', width: 48, align: 'right', pdfValue: (r) => formatReportAmount(r.membershipIncome), excelValue: (r) => r.membershipIncome },
    otherIncome: { id: 'otherIncome', label: 'अन्य आम्दानी', group: 'आम्दानी शिर्षक', width: 40, align: 'right', pdfValue: (r) => formatReportAmount(r.otherIncome), excelValue: (r) => r.otherIncome },
    total: { id: 'total', label: 'जम्मा', group: 'आम्दानी शिर्षक', width: 48, align: 'right', pdfValue: (r) => formatReportAmount(r.total), excelValue: (r) => r.total },
    periodMonths: {
      id: 'periodMonths',
      label: 'अवधि महिना',
      width: 36,
      align: 'center',
      excelNumFmt: 'integer',
      pdfValue: (r) => toNepaliDigits(Math.round(r.periodMonths || 0)),
      excelValue: (r) => Math.round(Number.isFinite(r.periodMonths) ? r.periodMonths : 0),
    },
    paymentMethod: { id: 'paymentMethod', label: 'भुक्तानी तरिका', width: 44, align: 'center', pdfValue: (r) => r.paymentMethod || '-' },
    billingDate: { id: 'billingDate', label: 'का. मिति', group: 'कारोबार मिति', width: 52, align: 'center', pdfValue: (r) => formatReportDate(r.billingDate) },
    periodStart: { id: 'periodStart', label: 'देखि', group: 'कारोबार मिति', width: 52, align: 'center', pdfValue: (r) => formatReportDate(r.periodStart) },
    periodEnd: { id: 'periodEnd', label: 'सम्म', group: 'कारोबार मिति', width: 52, align: 'center', pdfValue: (r) => formatReportDate(r.periodEnd) },
  };

  const columns: ReportExportColumn<VehicleCategoryExportRow>[] = visibleColumns
    ? (() => {
        const visibleSet = new Set(visibleColumns);
        const mapped = VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS
          .filter((column) => visibleSet.has(column.id))
          .map((column) => columnMap[column.id]);
        if (!includeFinalDigits) return mapped;
        const vehicleIdx = mapped.findIndex((col) => col.id === 'vehicleNumber');
        if (vehicleIdx >= 0) {
          return [...mapped.slice(0, vehicleIdx + 1), finalDigitsColumn, ...mapped.slice(vehicleIdx + 1)];
        }
        return [finalDigitsColumn, ...mapped];
      })()
    : [
        columnMap.serial,
        columnMap.vehicleNumber,
        finalDigitsColumn,
        ...VEHICLE_CATEGORY_REPORT_COLUMN_OPTIONS.slice(2).map((column) => columnMap[column.id]),
      ];

  return {
    id: 'vehicle-category-income-report',
    filename: 'vehicle-category-income-report',
    sheetName: 'सवारी वर्गअनुसार रिपोर्ट',
    orientation: 'landscape',
    includeHeader,
    header: buildStandardHeader(header),
    columns,
    summaryFooter: (rows) => {
      const membership = rows.reduce((sum, r) => sum + r.membershipIncome, 0);
      const other = rows.reduce((sum, r) => sum + r.otherIncome, 0);
      const total = rows.reduce((sum, r) => sum + r.total, 0);
      return [
        { label: `${toNepaliDigits(rows.length)} वटा` },
        { label: 'सदस्यताबाट', value: formatReportAmount(membership) },
        { label: 'अन्य आम्दानी', value: formatReportAmount(other) },
        { label: 'जम्मा रू.', value: formatReportAmount(total) },
      ];
    },
  };
}

function roundCurrency(amount: number): number {
  return Math.round((Number.isFinite(amount) ? amount : 0) * 100) / 100;
}

export interface MemberTransactionExportRow {
  vehicleNumber?: string;
  finalDigits?: string;
  paymentDate: string;
  validUntil: string;
  receiptNumber: string;
  remarks: string;
  totalAmount: number;
  extraAmount: number;
}

export function createMemberTransactionReportTemplate(options: {
  header: ReportHeaderDetails;
  filename: string;
  profile: Array<[string, string]>;
  includeHeader?: boolean;
}): ReportExportTemplate<MemberTransactionExportRow> {
  const { header, filename, profile, includeHeader = true } = options;

  return {
    id: 'member-transaction-report',
    filename: filename || 'member-transaction-report',
    sheetName: 'सदस्य कारोबार इतिहास',
    orientation: 'landscape',
    includeHeader,
    header: {
      organizationName: header.organizationName,
      title: header.reportTitle,
      leftMeta: `कार्यालय: ${header.officeAddress}`,
      continuationLine: `${header.organizationName} | ${header.reportTitle}`,
      metaPairs: profile.map(([label, value]) => ({ label, value: value || '—' })),
    },
    columns: [
      { id: 'serial', label: 'सि.नं.', width: 38, align: 'center', excelNumFmt: 'integer', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
      { id: 'paymentDate', label: 'मिति', width: 76, align: 'center', pdfValue: (r) => formatReportDate(r.paymentDate) },
      { id: 'validUntil', label: 'मिति सम्म', width: 76, align: 'center', pdfValue: (r) => formatReportDate(r.validUntil) },
      { id: 'receiptNumber', label: 'रसिद नं.', width: 82, align: 'left', pdfValue: (r) => r.receiptNumber },
      { id: 'remarks', label: 'कैफियत', width: 210, align: 'left', pdfValue: (r) => r.remarks || '-' },
      { id: 'totalAmount', label: 'रकम रु.', width: 84, align: 'right', pdfValue: (r) => formatReportAmount(r.totalAmount), excelValue: (r) => r.totalAmount },
      { id: 'extraAmount', label: 'जम्मा मध्ये अतिरिक्त', width: 94, align: 'right', pdfValue: () => formatReportAmount(0), excelValue: () => 0 },
    ],
    totalsRow: (rows) => {
      if (rows.length === 0) return null;
      const total = roundCurrency(rows.reduce((sum, r) => sum + r.totalAmount, 0));
      return {
        label: `जम्मा (${toNepaliDigits(rows.length)} वटा)`,
        labelAlign: 'right',
        cells: {
          totalAmount: {
            pdfValue: formatReportAmount(total),
            excelValue: total,
            align: 'right',
          },
          extraAmount: {
            pdfValue: formatReportAmount(0),
            excelValue: 0,
            align: 'right',
          },
        },
      };
    },
  };
}
