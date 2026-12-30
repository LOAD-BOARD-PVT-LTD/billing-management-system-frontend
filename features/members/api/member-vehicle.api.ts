import { fetchRawVehicleResources } from '@/features/vehicle/api/vehicle-resource-stream.api';
import {
  extractEditableVehicleTags,
  selectLatestVehicleResource,
} from '@/features/billing/api/vehicle-resource.api';
import {
  tqmsVehicleDocumentSchema,
  type TqmsVehicleDocument,
} from '@/features/billing/schemas/tqms-vehicle-details.schema';
import {
  pickLatestDocumentByType,
  resolveCanonicalBsDate,
} from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';
import { logger } from '@/lib/observability/logger';

type JsonRecord = Record<string, unknown>;

export type VehicleDocumentPeriod = {
  startBs: string;
  startAd: string;
  expiryBs: string;
  expiryAd: string;
  company?: string;
  policyNumber?: string;
  policyType?: string;
  route?: string;
  documentId?: string;
  downloadUrl?: string;
};

export type VehicleCompliance = {
  insurance: VehicleDocumentPeriod;
  checkPass: VehicleDocumentPeriod;
  routePermit: VehicleDocumentPeriod;
  bluebook: VehicleDocumentPeriod;
};

export type MemberVehicleOwner = {
  name: string;
  type: string;
  phone: string;
  identityNumber: string;
  address: string;
};

export type MemberVehicleDetails = {
  vehicleId: string;
  vehicleResourceId?: string;
  vehicleNumber: string;
  previousVehicleIds?: string[];
  previousVehicleNumbers?: string[];
  tqmsVehicleType: string;
  tqmsVehicleTypeId: string;
  ownerType: string;
  branch: string;
  sanchalakName: string;
  sawariDhaniName: string;
  ownerCount: number;
  owners?: MemberVehicleOwner[];
  phone: string;
  email?: string;
  address: string;
  identityNumber: string;
  isDisplaced: boolean;
  displacedReason: string;
  displacedAt: string;
  displacedBy: string | null;
  tags?: string[];
  compliance: VehicleCompliance;
};

function asRecord(value: unknown): JsonRecord | null {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? parsed as JsonRecord
        : null;
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
}

