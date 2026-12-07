import { formatCurrency, toEnglishDigits, toNepaliDigits } from '@/utils/numbers';
import { convertADtoBS } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

export function resolveVehicleFinalDigits(vehicleNumber: string, finalDigits?: string | null): string {
  const explicitDigits = finalDigits ? toEnglishDigits(finalDigits.trim()) : '';
  if (explicitDigits) return explicitDigits;
  return toEnglishDigits(vehicleNumber).match(/[0-9]+$/u)?.[0] ?? '';
}

export function formatVehicleNumberWithoutFinalDigits(vehicleNumber: string, finalDigits?: string | null): string {
  const englishVehicleNumber = toEnglishDigits(vehicleNumber.trim());
  const digits = resolveVehicleFinalDigits(englishVehicleNumber, finalDigits);
  if (!digits) return englishVehicleNumber;

  const vehiclePrefix = englishVehicleNumber.endsWith(digits)
    ? englishVehicleNumber.slice(0, -digits.length).replace(/[\s-]+$/u, '')
    : englishVehicleNumber;
  return vehiclePrefix || englishVehicleNumber;
}

export function formatVehicleNumberWithFinalDigits(vehicleNumber: string, finalDigits?: string | null): string {
  const englishVehicleNumber = toEnglishDigits(vehicleNumber.trim());
  const digits = resolveVehicleFinalDigits(englishVehicleNumber, finalDigits);
  if (!digits) return englishVehicleNumber;

  const displayedNumber = formatVehicleNumberWithoutFinalDigits(englishVehicleNumber, digits);
  return `${displayedNumber}       antim anka: ${digits}`;
}

export function formatReportDate(value: string): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return toNepaliDigits(value.replaceAll('-', '/'));
  try {
    return toNepaliDigits(convertADtoBS(date).replaceAll('-', '/'));
  } catch {
    return toNepaliDigits(value.replaceAll('-', '/'));
  }
}

export function formatReportAmount(value: number): string {
  return toNepaliDigits(formatCurrency(value));
}

export function normalizeReportKey(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, '').toLocaleLowerCase();
}
