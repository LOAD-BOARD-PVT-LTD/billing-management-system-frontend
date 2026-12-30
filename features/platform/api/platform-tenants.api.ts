import { apiClient } from '@/lib/api/client';
import { endpoints } from '@/lib/api/endpoints';
import { isApiError } from '@/lib/api/errors';
import { buildApiUrl } from '@/lib/api/request';
import { asRecord, parseJsonIfString, unwrapResourceRows } from '@/lib/api/resource-utils';
import { fetchPermissionCatalog } from '@/features/permissions/api/permission-resource.api';
import { fetchTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/api/tqms-vehicle-type.api';
import { uploadTenantSanghLogo } from '@/features/platform/api/platform-logo.api';
import { normalizePlatformOverviewPayload } from '@/features/platform/api/platform-overview.api';
import { slugifyTenantId } from '@/features/platform/utils/platform-access';
import {
  formatNepaliFiscalYearLabel,
  getFiscalYearBsRange,
  getFiscalYearInputDateRange,
  getNepaliFiscalYear,
  parseFiscalYear,
} from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export interface OnboardingContactBranch {
  name: string;
  phones: string;
}

export interface OnboardingFeeHeadInput {
  code: string;
  name: string;
  displayOrder?: number;
}

export interface OnboardingVehicleCategoryInput {
  categoryName: string;
  vehicleTypes: string[];
}

export interface OnboardSanghTenantInput {
  sanghBranch: string;
  sanghCode: string;
  organizationName: string;
  englishName?: string;
  registrationNumber?: string;
  panNumber?: string;
  contactPerson?: string;
  email?: string;
  phoneNumber?: string;
  hotlineNumber?: string;
  website?: string;
  logoUrl?: string;
  logoFile?: File | null;
  address?: string;
  regionalOfficeText?: string;
  organizationPurpose?: string;
  receiptTitle?: string;
  receiptLayout?: string;
  contactBranches?: OnboardingContactBranch[];
  initialBranchName: string;
  initialBranchCode?: string;
  initialBranchAddress?: string;
  initialBranchPhone?: string;
  allowManualReceiptAmountOverride?: boolean;
  createEsewaBranch?: boolean;
  seedDefaultPolicies?: boolean;
  adminName?: string;
  adminEmail: string;
  adminPassword: string;
  fiscalYear?: string;
  vatEnabled?: boolean;
  vatRate?: number;
  feeHeads?: OnboardingFeeHeadInput[];
  monthlyRuleEnabled?: boolean;
  monthlyRuleAmount?: number;
  renewalRuleEnabled?: boolean;
  renewalRuleAmount?: number;
  effectiveDate?: string;
  meetingReference?: string;
  arrearsMonthlyEnabled?: boolean;
  arrearsPaidExpiredEnabled?: boolean;
  receiptCancellationEnabled?: boolean;
  receiptCancellationHours?: number;
  insuranceEligibilityEnabled?: boolean;
  displacedTaggingEnabled?: boolean;
  vehicleCategories?: OnboardingVehicleCategoryInput[];
}

export type OnboardSanghTenantStepKey =
  | 'preflight-sangh-code'
  | 'atomic-tenant-admin'
  | 'main-branch'
  | 'esewa-branch'
  | 'monthly-rule'
  | 'renewal-rule'
  | 'wire-settings'
  | 'fiscal-year-management'
  | 'vehicle-categories'
  | 'upload-sangh-logo'
  | 'verify-admin-login'
  | 'verify-bootstrap';

export type OnboardSanghTenantStepStatus = 'pending' | 'running' | 'completed' | 'warning' | 'skipped';

export interface OnboardSanghTenantStep {
  key: OnboardSanghTenantStepKey;
  label: string;
  ok: boolean;
  status: OnboardSanghTenantStepStatus;
  detail?: string;
}

export interface TenantBootstrapVerificationSummary {
  tenantName: string;
  userName: string;
  branchCount: number;
  billingEntityCount: number;
  hasSettings: boolean;
}

export interface OnboardSanghTenantResult {
  sanghBranch: string;
  tenantSlug: string;
  sanghCode: string;
  entityId: number | string | null;
  settingId: number | string | null;
  branchId: number | string | null;
  esewaBranchId: number | string | null;
  monthlyFeeHeadId: number | string | null;
  renewalFeeHeadId: number | string | null;
  insuranceFeeHeadId: number | string | null;
  monthlyRuleId: number | string | null;
  renewalRuleId: number | string | null;
  adminUserId: number | string | null;
  adminEmail: string;
  vehicleCategoryIds: Array<number | string>;
  permissionPolicyIds: Array<number | string>;
  uploadedLogoUrl?: string | null;
  deploymentVerified: boolean;
  bootstrapSummary: TenantBootstrapVerificationSummary | null;
  steps: OnboardSanghTenantStep[];
}

export interface PreFlightCheckItem {
  ok: boolean;
  detail: string;
}

export interface TenantOnboardingPreFlightResult {
  platformOverview: PreFlightCheckItem & { tenantCount: number | null };
  permissionCatalog: PreFlightCheckItem & { resources: string[] };
  settingsScan: PreFlightCheckItem;
  tqmsVehicleTypesCheck: PreFlightCheckItem;
  existingSanghCodes: string[];
  existingSanghBranches: string[];
  tqmsVehicleTypes: string[];
}

export interface TqmsSyncResult {
  message: string;
  raw: Record<string, unknown>;
}

export const DEFAULT_ONBOARDING_FEE_HEADS: readonly OnboardingFeeHeadInput[] = [
  { code: 'SADAHITKOSH', name: 'Sadahitkosh Sulka', displayOrder: 1 },
  { code: 'NAWIKARAN', name: 'सदस्यता नविकरण शूल्क', displayOrder: 2 },
  { code: 'BIMA', name: 'यातायात मजदुर दुर्घटना बिमा', displayOrder: 3 },
];

export const DEFAULT_ONBOARDING_VEHICLE_TYPES: readonly string[] = [
  'Container 10 Wheeler 17 Ton',
  'Container 12 wheeler 21 ton',
  'Truck 12 chakke 21 ton',
  '20 chakkey truck malbahak',
];

function toNumericOrStringId(raw: unknown): number | string | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    return /^\d+$/u.test(trimmed) ? Number(trimmed) : trimmed;
  }
  return null;
}

