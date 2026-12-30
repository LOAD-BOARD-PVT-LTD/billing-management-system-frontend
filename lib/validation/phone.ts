import { toEnglishDigits } from '@/utils/numbers';

export const INVALID_PHONE_NUMBER_ERROR =
  'मान्य १० अंकको मोबाइल नम्बर (९ बाट सुरु हुने, उदा. 9841234567) लेख्नुहोस्।';

export const INVALID_HOTLINE_NUMBER_ERROR =
  'मान्य १० अंकको मोबाइल नम्बर (९ बाट सुरु हुने) वा नेपालको ल्यान्डलाइन नम्बर (उदा. 9841234567 वा 057-522338) लेख्नुहोस्।';

export const INVALID_PHONE_NUMBER_ERROR_EN =
  'Enter a valid 10-digit mobile number starting with 9 (e.g. 9841234567).';

export const INVALID_HOTLINE_NUMBER_ERROR_EN =
  'Enter a valid 10-digit mobile number starting with 9 or Nepal landline number (e.g. 9841234567 or 057-522338).';

export const REQUIRED_PHONE_NUMBER_ERROR = 'फोन नम्बर आवश्यक छ।';

export const PHONE_NUMBER_MAX_LENGTH = 10;

const TEN_DIGIT_MOBILE_REGEX = /^9\d{9}$/u;
const NEPAL_LANDLINE_PHONE_REGEX = /^(?:01[- ]?(\d{7})|0[2-9]\d[- ]?(\d{6}))$/u;

export interface PhoneValidationOptions {
  required?: boolean;
  allowHotline?: boolean;
  allowLandline?: boolean;
  requiredMessage?: string;
  invalidMessage?: string;
}

export function sanitizePhoneNumberInput(
  value: string,
  options?: Pick<PhoneValidationOptions, 'allowHotline' | 'allowLandline'>,
): string {
  const english = toEnglishDigits(value);
  if (options?.allowHotline || options?.allowLandline) {
    const cleaned = english.replace(/[^\d-]/gu, '');
    const landlineHyphenMatch = /^(01|0[2-9]\d)-(.*)$/u.exec(cleaned);
    if (landlineHyphenMatch) {
      const areaCode = landlineHyphenMatch[1];
      const maxSubscriberDigits = areaCode === '01' ? 7 : 6;
      const subscriber = landlineHyphenMatch[2].replace(/\D/gu, '').slice(0, maxSubscriberDigits);
      return `${areaCode}-${subscriber}`;
    }
  }
  return english.replace(/\D/gu, '');
}

export function normalizePhoneInput(value: string): string {
  return toEnglishDigits(value).trim();
}

export function isValidPhoneNumber(
  rawValue: string,
  options?: Pick<PhoneValidationOptions, 'allowHotline' | 'allowLandline'>,
): boolean {
  const normalized = normalizePhoneInput(rawValue);
  if (!normalized) {
    return false;
  }

  if (TEN_DIGIT_MOBILE_REGEX.test(normalized)) {
    // Reject all-same-digit dummy numbers such as 9999999999.
    return !/^(.)\1{9}$/u.test(normalized);
  }

  if (options?.allowHotline || options?.allowLandline) {
    const landlineMatch = NEPAL_LANDLINE_PHONE_REGEX.exec(normalized);
    if (landlineMatch) {
      const subscriber = landlineMatch[1] ?? landlineMatch[2] ?? '';
      return subscriber.length > 0 && !/^0+$/u.test(subscriber);
    }
  }

  return false;
}

export function validatePhoneNumber(
  value: string,
  options?: PhoneValidationOptions,
): string | null {
  const normalized = normalizePhoneInput(value);
  if (!normalized) {
    return options?.required ? (options.requiredMessage ?? REQUIRED_PHONE_NUMBER_ERROR) : null;
  }
  if (!isValidPhoneNumber(normalized, {
    allowHotline: options?.allowHotline,
    allowLandline: options?.allowLandline,
  })) {
    return options?.invalidMessage ?? INVALID_PHONE_NUMBER_ERROR;
  }
  return null;
}
