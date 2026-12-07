import type { TqmsVehicleDetails } from '@/features/billing/schemas/tqms-vehicle-details.schema';
import type {
  MemberVehicleDetails,
  VehicleCompliance,
  VehicleDocumentPeriod,
} from '@/features/members/api/member-vehicle.api';
import {
  getReceiptVehicleOwners,
  type ReceiptOwnerDisplayLine,
} from '@/features/receipts/utils/receipt-owners';
import { normalizeComplianceDate } from '@/features/vehicle/compliance/utils/arrears-filters';
import type { ArrearsListRow } from '@/features/vehicle/compliance/utils/arrears-list';
import {
  formatTqmsDateToBs,
  parseTqmsDateToGregorian,
  resolveCanonicalBsDate,
} from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { getOptionalTqmsUrl } from '@/lib/config/tqms';
import { toEnglishDigits, toNepaliDigits } from '@/utils/numbers';

export type ArrearsSortColumn =
  | 'vehicleNumber'
  | 'ownerName'
  | 'receiptNumber'
  | 'billingDate'
  | 'expiryDate';

export type ArrearsSortDirection = 'asc' | 'desc';

export type DocumentViewKey = 'insurance' | 'bluebook' | 'checkPass' | 'routePermit';
export type DocumentComplianceStatus = 'valid' | 'expired' | 'unknown';

export const DOCUMENT_STATUS_LABELS: Record<DocumentComplianceStatus, string> = {
  valid: 'वैध',
  expired: 'म्याद सकियो',
  unknown: 'अज्ञात',
};

export function resolveDocumentPeriodForRow(
  row: Pick<ArrearsListRow, 'vehicle' | 'expiryDate'>,
  view: DocumentViewKey,
): VehicleDocumentPeriod | null {
  const period = row.vehicle?.compliance?.[view];
  if (period) {
    if (!period.expiryBs && !period.expiryAd && row.expiryDate) {
      return {
        ...period,
        expiryBs: row.expiryDate,
      };
    }
    return period;
  }
  if (row.expiryDate?.trim()) {
    return {
      startBs: '',
      startAd: '',
      expiryBs: row.expiryDate.trim(),
      expiryAd: '',
    };
  }
  return null;
}

export function getDocumentComplianceStatus(
  period: VehicleDocumentPeriod | null | undefined,
  rawStatus?: DocumentComplianceStatus,
  currentDate?: Date,
): DocumentComplianceStatus {
  const expiry =
    parseTqmsDateToGregorian(period?.expiryAd) ??
    parseTqmsDateToGregorian(period?.expiryBs);

  if (!expiry) {
    return rawStatus ?? 'unknown';
  }

  const today = currentDate ? new Date(currentDate) : new Date();
  today.setHours(0, 0, 0, 0);
  expiry.setHours(0, 0, 0, 0);
  return expiry < today ? 'expired' : 'valid';
}

export function getDocumentDetailColumnMeta(view: DocumentViewKey): {
  header: string;
  key: 'company' | 'startDate' | 'route';
} {
  if (view === 'insurance') {
    return { header: 'बीमा कम्पनी', key: 'company' };
  }
  if (view === 'routePermit') {
    return { header: 'रुट', key: 'route' };
  }
  return { header: 'जारी मिति', key: 'startDate' };
}

export function resolveDocumentDownloadUrl(
  rawUrl: string | null | undefined,
): string | undefined {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed || trimmed.startsWith('//')) {
    return undefined;
  }
  if (/^https?:\/\//iu.test(trimmed)) {
    return trimmed;
  }
  return getOptionalTqmsUrl(trimmed) ?? undefined;
}

export function getDocumentDetailDisplay(
  period: VehicleDocumentPeriod | null | undefined,
  view: DocumentViewKey,
): {
  primary: string;
  secondary?: string;
  downloadUrl?: string;
} {
  const downloadUrl = resolveDocumentDownloadUrl(period?.downloadUrl);
  if (view === 'insurance') {
    const company = period?.company?.trim() || '—';
    const secondary = [period?.policyType?.trim(), period?.policyNumber?.trim()]
      .filter(Boolean)
      .join(' • ');
    return {
      primary: company,
      secondary: secondary || undefined,
      downloadUrl,
    };
  }
  if (view === 'routePermit') {
    const startDisplay = formatArrearsDateBs(period?.startBs || period?.startAd);
    return {
      primary: period?.route?.trim() || '—',
      ...(startDisplay !== '—' ? { secondary: `जारी: ${startDisplay}` } : {}),
      downloadUrl,
    };
  }
  return {
    primary: formatArrearsDateBs(period?.startBs || period?.startAd),
    downloadUrl,
  };
}

type RawTqmsCompliancePeriod = {
  StartBs?: string | number | null;
  StartAd?: string | number | null;
  ExpiryBs?: string | number | null;
  ExpiryAd?: string | number | null;
  DownloadUrl?: string | null;
  Company?: string | null;
  PolicyNumber?: string | null;
  PolicyType?: string | null;
  Route?: string | null;
} | null | undefined;

