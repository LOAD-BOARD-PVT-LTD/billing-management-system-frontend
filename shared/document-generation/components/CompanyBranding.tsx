import Image from 'next/image';
import { organizationConfig, type OrganizationConfig } from '@/constants/organization';
import type { CompanyBrandingOptions } from '../types/document.types';

const frontendOrganization: OrganizationConfig = organizationConfig;

export const DEFAULT_COMPANY_BRANDING: CompanyBrandingOptions = {
  name: frontendOrganization.nameNepali || 'नारायणी यातायात व्यवसायी संघ',
  officeAddress: frontendOrganization.officeAddress || 'मुख्य कार्यालय, हेटौंडा - ४, परिजातपथ',
  regionalOfficeText: frontendOrganization.regionalOfficeText
    || '(क्षेत्रीय तथा शाखा कार्यालयहरू: चितवन, बीरगंज, काठमाडौं, पथलैया)',
  organizationPurpose: frontendOrganization.organizationPurpose || 'सदस्यता / सदस्यता नवीकरण / हितकोष शुल्क',
  logoUrl: frontendOrganization.logoUrl,
  panNumber: frontendOrganization.panNumber,
  registrationNumber: frontendOrganization.registrationNumber,
};

export function CompanyBranding({ branding }: { branding: CompanyBrandingOptions }) {
  const logoSrc = branding.logoUrl || '/narayani-logo.jpeg';
  return (
    <div className="document-branding">
      <div className="document-logo">
        <Image
          src={logoSrc}
          alt={branding.name}
          width={80}
          height={80}
          unoptimized={!logoSrc.startsWith('/')}
          priority
        />
      </div>
      <div className="document-organization">
        <h1>{branding.name}</h1>
        <p>{branding.officeAddress}</p>
        <p>{branding.regionalOfficeText}</p>
        <p className="document-purpose">{branding.organizationPurpose}</p>
        <h2>नगदी रसिद</h2>
      </div>
    </div>
  );
}
