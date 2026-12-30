'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  organizationConfig,
  organizationThemeDefaults,
  type OrganizationBranch,
  type OrganizationConfig,
} from '@/constants/organization';
import { isValidBillingEntityLogoUrl } from '@/features/administration/billing-entities/schemas/billing-entity.schema';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import { extractResolvedLogoUrl } from '@/features/bootstrap/api/bootstrap.api';
import { resolvePublicFileUrl } from '@/shared/files';

export { extractResolvedLogoUrl };

export interface OrganizationContextValue {
  organizationId: string | null;
  organization: OrganizationConfig;
  setActiveOrganization: (
    organizationId: string | null,
    configuration?: Partial<OrganizationConfig>,
  ) => void;
}

const OrganizationContext = createContext<OrganizationContextValue | null>(null);
const hexColorPattern = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu;
const safeLogoUrlPattern = /^(?:\/(?!\/)|https?:\/\/)/iu;

type OrganizationThemeState = {
  organizationId: string | null;
  organization: OrganizationConfig;
};

function sanitizeOptionalText(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function sanitizeBranches(
  branches: readonly OrganizationBranch[] | undefined,
  fallbackBranches: readonly OrganizationBranch[] | undefined,
): readonly OrganizationBranch[] | undefined {
  if (!Array.isArray(branches)) {
    return fallbackBranches;
  }
  return branches
    .map((branch) => ({
      name: typeof branch?.name === 'string' ? branch.name.trim() : '',
      phoneNumbers: Array.isArray(branch?.phoneNumbers)
        ? branch.phoneNumbers
          .map((phone: unknown) => (typeof phone === 'string' ? phone.trim() : ''))
          .filter(Boolean)
        : [],
      registrationNumber: sanitizeOptionalText(branch?.registrationNumber),
    }))
    .filter((branch) => branch.name.length > 0);
}

function fallbackConfiguration(organizationId: string | null): OrganizationConfig {
  if (!organizationId) {
    return organizationConfig;
  }
  const fallback: OrganizationConfig = {
    ...organizationThemeDefaults,
    currencySymbol: organizationConfig.currencySymbol,
    featureFlags: {
      generalBilling: organizationConfig.featureFlags?.generalBilling ?? false,
    },
    organizationId,
    nameNepali: 'सदस्यता शुल्क व्यवस्थापन प्रणाली',
    nameEnglish: 'Membership Billing System',
    logoUrl: undefined,
    officeAddress: undefined,
    regionalOfficeText: undefined,
    organizationPurpose: undefined,
    panNumber: undefined,
    registrationNumber: undefined,
    contactEmail: undefined,
    contactPhone: undefined,
    website: undefined,
    branches: [],
  };
  return fallback;
}

export function deriveOrganizationConfigFromTenantData(
  tenantId: string | null,
  entities: readonly BillingEntityRecord[],
  branches: readonly BranchRecord[],
  fallbackSanghName?: string | null,
  settingsLogoUrl?: string | null,
): Partial<OrganizationConfig> {
  const primaryEntity = entities.find((entity) => entity.status === 'ACTIVE' && entity.isDefault)
    ?? entities.find((entity) => entity.isDefault)
    ?? (entities.length === 1 ? entities[0] : undefined);

  const activeBranches = branches.filter((branch) => branch.status === 'ACTIVE');
  const sourceBranches = activeBranches.length > 0 ? activeBranches : branches;
  const mappedBranches: OrganizationBranch[] = sourceBranches
    .map((branch) => {
      const linkedEntities = entities.filter((entity) => branch.billingEntityIds.includes(entity.id));
      const defaultLinkedEntity = linkedEntities.find((entity) => entity.status === 'ACTIVE' && entity.isDefault)
        ?? linkedEntities.find((entity) => entity.status === 'ACTIVE');
      const registrationNumber = defaultLinkedEntity?.registrationNumber.trim();

      return {
        name: branch.name.trim(),
        phoneNumbers: branch.phone
          ? branch.phone.split(/[,/]+/u).map((part) => part.trim()).filter(Boolean)
          : [],
        ...(registrationNumber ? { registrationNumber } : {}),
      };
    })
    .filter((branch) => branch.name.length > 0);

  const regionalOfficeText = mappedBranches.length > 0
    ? `(शाखा कार्यालयहरू: ${mappedBranches.map((branch) => branch.name).join(', ')})`
    : undefined;

  const resolvedOrgName = primaryEntity?.entity.trim() || fallbackSanghName?.trim() || '';
  const entityLogoCandidate = primaryEntity?.logoUrl?.trim() ?? '';
  const settingsLogoCandidate = settingsLogoUrl?.trim() ?? '';
  const rawLogoCandidate = (
    (entityLogoCandidate && isValidBillingEntityLogoUrl(entityLogoCandidate) ? entityLogoCandidate : '')
    || (settingsLogoCandidate && isValidBillingEntityLogoUrl(settingsLogoCandidate) ? settingsLogoCandidate : '')
  );
  const resolvedLogoUrl = rawLogoCandidate
    ? resolvePublicFileUrl(rawLogoCandidate)
    : '';

  return {
    organizationId: tenantId ?? undefined,
    ...(resolvedOrgName ? { nameNepali: resolvedOrgName } : {}),
    ...(resolvedLogoUrl ? { logoUrl: resolvedLogoUrl } : {}),
    ...(primaryEntity?.address.trim() ? { officeAddress: primaryEntity.address.trim() } : {}),
    ...(primaryEntity?.panNumber.trim() ? { panNumber: primaryEntity.panNumber.trim() } : {}),
    ...(primaryEntity?.registrationNumber.trim() ? { registrationNumber: primaryEntity.registrationNumber.trim() } : {}),
    ...(primaryEntity?.email.trim() ? { contactEmail: primaryEntity.email.trim() } : {}),
    ...(primaryEntity?.phoneNumber.trim() || primaryEntity?.hotlineNumber.trim()
      ? { contactPhone: primaryEntity.phoneNumber.trim() || primaryEntity.hotlineNumber.trim() }
      : {}),
    ...(primaryEntity?.website.trim() ? { website: primaryEntity.website.trim() } : {}),
    ...(regionalOfficeText ? { regionalOfficeText } : {}),
    ...(mappedBranches.length > 0 ? { branches: mappedBranches } : {}),
  };
}

export function resolveOrganizationConfiguration(
  organizationId: string | null,
  configuration?: Partial<OrganizationConfig>,
): OrganizationThemeState {
  const fallback = fallbackConfiguration(organizationId);
  const input = configuration ?? {};
  const validColor = (value: unknown, defaultValue: string): string => (
    typeof value === 'string' && hexColorPattern.test(value) ? value : defaultValue
  );
  const logoCandidate = sanitizeOptionalText(input.logoUrl) ?? fallback.logoUrl;
  const logoUrl = typeof logoCandidate === 'string'
    && safeLogoUrlPattern.test(logoCandidate)
    && !/[\u0000-\u001f"'<>]/u.test(logoCandidate)
    ? logoCandidate
    : undefined;
  const themeMode = input.themeMode === 'dark' || input.themeMode === 'system'
    ? input.themeMode
    : organizationThemeDefaults.themeMode;
  const borderRadius = input.borderRadius === 'compact' || input.borderRadius === 'rounded'
    ? input.borderRadius
    : organizationThemeDefaults.borderRadius;

  return {
    organizationId,
    organization: {
      ...fallback,
      ...input,
      organizationId: organizationId ?? undefined,
      nameNepali: sanitizeOptionalText(input.nameNepali) ?? fallback.nameNepali,
      nameEnglish: sanitizeOptionalText(input.nameEnglish) ?? fallback.nameEnglish,
      logoUrl,
      officeAddress: sanitizeOptionalText(input.officeAddress) ?? fallback.officeAddress,
      regionalOfficeText: sanitizeOptionalText(input.regionalOfficeText) ?? fallback.regionalOfficeText,
      organizationPurpose: sanitizeOptionalText(input.organizationPurpose) ?? fallback.organizationPurpose,
      panNumber: sanitizeOptionalText(input.panNumber) ?? fallback.panNumber,
      registrationNumber: sanitizeOptionalText(input.registrationNumber) ?? fallback.registrationNumber,
      contactEmail: sanitizeOptionalText(input.contactEmail) ?? fallback.contactEmail,
      contactPhone: sanitizeOptionalText(input.contactPhone) ?? fallback.contactPhone,
      website: sanitizeOptionalText(input.website) ?? fallback.website,
      branches: sanitizeBranches(input.branches, fallback.branches),
      primaryColor: validColor(input.primaryColor, fallback.primaryColor ?? organizationThemeDefaults.primaryColor),
      secondaryColor: validColor(input.secondaryColor, fallback.secondaryColor ?? organizationThemeDefaults.secondaryColor),
      accentColor: validColor(input.accentColor, fallback.accentColor ?? organizationThemeDefaults.accentColor),
      themeMode,
      borderRadius,
      currencySymbol: sanitizeOptionalText(input.currencySymbol) ?? fallback.currencySymbol,
      featureFlags: {
        generalBilling: input.featureFlags?.generalBilling
          ?? fallback.featureFlags?.generalBilling
          ?? false,
      },
      ...(input.receiptTemplate
        ? { receiptTemplate: input.receiptTemplate }
        : fallback.receiptTemplate
          ? { receiptTemplate: fallback.receiptTemplate }
          : {}),
    },
  };
}

export function OrganizationProvider({
  children,
  organization,
  organizationId,
}: {
  children: ReactNode;
  organization?: Partial<OrganizationConfig>;
  organizationId?: string | null;
}) {
  const requestedOrganizationId = organizationId ?? organization?.organizationId ?? null;
  const resolvedDefault = useMemo(
    () => resolveOrganizationConfiguration(requestedOrganizationId, organization),
    [requestedOrganizationId, organization],
  );
  const [selection, setSelection] = useState<{
    requestedOrganizationId: string | null;
    organization: Partial<OrganizationConfig> | undefined;
    configuration: OrganizationThemeState;
  } | null>(null);
  const active = selection
    && selection.requestedOrganizationId === requestedOrganizationId
    && selection.organization === organization
    ? selection.configuration
    : resolvedDefault;

  const setActiveOrganization = useCallback((
    nextOrganizationId: string | null,
    configuration?: Partial<OrganizationConfig>,
  ) => {
    setSelection({
      requestedOrganizationId,
      organization,
      configuration: resolveOrganizationConfiguration(nextOrganizationId, configuration),
    });
  }, [requestedOrganizationId, organization]);

  const value = useMemo(() => ({
    ...active,
    setActiveOrganization,
  }), [active, setActiveOrganization]);

  return (
    <OrganizationContext.Provider value={value}>
      {children}
    </OrganizationContext.Provider>
  );
}

export function useOrganization(): OrganizationContextValue {
  const context = useContext(OrganizationContext);
  return context ?? {
    ...resolveOrganizationConfiguration(null),
    setActiveOrganization: () => {},
  };
}
