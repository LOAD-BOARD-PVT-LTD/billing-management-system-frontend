export function isZeroAmountText(value: string | number): boolean {
	if (typeof value === 'number') {
		return !Number.isFinite(value) || value === 0;
	}
	const trimmed = value.trim();
	if (!trimmed) return false;
	const parsed = Number(trimmed);
	return Number.isFinite(parsed) && parsed === 0;
}

export function getFocusedAmountDraft(value: string | number): string {
	return isZeroAmountText(value) ? '' : String(value);
}

export function parseBillingAmountInput(raw: string): number {
	const trimmed = raw.trim();
	if (!trimmed) return 0;
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed) || parsed < 0) return 0;
	return parsed;
}
