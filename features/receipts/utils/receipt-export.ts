import { organizationConfig } from '@/constants/organization';
import type { ReceiptRecord, ReceiptStatus } from '@/features/receipts/model/receipt';
import type { ReceiptColumnId } from '@/features/receipts/utils/receipt-table-columns';
import { getReceiptVehicleOwners } from '@/features/receipts/utils/receipt-owners';
import { formatReceiptDate } from '@/features/receipts/utils/receipt-date';
import type { ReportExportColumn, ReportExportTemplate, ReportHeaderMetaPair } from '@/shared/report-export';
import { formatCurrency, toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

export interface ReceiptExportFilterMeta {
  branch?: string;
  user?: string;
  status?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

const STATUS_NEPALI_LABELS: Record<ReceiptStatus, string> = {
  PAID: 'भुक्तानी',
  CANCELLED: 'रद्द',
  PENDING: 'बाँकी',
};

const EXCEL_COLUMN_WEIGHTS: Record<ReceiptColumnId, number> = {
  receiptNumber: 75,
  memberNumber: 65,
  vehicleNumber: 95,
  finalDigits: 55,
  customer: 130,
  billingType: 75,
  fiscalYear: 60,
  paymentDate: 65,
  validUntil: 65,
  paymentMethod: 60,
  status: 55,
  totalAmount: 75,
};

const TRAILING_VEHICLE_DIGITS_RE = /^(.*?)[\s\-/_]*([0-9०-९]+)$/u;

export function splitReceiptVehicleNumber(
  vehicleNumber: string,
  fallbackFinalDigits?: string,
): { prefix: string; finalDigits: string } {
  const trimmed = vehicleNumber.trim();
  if (!trimmed) {
    return {
      prefix: '',
      finalDigits: toEnglishDigits(fallbackFinalDigits?.trim() ?? ''),
    };
  }
  const match = TRAILING_VEHICLE_DIGITS_RE.exec(trimmed);
  const rawPrefix = match?.[1]?.replace(/[\s\-/_]+$/u, '').trim() ?? '';
  const rawDigits = match?.[2] ?? '';
  if (rawPrefix && rawDigits) {
    return {
      prefix: rawPrefix,
      finalDigits: toEnglishDigits(rawDigits),
    };
  }
  return {
    prefix: trimmed,
    finalDigits: toEnglishDigits(fallbackFinalDigits?.trim() ?? ''),
  };
}

export function normalizeReceiptExcelColumns(
  columns: readonly ReceiptColumnId[],
): ReceiptColumnId[] {
  const unique = Array.from(new Set(columns));
  const hasVehicle = unique.includes('vehicleNumber');
  const result: ReceiptColumnId[] = [];
  for (const column of unique) {
    if (hasVehicle && column === 'finalDigits') continue;
    if (column === 'totalAmount') continue;
    result.push(column);
    if (hasVehicle && column === 'vehicleNumber') {
      result.push('finalDigits');
    }
  }
  if (unique.includes('totalAmount')) {
    result.push('totalAmount');
  }
  return result;
}

function receiptExcelCellValue(receipt: ReceiptRecord, column: ReceiptColumnId): string | number {
  switch (column) {
    case 'receiptNumber':
      return toEnglishDigits(receipt.receiptNumber) || '—';
    case 'memberNumber':
      return toEnglishDigits(
        receipt.memberNumber || (receipt.billingType === 'GENERAL' ? '—' : receipt.bill.content.vehicle.id),
      ) || '—';
    case 'vehicleNumber': {
      if (receipt.billingType === 'GENERAL') return 'सामान्य बिल';
      const { prefix } = splitReceiptVehicleNumber(receipt.vehicleNumber, receipt.finalDigits);
      return prefix || '—';
    }
    case 'finalDigits': {
      if (receipt.billingType === 'GENERAL') return '—';
      const { finalDigits } = splitReceiptVehicleNumber(receipt.vehicleNumber, receipt.finalDigits);
      return finalDigits || '—';
    }
    case 'paymentDate':
      return formatReceiptDate(receipt.billingDate) || '—';
    case 'validUntil':
      return formatReceiptDate(receipt.validUntil) || '—';
    case 'paymentMethod':
      return receipt.paymentMethod || '—';
    case 'status':
      return STATUS_NEPALI_LABELS[receipt.status] ?? receipt.status;
    case 'totalAmount': {
      if (receipt.status === 'CANCELLED') return 0;
      return Number.isFinite(receipt.totalAmount) ? receipt.totalAmount : 0;
    }
    default:
      return receiptExportValue(receipt, column) || '—';
  }
}

function buildExportMetaPairs(
  fiscalYear: string,
  filterMeta?: ReceiptExportFilterMeta,
): ReportHeaderMetaPair[] {
  const pairs: ReportHeaderMetaPair[] = [];
  if (fiscalYear) {
    pairs.push({
      label: 'आर्थिक वर्ष',
      value: fiscalYear === 'all' ? 'सबै आर्थिक वर्ष' : toNepaliDigits(fiscalYear),
    });
  }
  if (filterMeta?.branch) {
    pairs.push({ label: 'शाखा', value: filterMeta.branch });
  }
  if (filterMeta?.user) {
    pairs.push({ label: 'प्रयोगकर्ता', value: filterMeta.user });
  }
  if (filterMeta?.status) {
    const statusLabel = STATUS_NEPALI_LABELS[filterMeta.status as ReceiptStatus] ?? filterMeta.status;
    pairs.push({ label: 'स्थिति', value: statusLabel });
  }
  if (filterMeta?.dateFrom || filterMeta?.dateTo) {
    const fromLabel = filterMeta.dateFrom ? toNepaliDigits(formatReceiptDate(filterMeta.dateFrom)) : 'सुरु';
    const toLabel = filterMeta.dateTo ? toNepaliDigits(formatReceiptDate(filterMeta.dateTo)) : 'हालसम्म';
    pairs.push({ label: 'भु. मिति', value: `${fromLabel} - ${toLabel}` });
  }
  if (filterMeta?.search) {
    pairs.push({ label: 'खोज', value: filterMeta.search });
  }
  return pairs;
}

export function createReceiptsExportTemplate(
  columns: ReceiptColumnId[],
  fiscalYear: string,
  organizationName: string = organizationConfig.nameNepali,
  filterMeta?: ReceiptExportFilterMeta,
): ReportExportTemplate<ReceiptRecord> {
  const orderedColumns = normalizeReceiptExcelColumns(columns);
  const metaPairs = buildExportMetaPairs(fiscalYear, filterMeta);
  const safeFiscalYearSlug = (fiscalYear || 'current').replaceAll('/', '-');
  const exportColumns: ReportExportColumn<ReceiptRecord>[] = [
    {
      id: 'serial',
      label: 'सि.नं.',
      width: 34,
      align: 'center',
      excelNumFmt: 'integer',
      pdfValue: (_r, i) => toNepaliDigits(i + 1),
      excelValue: (_r, i) => i + 1,
    },
    ...orderedColumns.map((column): ReportExportColumn<ReceiptRecord> => ({
      id: column,
      label: RECEIPT_EXPORT_HEADERS[column],
      width: EXCEL_COLUMN_WEIGHTS[column] ?? 60,
      align: column === 'totalAmount' ? 'right' : column === 'status' || column === 'finalDigits' ? 'center' : 'left',
      pdfValue: (receipt) => receiptExportValue(receipt, column),
      excelValue: (receipt) => receiptExcelCellValue(receipt, column),
    })),
  ];

  const hasTotalAmount = orderedColumns.includes('totalAmount');

  return {
    id: 'receipts-list',
    filename: `receipts-${safeFiscalYearSlug}`,
    sheetName: 'रसिद सूची',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'रसिद सूची',
      metaAlign: 'center',
      metaPairs: metaPairs.length > 0 ? metaPairs : undefined,
    },
    columns: exportColumns,
    totalsRow: hasTotalAmount
      ? (rows) => {
          const total = rows.reduce((sum, r) => {
            if (r.status === 'CANCELLED') return sum;
            return sum + (Number.isFinite(r.totalAmount) ? r.totalAmount : 0);
          }, 0);
          return {
            label: 'जम्मा',
            labelAlign: 'right',
            cells: {
              totalAmount: {
                pdfValue: formatCurrency(total),
                excelValue: total,
                align: 'right',
              },
            },
          };
        }
      : undefined,
    summaryFooter: (rows) => {
      const total = rows.reduce((sum, r) => {
        if (r.status === 'CANCELLED') return sum;
        return sum + (Number.isFinite(r.totalAmount) ? r.totalAmount : 0);
      }, 0);
      return [
        { label: `जम्मा रसिद: ${toNepaliDigits(rows.length)} वटा` },
        { label: 'कुल रकम', value: `रु ${formatCurrency(total)}` },
      ];
    },
  };
}

export const RECEIPT_EXPORT_HEADERS: Record<ReceiptColumnId, string> = {
  receiptNumber: 'रसिद नं.',
  memberNumber: 'सदस्य नं.',
  vehicleNumber: 'सवारी नं.',
  finalDigits: 'अन्तिम अङ्क',
  customer: 'सदस्य नाम',
  billingType: 'सदस्यता प्रकार',
  fiscalYear: 'आर्थिक वर्ष',
  paymentDate: 'भु. मिति',
  validUntil: 'भु. मिति सम्म',
  paymentMethod: 'भु. विधि',
  status: 'स्थिति',
  totalAmount: 'कुल रकम',
};

function exportOwnerName(receipt: ReceiptRecord): string {
  const vehicle = receipt.bill.content.vehicle;
  const owners = getReceiptVehicleOwners(
    receipt.customerName || vehicle.ownerName,
    receipt.billingType === 'MEMBERSHIP' ? vehicle.operatorName : '',
  );
  if (!owners.hasMultipleOwners) return owners.dhaniName || '—';
  return `संचालक: ${owners.sanchalakName}\nधनीको नाम: ${owners.dhaniName}`;
}

export function receiptExportValue(receipt: ReceiptRecord, column: ReceiptColumnId): string {
  switch (column) {
    case 'receiptNumber':
      return toNepaliDigits(receipt.receiptNumber);
    case 'memberNumber':
      return receipt.memberNumber || (receipt.billingType === 'GENERAL' ? '—' : receipt.bill.content.vehicle.id) || '—';
    case 'vehicleNumber':
      return receipt.billingType === 'GENERAL' ? 'सामान्य बिल' : receipt.vehicleNumber;
    case 'finalDigits':
      return toEnglishDigits(receipt.finalDigits);
    case 'customer':
      return exportOwnerName(receipt);
    case 'billingType':
      return receipt.billingType === 'GENERAL' ? 'सामान्य बिल' : 'सदस्यता बिल';
    case 'fiscalYear':
      return receipt.fiscalYear ? toNepaliDigits(receipt.fiscalYear) : '—';
    case 'paymentDate':
      return formatReceiptDate(receipt.billingDate);
    case 'validUntil':
      return formatReceiptDate(receipt.validUntil);
    case 'paymentMethod':
      return receipt.paymentMethod;
    case 'status':
      return receipt.status;
    case 'totalAmount':
      return toNepaliDigits((receipt.status === 'CANCELLED' ? 0 : receipt.totalAmount).toFixed(2));
  }
}

function escapeCsv(value: string): string {
  const safeValue = /^[=+\-@]/u.test(value) ? `'${value}` : value;
  return `"${safeValue.replaceAll('"', '""')}"`;
}

export function buildReceiptExportCsv(
  rows: ReceiptRecord[],
  columns: ReceiptColumnId[],
): string {
  return [
    columns.map((column) => escapeCsv(RECEIPT_EXPORT_HEADERS[column])).join(','),
    ...rows.map((receipt) => columns
      .map((column) => escapeCsv(receiptExportValue(receipt, column)))
      .join(',')),
  ].join('\r\n');
}