function period(value: unknown, fallbackDoc?: TqmsVehicleDocument): VehicleDocumentPeriod {
  const record = asRecord(value);
  const docRecord = asRecord(fallbackDoc);
  const startAd = text(record?.StartAd ?? record?.startAd) || text(fallbackDoc?.Issued?.Ad);
  const expiryAd = text(record?.ExpiryAd ?? record?.expiryAd) || text(fallbackDoc?.Expires?.Ad);
  const startBs = resolveCanonicalBsDate(text(record?.StartBs ?? record?.startBs), startAd)
    || resolveCanonicalBsDate(text(fallbackDoc?.Issued?.Bs), text(fallbackDoc?.Issued?.Ad));
  const expiryBs = resolveCanonicalBsDate(text(record?.ExpiryBs ?? record?.expiryBs), expiryAd)
    || resolveCanonicalBsDate(text(fallbackDoc?.Expires?.Bs), text(fallbackDoc?.Expires?.Ad));
  const company = text(
    record?.Company
    ?? record?.company
    ?? record?.InsuranceCompany
    ?? record?.insuranceCompany
    ?? docRecord?.Company
    ?? docRecord?.company,
  );
  const policyNumber = text(record?.PolicyNumber ?? record?.policyNumber ?? docRecord?.PolicyNumber ?? docRecord?.policyNumber);
  const policyType = text(record?.PolicyType ?? record?.policyType ?? docRecord?.PolicyType ?? docRecord?.policyType);
  const route = text(record?.Route ?? record?.route ?? record?.RouteName ?? record?.routeName ?? docRecord?.Route ?? docRecord?.route);
  const documentId = text(record?.DocumentId ?? record?.documentId ?? fallbackDoc?.DocumentId);
  const downloadUrl = text(record?.DownloadUrl ?? record?.downloadUrl ?? fallbackDoc?.DownloadUrl);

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

function rows(value: unknown): unknown[] {
  if (typeof value === 'string') {
    try {
      return rows(JSON.parse(value) as unknown);
    } catch {
      throw new Error('Could not read VehicleResource list: invalid JSON.');
    }
  }
  if (Array.isArray(value)) return value.flatMap(rows);
  const record = asRecord(value);
  if (!record) throw new Error('Could not read VehicleResource list.');
  if (record.resource_name === 'VehicleResource' || record.resourceName === 'VehicleResource') return [record];
  for (const key of ['data', 'items', 'results', 'resources', 'records', 'result']) {
    if (record[key] !== undefined) return rows(record[key]);
  }
  if (record.inner_content || record.innerContent) return [record];
  return [];
}

const parsedMemberVehicleCache = new WeakMap<object, MemberVehicleDetails>();

export function parseMemberVehicleResource(value: unknown): MemberVehicleDetails {
  if (typeof value === 'object' && value !== null) {
    const cached = parsedMemberVehicleCache.get(value);
    if (cached) return cached;
  }
  const resource = asRecord(value);
  const content = asRecord(resource?.inner_content ?? resource?.innerContent);
  const externalContent = asRecord(resource?.external_content ?? resource?.externalContent);
  const reconciliationAudit = Array.isArray(externalContent?.reconciliationAudit)
    ? externalContent.reconciliationAudit.map(asRecord).filter((entry): entry is JsonRecord => entry !== null)
    : [];
  const changedFields = reconciliationAudit.flatMap((entry) => (
    Array.isArray(entry.changedFields)
      ? entry.changedFields.map(asRecord).filter((field): field is JsonRecord => field !== null)
      : []
  ));
  const previousVehicleIds = Array.from(new Set(changedFields
    .filter((field) => field.field === 'tqmsVehicleId')
    .map((field) => text(field.oldValue))
    .filter(Boolean)));
  const previousVehicleNumbers = Array.from(new Set(changedFields
    .filter((field) => field.field === 'vehicleNumber')
    .map((field) => text(field.oldValue))
    .filter(Boolean)));
  const metadata = {
    ...asRecord(content?.metadata),
    ...asRecord(externalContent?.metadata),
    ...asRecord(resource?.metadata),
    ...asRecord(content?.metadata),
  };
  const tagSources = [
    metadata.tags,
    content?.tags,
    content?.currentTags,
    content?.current_tags,
    resource?.currentTags,
    resource?.current_tags,
  ];
  const tags = Array.from(new Set(
    tagSources.flatMap((source) => (
      Array.isArray(source)
        ? source.filter((tag): tag is string => typeof tag === 'string').map((tag) => tag.trim()).filter(Boolean)
        : []
    )),
  ));
  const rawOwners = content?.Owners ?? content?.owners ?? resource?.Owners ?? resource?.owners;
  const owners = Array.isArray(rawOwners)
    ? rawOwners.map(asRecord).filter((owner): owner is JsonRecord => owner !== null)
    : [];
  const first = owners[0];
  const second = owners.length > 1 ? owners[1] : null;
  const mainOwner = owners.find((owner) => text(owner?.Type ?? owner?.type).toLocaleLowerCase() === 'main owner')
    ?? second
    ?? first;
  const normalizedOwners: MemberVehicleOwner[] = owners
    .map((owner) => ({
      name: text(owner.Name ?? owner.name),
      type: text(owner.Type ?? owner.type),
      phone: text(owner.Phone ?? owner.phone),
      identityNumber: text(
        owner.CitizenshipNumber
        ?? owner.citizenshipNumber
        ?? owner.IdentityNumber
        ?? owner.identityNumber
        ?? owner.IdentificationNumber
        ?? owner.identificationNumber,
      ),
      address: text(owner.Address ?? owner.address),
    }))
    .filter((owner) => Boolean(owner.name || owner.phone || owner.identityNumber));
  const topLevelBranches = [
    content?.SanghBranch,
    content?.sanghBranch,
    content?.sangh_branch,
    resource?.SanghBranch,
    resource?.sanghBranch,
    resource?.sangh_branch,
  ]
    .flatMap((entry) => (
      Array.isArray(entry) ? entry : [entry]
    ))
    .map(text)
    .filter(Boolean);
  const ownerBranches = owners
    .map((owner) => text(owner?.SanghBranch ?? owner?.sanghBranch ?? owner?.sangh_branch))
    .filter(Boolean);
  const branchNames = Array.from(new Set([...topLevelBranches, ...ownerBranches]));
  const compliance = asRecord(
    content?.Compliance
    ?? content?.compliance
    ?? resource?.Compliance
    ?? resource?.compliance,
  );
  const bluebook = compliance?.Bluebook
    ?? compliance?.BlueBook
    ?? compliance?.bluebook
    ?? compliance?.blueBook
    ?? content?.Bluebook
    ?? content?.BlueBook
    ?? content?.bluebook
    ?? content?.blueBook
    ?? resource?.Bluebook
    ?? resource?.BlueBook;
  const rawDocuments = content?.Documents
    ?? content?.documents
    ?? resource?.Documents
    ?? resource?.documents;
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
  const rawVehicleType = content?.VehicleType ?? content?.vehicleType;
  const vehicleTypeRecord = asRecord(rawVehicleType);
  const vehicleId = text(content?.VehicleId ?? content?.vehicleId);
  if (!resource || !content || !vehicleId) {
    throw new Error('VehicleResource is missing its billing vehicle ID or inner content.');
  }
  const parsedDetails: MemberVehicleDetails = {
    vehicleId,
    vehicleResourceId: text(resource.id),
    vehicleNumber: text(content?.VehicleNumber ?? content?.vehicleNumber),
    previousVehicleIds,
    previousVehicleNumbers,
    tqmsVehicleType: text(vehicleTypeRecord?.Name ?? vehicleTypeRecord?.name ?? rawVehicleType),
    tqmsVehicleTypeId: text(
      content?.VehicleTypeId
      ?? content?.VehicleTypeID
      ?? content?.TQMSVehicleTypeId
      ?? vehicleTypeRecord?.VehicleTypeId
      ?? vehicleTypeRecord?.vehicleTypeId
      ?? vehicleTypeRecord?.id,
    ),
    ownerType: text(mainOwner?.Type ?? mainOwner?.type),
    branch: branchNames.join(', '),
    sanchalakName: text(first?.Name ?? first?.name),
    sawariDhaniName: text(mainOwner?.Name ?? mainOwner?.name) || text(first?.Name ?? first?.name),
    ownerCount: owners.length,
    ...(normalizedOwners.length > 0 ? { owners: normalizedOwners } : {}),
    phone: text(mainOwner?.Phone ?? mainOwner?.phone) || text(first?.Phone ?? first?.phone),
    email: text(mainOwner?.Email ?? mainOwner?.email) || text(first?.Email ?? first?.email),
    address: text(mainOwner?.Address ?? mainOwner?.address) || text(first?.Address ?? first?.address),
    identityNumber: text(
      mainOwner?.CitizenshipNumber
      ?? mainOwner?.citizenshipNumber
      ?? mainOwner?.IdentityNumber
      ?? mainOwner?.identityNumber
      ?? mainOwner?.IdentificationNumber
      ?? mainOwner?.identificationNumber,
    ),
    isDisplaced: metadata.isDisplaced === true || tags.some((tag) => tag.toLocaleLowerCase() === 'displaced'),
    displacedReason: text(metadata.displacedReason),
    displacedAt: text(metadata.displacedAt),
    displacedBy: text(metadata.displacedBy) || null,
    tags: extractEditableVehicleTags(tags).allTags,
    compliance: {
      insurance: period(compliance?.Insurance ?? compliance?.insurance, insuranceDoc),
      checkPass: period(compliance?.CheckPass ?? compliance?.checkPass, checkPassDoc),
      routePermit: period(compliance?.RoutePermit ?? compliance?.routePermit, routePermitDoc),
      bluebook: period(bluebook, bluebookDoc),
    },
  };
  if (typeof value === 'object' && value !== null) {
    parsedMemberVehicleCache.set(value, parsedDetails);
  }
  return parsedDetails;
}

export function parseMemberVehicleDetails(payload: unknown): MemberVehicleDetails[] {
  const resourcesByVehicleId = new Map<string, unknown[]>();
  for (const resource of rows(payload)) {
    const root = asRecord(resource);
    const content = asRecord(root?.inner_content ?? root?.innerContent);
    const vehicleId = text(content?.VehicleId ?? content?.vehicleId);
    if (!vehicleId) continue;
    const resources = resourcesByVehicleId.get(vehicleId) ?? [];
    resources.push(resource);
    resourcesByVehicleId.set(vehicleId, resources);
  }

  const parsedVehicles: MemberVehicleDetails[] = [];
  let skippedCount = 0;
  let sampleError = '';
  for (const resources of resourcesByVehicleId.values()) {
    try {
      const latest = resources.length === 1 ? resources[0] : selectLatestVehicleResource(resources);
      if (!latest) continue;
      parsedVehicles.push(parseMemberVehicleResource(latest));
    } catch (error) {
      skippedCount += 1;
      if (!sampleError && error instanceof Error) {
        sampleError = error.message;
      }
    }
  }
  if (skippedCount > 0) {
    logger.warn('Skipped incomplete VehicleResource rows during list parsing', {
      skippedCount,
      totalCount: resourcesByVehicleId.size,
      sampleError,
    });
  }
  return parsedVehicles;
}

export async function fetchMemberVehicleDetails(signal?: AbortSignal): Promise<MemberVehicleDetails[]> {
  const payload = await fetchRawVehicleResources(signal);
  return parseMemberVehicleDetails(payload);
}