function toIdArray(raw: unknown): Array<number | string> {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(toNumericOrStringId)
    .filter((item): item is number | string => item !== null);
}

function extractCreatedResourceId(payload: unknown): number | string | null {
  if (typeof payload === 'string') {
    const textMatch = payload.match(/id\s*[:=]\s*(\d+)/iu);
    if (textMatch?.[1]) {
      return Number(textMatch[1]);
    }
  }
  const root = asRecord(parseJsonIfString(payload));
  if (!root) return null;
  const nested = asRecord(parseJsonIfString(root.data ?? root.Data ?? root.result ?? root.resource));
  for (const source of [root, nested]) {
    if (!source) continue;
    for (const key of ['id', 'Id', 'ID', 'resourceId', 'resource_id']) {
      const candidate = toNumericOrStringId(source[key]);
      if (candidate !== null) return candidate;
    }
  }
  return null;
}

function isBatchUnsupportedError(error: unknown): boolean {
  if (isApiError(error)) {
    return error.status === 404 || error.status === 405 || error.status === 501;
  }
  if (error instanceof Error) {
    return /Request failed \((?:404|405|501)\)/iu.test(error.message);
  }
  return false;
}

function extractBatchCreatedResourceIds(payload: unknown): Array<number | string> {
  const parsed = parseJsonIfString(payload);
  const directArray = Array.isArray(parsed) ? parsed : null;
  const root = asRecord(parsed);
  const data = asRecord(parseJsonIfString(root?.data ?? root?.Data));
  const candidateArrays = [
    directArray,
    root?.ids,
    root?.created,
    root?.items,
    root?.resources,
    data?.ids,
    data?.created,
    data?.items,
    data?.resources,
    Array.isArray(root?.data) ? root.data : null,
    Array.isArray(root?.Data) ? root.Data : null,
  ];

  const ids: Array<number | string> = [];
  for (const list of candidateArrays) {
    if (!Array.isArray(list)) continue;
    for (const entry of list) {
      const directId = toNumericOrStringId(entry);
      if (directId !== null) {
        ids.push(directId);
        continue;
      }
      const extracted = extractCreatedResourceId(entry);
      if (extracted !== null) {
        ids.push(extracted);
      }
    }
    if (ids.length > 0) return ids;
  }

  const singleId = extractCreatedResourceId(parsed);
  return singleId !== null ? [singleId] : [];
}

function toHeaderSafeTenantId(sanghBranch: string): string {
  const trimmed = sanghBranch.trim();
  return /^[\x00-\xff]+$/u.test(trimmed) ? trimmed : slugifyTenantId(trimmed);
}

function toFullFiscalYearName(shortOrFull: string): string {
  const startYear = parseFiscalYear(shortOrFull);
  if (startYear === null) return shortOrFull.trim();
  return `${startYear}/${startYear + 1}`;
}

function buildSettingSanghSnapshot(payload: unknown): {
  sanghCodes: string[];
  sanghBranches: string[];
} {
  const rows = unwrapResourceRows(payload);
  const sanghCodes = new Set<string>();
  const sanghBranches = new Set<string>();

  for (const row of rows) {
    const inner = asRecord(parseJsonIfString(row.inner_content ?? row.innerContent));
    const candidates = [row, inner].filter((entry): entry is Record<string, unknown> => entry !== null);
    for (const candidate of candidates) {
      const code = candidate.sanghCode ?? candidate.sangh_code;
      if (typeof code === 'string' && code.trim()) {
        sanghCodes.add(code.trim().toUpperCase());
      }
      const branch = candidate.sanghBranch ?? candidate.SanghBranch ?? candidate.sangh_branch;
      if (typeof branch === 'string' && branch.trim()) {
        sanghBranches.add(branch.trim());
      }
    }
  }

  return {
    sanghCodes: Array.from(sanghCodes).sort(),
    sanghBranches: Array.from(sanghBranches).sort(),
  };
}

function buildDefaultRolePolicies(tenantSlug: string) {
  return [
    {
      schemaVersion: '1.0',
      tenantId: tenantSlug,
      role: 'Admin',
      status: 'ACTIVE',
      branchIds: [] as Array<string | number>,
      allow: {
        '*': ['*'],
      },
      deny: {},
    },
    {
      schemaVersion: '1.0',
      tenantId: tenantSlug,
      role: 'Cashier',
      status: 'ACTIVE',
      branchIds: [] as Array<string | number>,
      allow: {
        BillResource: ['CREATE', 'READ', 'PRINT'],
        BranchResource: ['READ'],
        MemberResource: ['READ', 'UPDATE'],
        ReportResource: ['READ'],
        SettingResource: ['READ'],
        VehicleResource: ['READ', 'UPDATE'],
        BillingRuleResource: ['READ'],
        BillingEntityResource: ['READ'],
        VehicleHistoryResource: ['READ'],
        VehicleCategoryResource: ['READ'],
        FileResource: ['READ', 'CREATE'],
      },
      deny: {
        SettingResource: ['UPDATE', 'DELETE'],
        UserResource: ['*'],
        PermissionResource: ['*'],
      },
    },
    {
      schemaVersion: '1.0',
      tenantId: tenantSlug,
      role: 'Viewer',
      status: 'ACTIVE',
      branchIds: [] as Array<string | number>,
      allow: {
        '*': ['READ'],
      },
      deny: {
        UserResource: ['*'],
        SettingResource: ['*'],
        PermissionResource: ['*'],
      },
    },
  ];
}

function buildFiscalYearEntry(params: {
  tenantSlug: string;
  startYear: number;
  isCurrent: boolean;
}) {
  const { tenantSlug, startYear, isCurrent } = params;
  const code = formatNepaliFiscalYearLabel(startYear);
  const name = `${startYear}/${startYear + 1}`;
  const bsRange = getFiscalYearBsRange(code);
  const adRange = getFiscalYearInputDateRange(code);

  return {
    id: `fy-${tenantSlug}-${startYear}`,
    code,
    name,
    startBs: bsRange?.fromBs ?? `${startYear}-04-01`,
    endBs: bsRange?.toBs ?? `${startYear + 1}-03-31`,
    startAd: adRange?.from ?? '',
    endAd: adRange?.to ?? '',
    isCurrent,
    isActive: isCurrent,
    status: isCurrent ? 'ACTIVE' : 'INACTIVE',
  };
}

