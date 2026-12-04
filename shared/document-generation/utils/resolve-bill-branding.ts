import type { OrganizationConfig } from '@/constants/organization';
import type { SavedBill } from '@/features/billing/model/bill.types';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { CompanyBrandingOptions } from '../types/document.types';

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

  const name = entity?.entity?.trim() || organization?.nameNepali?.trim();
  const officeAddress = entity?.address?.trim() || organization?.officeAddress?.trim();
  const regionalOfficeText = organization?.regionalOfficeText?.trim();
  const organizationPurpose = organization?.organizationPurpose?.trim();
  const registrationNumber = entity?.registrationNumber?.trim() || organization?.registrationNumber?.trim();
  const panNumber = entity?.panNumber?.trim() || organization?.panNumber?.trim();
  const logoUrl = organization?.logoUrl?.trim();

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
