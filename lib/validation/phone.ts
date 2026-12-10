import { toEnglishDigits } from '@/utils/numbers';

export const INVALID_PHONE_NUMBER_ERROR =
  'मान्य १० अंकको फोन नम्बर लेख्नुहोस् (उदा. 9841234567)।';

export const INVALID_PHONE_NUMBER_ERROR_EN =
  'Enter a valid 10-digit phone number (e.g. 9841234567).';

export const REQUIRED_PHONE_NUMBER_ERROR = 'फोन नम्बर आवश्यक छ।';

export const PHONE_NUMBER_MAX_LENGTH = 10;

const STRICT_TEN_DIGIT_PHONE_REGEX = /^\d{10}$/u;

export interface PhoneValidationOptions {
  required?: boolean;
  allowHotline?: boolean;
  requiredMessage?: string;
  invalidMessage?: string;
}

export function sanitizePhoneNumberInput(value: string): string {
  return toEnglishDigits(value).replace(/\D/gu, '').slice(0, PHONE_NUMBER_MAX_LENGTH);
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
  if (!STRICT_TEN_DIGIT_PHONE_REGEX.test(normalized)) {
    return false;
  }

  // Reject all-same-digit dummy numbers such as 0000000000, 1111111111, 9999999999.
  if (/^(.)\1{9}$/u.test(normalized)) {
    return false;
  }

  return true;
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
