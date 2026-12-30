import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import {
  tqmsVehicleDocumentSchema,
  type TqmsVehicleDocument,
} from '@/features/billing/schemas/tqms-vehicle-details.schema';
import type {
  MemberVehicleDetails,
  VehicleCompliance,
  VehicleDocumentPeriod,
} from '@/features/members/api/member-vehicle.api';
import type { ArrearsListRow, ArrearsView } from '@/features/vehicle/compliance/utils/arrears-list';
import {
  pickLatestDocumentByType,
  resolveCanonicalBsDate,
} from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import type { TqmsRegistryVehicle } from '@/features/vehicle/tqms/model/tqms-member-registry';
import { apiClient } from '@/lib/api/client';
import { endpoints, type QueryParamsRecord } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { asRecord, parseJsonIfString, type JsonRecord } from '@/lib/api/resource-utils';

export interface VehiclesProjectedPage {
  rows: TqmsRegistryVehicle[];
  total: number;
  page: number;
  pageSize: number;
}

export interface VehicleOwnerProjectedGroup {
  key: string;
  name: string;
  type: string;
  phone: string;
  identityNumber: string;
  address: string;
  vehicles: Array<{ vehicleId: string; vehicleNumber: string; tqmsVehicleType: string }>;
}

export interface VehicleOwnersProjectedPage {
  rows: VehicleOwnerProjectedGroup[];
  totalOwners: number;
  totalVehicles: number;
  page: number;
  pageSize: number;
}

export interface VehicleComplianceProjectedPage {
  rows: ArrearsListRow[];
  total: number;
  page: number;
  pageSize: number;
  view?: ArrearsView;
  vehicleTypes?: string[];
}

export interface VehiclesProjectedQueryParams extends QueryParamsRecord {
  page?: number;
  pageSize?: number;
  status?: string;
  branch?: string;
  search?: string;
  fields?: string;
}

export interface VehicleOwnersQueryParams extends QueryParamsRecord {
  page?: number;
  pageSize?: number;
  branch?: string;
  search?: string;
}

export interface VehicleComplianceQueryParams extends QueryParamsRecord {
  view?: ArrearsView;
  branch?: string;
  complianceStatus?: string;
  overdueAge?: string;
  phoneFilter?: string;
  vehicleType?: string;
  vehicleTypes?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: string;
  hydrateCompliance?: boolean;
  page?: number;
  pageSize?: number;
}

function readText(record: JsonRecord | null, keys: readonly string[], fallback = ''): string {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return fallback;
}

function readNumber(record: JsonRecord | null, keys: readonly string[], fallback = 0): number {
  if (!record) return fallback;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value.trim());
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return fallback;
}

function parseDocumentPeriod(raw: unknown, fallbackDoc?: TqmsVehicleDocument): VehicleDocumentPeriod {
  const rec = asRecord(parseJsonIfString(raw));
  const docRec = asRecord(fallbackDoc);
  const startAd = readText(rec, ['startAd', 'StartAd']) || readText(docRec?.Issued ? asRecord(docRec.Issued) : null, ['Ad', 'ad']);
  const expiryAd = readText(rec, ['expiryAd', 'ExpiryAd']) || readText(docRec?.Expires ? asRecord(docRec.Expires) : null, ['Ad', 'ad']);
  const startBs = resolveCanonicalBsDate(readText(rec, ['startBs', 'StartBs']), startAd)
    || resolveCanonicalBsDate(
      readText(docRec?.Issued ? asRecord(docRec.Issued) : null, ['Bs', 'bs']),
      startAd,
    );
  const expiryBs = resolveCanonicalBsDate(readText(rec, ['expiryBs', 'ExpiryBs']), expiryAd)
    || resolveCanonicalBsDate(
      readText(docRec?.Expires ? asRecord(docRec.Expires) : null, ['Bs', 'bs']),
      expiryAd,
    );
  const company = readText(rec, ['company', 'Company', 'insuranceCompany', 'InsuranceCompany'])
    || readText(docRec, ['Company', 'company', 'insuranceCompany']);
  const policyNumber = readText(rec, ['policyNumber', 'PolicyNumber']) || readText(docRec, ['PolicyNumber', 'policyNumber']);
  const policyType = readText(rec, ['policyType', 'PolicyType']) || readText(docRec, ['PolicyType', 'policyType']);
  const route = readText(rec, ['route', 'Route', 'routeName', 'RouteName']) || readText(docRec, ['Route', 'route']);
  const documentId = readText(rec, ['documentId', 'DocumentId']) || readText(docRec, ['DocumentId', 'documentId']);
  const downloadUrl = readText(rec, ['downloadUrl', 'DownloadUrl']) || readText(docRec, ['DownloadUrl', 'downloadUrl']);

  return {
    startBs,
    startAd,
    expiryBs,
    expiryAd,
    ...(company ? { company } : {}),
    ...(policyNumber ? { policyNumber } : {}),
    ...(policyType ? { policyType } : {}),
    ...(route ? { route } : {}),
    ...(documentId ? { documentId } : {}),
    ...(downloadUrl ? { downloadUrl } : {}),
  };
}

