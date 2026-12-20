import {
	asSettingRecord,
	fetchGroupedSettingsDocument,
	findGroupedSettingRecord,
	getSettingResourceId,
	parseSettingJson,
	updateGroupedSettingsSection,
	type GroupedSettingsDocument,
	type JsonRecord,
} from '@/features/settings/api/grouped-settings.api';

export interface TqmsSanghBranchFilterDocument {
	resourceId: string | null;
	branchName: string;
}

export const DEFAULT_TQMS_SANGH_BRANCH_FILTER: TqmsSanghBranchFilterDocument = {
	resourceId: null,
	branchName: '',
};

function normalizeBranchToken(value: string): string {
	return value.trim().replace(/\s+/gu, ' ').toLocaleLowerCase();
}

export function normalizeBranchSlug(value: string): string {
	return normalizeBranchToken(value)
		.replace(/[\s_-]+/gu, '-')
		.replace(/^-+|-+$/gu, '');
}

export function matchesTqmsSanghBranch(branch: string, branchName: string): boolean {
	const selectedBranch = normalizeBranchToken(branchName);
	if (!selectedBranch) return true;
	const selectedSlug = normalizeBranchSlug(branchName);
	const normalizedBranch = normalizeBranchToken(branch);
	if (!normalizedBranch) return false;
	if (normalizedBranch.includes(selectedBranch)) return true;

	const tokens = normalizedBranch
		.split(/[,/;]+|\s+and\s+/iu)
		.map((entry) => entry.trim())
		.filter(Boolean);
	return tokens.some((token) => (
		token === selectedBranch
		|| (selectedSlug !== '' && normalizeBranchSlug(token) === selectedSlug)
	));
}

function parseLegacySetting(record: JsonRecord): TqmsSanghBranchFilterDocument | null {
	const content = asSettingRecord(parseSettingJson(record.inner_content ?? record.innerContent));
	if (content?.key !== 'tqms-sangh-branch-filter') return null;
	if (content.branchName !== undefined && typeof content.branchName !== 'string') {
		throw new Error('TQMS संघ शाखा फिल्टरको सुरक्षित गरिएको नाम अमान्य छ।');
	}
	const id = getSettingResourceId(record);
	if (!id) throw new Error('TQMS संघ शाखा फिल्टरको resource ID भेटिएन।');
	return { resourceId: id, branchName: (content.branchName ?? '').trim() };
}

export function selectTqmsSanghBranchFilter(
	grouped: GroupedSettingsDocument,
): TqmsSanghBranchFilterDocument {
	if (findGroupedSettingRecord(grouped.rawRecords)) {
		return {
			resourceId: grouped.resourceId,
			branchName: grouped.settings.SanghBranch,
		};
	}

	const matches = grouped.rawRecords.flatMap((record) => {
		const setting = parseLegacySetting(record);
		return setting ? [setting] : [];
	});
	if (matches.length > 1) throw new Error('TQMS संघ शाखा फिल्टरका एकभन्दा बढी सेटिङ भेटिए।');
	return matches[0] ?? DEFAULT_TQMS_SANGH_BRANCH_FILTER;
}

export async function fetchTqmsSanghBranchFilter(): Promise<TqmsSanghBranchFilterDocument> {
	return selectTqmsSanghBranchFilter(await fetchGroupedSettingsDocument());
}

export async function saveTqmsSanghBranchFilter(
	branchName: string,
	current: TqmsSanghBranchFilterDocument,
): Promise<TqmsSanghBranchFilterDocument> {
	const normalizedBranchName = branchName.trim();
	if (normalizedBranchName.length > 150) throw new Error('संघ शाखाको नाम १५० अक्षरभन्दा लामो हुन मिल्दैन।');
	if (!current.resourceId && !normalizedBranchName) return DEFAULT_TQMS_SANGH_BRANCH_FILTER;

	const saved = await updateGroupedSettingsSection(
		(grouped) => ({ ...grouped, SanghBranch: normalizedBranchName }),
		{ sanghBranch: normalizedBranchName, resourceIdHint: current.resourceId },
	);
	return { resourceId: saved.resourceId, branchName: normalizedBranchName };
}
