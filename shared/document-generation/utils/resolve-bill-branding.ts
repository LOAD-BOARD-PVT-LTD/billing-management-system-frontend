import { organizationConfig, type OrganizationConfig } from '@/constants/organization';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { CompanyBrandingOptions } from '../types/document.types';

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
> & Partial<Pick<BillingEntityRecord, 'entity' | 'address' | 'isDefault' | 'status'>>;

export function resolveBillBranding(
  bill: SavedBill,
  entities: readonly ResolvableBrandingEntity[],
  organization?: Partial<OrganizationConfig>,
): Partial<CompanyBrandingOptions> {
  const entityId = bill.content.items.find((item) => item.billingEntityId)?.billingEntityId;
  const entity = (entityId ? entities.find((record) => record.id === entityId) : undefined)
    ?? entities.find((record) => record.isDefault);

  const name = entity?.entity?.trim() || organization?.nameNepali?.trim() || DEFAULT_COMPANY_BRANDING.name;
  const officeAddress = entity?.address?.trim() || organization?.officeAddress?.trim() || DEFAULT_COMPANY_BRANDING.officeAddress;
  const regionalOfficeText = organization?.regionalOfficeText?.trim() || DEFAULT_COMPANY_BRANDING.regionalOfficeText;
  const organizationPurpose = organization?.organizationPurpose?.trim() || DEFAULT_COMPANY_BRANDING.organizationPurpose;
  const billBranchName = bill.content.branch.name.trim().toLocaleLowerCase();
  const branchRegistrationNumber = organization?.branches
    ?.find((branch) => branch.name.trim().toLocaleLowerCase() === billBranchName)
    ?.registrationNumber?.trim();
  const registrationNumber = branchRegistrationNumber
    || entity?.registrationNumber?.trim()
    || organization?.registrationNumber?.trim()
    || DEFAULT_COMPANY_BRANDING.registrationNumber;
  const panNumber = entity?.panNumber?.trim() || organization?.panNumber?.trim() || DEFAULT_COMPANY_BRANDING.panNumber;
  const logoUrl = organization?.logoUrl?.trim() || DEFAULT_COMPANY_BRANDING.logoUrl;

  return {
    ...(name ? { name } : {}),
    ...(officeAddress ? { officeAddress } : {}),
    ...(regionalOfficeText ? { regionalOfficeText } : {}),
    ...(organizationPurpose ? { organizationPurpose } : {}),
    ...(registrationNumber ? { registrationNumber } : {}),
    ...(panNumber ? { panNumber } : {}),
    ...(logoUrl ? { logoUrl } : {}),
  };
}