function normalizeProjectedDocStatus(raw: string): 'valid' | 'expired' | 'unknown' | undefined {
  const upper = raw.trim().toUpperCase();
  if (upper === 'VALID') return 'valid';
  if (upper === 'EXPIRED') return 'expired';
  if (upper === 'UNKNOWN') return 'unknown';
  return undefined;
}

function mergeFlatDocumentViewFields(
  compliance: VehicleCompliance,
  row: JsonRecord,
  view: ArrearsView | undefined,
  rowExpiryDate: string,
): VehicleCompliance {
  const flatCompany = readText(row, ['insuranceCompany', 'InsuranceCompany', 'company', 'Company', 'insurer']);
  const flatPolicyNumber = readText(row, ['policyNumber', 'PolicyNumber']);
  const flatPolicyType = readText(row, ['policyType', 'PolicyType']);
  const flatRoute = readText(row, ['route', 'Route', 'routeName', 'RouteName']);

  let next = compliance;
  if (flatCompany || flatPolicyNumber || flatPolicyType) {
    next = {
      ...next,
      insurance: {
        ...next.insurance,
        ...(next.insurance.company || flatCompany ? { company: next.insurance.company || flatCompany } : {}),
        ...(next.insurance.policyNumber || flatPolicyNumber ? { policyNumber: next.insurance.policyNumber || flatPolicyNumber } : {}),
        ...(next.insurance.policyType || flatPolicyType ? { policyType: next.insurance.policyType || flatPolicyType } : {}),
      },
    };
  }
  if (flatRoute) {
    next = {
      ...next,
      routePermit: {
        ...next.routePermit,
        route: next.routePermit.route || flatRoute,
      },
    };
  }

  if (view !== 'insurance' && view !== 'bluebook' && view !== 'checkPass' && view !== 'routePermit') {
    return next;
  }
  const current = next[view];
  const flatStartAd = readText(row, ['startAd', 'StartAd', 'issuedAd', 'IssuedAd']);
  const flatStartBs = resolveCanonicalBsDate(
    readText(row, ['startBs', 'StartBs', 'issuedBs', 'IssuedBs', 'startDate', 'issuedDate', 'documentStartDate']),
    flatStartAd,
  );
  const flatExpiryAd = readText(row, ['expiryAd', 'ExpiryAd']);
  const flatExpiryBs = resolveCanonicalBsDate(
    readText(row, ['expiryBs', 'ExpiryBs', 'documentExpiryDate']) || rowExpiryDate,
    flatExpiryAd,
  );
  const flatDownloadUrl = readText(row, ['downloadUrl', 'DownloadUrl', 'documentUrl']);

  return {
    ...next,
    [view]: {
      ...current,
      startBs: current.startBs || flatStartBs,
      startAd: current.startAd || flatStartAd,
      expiryBs: current.expiryBs || flatExpiryBs,
      expiryAd: current.expiryAd || flatExpiryAd,
      ...(current.downloadUrl || flatDownloadUrl ? { downloadUrl: current.downloadUrl || flatDownloadUrl } : {}),
    },
  };
}