function trimmedText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function toVehicleDocumentPeriod(raw: RawTqmsCompliancePeriod): VehicleDocumentPeriod {
  const startAd = trimmedText(raw?.StartAd);
  const expiryAd = trimmedText(raw?.ExpiryAd);
  const startBs = resolveCanonicalBsDate(raw?.StartBs, startAd);
  const expiryBs = resolveCanonicalBsDate(raw?.ExpiryBs, expiryAd);
  const company = trimmedText(raw?.Company);
  const policyNumber = trimmedText(raw?.PolicyNumber);
  const policyType = trimmedText(raw?.PolicyType);
  const route = trimmedText(raw?.Route);
  const downloadUrl = trimmedText(raw?.DownloadUrl);

  return {
    startBs,
    startAd,
    expiryBs,
    expiryAd,
    ...(company ? { company } : {}),
    ...(policyNumber ? { policyNumber } : {}),
    ...(policyType ? { policyType } : {}),
    ...(route ? { route } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

function combineDocumentPeriods(
  existing: VehicleDocumentPeriod | undefined,
  live: VehicleDocumentPeriod,
): VehicleDocumentPeriod {
  const company = live.company || existing?.company || '';
  const policyNumber = live.policyNumber || existing?.policyNumber || '';
  const policyType = live.policyType || existing?.policyType || '';
  const route = live.route || existing?.route || '';
  const downloadUrl = live.downloadUrl || existing?.downloadUrl || '';
  const documentId = live.documentId || existing?.documentId || '';

  return {
    startBs: live.startBs || existing?.startBs || '',
    startAd: live.startAd || existing?.startAd || '',
    expiryBs: live.expiryBs || existing?.expiryBs || '',
    expiryAd: live.expiryAd || existing?.expiryAd || '',
    ...(company ? { company } : {}),
    ...(policyNumber ? { policyNumber } : {}),
    ...(policyType ? { policyType } : {}),
    ...(route ? { route } : {}),
    ...(documentId ? { documentId } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

export function tqmsDetailsToVehicleCompliance(
  details: TqmsVehicleDetails,
): VehicleCompliance {
  const compliance = details.Compliance;
  return {
    insurance: toVehicleDocumentPeriod(compliance?.Insurance),
    checkPass: toVehicleDocumentPeriod(compliance?.CheckPass),
    routePermit: toVehicleDocumentPeriod(compliance?.RoutePermit),
    bluebook: toVehicleDocumentPeriod(
      compliance?.Bluebook
      ?? compliance?.BlueBook
      ?? details.Bluebook
      ?? details.BlueBook,
    ),
  };
}

export function hasSufficientDocumentCompliance(
  row: Pick<ArrearsListRow, 'vehicle' | 'expiryDate' | 'complianceHydrated'>,
  view: DocumentViewKey,
): boolean {
  if (row.complianceHydrated) {
    return true;
  }
  const period = resolveDocumentPeriodForRow(row, view);
  if (!period || (!period.expiryBs.trim() && !period.expiryAd.trim())) {
    return false;
  }
  if (view === 'insurance') {
    return Boolean(period.company?.trim());
  }
  if (view === 'routePermit') {
    return Boolean(period.route?.trim());
  }
  return Boolean(period.startBs.trim() || period.startAd.trim());
}

export function mergeArrearsRowWithTqmsDetails(
  row: ArrearsListRow,
  view: DocumentViewKey,
  details: TqmsVehicleDetails | null | undefined,
  currentDate?: Date,
): ArrearsListRow {
  if (!details) return row;

  const tqmsCompliance = tqmsDetailsToVehicleCompliance(details);
  const existingCompliance = row.vehicle?.compliance;
  const mergedCompliance: VehicleCompliance = {
    insurance: combineDocumentPeriods(existingCompliance?.insurance, tqmsCompliance.insurance),
    checkPass: combineDocumentPeriods(existingCompliance?.checkPass, tqmsCompliance.checkPass),
    routePermit: combineDocumentPeriods(existingCompliance?.routePermit, tqmsCompliance.routePermit),
    bluebook: combineDocumentPeriods(existingCompliance?.bluebook, tqmsCompliance.bluebook),
  };

  const nextVehicle: MemberVehicleDetails = row.vehicle
    ? {
        ...row.vehicle,
        compliance: mergedCompliance,
      }
    : {
        vehicleId: row.vehicleId || trimmedText(details.VehicleId),
        vehicleNumber: row.vehicleNumber || trimmedText(details.VehicleNumber),
        tqmsVehicleType: row.vehicleType,
        tqmsVehicleTypeId: '',
        ownerType: '',
        branch: row.branch ?? '',
        sanchalakName: row.operatorName || row.ownerName,
        sawariDhaniName: row.ownerName,
        ownerCount: 1,
        phone: row.phone,
        address: row.address ?? '',
        identityNumber: '',
        isDisplaced: false,
        displacedReason: '',
        displacedAt: '',
        displacedBy: null,
        compliance: mergedCompliance,
      };

  const activePeriod = mergedCompliance[view];
  const nextExpiry = activePeriod.expiryBs || activePeriod.expiryAd || row.expiryDate;
  const nextStatus = getDocumentComplianceStatus(activePeriod, undefined, currentDate);

  return {
    ...row,
    expiryDate: nextExpiry,
    documentStatus: nextStatus,
    vehicle: nextVehicle,
  };
}

/**
 * Formats multiple/single vehicle owners matching system receipt multi-owner conventions:
 * - Multiple distinct owners: "संचालक: <sanchalak>" and "धनीको नाम: <dhani>"
 * - Single owner: "संचालक: <dhani>"
 */
export function getArrearsOwnerDisplayLines(
  ownerName: string | null | undefined,
  operatorName: string | null | undefined,
): ReceiptOwnerDisplayLine[] {
  const owners = getReceiptVehicleOwners(ownerName, operatorName);
  if (owners.hasMultipleOwners) {
    return [
      { label: 'संचालक:', name: owners.sanchalakName, suffix: '' },
      { label: 'धनीको नाम:', name: owners.dhaniName, suffix: '' },
    ];
  }
  if (owners.dhaniName) {
    return [
      { label: 'संचालक:', name: owners.dhaniName, suffix: '' },
    ];
  }
  return [{ label: '', name: '—', suffix: '' }];
}

/**
 * Formats BS/AD date values into hyphenated Nepali BS format (e.g. "२०८३-०५-२२").
 */
export function formatArrearsDateBs(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') {
    return '—';
  }
  return formatTqmsDateToBs(trimmed, trimmed, {
    separator: '-',
    nepaliDigits: true,
    fallback: toNepaliDigits(trimmed.replaceAll('/', '-')),
  });
}

/**
 * Renders receipt / bill numbers using Nepali digits (e.g. "1.90" -> "१.९०").
 */
export function formatArrearsReceiptNumber(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || trimmed === '—' || trimmed === '-') {
    return '—';
  }
  return toNepaliDigits(trimmed);
}

export function sortArrearsRows(
  rows: readonly ArrearsListRow[],
  sortColumn: ArrearsSortColumn,
  sortDirection: ArrearsSortDirection,
): ArrearsListRow[] {
  const factor = sortDirection === 'desc' ? -1 : 1;

  return [...rows].sort((left, right) => {
    let comparison = 0;

    if (sortColumn === 'vehicleNumber') {
      comparison = left.vehicleNumber.localeCompare(right.vehicleNumber, 'en', {
        numeric: true,
        sensitivity: 'base',
      });
    } else if (sortColumn === 'ownerName') {
      const leftName = getArrearsOwnerDisplayLines(left.ownerName, left.operatorName)[0]?.name ?? '';
      const rightName = getArrearsOwnerDisplayLines(right.ownerName, right.operatorName)[0]?.name ?? '';
      comparison = leftName.localeCompare(rightName, 'ne', { sensitivity: 'base' });
    } else if (sortColumn === 'receiptNumber') {
      const leftReceipt = toEnglishDigits(left.receiptNumber.trim());
      const rightReceipt = toEnglishDigits(right.receiptNumber.trim());
      comparison = leftReceipt.localeCompare(rightReceipt, 'en', {
        numeric: true,
        sensitivity: 'base',
      });
    } else if (sortColumn === 'billingDate') {
      const leftDate = normalizeComplianceDate(left.billingDate) || left.billingDate.trim();
      const rightDate = normalizeComplianceDate(right.billingDate) || right.billingDate.trim();
      comparison = leftDate.localeCompare(rightDate);
    } else if (sortColumn === 'expiryDate') {
      const leftDate = normalizeComplianceDate(left.expiryDate);
      const rightDate = normalizeComplianceDate(right.expiryDate);
      if (!leftDate && rightDate) return 1;
      if (leftDate && !rightDate) return -1;
      comparison = leftDate.localeCompare(rightDate);
    }

    if (comparison !== 0) {
      return comparison * factor;
    }

    return left.vehicleNumber.localeCompare(right.vehicleNumber, 'en', {
      numeric: true,
      sensitivity: 'base',
    });
  });
}

export function collectArrearsVehicleTypeOptions(sources: {
  tqmsVehicleTypes?: readonly { name?: string | null }[];
  projectedVehicleTypes?: readonly string[];
  rows?: readonly Pick<ArrearsListRow, 'vehicleType'>[];
  legacyVehicles?: readonly { tqmsVehicleType?: string | null }[];
  selectedVehicleType?: string;
}): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  const register = (raw: string | null | undefined) => {
    const trimmed = raw?.trim() ?? '';
    if (!trimmed || trimmed === '-' || trimmed === '—') return;
    const key = trimmed.replace(/\s+/gu, ' ').toLocaleLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    collected.push(trimmed);
  };

  for (const type of sources.projectedVehicleTypes ?? []) register(type);
  for (const item of sources.tqmsVehicleTypes ?? []) register(item.name);
  for (const row of sources.rows ?? []) register(row.vehicleType);
  for (const vehicle of sources.legacyVehicles ?? []) register(vehicle.tqmsVehicleType);
  if (sources.selectedVehicleType && sources.selectedVehicleType !== 'all') {
    register(sources.selectedVehicleType);
  }

  return collected.sort((left, right) => left.localeCompare(right, 'ne'));
}
