export {
  DEFAULT_COMPANY_BRANDING,
  resolveBillBranding,
  type ResolvableBrandingEntity,
} from './utils/resolve-bill-branding';
export { BILL_FOOTER_LABELS, getBillFooterDetails } from './utils/bill-footer';
export { formatAmountInNepaliWords, formatDocumentCurrency, formatDocumentCount } from './utils/format-currency';
export { formatDocumentNepaliDate, formatDocumentTime, formatDocumentEnglishTimestamp } from './utils/format-date';
export type { DocumentOptions, CompanyBrandingOptions, DocumentOrientation } from './types/document.types';