export function normalizeVehiclesListPayload(
  payload: unknown,
  params?: VehiclesProjectedQueryParams,
): VehiclesProjectedPage | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const rawRows = data.rows ?? data.items ?? root.rows;
  if (!Array.isArray(rawRows) || typeof data.total !== 'number') return null;

  const rows: TqmsRegistryVehicle[] = rawRows
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((row) => ({
      id: readText(row, ['id', 'vehicleId']),
      vehicleId: readText(row, ['vehicleId', 'id']),
      vehicleNumber: readText(row, ['vehicleNumber'], '—'),
      normalizedVehicleNumber: readText(row, ['normalizedVehicleNumber', 'vehicleNumber']),
      vehicleType: readText(row, ['vehicleType'], '—'),
      vehicleOwnerName: readText(row, ['ownerName', 'vehicleOwnerName'], '—'),
      operatorName: readText(row, ['operatorName']) || null,
      phone: readText(row, ['phone']),
      branch: readText(row, ['branch', 'sanghBranch']),
      status: readText(row, ['status'], 'ACTIVE'),
      address: readText(row, ['address']),
      citizenshipNumber: readText(row, ['citizenshipNumber']),
      isDummyPhoneUsed: Boolean(row.isDummyPhoneUsed),
    }));

  return {
    rows,
    total: data.total,
    page: readNumber(data, ['page'], params?.page ?? 1),
    pageSize: readNumber(data, ['pageSize', 'page_size'], params?.pageSize ?? 50),
  };
}

export function normalizeVehicleOwnersPayload(
  payload: unknown,
  params?: VehicleOwnersQueryParams,
): VehicleOwnersProjectedPage | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const rawRows = data.rows ?? data.items ?? root.rows;
  if (!Array.isArray(rawRows)) return null;

  const totalOwners = readNumber(data, ['totalOwners', 'total'], rawRows.length);
  const rows: VehicleOwnerProjectedGroup[] = rawRows
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((row, idx) => {
      const name = readText(row, ['name'], '—');
      const rawVehicles = Array.isArray(row.vehicles) ? row.vehicles : [];
      return {
        key: readText(row, ['ownerKey', 'key'], `${name}-${idx}`),
        name,
        type: readText(row, ['ownerType', 'type']),
        phone: readText(row, ['phone']),
        identityNumber: readText(row, ['identityNumber']),
        address: readText(row, ['address']),
        vehicles: rawVehicles
          .map((v) => asRecord(v))
          .filter((v): v is JsonRecord => v !== null)
          .map((v) => ({
            vehicleId: readText(v, ['vehicleId', 'id']),
            vehicleNumber: readText(v, ['vehicleNumber']),
            tqmsVehicleType: readText(v, ['tqmsVehicleType', 'vehicleType']),
          })),
      };
    });

  return {
    rows,
    totalOwners,
    totalVehicles: readNumber(data, ['totalVehicles'], totalOwners),
    page: readNumber(data, ['page'], params?.page ?? 1),
    pageSize: readNumber(data, ['pageSize', 'page_size'], params?.pageSize ?? 50),
  };
}

function extractProjectedVehicleTypes(data: JsonRecord): string[] {
  const filterOptions = asRecord(parseJsonIfString(data.filterOptions ?? data.filter_options));
  const rawLists = [
    filterOptions?.vehicleTypes,
    filterOptions?.vehicle_types,
    data.vehicleTypes,
    data.vehicle_types,
  ];
  const seen = new Set<string>();
  const collected: string[] = [];

  for (const list of rawLists) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      let label = '';
      if (typeof entry === 'string') {
        label = entry.trim();
      } else {
        const record = asRecord(parseJsonIfString(entry));
        label = readText(record, ['name', 'label', 'vehicleType', 'vehicle_type', 'value']);
      }
      if (!label || label === '-' || label === '—') continue;
      const key = label.replace(/\s+/gu, ' ').toLocaleLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      collected.push(label);
    }
  }

  return collected;
}

