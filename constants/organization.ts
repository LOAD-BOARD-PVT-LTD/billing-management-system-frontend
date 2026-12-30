import type { ReceiptTemplateSettings } from '@/features/settings/api/grouped-settings.api';

export interface OrganizationBranch {
  name: string;
  phoneNumbers: readonly string[];
  registrationNumber?: string;
}

export interface OrganizationConfig {
  organizationId?: string;
  nameNepali: string;
  nameEnglish: string;
  logoUrl?: string;
  officeAddress?: string;
  regionalOfficeText?: string;
  organizationPurpose?: string;
  panNumber?: string;
  registrationNumber?: string;
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  themeMode?: 'light' | 'dark' | 'system';
  borderRadius?: 'compact' | 'comfortable' | 'rounded';
  currencySymbol: string;
  featureFlags?: {
    generalBilling?: boolean;
  };
  receiptTemplate?: ReceiptTemplateSettings;
  branches?: readonly OrganizationBranch[];
}

export const organizationThemeDefaults = {
  primaryColor: '#315D78',
  secondaryColor: '#64748B',
  accentColor: '#0F766E',
  themeMode: 'light',
  borderRadius: 'comfortable',
} as const;

export const organizationConfig = {
  nameNepali: process.env.NEXT_PUBLIC_ORG_NAME_NEPALI?.trim() || 'नारायणी यातायात व्यवसायी संघ',
  nameEnglish: process.env.NEXT_PUBLIC_ORG_NAME_ENGLISH?.trim() || 'Narayani Internal Billing',
  logoUrl: process.env.NEXT_PUBLIC_ORG_LOGO_URL?.trim() || undefined,
  ...organizationThemeDefaults,
  currencySymbol: 'Rs.',
  branches: [
    { name: 'हेटौंडा', phoneNumbers: ['०५७ ५२०६७०'] },
    { name: 'चितवन', phoneNumbers: ['०५६ ५९५२०८'] },
    { name: 'बीरगंज', phoneNumbers: ['०५१ ४१९१०१'] },
    { name: 'काठमाडौं', phoneNumbers: ['०१ ५१९५४७७'] },
    { name: 'पथलैया', phoneNumbers: ['९८४५०५९४७५'] },
  ],
  featureFlags: {
    generalBilling: false,
  },
} as const satisfies OrganizationConfig;