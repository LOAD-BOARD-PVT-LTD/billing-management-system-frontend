import { toEnglishDigits } from '@/utils/numbers';

export const INVALID_PHONE_NUMBER_ERROR =
  'मान्य फोन नम्बर लेख्नुहोस् (उदा. 9841234567, 057-520670 वा +977-9841234567)।';

export const INVALID_PHONE_NUMBER_ERROR_EN =
  'Enter a valid phone number (e.g. 9841234567, 057-520670, or +977-9841234567).';

export const REQUIRED_PHONE_NUMBER_ERROR = 'फोन नम्बर आवश्यक छ।';

const ALLOWED_PHONE_CHARS_REGEX = /^\+?[0-9\s\-().]+$/u;
const NEPAL_MOBILE_REGEX = /^9[678]\d{8}$/u;
const NEPAL_LANDLINE_NATIONAL_REGEX = /^0[1-9]\d{7}$/u;
const NEPAL_LANDLINE_SUBSCRIBER_REGEX = /^[1-9]\d{7}$/u;
const NEPAL_HOTLINE_REGEX = /^(1660|1810)\d{7}$/u;
const INTERNATIONAL_E164_REGEX = /^\+[1-9]\d{6,14}$/u;

export interface PhoneValidationOptions {
  required?: boolean;
  allowHotline?: boolean;
  requiredMessage?: string;
  invalidMessage?: string;
}

export function normalizePhoneInput(value: string): string {
  return toEnglishDigits(value).trim();
}

export function isValidPhoneNumber(
  rawValue: string,
  options?: Pick<PhoneValidationOptions, 'allowHotline'>,
): boolean {
  const normalized = normalizePhoneInput(rawValue);
  if (!normalized || normalized.length > 32) return false;
  if (!ALLOWED_PHONE_CHARS_REGEX.test(normalized)) return false;

  // Allow `+` only as a single leading character before digits/formatting.
  const withoutLeadingPlus = normalized.startsWith('+') ? normalized.slice(1) : normalized;
  if (withoutLeadingPlus.includes('+')) return false;

  const compact = normalized.replace(/[\s\-().]+/gu, '');
  if (!compact) return false;

  const digitsOnly = compact.startsWith('+') ? compact.slice(1) : compact;
  if (!/^\d+$/u.test(digitsOnly) || digitsOnly.length < 7 || digitsOnly.length > 15) {
    return false;
  }

  // Reject all-same-digit dummy numbers such as 0000000000, 1111111111, 9999999999.
  if (/^(.)\1+$/u.test(digitsOnly)) {
    return false;
  }

  const allowHotline = options?.allowHotline === true;

  // Nepal international numbers: +977..., 00977..., or 977... (>= 11 digits)
  if (
    compact.startsWith('+977')
    || compact.startsWith('00977')
    || (digitsOnly.startsWith('977') && digitsOnly.length >= 11)
  ) {
    const subscriber = compact.startsWith('+977')
      ? compact.slice(4)
      : compact.startsWith('00977')
        ? compact.slice(5)
        : digitsOnly.slice(3);
    const localSubscriber = subscriber.startsWith('0') ? subscriber.slice(1) : subscriber;
    if (
      NEPAL_MOBILE_REGEX.test(localSubscriber)
      || NEPAL_LANDLINE_SUBSCRIBER_REGEX.test(localSubscriber)
      || (allowHotline && NEPAL_HOTLINE_REGEX.test(localSubscriber))
    ) {
      return true;
    }
    return false;
  }

  // Non-Nepal international E.164 format (+<country><number>, 7-15 digits total)
  if (compact.startsWith('+')) {
    return INTERNATIONAL_E164_REGEX.test(compact);
  }

  // Nepal local numbers (mobile 98/97/96xxxxxxxx, landline 0X-XXXXXXX, or toll-free hotline)
  return (
    NEPAL_MOBILE_REGEX.test(digitsOnly)
    || NEPAL_LANDLINE_NATIONAL_REGEX.test(digitsOnly)
    || (allowHotline && NEPAL_HOTLINE_REGEX.test(digitsOnly))
  );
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
