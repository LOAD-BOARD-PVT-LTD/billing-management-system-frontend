import { parseTqmsDateToGregorian } from '@/features/vehicle/tqms/utils/tqms-vehicle-compliance';

export type DatePreset = 'all' | 'today' | 'yesterday' | 'thisWeek' | 'thisMonth' | 'custom';
export type UnpaidAge = 'all' | '0-30' | '31-90' | '91-180' | '180+';
export type ComplianceStatusFilter = 'all' | 'expired' | 'valid' | 'unknown';
export type CompliancePhoneFilter = 'all' | 'hasPhone' | 'noPhone';

export interface ArrearsFiltersState {
	search: string;
	vehicleTypes: string[];
	phoneFilter: CompliancePhoneFilter;
	statusFilter: ComplianceStatusFilter;
	datePreset: DatePreset;
	dateFrom: string;
	dateTo: string;
	branch: string;
	unpaidAge: UnpaidAge;
}

export const DEFAULT_ARREARS_FILTERS: ArrearsFiltersState = {
	search: '',
	vehicleTypes: [],
	phoneFilter: 'all',
	statusFilter: 'all',
	datePreset: 'all',
	dateFrom: '',
	dateTo: '',
	branch: 'all',
	unpaidAge: 'all',
};

export function normalizeVehicleTypeFilterKey(value: string): string {
	return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function matchesVehicleTypes(
	rowVehicleType: string,
	selectedVehicleTypes: readonly string[],
): boolean {
	if (selectedVehicleTypes.length === 0) return true;
	const rowKey = normalizeVehicleTypeFilterKey(rowVehicleType);
	if (!rowKey) return false;
	const selectedKeys = new Set(selectedVehicleTypes.map(normalizeVehicleTypeFilterKey).filter(Boolean));
	return selectedKeys.has(rowKey);
}

function toWesternDigits(value: string): string {
	return value.replace(/[०-९]/g, (digit) => String('०१२३४५६७८९'.indexOf(digit)));
}

function toDateInputValue(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

export function getDatePresetRange(
	preset: DatePreset,
	currentDate = new Date(),
): { from: string; to: string } {
	const today = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());
	if (preset === 'all' || preset === 'custom') return { from: '', to: '' };
	if (preset === 'today') {
		const value = toDateInputValue(today);
		return { from: value, to: value };
	}

	if (preset === 'yesterday') {
		const yesterday = new Date(today);
		yesterday.setDate(yesterday.getDate() - 1);
		const value = toDateInputValue(yesterday);
		return { from: value, to: value };
	}

	if (preset === 'thisWeek') {
		const from = new Date(today);
		const daysSinceMonday = (from.getDay() + 6) % 7;
		from.setDate(from.getDate() - daysSinceMonday);
		return { from: toDateInputValue(from), to: toDateInputValue(today) };
	}

	const from = new Date(today.getFullYear(), today.getMonth(), 1);
	return { from: toDateInputValue(from), to: toDateInputValue(today) };
}

export function normalizeComplianceDate(value: string): string {
	const parsedTqmsDate = parseTqmsDateToGregorian(value);
	if (parsedTqmsDate) return toDateInputValue(parsedTqmsDate);

	const normalized = toWesternDigits(value.trim()).replaceAll('/', '-');
	const parsed = new Date(normalized);
	return Number.isNaN(parsed.getTime()) ? '' : toDateInputValue(parsed);
}

export function matchesUnpaidAge(
	expiryDate: string,
	age: UnpaidAge,
	currentDate = new Date(),
): boolean {
	if (age === 'all') return true;
	const normalizedExpiry = normalizeComplianceDate(expiryDate);
	if (!normalizedExpiry) return false;

	const [expiryYear, expiryMonth, expiryDay] = normalizedExpiry.split('-').map(Number);
	const todayOrdinal = Date.UTC(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());
	const expiryOrdinal = Date.UTC(expiryYear, expiryMonth - 1, expiryDay);
	const overdueDays = Math.floor((todayOrdinal - expiryOrdinal) / 86_400_000);
	if (overdueDays < 0) return false;
	if (age === '0-30') return overdueDays <= 30;
	if (age === '31-90') return overdueDays >= 31 && overdueDays <= 90;
	if (age === '91-180') return overdueDays >= 91 && overdueDays <= 180;
	return overdueDays >= 181;
}
