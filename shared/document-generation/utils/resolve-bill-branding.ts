import { organizationConfig, type OrganizationBranch, type OrganizationConfig } from '@/constants/organization';
import { isValidBillingEntityLogoUrl } from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { extractResolvedLogoUrl } from '@/features/bootstrap/api/bootstrap.api';
import {
  getDefaultReceiptPageSize,
  type ReceiptTemplateSettings,
} from '@/features/settings/api/grouped-settings.api';
import { extractStreamRows } from '@/lib/api/stream-resource';
import { resolvePublicFileUrl } from '@/shared/files';
import type { CompanyBrandingOptions } from '../types/document.types';

export { extractResolvedLogoUrl };

const frontendOrganization: OrganizationConfig = organizationConfig;

export const DEFAULT_COMPANY_BRANDING: CompanyBrandingOptions = {
  name: frontendOrganization.nameNepali || 'नारायणी यातायात व्यवसायी संघ',
  officeAddress: frontendOrganization.officeAddress || 'मुख्य कार्यालय, हेटौंडा - ४, परिजातपथ',
  regionalOfficeText: '(क्षेत्रीय तथा शाखा कार्यालयहरू: चितवन, बीरगंज, काठमाडौं, पथलैया)',
  organizationPurpose: frontendOrganization.organizationPurpose || 'सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क',
  logoUrl: frontendOrganization.logoUrl,
  panNumber: frontendOrganization.panNumber,
  registrationNumber: frontendOrganization.registrationNumber,
};

export type ResolvableBrandingEntity = Pick<
  BillingEntityRecord,
  'id' | 'registrationNumber' | 'panNumber'
> & Partial<Pick<BillingEntityRecord, 'entity' | 'address' | 'isDefault' | 'status' | 'logoUrl' | 'email'>>;

function readBrandingText(record: Record<string, unknown>, keys: readonly string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return '';
}

function readBrandingDefaultFlag(record: Record<string, unknown>): boolean {
  for (const key of ['Default', 'isDefault', 'is_default', 'default']) {
    const value = record[key];
    if (value === true || value === 1 || value === 'true') return true;
  }
  return false;
}

export function extractBrandingEntities(payload: unknown): ResolvableBrandingEntity[] {
  const rows = extractStreamRows(payload);
  if (rows.length === 0 && payload && typeof payload === 'object' && !Array.isArray(payload)) {
    rows.push(payload);
  }

  const entities: ResolvableBrandingEntity[] = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const record = row as Record<string, unknown>;
    const id = record.id !== undefined && record.id !== null ? String(record.id).trim() : '';
    if (!id) continue;
    const rawInner = record.inner_content ?? record.innerContent;
    const inner = typeof rawInner === 'string'
      ? (() => {
        try {
          return JSON.parse(rawInner) as Record<string, unknown>;
        } catch {
          return null;
        }
      })()
      : rawInner && typeof rawInner === 'object'
        ? rawInner as Record<string, unknown>
        : null;
    if (!inner) continue;

    const entity = readBrandingText(inner, ['Entity', 'entity', 'name', 'organizationName']);
    const address = readBrandingText(inner, ['Address', 'address']);
    const isDefault = readBrandingDefaultFlag(inner);
    const statusRaw = readBrandingText(inner, ['Status', 'status']).toUpperCase();
    const status: BillingEntityRecord['status'] = statusRaw === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const registrationNumber = readBrandingText(inner, [
      'Registration Number',
      'registrationNumber',
      'registration_number',
    ]);
    const panNumber = readBrandingText(inner, ['PAN number', 'panNumber', 'pan_number', 'pan']);
    const email = readBrandingText(inner, ['Email', 'email']);
    const rawLogoUrl = readBrandingText(inner, ['logoUrl', 'logo_url', 'LogoUrl', 'logo']);
    const logoUrl = rawLogoUrl && isValidBillingEntityLogoUrl(rawLogoUrl) ? rawLogoUrl : undefined;

    entities.push({
      id,
      entity,
      address,
      isDefault,
      status,
      registrationNumber,
      panNumber,
      ...(email ? { email } : {}),
      ...(logoUrl ? { logoUrl } : {}),
    });
  }
  return entities;
}

