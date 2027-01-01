import type { OrganizationBranch } from '@/constants/organization';
import type { ReceiptPageSize, ReceiptTemplatePreset } from '@/features/settings/api/grouped-settings.api';

export type DocumentOrientation = 'portrait' | 'landscape';

export type DocumentOptions = {
  orientation: DocumentOrientation;
  copies: number;
  pageFormat?: 'a4' | 'receipt';
  autoPaging?: boolean | 'slice' | 'text';
  filename?: string;
};

export type CompanyBrandingOptions = {
  name: string;
  organizationNameEnglish?: string;
  officeAddress: string;
  regionalOfficeText: string;
  organizationPurpose: string;
  email?: string;
  logoUrl?: string;
  panNumber?: string;
  registrationNumber?: string;
  receiptTitle?: string;
  layout?: ReceiptTemplatePreset;
  pageSize?: ReceiptPageSize;
  showLogo?: boolean;
  showPanNumber?: boolean;
  showRegistrationNumber?: boolean;
  showBranchContacts?: boolean;
  showWatermark?: boolean;
  contactBranches?: readonly OrganizationBranch[];
  noticeTitle?: string;
  noticeLines?: readonly string[];
  footerNote?: string;
};