function buildTenantSettingsPayload(params: {
  sanghCode: string;
  sanghBranch: string;
  entityIds: Array<string | number>;
  activeFiscalYearShort: string;
  vatEnabled: boolean;
  vatRate: number;
  monthlyArrearsEnabled: boolean;
  monthlyFeeHeadId: string;
  monthlyRuleId: string;
  paidExpiredArrearsEnabled: boolean;
  renewalFeeHeadId: string;
  renewalRuleId: string;
  receiptCancellationEnabled: boolean;
  receiptCancellationHours: number;
  insuranceEligibilityEnabled: boolean;
  displacedTaggingEnabled: boolean;
  includeTqmsIntegration: boolean;
}) {
  const startYear = parseFiscalYear(params.activeFiscalYearShort) ?? parseFiscalYear(getNepaliFiscalYear(new Date())) ?? 2083;
  const previousFiscalYear = formatNepaliFiscalYearLabel(startYear - 1);
  const nextFiscalYear = formatNepaliFiscalYearLabel(startYear + 1);

  return {
    schemaVersion: 1,
    sanghCode: params.sanghCode,
    ...(params.includeTqmsIntegration ? { sanghBranch: params.sanghBranch } : {}),
    billing: {
      vat: {
        rate: params.vatRate,
        enabled: params.vatEnabled,
        billingEntityIds: params.entityIds.map(String),
      },
      arrears: {
        monthlyPaid: {
          enabled: params.monthlyArrearsEnabled,
          fiscalYear: params.activeFiscalYearShort,
          feeHeadId: params.monthlyFeeHeadId,
          ...(params.monthlyRuleId ? { billingRuleId: params.monthlyRuleId } : {}),
        },
        paidExpired: {
          enabled: params.paidExpiredArrearsEnabled,
          billingRuleId: params.renewalRuleId,
          ...(params.renewalFeeHeadId ? { feeHeadId: params.renewalFeeHeadId } : {}),
        },
      },
      linkedFeeRules: {
        enabled: false,
        rules: [],
      },
    },
    ...(params.includeTqmsIntegration
      ? {
          integrations: {
            tqms: {
              SanghBranch: params.sanghBranch,
            },
          },
        }
      : {
          reports: {
            mahasang: {
              defaultGroupId: '',
              vehicleTypeGroups: [],
              defaultVehicleTypes: [],
            },
          },
        }),
    receipts: {
      cancellation: {
        hours: params.receiptCancellationHours,
        enabled: params.receiptCancellationEnabled,
      },
    },
    insurance: {
      eligibility: {
        enabled: params.insuranceEligibilityEnabled,
        ruleIds: [],
        minPaidRules: 1,
      },
    },
    fiscalYear: {
      activeFiscalYears: [toFullFiscalYearName(params.activeFiscalYearShort)],
      selector: {
        yearsBack: 4,
        yearsForward: 1,
        archivedYears: [],
      },
      billingAccess: {
        previousYear: {
          fiscalYear: previousFiscalYear,
          status: 'CLOSED',
          updatedBy: 'Platform Onboarding',
        },
        nextYear: {
          fiscalYear: nextFiscalYear,
          status: 'CLOSED',
          updatedBy: 'Platform Onboarding',
        },
      },
    },
    vehicleManagement: {
      displacedTagging: {
        enabled: params.displacedTaggingEnabled,
      },
    },
  };
}

function formatErrorMessage(reason: unknown, fallback: string): string {
  return reason instanceof Error && reason.message.trim() ? reason.message.trim() : fallback;
}

/**
 * Runs Steps 2a, 2b, 2c and reads TQMS vehicle types in parallel before SuperAdmin onboarding.
 */
export async function runTenantOnboardingPreFlight(): Promise<TenantOnboardingPreFlightResult> {
  const [overviewRes, catalogRes, settingsRes, vehicleTypesRes] = await Promise.allSettled([
    apiClient.get<unknown>(endpoints.platform.overview),
    fetchPermissionCatalog(),
    apiClient.get<unknown>(endpoints.resources.setting.list()),
    fetchTqmsVehicleTypes(),
  ]);

  let tenantCount: number | null = null;
  let platformOverview: TenantOnboardingPreFlightResult['platformOverview'];
  if (overviewRes.status === 'fulfilled') {
    const normalized = normalizePlatformOverviewPayload(overviewRes.value);
    const hasExplicitCount = Boolean(
      normalized && (
        normalized.tenantCount > 0
        || 'tenantBranches' in normalized.raw
        || 'tenantCount' in normalized.raw
        || 'organizationsCount' in normalized.raw
      ),
    );
    tenantCount = hasExplicitCount && normalized ? normalized.tenantCount : null;
    platformOverview = {
      ok: true,
      tenantCount,
      detail: tenantCount !== null ? `${tenantCount} active tenants reported` : 'Platform overview ready',
    };
  } else {
    platformOverview = {
      ok: false,
      tenantCount: null,
      detail: formatErrorMessage(overviewRes.reason, 'Could not load platform overview'),
    };
  }

  let permissionResources: string[] = [];
  let permissionCatalog: TenantOnboardingPreFlightResult['permissionCatalog'];
  if (catalogRes.status === 'fulfilled') {
    permissionResources = catalogRes.value.resources.map((item) => item.resource);
    permissionCatalog = {
      ok: true,
      resources: permissionResources,
      detail: `${permissionResources.length} RBAC resource scopes`,
    };
  } else {
    permissionCatalog = {
      ok: false,
      resources: [],
      detail: formatErrorMessage(catalogRes.reason, 'Could not load permissions catalog'),
    };
  }

  let existingSanghCodes: string[] = [];
  let existingSanghBranches: string[] = [];
  let settingsScan: PreFlightCheckItem;
  if (settingsRes.status === 'fulfilled') {
    const snapshot = buildSettingSanghSnapshot(settingsRes.value);
    existingSanghCodes = snapshot.sanghCodes;
    existingSanghBranches = snapshot.sanghBranches;
    settingsScan = {
      ok: true,
      detail: existingSanghCodes.length > 0
        ? `In use: ${existingSanghCodes.join(', ')}`
        : 'No existing sanghCode conflicts found',
    };
  } else {
    settingsScan = {
      ok: false,
      detail: formatErrorMessage(settingsRes.reason, 'Could not check SettingResource sanghCodes'),
    };
  }

  let tqmsVehicleTypes: string[] = [];
  let tqmsVehicleTypesCheck: PreFlightCheckItem;
  if (vehicleTypesRes.status === 'fulfilled') {
    tqmsVehicleTypes = Array.from(new Set(
      vehicleTypesRes.value
        .map((item) => item.name.trim())
        .filter(Boolean),
    ));
    tqmsVehicleTypesCheck = {
      ok: true,
      detail: `${tqmsVehicleTypes.length} TQMS vehicle types available`,
    };
  } else {
    tqmsVehicleTypesCheck = {
      ok: false,
      detail: formatErrorMessage(vehicleTypesRes.reason, 'Could not load TQMS vehicle types'),
    };
  }

  return {
    platformOverview,
    permissionCatalog,
    settingsScan,
    tqmsVehicleTypesCheck,
    existingSanghCodes,
    existingSanghBranches,
    tqmsVehicleTypes,
  };
}