export function normalizeVehicleCompliancePayload(
  payload: unknown,
  params?: VehicleComplianceQueryParams,
): VehicleComplianceProjectedPage | null {
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const data = asRecord(parseJsonIfString(root.data ?? root.Data)) ?? root;
  const rawRows = data.rows ?? data.items ?? root.rows;
  if (!Array.isArray(rawRows) || typeof data.total !== 'number') return null;
  const projectedVehicleTypes = extractProjectedVehicleTypes(data);

  const rows: ArrearsListRow[] = rawRows
    .map((entry) => asRecord(entry))
    .filter((entry): entry is JsonRecord => entry !== null)
    .map((row) => {
      const latestBillRec = asRecord(parseJsonIfString(
        row.latestReceipt ?? row.latestBill ?? row.lastReceipt ?? row.lastBill,
      ));
      const rawOwners = row.owners ?? row.Owners;
      const resolvedOwners = Array.isArray(rawOwners) && rawOwners.length > 0
        ? resolveTqmsVehicleOwners(rawOwners)
        : null;

      const vehicleId = readText(row, ['vehicleId', 'tqmsVehicleId', 'vehicle_id', 'VehicleId', 'id']);
      const vehicleNumber = readText(row, ['vehicleNumber', 'vehicle_number', 'VehicleNumber', 'NormalizedVehicleNumber']);
      const vehicleType = readText(row, ['vehicleType', 'vehicle_type', 'VehicleType', 'tqmsVehicleType', 'category', 'vehicleCategory']);
      const ownerName = readText(row, ['ownerName', 'owner_name', 'sawariDhaniName', 'dhaniName', 'customerName'])
        || resolvedOwners?.ownerName
        || '—';
      const operatorName = readText(row, ['operatorName', 'operator_name', 'sanchalakName'])
        || resolvedOwners?.operatorName
        || '';
      const phone = readText(row, ['phone', 'ownerPhone', 'phoneNumber', 'smsPhone', 'mobile'])
        || resolvedOwners?.phone
        || '';
      const address = readText(row, ['address', 'ownerAddress'])
        || resolvedOwners?.ownerAddress
        || '';
      const branch = readText(row, ['branch', 'branchName', 'sanghBranch'])
        || resolvedOwners?.branch
        || '';
      const receiptId = readText(row, ['receiptId', 'billId', 'lastReceiptId', 'lastBillId'])
        || readText(latestBillRec, ['id', 'receiptId', 'billId']);
      const receiptNumber = readText(row, ['receiptNumber', 'lastReceiptNumber', 'lastBillNumber', 'billNumber', 'receipt_number'])
        || readText(latestBillRec, ['receiptNumber', 'billNumber', 'receipt_number']);
      const billingDate = readText(row, ['billingDate', 'lastBillingDate', 'lastBillDate', 'paymentDate', 'billing_date'])
        || readText(latestBillRec, ['billingDate', 'paymentDate', 'billing_date', 'createdAt']);
      const expiryDate = readText(row, ['expiryDate', 'validUntil', 'periodEnd', 'dueDate', 'expiry_date'])
        || readText(latestBillRec, ['expiryDate', 'validUntil', 'periodEnd', 'dueDate', 'expiry_date']);
      const fiscalYear = readText(row, ['fiscalYear', 'fiscal_year'])
        || readText(latestBillRec, ['fiscalYear', 'fiscal_year']);
      const rawTotalAmount = readNumber(row, ['totalAmount', 'amount', 'lastAmount'], Number.NaN);
      const nestedTotalAmount = readNumber(latestBillRec, ['totalAmount', 'amount', 'total'], Number.NaN);
      const totalAmount = Number.isFinite(rawTotalAmount)
        ? rawTotalAmount
        : Number.isFinite(nestedTotalAmount)
          ? nestedTotalAmount
          : undefined;
      const rawOverdueDays = readNumber(row, ['overdueDays', 'overdue_days'], Number.NaN);
      const overdueDays = Number.isFinite(rawOverdueDays) ? rawOverdueDays : undefined;

      const complianceRec = asRecord(parseJsonIfString(row.compliance ?? row.Compliance));
      const rawDocuments = row.documents ?? row.Documents ?? row.vehicleDocuments ?? row.VehicleDocuments;
      const parsedDocuments: TqmsVehicleDocument[] = Array.isArray(rawDocuments)
        ? rawDocuments.flatMap((entry) => {
            const parsed = tqmsVehicleDocumentSchema.safeParse(entry);
            return parsed.success ? [parsed.data] : [];
          })
        : [];
      const insuranceDoc = pickLatestDocumentByType(parsedDocuments, 'INSURANCE_POLICY');
      const checkPassDoc = pickLatestDocumentByType(parsedDocuments, 'CHECK_PASS');
      const routePermitDoc = pickLatestDocumentByType(parsedDocuments, 'ROUTE_PERMIT');
      const bluebookDoc = pickLatestDocumentByType(parsedDocuments, 'BLUEBOOK');

      const hasDocumentViewFields = params?.view === 'insurance'
        || params?.view === 'bluebook'
        || params?.view === 'checkPass'
        || params?.view === 'routePermit'
        || Boolean(readText(row, ['insuranceCompany', 'InsuranceCompany', 'company', 'Company', 'route', 'Route', 'routeName', 'RouteName']));
      const documentStatus = normalizeProjectedDocStatus(
        readText(row, ['complianceStatus', 'documentStatus', 'status']),
      );
      const complianceHydrated = (
        row.complianceHydrated === true
        || row.compliance_hydrated === true
        || row.documentChecked === true
        || row.document_checked === true
      );
      const vehicleSummary: MemberVehicleDetails | undefined = (
        complianceRec || parsedDocuments.length > 0 || hasDocumentViewFields
      )
        ? {
            vehicleId,
            vehicleNumber,
            tqmsVehicleType: vehicleType,
            tqmsVehicleTypeId: '',
            ownerType: '',
            branch,
            sanchalakName: operatorName || ownerName,
            sawariDhaniName: ownerName,
            ownerCount: Array.isArray(rawOwners) && rawOwners.length > 0 ? rawOwners.length : 1,
            phone,
            address,
            identityNumber: '',
            isDisplaced: false,
            displacedReason: '',
            displacedAt: '',
            displacedBy: null,
            compliance: mergeFlatDocumentViewFields({
              insurance: parseDocumentPeriod(
                complianceRec?.insurance ?? complianceRec?.Insurance,
                insuranceDoc,
              ),
              checkPass: parseDocumentPeriod(
                complianceRec?.checkPass ?? complianceRec?.CheckPass,
                checkPassDoc,
              ),
              routePermit: parseDocumentPeriod(
                complianceRec?.routePermit ?? complianceRec?.RoutePermit,
                routePermitDoc,
              ),
              bluebook: parseDocumentPeriod(
                complianceRec?.bluebook
                ?? complianceRec?.Bluebook
                ?? complianceRec?.BlueBook
                ?? row.Bluebook
                ?? row.BlueBook,
                bluebookDoc,
              ),
            }, row, params?.view, expiryDate),
          }
        : undefined;

      return {
        key: readText(row, ['key', 'id'], vehicleId || vehicleNumber),
        vehicleId,
        vehicleNumber,
        vehicleType,
        ownerName,
        operatorName,
        phone,
        address,
        branch,
        ...(receiptId ? { receiptId } : {}),
        receiptNumber,
        billingDate,
        expiryDate,
        ...(fiscalYear ? { fiscalYear } : {}),
        ...(totalAmount !== undefined ? { totalAmount } : {}),
        ...(overdueDays !== undefined ? { overdueDays } : {}),
        ...(documentStatus ? { documentStatus } : {}),
        ...(complianceHydrated ? { complianceHydrated: true } : {}),
        raw: row,
        vehicle: vehicleSummary,
      };
    });

  return {
    rows,
    total: data.total,
    page: readNumber(data, ['page'], params?.page ?? 1),
    pageSize: readNumber(data, ['pageSize', 'page_size'], params?.pageSize ?? 50),
    ...(params?.view ? { view: params.view } : {}),
    ...(projectedVehicleTypes.length > 0 ? { vehicleTypes: projectedVehicleTypes } : {}),
  };
}

