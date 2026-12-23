import type { BillingRule } from '@/features/billing-rules/model/types';
import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import type { LinkedFeeRulesSettings } from '@/features/settings/api/linked-fee-rules.api';

type LinkedFeeReceipt = {
	status: string;
	vehicleNumber?: string;
	currentVehicleNumber?: string;
	bill: {
		content: {
			vehicle: { id: string; vehicleNumber?: string };
			fiscalYear: string;
			fiscalYearName?: string;
			items: readonly { feeHeadId: string }[];
		};
	};
};

function normalizeVehicleNumberToken(value: string | undefined): string {
	return (value ?? '').trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function getCoveredLinkedFeeHeadIds(
	receipts: readonly LinkedFeeReceipt[],
	vehicleId: string,
	fiscalYear: string,
	vehicleNumber?: string,
): Set<string> {
	const normalizedTargetNumber = normalizeVehicleNumberToken(vehicleNumber);
	const normalizedTargetFiscalYear = normalizeFiscalYear(fiscalYear);
	return new Set(receipts
		.filter((receipt) => {
			if (receipt.status !== 'PAID') return false;
			const receiptFy = receipt.bill.content.fiscalYear;
			const receiptFyName = receipt.bill.content.fiscalYearName;
			const fyMatches = receiptFy === fiscalYear
				|| receiptFyName === fiscalYear
				|| (normalizedTargetFiscalYear !== '' && (
					normalizeFiscalYear(receiptFy) === normalizedTargetFiscalYear
					|| (receiptFyName ? normalizeFiscalYear(receiptFyName) === normalizedTargetFiscalYear : false)
				));
			if (!fyMatches) {
				return false;
			}
			if (receipt.bill.content.vehicle.id === vehicleId) return true;
			if (!normalizedTargetNumber) return false;
			return [
				receipt.currentVehicleNumber,
				receipt.bill.content.vehicle.vehicleNumber,
				receipt.vehicleNumber,
			].some((candidate) => normalizeVehicleNumberToken(candidate) === normalizedTargetNumber);
		})
		.flatMap((receipt) => receipt.bill.content.items.map((item) => item.feeHeadId)));
}

export function resolveLinkedBillingRuleIds(params: {
	settings: LinkedFeeRulesSettings | null;
	fiscalYear: string;
	rules: readonly BillingRule[];
	selectedRuleIds: ReadonlySet<string>;
	coveredFeeHeadIds: ReadonlySet<string>;
	suppressedRuleIds: ReadonlySet<string>;
}): { selectedRuleIds: Set<string>; autoLinkedRuleIds: Set<string> } {
	const selectedRuleIds = new Set(params.selectedRuleIds);
	const autoLinkedRuleIds = new Set<string>();
	if (!params.settings?.enabled) return { selectedRuleIds, autoLinkedRuleIds };

	const rulesByFeeHeadId = new Map<string, BillingRule[]>();
	for (const rule of params.rules) {
		const rules = rulesByFeeHeadId.get(rule.feeHeadId) ?? [];
		rules.push(rule);
		rulesByFeeHeadId.set(rule.feeHeadId, rules);
	}

	const pendingFeeHeadIds = params.rules
		.filter((rule) => selectedRuleIds.has(rule.id))
		.map((rule) => rule.feeHeadId);
	const processedFeeHeadIds = new Set<string>();

	while (pendingFeeHeadIds.length > 0) {
		const sourceFeeHeadId = pendingFeeHeadIds.pop();
		if (!sourceFeeHeadId || processedFeeHeadIds.has(sourceFeeHeadId)) continue;
		processedFeeHeadIds.add(sourceFeeHeadId);

		const normalizedTargetFiscalYear = normalizeFiscalYear(params.fiscalYear);
		for (const linkedRule of params.settings.rules) {
			const fiscalYearMatches =
				linkedRule.fiscalYear === params.fiscalYear
				|| (normalizedTargetFiscalYear !== '' && normalizeFiscalYear(linkedRule.fiscalYear) === normalizedTargetFiscalYear);
			if (!linkedRule.active
				|| !fiscalYearMatches
				|| linkedRule.sourceFeeHeadId !== sourceFeeHeadId
				|| (linkedRule.oncePerFiscalYear && params.coveredFeeHeadIds.has(linkedRule.linkedFeeHeadId))) {
				continue;
			}

			const targetRules = rulesByFeeHeadId.get(linkedRule.linkedFeeHeadId) ?? [];
			let targetAvailable = false;
			for (const targetRule of targetRules) {
				if (params.suppressedRuleIds.has(targetRule.id)) continue;
				targetAvailable = true;
				selectedRuleIds.add(targetRule.id);
				autoLinkedRuleIds.add(targetRule.id);
			}
			if (targetAvailable) pendingFeeHeadIds.push(linkedRule.linkedFeeHeadId);
		}
	}

	return { selectedRuleIds, autoLinkedRuleIds };
}