/**
 * Executes the complete Postman SaaS tenant onboarding sequence from SuperAdmin.
 */
export async function onboardSanghTenant(
  input: OnboardSanghTenantInput,
  options?: {
    onStepUpdate?: (steps: OnboardSanghTenantStep[]) => void;
    preFlightSanghCodes?: readonly string[];
  },
): Promise<OnboardSanghTenantResult> {
  const sanghBranch = input.sanghBranch.trim();
  const sanghCode = input.sanghCode.trim().toUpperCase();
  const organizationName = input.organizationName.trim() || sanghBranch;
  const adminEmail = input.adminEmail.trim();
  const adminPassword = input.adminPassword.trim();

  if (!sanghBranch) {
    throw new Error('Sangh branch / tenant identifier is required.');
  }
  if (!/^[\x00-\xff]+$/u.test(sanghBranch)) {
    throw new Error('Sangh branch identifier must use ASCII characters.');
  }
  if (!/^[A-Z0-9-]{2,16}$/u.test(sanghCode)) {
    throw new Error('Unique sanghCode must be 2–16 uppercase alphanumeric characters (e.g. PKR, LMB).');
  }
  if (!adminEmail || !adminPassword) {
    throw new Error('Tenant Admin email and password are required by Step 3 (/api/v1/platform/tenants/admin).');
  }
  if (adminPassword.length < 6) {
    throw new Error('Tenant Admin password must be at least 6 characters.');
  }

  const tenantSlug = slugifyTenantId(sanghBranch);
  const steps: OnboardSanghTenantStep[] = [];
  const pushStep = (step: OnboardSanghTenantStep) => {
    const existingIndex = steps.findIndex((entry) => entry.key === step.key);
    if (existingIndex >= 0) {
      steps[existingIndex] = step;
    } else {
      steps.push(step);
    }
    options?.onStepUpdate?.([...steps]);
  };

  // Step 2c: Verify sanghCode uniqueness against SettingResource/all when not already checked.
  let existingCodes = options?.preFlightSanghCodes?.map((c) => c.trim().toUpperCase()) ?? null;
  if (!existingCodes) {
    try {
      const settingsPayload = await apiClient.get<unknown>(endpoints.resources.setting.list());
      existingCodes = buildSettingSanghSnapshot(settingsPayload).sanghCodes;
    } catch {
      existingCodes = [];
    }
  }
  if (existingCodes.includes(sanghCode)) {
    throw new Error(`Sangh code "${sanghCode}" is already registered in SettingResource.`);
  }
  pushStep({
    key: 'preflight-sangh-code',
    label: 'Pre-flight sanghCode uniqueness verified',
    ok: true,
    status: 'completed',
    detail: `${sanghCode} available`,
  });

  const activeFiscalYearShort = (() => {
    const raw = (input.fiscalYear ?? getNepaliFiscalYear(new Date())).trim();
    const parsed = parseFiscalYear(raw);
    return parsed !== null ? formatNepaliFiscalYearLabel(parsed) : (raw || '2083/84');
  })();
  const activeStartYear = parseFiscalYear(activeFiscalYearShort) ?? 2083;
  const activeAdRange = getFiscalYearInputDateRange(activeFiscalYearShort);
  const effectiveDate = input.effectiveDate?.trim()
    || activeAdRange?.from
    || new Date().toISOString().slice(0, 10);

  const mainBranchName = input.initialBranchName.trim() || 'Mukhya sakha';
  const mainBranchCode = input.initialBranchCode?.trim() || `${sanghCode}-01`;
  const mainBranchAddress = input.initialBranchAddress?.trim() || input.address?.trim() || '';
  const branchPhone = input.initialBranchPhone?.trim() || input.phoneNumber?.trim() || '';
  const adminName = input.adminName?.trim() || input.contactPerson?.trim() || `${organizationName} Admin`;

  const feeHeads = (input.feeHeads && input.feeHeads.length > 0
    ? input.feeHeads
    : [...DEFAULT_ONBOARDING_FEE_HEADS]
  ).map((fh, index) => ({
    code: fh.code.trim().toUpperCase(),
    name: fh.name.trim(),
    status: 'ACTIVE',
    fiscalYear: activeFiscalYearShort,
    displayOrder: fh.displayOrder ?? index + 1,
    resourceType: 'FEE_HEAD',
  }));

  const contactBranches = (input.contactBranches ?? [])
    .map((branch) => ({ name: branch.name.trim(), phones: branch.phones.trim() }))
    .filter((branch) => branch.name || branch.phones);

  const vatEnabled = input.vatEnabled ?? true;
  const vatRate = typeof input.vatRate === 'number' && Number.isFinite(input.vatRate) ? input.vatRate : 13;
  const arrearsMonthlyEnabled = input.arrearsMonthlyEnabled ?? true;
  const arrearsPaidExpiredEnabled = input.arrearsPaidExpiredEnabled ?? true;
  const receiptCancellationEnabled = input.receiptCancellationEnabled ?? false;
  const receiptCancellationHours = typeof input.receiptCancellationHours === 'number'
    && Number.isFinite(input.receiptCancellationHours)
    ? input.receiptCancellationHours
    : 24;
  const insuranceEligibilityEnabled = input.insuranceEligibilityEnabled ?? false;
  const displacedTaggingEnabled = input.displacedTaggingEnabled ?? true;

  // Step 3: Atomic Gate - Create Tenant, Admin, PDF Manifest, Entity, Fee Heads, Permissions, and Settings
  pushStep({
    key: 'atomic-tenant-admin',
    label: 'Atomic tenant & admin provisioning (/api/v1/platform/tenants/admin)',
    ok: true,
    status: 'running',
    detail: 'Provisioning tenant workspace...',
  });

  const atomicPayload = {
    tenantName: sanghBranch,
    sanghCode,
    admin: {
      name: adminName,
      email: adminEmail,
      password: adminPassword,
    },
    pdfTemplate: {
      manifest: {
        branchName: sanghBranch,
        branchSlug: tenantSlug,
        aliases: Array.from(new Set([sanghBranch, tenantSlug])),
        layout: input.receiptLayout?.trim() || 'narayani_a4_landscape_v1',
        branding: {
          organizationName,
          officeAddress: input.address?.trim() ?? '',
          regionalOfficeText: input.regionalOfficeText?.trim() ?? '',
          organizationPurpose: input.organizationPurpose?.trim() || 'सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क',
          receiptTitle: input.receiptTitle?.trim() || 'नगदी रसिद',
          registrationNumber: input.registrationNumber?.trim() ?? '',
          panNumber: input.panNumber?.trim() ?? '',
          defaultBranchCode: mainBranchCode,
          defaultBranchName: mainBranchName,
          ...(input.logoUrl?.trim() ? { logoUrl: input.logoUrl.trim() } : {}),
          contactBranches,
        },
      },
    },
    billingEntities: [
      {
        Entity: organizationName,
        name: input.englishName?.trim() || sanghBranch,
        Email: input.email?.trim() || adminEmail,
        Status: 'ACTIVE',
        Default: true,
        Address: input.address?.trim() ?? '',
        'Phone Number': input.phoneNumber?.trim() ?? '',
        'Contact Person': input.contactPerson?.trim() || adminName,
        'PAN number': input.panNumber?.trim() ?? '',
        'Registration Number': input.registrationNumber?.trim() ?? '',
        Website: input.website?.trim() ?? '',
        ...(input.logoUrl?.trim() ? { logoUrl: input.logoUrl.trim() } : {}),
        'Hotline Number': input.hotlineNumber?.trim() ?? '',
      },
    ],
    billingRules: feeHeads,
    permissions: input.seedDefaultPolicies === false ? [] : buildDefaultRolePolicies(tenantSlug),
    settings: buildTenantSettingsPayload({
      sanghCode,
      sanghBranch,
      entityIds: [],
      activeFiscalYearShort,
      vatEnabled,
      vatRate,
      monthlyArrearsEnabled: arrearsMonthlyEnabled,
      monthlyFeeHeadId: '',
      monthlyRuleId: '',
      paidExpiredArrearsEnabled: arrearsPaidExpiredEnabled,
      renewalFeeHeadId: '',
      renewalRuleId: '',
      receiptCancellationEnabled,
      receiptCancellationHours,
      insuranceEligibilityEnabled,
      displacedTaggingEnabled,
      includeTqmsIntegration: false,
    }),
  };

  const atomicResponseRaw = await apiClient.post<unknown>(
    endpoints.platform.createTenantAdmin,
    atomicPayload,
  );
  const atomicRoot = asRecord(parseJsonIfString(atomicResponseRaw)) ?? {};
  const atomicData = asRecord(parseJsonIfString(atomicRoot.data ?? atomicRoot.Data)) ?? atomicRoot;
  const idsRecord = asRecord(parseJsonIfString(atomicData.ids ?? atomicRoot.ids)) ?? atomicData;

  const adminUserId = toNumericOrStringId(idsRecord.adminUserId ?? idsRecord.admin_user_id);
  const settingId = toNumericOrStringId(idsRecord.settingId ?? idsRecord.setting_id);
  const billingEntityIds = toIdArray(idsRecord.billingEntityIds ?? idsRecord.billing_entity_ids);
  const entityId = billingEntityIds[0] ?? extractCreatedResourceId(atomicData);
  const billingRuleIds = toIdArray(idsRecord.billingRuleIds ?? idsRecord.billing_rule_ids);
  const permissionPolicyIds = toIdArray(idsRecord.permissionPolicyIds ?? idsRecord.permission_policy_ids);

  const monthlyFeeHeadId = billingRuleIds[0] ?? null;
  const renewalFeeHeadId = billingRuleIds[1] ?? null;
  const insuranceFeeHeadId = billingRuleIds[2] ?? null;

  pushStep({
    key: 'atomic-tenant-admin',
    label: 'Atomic tenant & admin provisioned',
    ok: true,
    status: 'completed',
    detail: `Setting: ${settingId ?? '—'} · Entity: ${entityId ?? '—'} · Fee heads: ${billingRuleIds.length}`,
  });

  // Headers for Steps 4b–4f: Postman uses X-Sangh-Branch; keep X-Tenant-Id for proxy compatibility.
  const tenantHeaders = {
    'X-Sangh-Branch': sanghBranch,
    'X-Tenant-Id': toHeaderSafeTenantId(sanghBranch),
  };
  const entityIdList = entityId !== null ? [String(entityId)] : [];

  // Step 4b(1): Create Main BranchResource
  let branchId: number | string | null = null;
  try {
    const branchPayload = await apiClient.post<unknown>(
      endpoints.resources.branch.create(),
      {
        code: mainBranchCode,
        name: mainBranchName,
        phone: branchPhone,
        status: 'ACTIVE',
        address: mainBranchAddress,
        sanghBranch,
        contactPerson: input.contactPerson?.trim() || adminName,
        billingEntityIds: entityIdList,
        allowManualReceiptAmountOverride: input.allowManualReceiptAmountOverride ?? true,
      },
      { headers: tenantHeaders },
    );
    branchId = extractCreatedResourceId(branchPayload);
    pushStep({
      key: 'main-branch',
      label: 'Main BranchResource created',
      ok: true,
      status: 'completed',
      detail: branchId !== null ? `${mainBranchName} (ID: ${branchId})` : mainBranchName,
    });
  } catch (error) {
    pushStep({
      key: 'main-branch',
      label: 'Main BranchResource failed',
      ok: false,
      status: 'warning',
      detail: formatErrorMessage(error, 'Unable to create main branch.'),
    });
  }

  // Step 4b(2): Optional Esewa Online Channel BranchResource
  let esewaBranchId: number | string | null = null;
  if (input.createEsewaBranch !== false) {
    try {
      const esewaPayload = await apiClient.post<unknown>(
        endpoints.resources.branch.create(),
        {
          code: 'ESEWA',
          name: 'Esewa',
          phone: branchPhone,
          status: 'ACTIVE',
          address: 'Online Portal',
          sanghBranch,
          contactPerson: input.contactPerson?.trim() || adminName,
          billingEntityIds: entityIdList,
          allowManualReceiptAmountOverride: true,
        },
        { headers: tenantHeaders },
      );
      esewaBranchId = extractCreatedResourceId(esewaPayload);
      pushStep({
        key: 'esewa-branch',
        label: 'Esewa Channel BranchResource created',
        ok: true,
        status: 'completed',
        detail: esewaBranchId !== null ? `ESEWA (ID: ${esewaBranchId})` : 'Esewa',
      });
    } catch (error) {
      pushStep({
        key: 'esewa-branch',
        label: 'Esewa BranchResource warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Unable to create Esewa branch.'),
      });
    }
  } else {
    pushStep({
      key: 'esewa-branch',
      label: 'Esewa online channel skipped',
      ok: true,
      status: 'skipped',
      detail: 'Disabled by administrator',
    });
  }

  // Step 4c(1): Create Monthly Fee BILLING_RULE
  let monthlyRuleId: number | string | null = null;
  const monthlyFeeHead = feeHeads[0];
  if (input.monthlyRuleEnabled !== false && monthlyFeeHeadId !== null && monthlyFeeHead) {
    try {
      const monthlyAmount = typeof input.monthlyRuleAmount === 'number' && Number.isFinite(input.monthlyRuleAmount)
        ? input.monthlyRuleAmount
        : 2000;
      const monthlyPayload = await apiClient.post<unknown>(
        endpoints.resources.billingRule.create(),
        {
          scope: 'COMMON',
          amount: monthlyAmount,
          period: 'MONTH',
          status: 'ACTIVE',
          feeHead: {
            id: String(monthlyFeeHeadId),
            name: monthlyFeeHead.name,
          },
          feeHeadId: String(monthlyFeeHeadId),
          validity: 'FISCAL_YEAR',
          frequency: 'PERIODIC',
          billingPeriodType: 'MONTH',
          fiscalYear: activeFiscalYearShort,
          displayOrder: 1,
          sanghBranch,
          sthaniyaBranch: sanghBranch,
          resourceType: 'BILLING_RULE',
          effectiveDate,
          billingEntityId: entityId !== null ? String(entityId) : '',
          meetingReference: input.meetingReference?.trim() || `Board Setup ${activeFiscalYearShort}`,
          vehicleCategoryId: null,
        },
        { headers: tenantHeaders },
      );
      monthlyRuleId = extractCreatedResourceId(monthlyPayload);
      pushStep({
        key: 'monthly-rule',
        label: 'Monthly Fee BILLING_RULE created',
        ok: true,
        status: 'completed',
        detail: `Rs. ${monthlyAmount}/month (Rule ID: ${monthlyRuleId ?? '—'})`,
      });
    } catch (error) {
      pushStep({
        key: 'monthly-rule',
        label: 'Monthly Fee BILLING_RULE warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Could not create monthly billing rule.'),
      });
    }
  } else {
    pushStep({
      key: 'monthly-rule',
      label: 'Monthly Fee BILLING_RULE skipped',
      ok: true,
      status: 'skipped',
      detail: monthlyFeeHeadId === null ? 'No fee head ID returned' : 'Disabled in setup',
    });
  }

  // Step 4c(2): Create Annual Renewal BILLING_RULE
  let renewalRuleId: number | string | null = null;
  const renewalFeeHead = feeHeads[1];
  if (input.renewalRuleEnabled !== false && renewalFeeHeadId !== null && renewalFeeHead) {
    try {
      const renewalAmount = typeof input.renewalRuleAmount === 'number' && Number.isFinite(input.renewalRuleAmount)
        ? input.renewalRuleAmount
        : 500;
      const renewalPayload = await apiClient.post<unknown>(
        endpoints.resources.billingRule.create(),
        {
          scope: 'COMMON',
          amount: renewalAmount,
          period: 'YEAR',
          status: 'ACTIVE',
          feeHead: {
            id: String(renewalFeeHeadId),
            name: renewalFeeHead.name,
          },
          feeHeadId: String(renewalFeeHeadId),
          validity: 'FISCAL_YEAR',
          frequency: 'PERIODIC',
          billingPeriodType: 'YEAR',
          fiscalYear: activeFiscalYearShort,
          displayOrder: 2,
          sanghBranch,
          sthaniyaBranch: sanghBranch,
          resourceType: 'BILLING_RULE',
          effectiveDate,
          billingEntityId: entityId !== null ? String(entityId) : '',
          meetingReference: input.meetingReference?.trim() || `Board Setup ${activeFiscalYearShort}`,
          vehicleCategoryId: null,
        },
        { headers: tenantHeaders },
      );
      renewalRuleId = extractCreatedResourceId(renewalPayload);
      pushStep({
        key: 'renewal-rule',
        label: 'Annual Renewal BILLING_RULE created',
        ok: true,
        status: 'completed',
        detail: `Rs. ${renewalAmount}/year (Rule ID: ${renewalRuleId ?? '—'})`,
      });
    } catch (error) {
      pushStep({
        key: 'renewal-rule',
        label: 'Annual Renewal BILLING_RULE warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Could not create annual renewal rule.'),
      });
    }
  } else {
    pushStep({
      key: 'renewal-rule',
      label: 'Annual Renewal BILLING_RULE skipped',
      ok: true,
      status: 'skipped',
      detail: renewalFeeHeadId === null ? 'No fee head ID returned' : 'Disabled in setup',
    });
  }

  // Step 4d: Wire SettingResource (Entity VAT, Arrears IDs, TQMS SanghBranch)
  if (settingId !== null) {
    try {
      await apiClient.put<unknown>(
        endpoints.resources.setting.update(settingId),
        buildTenantSettingsPayload({
          sanghCode,
          sanghBranch,
          entityIds: entityId !== null ? [entityId] : [],
          activeFiscalYearShort,
          vatEnabled,
          vatRate,
          monthlyArrearsEnabled: arrearsMonthlyEnabled,
          monthlyFeeHeadId: monthlyFeeHeadId !== null ? String(monthlyFeeHeadId) : '',
          monthlyRuleId: monthlyRuleId !== null ? String(monthlyRuleId) : '',
          paidExpiredArrearsEnabled: arrearsPaidExpiredEnabled,
          renewalFeeHeadId: renewalFeeHeadId !== null ? String(renewalFeeHeadId) : '',
          renewalRuleId: renewalRuleId !== null ? String(renewalRuleId) : '',
          receiptCancellationEnabled,
          receiptCancellationHours,
          insuranceEligibilityEnabled,
          displacedTaggingEnabled,
          includeTqmsIntegration: true,
        }),
        { headers: tenantHeaders },
      );
      pushStep({
        key: 'wire-settings',
        label: 'SettingResource wired (VAT entities, arrears & TQMS)',
        ok: true,
        status: 'completed',
        detail: `Setting ID: ${settingId}`,
      });
    } catch (error) {
      pushStep({
        key: 'wire-settings',
        label: 'SettingResource wiring warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Could not update SettingResource.'),
      });
    }
  } else {
    pushStep({
      key: 'wire-settings',
      label: 'SettingResource wiring skipped',
      ok: false,
      status: 'warning',
      detail: 'Step 3 did not return settingId',
    });
  }

  // Step 4e: Create fiscal-year-management SettingResource
  try {
    await apiClient.post<unknown>(
      endpoints.resources.setting.create(),
      {
        key: 'fiscal-year-management',
        sanghBranch,
        fiscalYears: [
          buildFiscalYearEntry({
            tenantSlug,
            startYear: activeStartYear - 1,
            isCurrent: false,
          }),
          buildFiscalYearEntry({
            tenantSlug,
            startYear: activeStartYear,
            isCurrent: true,
          }),
        ],
      },
      { headers: tenantHeaders },
    );
    pushStep({
      key: 'fiscal-year-management',
      label: 'fiscal-year-management SettingResource created',
      ok: true,
      status: 'completed',
      detail: `Active FY: ${activeFiscalYearShort}`,
    });
  } catch (error) {
    pushStep({
      key: 'fiscal-year-management',
      label: 'fiscal-year-management warning',
      ok: false,
      status: 'warning',
      detail: formatErrorMessage(error, 'Could not create fiscal-year-management setting.'),
    });
  }

  // Step 4f: Create VehicleCategoryResource mappings via batch endpoint (with sequential fallback)
  const vehicleCategoryIds: Array<number | string> = [];
  const categories = (input.vehicleCategories ?? [
    { categoryName: 'Heavy', vehicleTypes: [...DEFAULT_ONBOARDING_VEHICLE_TYPES] },
  ])
    .map((entry) => ({
      categoryName: entry.categoryName.trim(),
      vehicleTypes: Array.from(new Set(entry.vehicleTypes.map((v) => v.trim()).filter(Boolean))),
    }))
    .filter((entry) => entry.categoryName && entry.vehicleTypes.length > 0);

  if (categories.length > 0) {
    let categoryError: string | null = null;
    let usedFallback = false;
    const batchPayload = categories.map((category) => ({
      resource_name: 'VehicleCategoryResource' as const,
      sangh_branch: sanghBranch,
      inner_content: {
        category: category.categoryName,
        sanghBranch,
        vehicle_types: category.vehicleTypes,
      },
    }));

    try {
      const batchResponse = await apiClient.post<unknown>(
        endpoints.resources.vehicleCategory.createBatch(),
        batchPayload,
        { headers: tenantHeaders },
      );
      vehicleCategoryIds.push(...extractBatchCreatedResourceIds(batchResponse));
    } catch (batchError) {
      if (!isBatchUnsupportedError(batchError)) {
        categoryError = formatErrorMessage(batchError, 'Failed creating VehicleCategoryResource batch.');
      } else {
        usedFallback = true;
        for (const category of categories) {
          try {
            const categoryPayload = await apiClient.post<unknown>(
              endpoints.resources.vehicleCategory.create(),
              {
                sanghBranch,
                category: category.categoryName,
                category_name: category.categoryName,
                vehicle_types: category.vehicleTypes,
              },
              { headers: tenantHeaders },
            );
            const createdCategoryId = extractCreatedResourceId(categoryPayload);
            if (createdCategoryId !== null) {
              vehicleCategoryIds.push(createdCategoryId);
            }
          } catch (error) {
            categoryError = formatErrorMessage(error, `Failed creating category "${category.categoryName}"`);
          }
        }
      }
    }

    pushStep({
      key: 'vehicle-categories',
      label: categoryError
        ? 'VehicleCategoryResource partial warning'
        : usedFallback
          ? 'VehicleCategoryResource mappings created (sequential fallback)'
          : 'VehicleCategoryResource mappings batch-created',
      ok: !categoryError,
      status: categoryError ? 'warning' : 'completed',
      detail: categoryError ?? `${categories.length} categories (${categories.reduce((sum, c) => sum + c.vehicleTypes.length, 0)} TQMS types)`,
    });
  } else {
    pushStep({
      key: 'vehicle-categories',
      label: 'VehicleCategoryResource setup skipped',
      ok: true,
      status: 'skipped',
      detail: 'No vehicle categories selected',
    });
  }

  // Step 4g: Upload Tenant Sangh Logo via POST /api/v1/platform/tenants/logo when logoFile is provided
  let uploadedLogoUrl: string | null = input.logoUrl?.trim() || null;
  if (input.logoFile) {
    try {
      const uploadedLogo = await uploadTenantSanghLogo({
        sanghBranch,
        file: input.logoFile,
      });
      uploadedLogoUrl = uploadedLogo.url || uploadedLogoUrl;
      pushStep({
        key: 'upload-sangh-logo',
        label: 'Tenant Sangh logo uploaded (/api/v1/platform/tenants/logo)',
        ok: true,
        status: 'completed',
        detail: uploadedLogo.url || input.logoFile.name,
      });
    } catch (error) {
      pushStep({
        key: 'upload-sangh-logo',
        label: 'Tenant Sangh logo upload warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Could not upload tenant Sangh logo.'),
      });
    }
  } else {
    pushStep({
      key: 'upload-sangh-logo',
      label: 'Tenant Sangh logo upload skipped',
      ok: true,
      status: 'skipped',
      detail: uploadedLogoUrl ? 'Using provided logoUrl' : 'No logo file selected',
    });
  }

  // Step 5a & 5b: Verify new Tenant Admin login and /api/v1/bootstrap in an isolated session (keeps SuperAdmin signed in)
  let newTenantAdminToken = '';
  let deploymentVerified = false;
  let bootstrapSummary: TenantBootstrapVerificationSummary | null = null;

  try {
    const loginResponse = await fetch(buildApiUrl(endpoints.auth.login), {
      method: 'POST',
      cache: 'no-store',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    if (!loginResponse.ok) {
      throw new Error(`HTTP ${loginResponse.status}`);
    }
    const loginJson = asRecord(await loginResponse.json().catch(() => null)) ?? {};
    const loginData = asRecord(loginJson.data ?? loginJson.Data) ?? loginJson;
    const token = loginData.token ?? loginJson.token ?? loginData.accessToken;
    if (typeof token !== 'string' || !token.trim()) {
      throw new Error('Auth response did not include a JWT token.');
    }
    newTenantAdminToken = token.trim();
    pushStep({
      key: 'verify-admin-login',
      label: 'New Tenant Admin login verified',
      ok: true,
      status: 'completed',
      detail: adminEmail,
    });
  } catch (error) {
    pushStep({
      key: 'verify-admin-login',
      label: 'New Tenant Admin login verification warning',
      ok: false,
      status: 'warning',
      detail: formatErrorMessage(error, 'Could not verify new tenant admin login.'),
    });
  }

  if (newTenantAdminToken) {
    try {
      const bootstrapResponse = await fetch(buildApiUrl(endpoints.bootstrap), {
        method: 'GET',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${newTenantAdminToken}`,
        },
      });
      if (!bootstrapResponse.ok) {
        throw new Error(`HTTP ${bootstrapResponse.status}`);
      }
      const bootstrapJson = asRecord(await bootstrapResponse.json().catch(() => null)) ?? {};
      const payload = asRecord(bootstrapJson.data ?? bootstrapJson.Data) ?? bootstrapJson;
      const bootstrapUser = asRecord(payload.user);
      const bootstrapBranches = Array.isArray(payload.branches) ? payload.branches : [];
      const bootstrapEntities = Array.isArray(payload.billingEntities) ? payload.billingEntities : [];
      const resolvedTenantName = typeof bootstrapUser?.sanghBranch === 'string' && bootstrapUser.sanghBranch.trim()
        ? bootstrapUser.sanghBranch.trim()
        : sanghBranch;
      const resolvedUserName = typeof bootstrapUser?.name === 'string' && bootstrapUser.name.trim()
        ? bootstrapUser.name.trim()
        : adminName;
      const hasSettings = Boolean(payload.settingsResolved && typeof payload.settingsResolved === 'object');

      bootstrapSummary = {
        tenantName: resolvedTenantName,
        userName: resolvedUserName,
        branchCount: bootstrapBranches.length,
        billingEntityCount: bootstrapEntities.length,
        hasSettings,
      };
      deploymentVerified = true;
      pushStep({
        key: 'verify-bootstrap',
        label: 'Tenant application bootstrap verified (/api/v1/bootstrap)',
        ok: true,
        status: 'completed',
        detail: `${bootstrapBranches.length} branches · ${bootstrapEntities.length} entities`,
      });
    } catch (error) {
      pushStep({
        key: 'verify-bootstrap',
        label: 'Tenant application bootstrap verification warning',
        ok: false,
        status: 'warning',
        detail: formatErrorMessage(error, 'Could not verify /api/v1/bootstrap for new tenant.'),
      });
    }
  } else {
    pushStep({
      key: 'verify-bootstrap',
      label: 'Tenant bootstrap verification skipped',
      ok: false,
      status: 'warning',
      detail: 'Skipped because admin login check did not return a token',
    });
  }

  return {
    sanghBranch,
    tenantSlug,
    sanghCode,
    entityId,
    settingId,
    branchId,
    esewaBranchId,
    monthlyFeeHeadId,
    renewalFeeHeadId,
    insuranceFeeHeadId,
    monthlyRuleId,
    renewalRuleId,
    adminUserId,
    adminEmail,
    vehicleCategoryIds,
    permissionPolicyIds,
    uploadedLogoUrl,
    deploymentVerified,
    bootstrapSummary,
    steps,
  };
}

export async function triggerTqmsVehicleSync(): Promise<TqmsSyncResult> {
  const payload = await apiClient.get<unknown>(endpoints.tqms.syncVehicleTypes);
  const record = asRecord(parseJsonIfString(payload)) ?? {};
  const data = asRecord(parseJsonIfString(record.data ?? record.Data)) ?? record;
  const candidate = data.message ?? record.message ?? data.status ?? 'TQMS vehicle sync finished.';
  const message = typeof candidate === 'string' && candidate.trim()
    ? candidate.trim()
    : 'TQMS vehicle sync finished.';
  return { message, raw: record };
}