async function getProjectedOrNull<T>(
  path: string,
  normalizer: (payload: unknown) => T | null,
  signal?: AbortSignal,
): Promise<T | null> {
  try {
    const payload = await apiClient.get<unknown>(path, { signal });
    return normalizer(payload);
  } catch (error) {
    if (isApiError(error) && (error.status === 404 || error.status === 405 || error.status === 501)) {
      return null;
    }
    if (error instanceof Error && /Request failed \((?:404|405|501)\)/iu.test(error.message)) {
      return null;
    }
    throw error;
  }
}

export function fetchVehiclesList(
  params: VehiclesProjectedQueryParams = {},
  signal?: AbortSignal,
): Promise<VehiclesProjectedPage | null> {
  return getProjectedOrNull(
    endpoints.vehicles.list({ fields: 'compact', ...params }),
    (payload) => normalizeVehiclesListPayload(payload, params),
    signal,
  );
}

export function fetchVehicleOwnersList(
  params: VehicleOwnersQueryParams = {},
  signal?: AbortSignal,
): Promise<VehicleOwnersProjectedPage | null> {
  return getProjectedOrNull(
    endpoints.vehicles.owners(params),
    (payload) => normalizeVehicleOwnersPayload(payload, params),
    signal,
  );
}

export function fetchVehicleComplianceArrears(
  params: VehicleComplianceQueryParams = {},
  signal?: AbortSignal,
): Promise<VehicleComplianceProjectedPage | null> {
  return getProjectedOrNull(
    endpoints.vehicles.complianceArrears(params),
    (payload) => normalizeVehicleCompliancePayload(payload, params),
    signal,
  );
}

export async function fetchVehicleResourceById(
  vehicleResourceId: string | number,
  signal?: AbortSignal,
): Promise<unknown> {
  return apiClient.get<unknown>(endpoints.resources.vehicle.read(vehicleResourceId), { signal });
}
