import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	getDatePresetRange,
	matchesUnpaidAge,
	normalizeComplianceDate,
} from '@/features/vehicle/compliance/utils/arrears-filters';

function localDateValue(date: Date): string {
	const year = date.getFullYear();
	const month = String(date.getMonth() + 1).padStart(2, '0');
	const day = String(date.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

function daysAgo(today: Date, days: number): string {
	const date = new Date(today);
	date.setDate(date.getDate() - days);
	return localDateValue(date);
}

describe('arrears filters', () => {
	it('resolves date presets to local date ranges', () => {
		const today = new Date(2026, 9, 15);
		assert.deepEqual(getDatePresetRange('all', today), { from: '', to: '' });
		assert.deepEqual(getDatePresetRange('today', today), { from: '2026-10-15', to: '2026-10-15' });
		assert.deepEqual(getDatePresetRange('yesterday', today), { from: '2026-10-14', to: '2026-10-14' });
		assert.deepEqual(getDatePresetRange('thisWeek', today), { from: '2026-10-12', to: '2026-10-15' });
		assert.deepEqual(getDatePresetRange('thisMonth', today), { from: '2026-10-01', to: '2026-10-15' });
	});

	it('normalizes BS dates and filters arrears by inclusive overdue-age bands', () => {
		const today = new Date(2026, 10, 29);
		assert.equal(normalizeComplianceDate('2083-08-12'), '2026-11-28');
		assert.equal(normalizeComplianceDate('2/18/2026 '), '2026-02-18');
		assert.equal(normalizeComplianceDate('3/11/2026 '), '2026-03-11');
		assert.equal(matchesUnpaidAge(daysAgo(today, 30), '0-30', today), true);
		assert.equal(matchesUnpaidAge(daysAgo(today, 31), '0-30', today), false);
		assert.equal(matchesUnpaidAge(daysAgo(today, 31), '31-90', today), true);
		assert.equal(matchesUnpaidAge(daysAgo(today, 90), '31-90', today), true);
		assert.equal(matchesUnpaidAge(daysAgo(today, 91), '91-180', today), true);
		assert.equal(matchesUnpaidAge(daysAgo(today, 180), '91-180', today), true);
		assert.equal(matchesUnpaidAge(daysAgo(today, 181), '180+', today), true);
		assert.equal(matchesUnpaidAge('2026-12-01', '0-30', today), false);
		assert.equal(matchesUnpaidAge('', 'all', today), true);
	});
});