export function resolveBillBranding(
  bill: SavedBill,
  entities: readonly ResolvableBrandingEntity[],
  organization?: Partial<OrganizationConfig>,
  receiptTemplate?: ReceiptTemplateSettings,
  settingsLogoUrl?: string | null,
): Partial<CompanyBrandingOptions> {
  const activeTemplate = receiptTemplate ?? organization?.receiptTemplate;
  const entityId = bill.content.items.find((item) => item.billingEntityId)?.billingEntityId;
  const defaultEntity = entities.find((record) => record.status !== 'INACTIVE' && record.isDefault)
    ?? entities.find((record) => record.isDefault);
  const itemEntity = entityId ? entities.find((record) => record.id === entityId) : undefined;
  const entity = itemEntity ?? defaultEntity;

  const name = (
    activeTemplate?.organizationNameOverride?.trim()
    || itemEntity?.entity?.trim()
    || defaultEntity?.entity?.trim()
    || organization?.nameNepali?.trim()
    || DEFAULT_COMPANY_BRANDING.name
  );
  const officeAddress = (
    activeTemplate?.officeAddressOverride?.trim()
    || itemEntity?.address?.trim()
    || defaultEntity?.address?.trim()
    || organization?.officeAddress?.trim()
    || DEFAULT_COMPANY_BRANDING.officeAddress
  );
  const isDefaultNarayani = name === DEFAULT_COMPANY_BRANDING.name;
  const regionalOfficeText = (
    activeTemplate?.regionalOfficeText?.trim()
    || organization?.regionalOfficeText?.trim()
    || (isDefaultNarayani ? DEFAULT_COMPANY_BRANDING.regionalOfficeText : '')
  );
  const organizationPurpose = (
    activeTemplate?.organizationPurpose?.trim()
    || organization?.organizationPurpose?.trim()
    || DEFAULT_COMPANY_BRANDING.organizationPurpose
  );
  const billBranchName = bill.content.branch.name.trim().toLocaleLowerCase();
  const branchRegistrationNumber = organization?.branches
    ?.find((branch) => branch.name.trim().toLocaleLowerCase() === billBranchName)
    ?.registrationNumber?.trim();
  const registrationNumber = (
    branchRegistrationNumber
    || entity?.registrationNumber?.trim()
    || defaultEntity?.registrationNumber?.trim()
    || organization?.registrationNumber?.trim()
    || (isDefaultNarayani ? DEFAULT_COMPANY_BRANDING.registrationNumber : undefined)
  );
  const panNumber = (
    entity?.panNumber?.trim()
    || defaultEntity?.panNumber?.trim()
    || organization?.panNumber?.trim()
    || (isDefaultNarayani ? DEFAULT_COMPANY_BRANDING.panNumber : undefined)
  );
  const trimmedSettingsLogo = settingsLogoUrl?.trim() ?? '';
  const validSettingsLogoUrl = trimmedSettingsLogo && isValidBillingEntityLogoUrl(trimmedSettingsLogo)
    ? trimmedSettingsLogo
    : '';
  const rawLogoUrl = (
    itemEntity?.logoUrl?.trim()
    || defaultEntity?.logoUrl?.trim()
    || organization?.logoUrl?.trim()
    || validSettingsLogoUrl
    || (isDefaultNarayani ? DEFAULT_COMPANY_BRANDING.logoUrl : undefined)
  );
  const logoUrl = rawLogoUrl ? resolvePublicFileUrl(rawLogoUrl) : undefined;
  const contactBranches: OrganizationBranch[] | undefined = (
    activeTemplate?.contactBranches && activeTemplate.contactBranches.length > 0
      ? activeTemplate.contactBranches
        .map((branch) => ({
          name: branch.name.trim(),
          phoneNumbers: branch.phones
            .split(/[,/]+/u)
            .map((phone) => phone.trim())
            .filter(Boolean),
        }))
        .filter((branch) => branch.phoneNumbers.length > 0)
      : undefined
  );
  const email = (
    activeTemplate?.emailOverride?.trim()
    || itemEntity?.email?.trim()
    || defaultEntity?.email?.trim()
    || undefined
  );
  const organizationNameEnglish = activeTemplate?.organizationNameEnglish?.trim() || undefined;
  const noticeTitle = activeTemplate?.noticeTitle?.trim() || undefined;
  const noticeLines = (activeTemplate?.noticeLines ?? [])
    .map((line) => line.trim())
    .filter(Boolean);
  const layout = activeTemplate?.layout;
  const pageSize = activeTemplate?.pageSize ?? getDefaultReceiptPageSize(layout ?? 'classic_standard');
  const receiptTitle = activeTemplate?.receiptTitle?.trim() || 'नगदी रसिद';
  const footerNote = activeTemplate?.footerNote?.trim() || undefined;

  return {
    ...(name ? { name } : {}),
    ...(organizationNameEnglish ? { organizationNameEnglish } : {}),
    ...(officeAddress ? { officeAddress } : {}),
    ...(regionalOfficeText ? { regionalOfficeText } : { regionalOfficeText: '' }),
    ...(organizationPurpose ? { organizationPurpose } : {}),
    ...(email ? { email } : {}),
    ...(registrationNumber ? { registrationNumber } : {}),
    ...(panNumber ? { panNumber } : {}),
    ...(logoUrl ? { logoUrl } : {}),
    ...(receiptTitle ? { receiptTitle } : {}),
    ...(layout ? { layout } : {}),
    pageSize,
    ...(activeTemplate?.showLogo !== undefined ? { showLogo: activeTemplate.showLogo } : {}),
    ...(activeTemplate?.showPanNumber !== undefined ? { showPanNumber: activeTemplate.showPanNumber } : {}),
    ...(activeTemplate?.showRegistrationNumber !== undefined ? { showRegistrationNumber: activeTemplate.showRegistrationNumber } : {}),
    ...(activeTemplate?.showBranchContacts !== undefined ? { showBranchContacts: activeTemplate.showBranchContacts } : {}),
    ...(activeTemplate?.showWatermark !== undefined ? { showWatermark: activeTemplate.showWatermark } : {}),
    ...(contactBranches && contactBranches.length > 0 ? { contactBranches } : {}),
    ...(noticeTitle ? { noticeTitle } : {}),
    ...(noticeLines.length > 0 ? { noticeLines } : {}),
    ...(footerNote ? { footerNote } : {}),
  };
}
