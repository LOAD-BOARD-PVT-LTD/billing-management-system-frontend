import { toEnglishDigits } from '@/utils/numbers';

export const INVALID_PHONE_NUMBER_ERROR =
  'मान्य फोन वा मोबाइल नम्बर लेख्नुहोस् (उदा. 9841234567 वा 057-522338)।';

export const INVALID_PHONE_NUMBER_ERROR_EN =
  'Enter a valid phone or mobile number (e.g. 9841234567 or 057-522338).';

export const REQUIRED_PHONE_NUMBER_ERROR = 'फोन नम्बर आवश्यक छ।';

export const PHONE_NUMBER_MAX_LENGTH = 10;

const TEN_DIGIT_PHONE_REGEX = /^\d{10}$/u;
const NEPAL_LANDLINE_PHONE_REGEX = /^(?:01[- ]?(\d{7})|0[2-9]\d[- ]?(\d{6}))$/u;

export interface PhoneValidationOptions {
  required?: boolean;
  allowHotline?: boolean;
  requiredMessage?: string;
  invalidMessage?: string;
}

export function sanitizePhoneNumberInput(value: string): string {
  const english = toEnglishDigits(value);
  const cleaned = english.replace(/[^\d-]/gu, '');
  const landlineHyphenMatch = /^(01|0[2-9]\d)-(.*)$/u.exec(cleaned);
  if (landlineHyphenMatch) {
    const areaCode = landlineHyphenMatch[1];
    const maxSubscriberDigits = areaCode === '01' ? 7 : 6;
    const subscriber = landlineHyphenMatch[2].replace(/\D/gu, '').slice(0, maxSubscriberDigits);
    return `${areaCode}-${subscriber}`;
  }
  return english.replace(/\D/gu, '').slice(0, PHONE_NUMBER_MAX_LENGTH);
}

export function normalizePhoneInput(value: string): string {
  return toEnglishDigits(value).trim();
}

export function isValidPhoneNumber(
  rawValue: string,
  options?: Pick<PhoneValidationOptions, 'allowHotline'>,
): boolean {
  void options;
  const normalized = normalizePhoneInput(rawValue);
  if (!normalized) {
    return false;
  }

  if (TEN_DIGIT_PHONE_REGEX.test(normalized)) {
    // Reject all-same-digit dummy numbers such as 0000000000, 1111111111, 9999999999.
    return !/^(.)\1{9}$/u.test(normalized);
  }

  const landlineMatch = NEPAL_LANDLINE_PHONE_REGEX.exec(normalized);
  if (landlineMatch) {
    const subscriber = landlineMatch[1] ?? landlineMatch[2] ?? '';
    return subscriber.length > 0 && !/^0+$/u.test(subscriber);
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
  if (!isValidPhoneNumber(normalized, { allowHotline: options?.allowHotline })) {
    return options?.invalidMessage ?? INVALID_PHONE_NUMBER_ERROR;
  }
  return null;
}
