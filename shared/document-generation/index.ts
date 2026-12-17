export {
  DEFAULT_COMPANY_BRANDING,
  resolveBillBranding,
  type ResolvableBrandingEntity,
} from './utils/resolve-bill-branding';
export { BILL_FOOTER_LABELS, getBillFooterDetails } from './utils/bill-footer';
export {
  formatAmountInNepaliWords,
  formatDocumentCurrency,
  formatDocumentCount,
  formatReceiptSerialNumber,
} from './utils/format-currency';
export {
  formatDocumentNepaliDate,
  formatDocumentNepaliTimestampDate,
  formatDocumentTime,
  formatDocumentEnglishTimestamp,
} from './utils/format-date';
export type { DocumentOptions, CompanyBrandingOptions, DocumentOrientation } from './types/document.types';
