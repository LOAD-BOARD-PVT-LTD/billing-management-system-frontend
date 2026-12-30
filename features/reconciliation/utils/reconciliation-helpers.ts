import type { BillingVehicle } from '@/features/billing/model/types';
import {
	findVehicleResource,
	readVehicleResource,
	updateVehicleResource,
	type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import { searchTqmsVehicleMatches } from '@/features/vehicle/tqms/api/tqms-vehicle-search.api';
import type { TqmsVehicleSearchMatch } from '@/features/billing/schemas/tqms-vehicle-search.schema';
import type {
	ReconciliationAuditEntry,
	ReconciliationFieldDiff,
	ReconciliationLookupResult,
	OwnerChangeType,
	ResolvedVehicleOwners,
	VehicleOwnershipHistoryEntry,
} from '../types/reconciliation.types';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { getRelatedMembershipBills, hasVehicleBillingHistory } from './reconciliation-history';
import { resolveTqmsVehicleOwners } from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import { canonicalizeVehicleNumber } from '@/features/vehicle/identity/utils/vehicle-identity-matcher';
import { toEnglishDigits } from '@/utils/numbers';

type ReconciledSnapshotRecord = {
	innerContent: Record<string, unknown>;
	externalContent: Record<string, unknown>;
	previousFingerprint?: string;
	previousOwnersFingerprint?: string;
	reconciledOwnersFingerprint?: string;
	updatedAt: number;
};

const RECONCILED_SNAPSHOT_TTL_MS = 5 * 60 * 1000;
const RECONCILED_SNAPSHOT_STORAGE_KEY = 'billing:reconciled-vehicle-snapshots';
const reconciledSnapshotsByCacheId = new Map<string, ReconciledSnapshotRecord>();
const reconciledSnapshotsByTqmsId = new Map<string, ReconciledSnapshotRecord>();

function readRegistrationStatusRaw(registration: unknown): string {
	if (!registration || typeof registration !== 'object' || Array.isArray(registration)) return '';
	const record = registration as Record<string, unknown>;
	return String(record.Status ?? record.status ?? '').trim();
}

function normalizeReconciliationOwnersForFingerprint(rawOwners: unknown): Array<Record<string, string>> {
	if (!Array.isArray(rawOwners)) return [];
	return rawOwners
		.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o)))
		.map((o) => ({
			name: normalizeReconciliationText(o.Name ?? o.name),
			phone: normalizeReconciliationText(o.Phone ?? o.phone),
			address: normalizeAddressTokensForReconciliation(o.Address ?? o.address).join('|'),
			email: normalizeReconciliationText(o.Email ?? o.email),
			ownerId: normalizeReconciliationText(o.OwnerId ?? o.ownerId ?? o.DhaniId ?? o.dhaniId),
			citizenship: normalizeReconciliationText(
				o.CitizenshipNumber ?? o.citizenshipNumber ?? o.IdentityNumber ?? o.identityNumber,
			),
		}));
}

export function buildOwnersReconciliationFingerprint(innerContent: Record<string, unknown>): string {
	const owners = normalizeReconciliationOwnersForFingerprint(innerContent.Owners ?? innerContent.owners);
	return JSON.stringify(owners);
}

export function buildReconciliationFingerprint(innerContent: Record<string, unknown>): string {
	const owners = normalizeReconciliationOwnersForFingerprint(innerContent.Owners ?? innerContent.owners);

	return JSON.stringify({
		vehicleNumber: canonicalizeVehicleNumber(
			String(innerContent.VehicleNumber ?? innerContent.NormalizedVehicleNumber ?? innerContent.vehicleNumber ?? ''),
		),
		vehicleId: normalizeReconciliationText(innerContent.VehicleId ?? innerContent.vehicleId),
		vehicleType: normalizeReconciliationText(innerContent.VehicleType ?? innerContent.vehicleType),
		registrationStatus: normalizeReconciliationText(readRegistrationStatusRaw(innerContent.Registration)),
		owners,
	});
}

function readSessionSnapshot(storageKey: string): ReconciledSnapshotRecord | null {
	try {
		if (typeof window === 'undefined' || !window.sessionStorage) return null;
		const raw = window.sessionStorage.getItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
		if (!raw) return null;
		const parsed = JSON.parse(raw) as Record<string, ReconciledSnapshotRecord>;
		return parsed?.[storageKey] ?? null;
	} catch {
		return null;
	}
}

function writeSessionSnapshot(storageKeys: string[], entry: ReconciledSnapshotRecord): void {
	try {
		if (typeof window === 'undefined' || !window.sessionStorage) return;
		const raw = window.sessionStorage.getItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
		const parsed = raw ? (JSON.parse(raw) as Record<string, ReconciledSnapshotRecord>) : {};
		for (const key of storageKeys) {
			parsed[key] = entry;
		}
		window.sessionStorage.setItem(RECONCILED_SNAPSHOT_STORAGE_KEY, JSON.stringify(parsed));
	} catch {
		// Ignore sessionStorage restrictions in private/headless contexts.
	}
}

function evictReconciledSnapshot(cacheId: string, tqmsId: string): void {
	if (cacheId) reconciledSnapshotsByCacheId.delete(cacheId);
	if (tqmsId) reconciledSnapshotsByTqmsId.delete(tqmsId);
	try {
		if (typeof window === 'undefined' || !window.sessionStorage) return;
		const raw = window.sessionStorage.getItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
		if (!raw) return;
		const parsed = JSON.parse(raw) as Record<string, ReconciledSnapshotRecord>;
		if (cacheId) delete parsed[`cache:${cacheId}`];
		if (tqmsId) delete parsed[`tqms:${tqmsId}`];
		if (Object.keys(parsed).length === 0) {
			window.sessionStorage.removeItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
		} else {
			window.sessionStorage.setItem(RECONCILED_SNAPSHOT_STORAGE_KEY, JSON.stringify(parsed));
		}
	} catch {
		// Ignore sessionStorage restrictions.
	}
}

export function cleanVehicleInnerContent(raw: Record<string, unknown>): Record<string, unknown> {
	const cleaned = { ...raw };
	delete cleaned.cache_id;
	delete cleaned.source;
	delete cleaned.is_in_billing;
	delete cleaned.is_in_tqms;
	delete cleaned.has_valid_bill;
	delete cleaned.valid_bill_resource_id;
	delete cleaned.valid_bill_count;
	delete cleaned.vehicleCategoryId;
	delete cleaned.vehicleCategoryName;
	delete cleaned.external_content;
	delete cleaned.externalContent;
	return cleaned;
}

export function recordReconciledVehicleSnapshot(params: {
	cacheId?: string | null;
	tqmsVehicleId?: string | null;
	innerContent: Record<string, unknown>;
	externalContent: Record<string, unknown>;
	previousInnerContent?: Record<string, unknown>;
}): void {
	const cacheId = String(params.cacheId ?? '').trim();
	const tqmsId = String(params.tqmsVehicleId ?? '').trim().toLocaleLowerCase();
	if (!cacheId && !tqmsId) return;

	const entry: ReconciledSnapshotRecord = {
		innerContent: cleanVehicleInnerContent(params.innerContent),
		externalContent: { ...params.externalContent },
		reconciledOwnersFingerprint: buildOwnersReconciliationFingerprint(params.innerContent),
		...(params.previousInnerContent
			? {
					previousFingerprint: buildReconciliationFingerprint(params.previousInnerContent),
					previousOwnersFingerprint: buildOwnersReconciliationFingerprint(params.previousInnerContent),
				}
			: {}),
		updatedAt: Date.now(),
	};
	const sessionKeys: string[] = [];
	if (cacheId) {
		reconciledSnapshotsByCacheId.set(cacheId, entry);
		sessionKeys.push(`cache:${cacheId}`);
	}
	if (tqmsId) {
		reconciledSnapshotsByTqmsId.set(tqmsId, entry);
		sessionKeys.push(`tqms:${tqmsId}`);
	}
	writeSessionSnapshot(sessionKeys, entry);
}

function readStoredReconciledSnapshot(
	cacheId: string | null | undefined,
	tqmsVehicleId: string | null | undefined,
): {
	normalizedCacheId: string;
	normalizedTqmsId: string;
	cached: ReconciledSnapshotRecord;
} | null {
	const normalizedCacheId = String(cacheId ?? '').trim();
	const normalizedTqmsId = String(tqmsVehicleId ?? '').trim().toLocaleLowerCase();
	const cached = (normalizedCacheId ? reconciledSnapshotsByCacheId.get(normalizedCacheId) : undefined)
		?? (normalizedTqmsId ? reconciledSnapshotsByTqmsId.get(normalizedTqmsId) : undefined)
		?? (normalizedCacheId ? readSessionSnapshot(`cache:${normalizedCacheId}`) : null)
		?? (normalizedTqmsId ? readSessionSnapshot(`tqms:${normalizedTqmsId}`) : null);
	if (!cached) return null;

	if (typeof cached.updatedAt !== 'number' || Date.now() - cached.updatedAt > RECONCILED_SNAPSHOT_TTL_MS) {
		evictReconciledSnapshot(normalizedCacheId, normalizedTqmsId);
		return null;
	}

	return { normalizedCacheId, normalizedTqmsId, cached };
}

export function getReconciledVehicleSnapshot(
	cacheId: string | null | undefined,
	tqmsVehicleId: string | null | undefined,
	currentBillingInnerContent?: Record<string, unknown>,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } | null {
	const stored = readStoredReconciledSnapshot(cacheId, tqmsVehicleId);
	if (!stored) return null;
	const { normalizedCacheId, normalizedTqmsId, cached } = stored;

	if (cached.previousFingerprint && currentBillingInnerContent) {
		if (buildReconciliationFingerprint(currentBillingInnerContent) !== cached.previousFingerprint) {
			evictReconciledSnapshot(normalizedCacheId, normalizedTqmsId);
			return null;
		}
	}

	return {
		innerContent: cleanVehicleInnerContent(cached.innerContent),
		externalContent: { ...cached.externalContent },
	};
}

export function getReconciledOwnersRollbackSnapshot(
	cacheId: string | null | undefined,
	tqmsVehicleId: string | null | undefined,
	currentBillingInnerContent: Record<string, unknown>,
	tqmsInnerContent: Record<string, unknown>,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } | null {
	const stored = readStoredReconciledSnapshot(cacheId, tqmsVehicleId);
	if (!stored) return null;
	const { cached } = stored;

	if (!cached.previousOwnersFingerprint || !cached.reconciledOwnersFingerprint) {
		return null;
	}
	if (cached.previousOwnersFingerprint === cached.reconciledOwnersFingerprint) {
		return null;
	}
	if (
		!cached.previousFingerprint
		|| buildReconciliationFingerprint(currentBillingInnerContent) === cached.previousFingerprint
	) {
		return null;
	}
	if (buildOwnersReconciliationFingerprint(currentBillingInnerContent) !== cached.previousOwnersFingerprint) {
		return null;
	}
	if (buildOwnersReconciliationFingerprint(tqmsInnerContent) !== cached.reconciledOwnersFingerprint) {
		return null;
	}

	return {
		innerContent: cleanVehicleInnerContent(cached.innerContent),
		externalContent: { ...cached.externalContent },
	};
}

function mergeReconciledOwnersOntoResource(
	liveResource: VehicleResourceDocument,
	rollbackSnapshot: { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> },
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } {
	const confirmedOwners = rollbackSnapshot.innerContent.Owners ?? rollbackSnapshot.innerContent.owners ?? [];
	const innerContent = cleanVehicleInnerContent({
		...liveResource.innerContent,
		Owners: confirmedOwners,
	});
	delete innerContent.owners;

	const liveExternal = { ...liveResource.externalContent };
	const externalContent: Record<string, unknown> = {
		...liveExternal,
	};
	const hasLiveAudit = Array.isArray(liveExternal.reconciliationAudit)
		&& liveExternal.reconciliationAudit.length > 0;
	if (!hasLiveAudit && Array.isArray(rollbackSnapshot.externalContent.reconciliationAudit)) {
		externalContent.reconciliationAudit = rollbackSnapshot.externalContent.reconciliationAudit;
	}
	const hasLiveOwnershipHistory = Array.isArray(liveExternal.ownershipHistory)
		&& liveExternal.ownershipHistory.length > 0;
	if (!hasLiveOwnershipHistory && Array.isArray(rollbackSnapshot.externalContent.ownershipHistory)) {
		externalContent.ownershipHistory = rollbackSnapshot.externalContent.ownershipHistory;
	}

	return { innerContent, externalContent };
}

export function clearReconciledVehicleSnapshots(): void {
	reconciledSnapshotsByCacheId.clear();
	reconciledSnapshotsByTqmsId.clear();
	try {
		if (typeof window !== 'undefined' && window.sessionStorage) {
			window.sessionStorage.removeItem(RECONCILED_SNAPSHOT_STORAGE_KEY);
		}
	} catch {
		// Ignore sessionStorage restrictions.
	}
}

function buildVehicleResourceEnvelope(
	cacheId: string,
	innerContent: Record<string, unknown>,
	externalContent: Record<string, unknown>,
): VehicleResourceDocument {
	return {
		id: cacheId,
		resource: {
			id: /^\d+$/u.test(cacheId) ? Number(cacheId) : cacheId,
			resource_name: 'VehicleResource',
			inner_content: innerContent,
			external_content: externalContent,
		},
		innerContent,
		externalContent,
	};
}

function sanitizeUpdatedVehicleAliases(
	innerContent: Record<string, unknown>,
	tqmsVehicle: BillingVehicle,
): void {
	delete innerContent.owners;
	delete innerContent.vehicleNumber;
	delete innerContent.vehicleId;
	delete innerContent.vehicleType;
	delete innerContent.vehicleTypeId;
	const normalizedNumber = String(
		tqmsVehicle.resourceContent?.NormalizedVehicleNumber ?? tqmsVehicle.vehicleNumber,
	).trim();
	if (normalizedNumber) {
		innerContent.NormalizedVehicleNumber = normalizedNumber;
	}
}

export function normalizeReconciliationText(value: unknown): string {
	if (value === null || value === undefined) return '';
	const str = toEnglishDigits(String(value).normalize('NFKC')).trim();
	if (
		str === '—' ||
		str === '-' ||
		str.toLowerCase() === 'none' ||
		str.toLowerCase() === 'null' ||
		str === 'मालिकको विवरण उपलब्ध छैन' ||
		str === 'सवारी प्रकार उपलब्ध छैन'
	) {
		return '';
	}
	return str.replace(/\s+/gu, ' ').toLowerCase();
}

export function normalizeAddressTokensForReconciliation(value: unknown): string[] {
	const normalized = normalizeReconciliationText(value);
	if (!normalized) return [];
	return normalized
		.split(/[,،]+/u)
		.map((segment) => (
			segment
				.replace(/\bprovince\s*\(\s*p\s*\d+\s*\)/giu, '')
				.replace(/\(\s*p\s*\d+\s*\)/giu, '')
				.replace(/\bprovince\b/giu, '')
				.replace(/प्रदेश\s*(?:नं\.?\s*)?\d*/gu, '')
				.replace(/\s+/gu, ' ')
				.trim()
		))
		.filter(Boolean)
		.sort((left, right) => left.localeCompare(right, 'en'));
}

export function areEquivalentReconciliationAddresses(left: unknown, right: unknown): boolean {
	const leftNorm = normalizeReconciliationText(left);
	const rightNorm = normalizeReconciliationText(right);
	if (leftNorm === rightNorm) return true;
	const leftTokens = normalizeAddressTokensForReconciliation(left);
	const rightTokens = normalizeAddressTokensForReconciliation(right);
	if (leftTokens.length !== rightTokens.length) return false;
	return leftTokens.every((token, index) => token === rightTokens[index]);
}

/**
 * Resolves vehicle ownership following the association's domain rule:
 * - When single owner: same is sawari dhani and sanchalak.
 * - When two owners are present: first is sanchalak and second is sawari dhani.
 */
export function resolveVehicleOwners(ownersInput: unknown): ResolvedVehicleOwners {
	const resolved = resolveTqmsVehicleOwners(ownersInput);
	return {
		sawariDhaniName: resolved.ownerName,
		sanchalakName: resolved.operatorName,
		phone: resolved.phone,
		ownerAddress: resolved.ownerAddress,
		branch: resolved.branch,
		owners: resolved.owners,
	};
}

export function areOwnersArraysEqual(billingOwnersRaw: unknown, tqmsOwnersRaw: unknown): boolean {
	const bOwners = Array.isArray(billingOwnersRaw)
		? (billingOwnersRaw as Array<Record<string, unknown>>).filter((o) => o && typeof o === 'object')
		: [];
	const tOwners = Array.isArray(tqmsOwnersRaw)
		? (tqmsOwnersRaw as Array<Record<string, unknown>>).filter((o) => o && typeof o === 'object')
		: [];

	if (bOwners.length !== tOwners.length) return false;

	for (let i = 0; i < bOwners.length; i += 1) {
		const b = bOwners[i];
		const t = tOwners[i];

		const bName = normalizeReconciliationText(b.Name ?? b.name);
		const tName = normalizeReconciliationText(t.Name ?? t.name);
		if (bName !== tName) return false;

		const bPhone = normalizeReconciliationText(b.Phone ?? b.phone);
		const tPhone = normalizeReconciliationText(t.Phone ?? t.phone);
		if (bPhone !== tPhone) return false;

		if (!areEquivalentReconciliationAddresses(b.Address ?? b.address, t.Address ?? t.address)) return false;

		const bCit = normalizeReconciliationText(
			b.CitizenshipNumber ?? b.citizenshipNumber ?? b.IdentityNumber ?? b.identityNumber,
		);
		const tCit = normalizeReconciliationText(
			t.CitizenshipNumber ?? t.citizenshipNumber ?? t.IdentityNumber ?? t.identityNumber,
		);
		if (bCit !== tCit) return false;

		const bEmail = normalizeReconciliationText(b.Email ?? b.email);
		const tEmail = normalizeReconciliationText(t.Email ?? t.email);
		if (bEmail !== tEmail) return false;

		const bOwnerId = normalizeReconciliationText(b.OwnerId ?? b.ownerId ?? b.DhaniId ?? b.dhaniId);
		const tOwnerId = normalizeReconciliationText(t.OwnerId ?? t.ownerId ?? t.DhaniId ?? t.dhaniId);
		if (bOwnerId && tOwnerId && bOwnerId !== tOwnerId) return false;
	}

	return true;
}

export function summarizeOwnersList(ownersInput: unknown): string {
	const owners = Array.isArray(ownersInput)
		? (ownersInput as Array<Record<string, unknown>>).filter((o) => o && typeof o === 'object')
		: [];
	if (owners.length === 0) return 'कुनै विवरण छैन';

	if (owners.length === 1) {
		const o = owners[0];
		const name = String(o.Name ?? o.name ?? '').trim() || '—';
		const phone = String(o.Phone ?? o.phone ?? '').trim();
		const parts = [
			`धनी/संचालक: ${name}`,
			phone ? `फोन: ${phone}` : null,
		].filter(Boolean);
		return parts.join(', ');
	}

	return owners
		.map((o, idx) => {
			const role = idx === 0 ? 'संचालक' : idx === 1 ? 'सवारी धनी' : `धनी ${idx + 1}`;
			const name = String(o.Name ?? o.name ?? '').trim() || '—';
			const phone = String(o.Phone ?? o.phone ?? '').trim();
			const details = [
				phone ? `फोन: ${phone}` : null,
			].filter(Boolean);
			return `${idx + 1}. [${role}] ${name}${details.length > 0 ? ` (${details.join(', ')})` : ''}`;
		})
		.join(' | ');
}

export function compareVehiclesForReconciliation(
	billing: BillingVehicle,
	tqms: BillingVehicle,
): ReconciliationFieldDiff[] {
	const billingOwners = billing.resourceContent?.Owners ?? billing.resourceContent?.owners ?? [];
	const tqmsOwners = tqms.resourceContent?.Owners ?? tqms.resourceContent?.owners ?? [];
	const areOwnersEqual = areOwnersArraysEqual(billingOwners, tqmsOwners);

	const fields: Array<{
		key: string;
		label: string;
		billingValue: string;
		tqmsValue: string;
		isChanged: boolean;
	}> = [
		{
			key: 'vehicleNumber',
			label: 'सवारी नम्बर',
			billingValue: billing.vehicleNumber.trim() || '—',
			tqmsValue: tqms.vehicleNumber.trim() || '—',
			isChanged:
				canonicalizeVehicleNumber(billing.vehicleNumber) !==
				canonicalizeVehicleNumber(tqms.vehicleNumber),
		},
		{
			key: 'tqmsVehicleId',
			label: 'सवारी ID (TQMS ID)',
			billingValue: billing.tqmsVehicleId.trim() || '—',
			tqmsValue: tqms.tqmsVehicleId.trim() || '—',
			isChanged:
				normalizeReconciliationText(billing.tqmsVehicleId) !==
				normalizeReconciliationText(tqms.tqmsVehicleId),
		},
		{
			key: 'ownerName',
			label: 'सवारी धनी (Sawari Dhani)',
			billingValue: billing.ownerName.trim() || '—',
			tqmsValue: tqms.ownerName.trim() || '—',
			isChanged:
				normalizeReconciliationText(billing.ownerName) !==
				normalizeReconciliationText(tqms.ownerName),
		},
		{
			key: 'operatorName',
			label: 'संचालक (Sanchalak)',
			billingValue: (billing.operatorName || '').trim() || '—',
			tqmsValue: (tqms.operatorName || '').trim() || '—',
			isChanged:
				normalizeReconciliationText(billing.operatorName) !==
				normalizeReconciliationText(tqms.operatorName),
		},
		{
			key: 'phone',
			label: 'धनीको फोन नम्बर',
			billingValue: billing.phone.trim() || '—',
			tqmsValue: tqms.phone.trim() || '—',
			isChanged:
				normalizeReconciliationText(billing.phone) !==
				normalizeReconciliationText(tqms.phone),
		},
		{
			key: 'vehicleType',
			label: 'सवारी प्रकार',
			billingValue: billing.vehicleType.trim() || '—',
			tqmsValue: tqms.vehicleType.trim() || '—',
			isChanged:
				normalizeReconciliationText(billing.vehicleType) !==
				normalizeReconciliationText(tqms.vehicleType),
		},
		{
			key: 'ownerAddress',
			label: 'ठेगाना',
			billingValue: billing.ownerAddress.trim() || '—',
			tqmsValue: tqms.ownerAddress.trim() || '—',
			isChanged: !areEquivalentReconciliationAddresses(billing.ownerAddress, tqms.ownerAddress),
		},
		{
			key: 'owners',
			label: 'धनी तथा संचालक विवरण (Owners Array)',
			billingValue: summarizeOwnersList(billingOwners),
			tqmsValue: summarizeOwnersList(tqmsOwners),
			isChanged: !areOwnersEqual,
		},
	];

	const billingRegRaw = readRegistrationStatusRaw(billing.resourceContent?.Registration);
	const tqmsRegRaw = readRegistrationStatusRaw(tqms.resourceContent?.Registration);
	const billingRegNorm = normalizeReconciliationText(billingRegRaw);
	const tqmsRegNorm = normalizeReconciliationText(tqmsRegRaw);
	if (billingRegNorm && tqmsRegNorm && billingRegNorm !== tqmsRegNorm) {
		fields.push({
			key: 'registrationStatus',
			label: 'दर्ता अवस्था',
			billingValue: billingRegRaw,
			tqmsValue: tqmsRegRaw,
			isChanged: true,
		});
	}

	return fields;
}

export function isOwnerReconciliationDiff(diff: ReconciliationFieldDiff): boolean {
	return [
		'ownerName',
		'operatorName',
		'phone',
		'ownerPhone',
		'ownerAddress',
		'owners',
		'sanchalak',
		'ownerIdentity',
		'paperOwner',
	].includes(diff.key);
}

function hasOwnerIdentityDivergence(
	billingVehicle: BillingVehicle,
	tqmsVehicle: BillingVehicle,
): boolean {
	const rawBillingOwners = billingVehicle.resourceContent?.Owners ?? billingVehicle.resourceContent?.owners;
	const rawTqmsOwners = tqmsVehicle.resourceContent?.Owners ?? tqmsVehicle.resourceContent?.owners;
	const bOwners = Array.isArray(rawBillingOwners)
		? rawBillingOwners.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o)))
		: [];
	const tOwners = Array.isArray(rawTqmsOwners)
		? rawTqmsOwners.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o)))
		: [];

	if (bOwners.length === 0 || tOwners.length === 0) {
		return (
			normalizeReconciliationText(billingVehicle.ownerName) !== normalizeReconciliationText(tqmsVehicle.ownerName)
			|| normalizeReconciliationText(billingVehicle.operatorName) !== normalizeReconciliationText(tqmsVehicle.operatorName)
		);
	}
	if (bOwners.length !== tOwners.length) return true;

	const ownerIdentityPairs = (owners: Array<Record<string, unknown>>) => owners.map((o) => ({
		name: normalizeReconciliationText(o.Name ?? o.name),
		id: normalizeReconciliationText(o.OwnerId ?? o.ownerId ?? o.DhaniId ?? o.dhaniId),
	}));
	const pairsMatch = (
		left: { name: string; id: string },
		right: { name: string; id: string },
	) => left.name === right.name && (!left.id || !right.id || left.id === right.id);

	const bPairs = ownerIdentityPairs(bOwners);
	const tPairs = ownerIdentityPairs(tOwners);
	if (bPairs.every((pair, index) => pairsMatch(pair, tPairs[index]))) {
		return false;
	}
	// If owners array order shifted while all owner names and IDs remain unchanged, do not trigger owner change popup.
	const sortPairs = (pairs: Array<{ name: string; id: string }>) => (
		[...pairs].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'))
	);
	const bSorted = sortPairs(bPairs);
	const tSorted = sortPairs(tPairs);
	return !bSorted.every((pair, index) => pairsMatch(pair, tSorted[index]));
}

export function isOwnerIdentityReconciliationDiff(
	diff: ReconciliationFieldDiff,
	billingVehicle?: BillingVehicle | null,
	tqmsVehicle?: BillingVehicle | null,
): boolean {
	if (diff.key === 'ownerName' || diff.key === 'operatorName') {
		return normalizeReconciliationText(diff.billingValue) !== normalizeReconciliationText(diff.tqmsValue);
	}
	if (
		diff.key === 'sanchalak'
		|| diff.key === 'ownerIdentity'
		|| diff.key === 'paperOwner'
	) {
		if (billingVehicle && tqmsVehicle) {
			return hasOwnerIdentityDivergence(billingVehicle, tqmsVehicle);
		}
		const bVal = normalizeReconciliationText(diff.billingValue);
		const tVal = normalizeReconciliationText(diff.tqmsValue);
		if (diff.key === 'ownerIdentity') {
			return Boolean(bVal && tVal && bVal !== tVal);
		}
		return bVal !== tVal;
	}
	if (diff.key !== 'owners') {
		return false;
	}
	if (!billingVehicle || !tqmsVehicle) {
		return true;
	}

	return hasOwnerIdentityDivergence(billingVehicle, tqmsVehicle);
}

export function vehicleResourceToBillingVehicle(
	resource: VehicleResourceDocument,
	fallbackSmsPhone?: string,
): BillingVehicle {
	const inner = resource.innerContent;
	const resolved = resolveVehicleOwners(inner.Owners);
	const vehicleNumber = String(inner.VehicleNumber ?? inner.vehicleNumber ?? '').trim();
	const vehicleId = String(inner.VehicleId ?? inner.vehicleId ?? resource.id).trim();
	const vehicleType = String(
		inner.VehicleType ?? inner.vehicleType ?? 'सवारी प्रकार उपलब्ध छैन',
	).trim();
	const innerMetadata = (inner.metadata && typeof inner.metadata === 'object' && !Array.isArray(inner.metadata))
		? inner.metadata as Record<string, unknown>
		: undefined;
	const resourceMetadata = (resource.resource.metadata && typeof resource.resource.metadata === 'object' && !Array.isArray(resource.resource.metadata))
		? resource.resource.metadata as Record<string, unknown>
		: undefined;
	const externalMetadata = (resource.externalContent.metadata && typeof resource.externalContent.metadata === 'object' && !Array.isArray(resource.externalContent.metadata))
		? resource.externalContent.metadata as Record<string, unknown>
		: undefined;
	const tagSmsPhone = Array.isArray(innerMetadata?.tags)
		? innerMetadata.tags
			.filter((tag): tag is string => typeof tag === 'string' && tag.trim().toLocaleLowerCase().startsWith('sms:'))
			.map((tag) => tag.trim().slice(4).trim())
			.find(Boolean)
		: undefined;
	const savedSmsPhone = innerMetadata?.smsPhone
		?? resourceMetadata?.smsPhone
		?? externalMetadata?.smsPhone
		?? resource.externalContent.smsPhone
		?? tagSmsPhone;
	const smsPhone = (typeof savedSmsPhone === 'string' && savedSmsPhone.trim())
		? savedSmsPhone.trim()
		: fallbackSmsPhone || resolved.phone;

	return {
		id: resource.id,
		vehicleResourceId: resource.id,
		cacheId: resource.id,
		tqmsVehicleId: vehicleId,
		tqmsVehicleTypeId: String(
			inner.VehicleTypeId ?? inner.VehicleTypeID ?? inner.TQMSVehicleTypeId ?? '',
		).trim(),
		vehicleNumber,
		vehicleType,
		ownerName: resolved.sawariDhaniName,
		operatorName: resolved.sanchalakName || undefined,
		phone: resolved.phone,
		smsPhone,
		ownerAddress: resolved.ownerAddress,
		branch: resolved.branch,
		fiscalYear: '',
		billingDate: '',
		periodStart: '',
		periodEnd: '',
		billingMonths: 0,
		company: '',
		companyShare: '',
		rate: '',
		rateDate: '',
		previousPeriod: '',
		remainingPeriod: '',
		resourceContent: inner,
	};
}

/**
 * Compares the billing cache snapshot and current TQMS vehicle returned by
 * the same search response.
 */
function hasUnreconciledLatestBillMismatch(
	latestBill: ReceiptRecord,
	tqmsVehicle: BillingVehicle,
): boolean {
	const latestVehicle = latestBill.bill.content.vehicle;
	const billVehicleNumber = canonicalizeVehicleNumber(
		latestVehicle.vehicleNumber || latestBill.vehicleNumber,
	);
	const tqmsVehicleNumber = canonicalizeVehicleNumber(tqmsVehicle.vehicleNumber);
	if (billVehicleNumber && tqmsVehicleNumber && billVehicleNumber !== tqmsVehicleNumber) {
		return true;
	}

	const billVehicleId = normalizeReconciliationText(latestVehicle.id);
	const tqmsVehicleId = normalizeReconciliationText(tqmsVehicle.tqmsVehicleId);
	if (billVehicleId && tqmsVehicleId && billVehicleId !== tqmsVehicleId) {
		return true;
	}

	const billOwnerName = normalizeReconciliationText(
		latestVehicle.ownerName || latestBill.customerName,
	);
	const tqmsOwnerName = normalizeReconciliationText(tqmsVehicle.ownerName);
	if ((billOwnerName || tqmsOwnerName) && billOwnerName !== tqmsOwnerName) {
		return true;
	}

	const billVehicleType = normalizeReconciliationText(latestVehicle.vehicleType);
	const tqmsVehicleType = normalizeReconciliationText(tqmsVehicle.vehicleType);
	if (billVehicleType && tqmsVehicleType && billVehicleType !== tqmsVehicleType) {
		return true;
	}

	const billOperatorName = normalizeReconciliationText(latestVehicle.operatorName);
	const tqmsOperatorName = normalizeReconciliationText(tqmsVehicle.operatorName);
	if (billOperatorName && tqmsOperatorName && billOperatorName !== tqmsOperatorName) {
		return true;
	}

	return false;
}

function buildBillingVehicleFromLatestBill(
	baseVehicle: BillingVehicle,
	latestBill: ReceiptRecord,
): BillingVehicle {
	const latestVehicle = latestBill.bill.content.vehicle;
	const tqmsVehicleId = latestVehicle.id.trim() || baseVehicle.tqmsVehicleId;
	const vehicleNumber =
		latestVehicle.vehicleNumber.trim()
		|| latestBill.vehicleNumber.trim()
		|| baseVehicle.vehicleNumber;
	const vehicleType = latestVehicle.vehicleType.trim() || baseVehicle.vehicleType;
	const ownerName =
		latestVehicle.ownerName.trim()
		|| latestBill.customerName.trim()
		|| baseVehicle.ownerName;
	const operatorName = latestVehicle.operatorName?.trim() || '';
	const phone = latestVehicle.phone?.trim() || baseVehicle.phone;
	const ownerAddress = latestVehicle.address?.trim() || baseVehicle.ownerAddress;

	const historyOwners: Array<Record<string, unknown>> = [];
	if (
		operatorName
		&& normalizeReconciliationText(operatorName) !== normalizeReconciliationText(ownerName)
	) {
		historyOwners.push({
			Name: operatorName,
			Type: 'Operator',
			Phone: phone,
			Address: ownerAddress,
			SanghBranch: baseVehicle.branch,
		});
	}
	if (ownerName) {
		historyOwners.push({
			Name: ownerName,
			Type: 'Main Owner',
			Phone: phone,
			Address: ownerAddress,
			SanghBranch: baseVehicle.branch,
		});
	}

	return {
		...baseVehicle,
		tqmsVehicleId,
		vehicleNumber,
		vehicleType,
		ownerName,
		operatorName,
		phone,
		ownerAddress,
		resourceContent: {
			...(baseVehicle.resourceContent || {}),
			VehicleId: tqmsVehicleId,
			VehicleNumber: vehicleNumber,
			VehicleType: vehicleType,
			Owners: historyOwners,
		},
	};
}

function isTqmsAlreadyReconciledOnResource(
	resource: VehicleResourceDocument,
	tqmsVehicle: BillingVehicle,
	latestBill: ReceiptRecord,
): boolean {
	const externalContent = resource.externalContent ?? {};
	const currentTqmsFingerprint = buildReconciliationFingerprint(
		tqmsVehicle.resourceContent ?? {},
	);
	const savedTqmsFingerprint = typeof externalContent.reconciledTqmsFingerprint === 'string'
		? externalContent.reconciledTqmsFingerprint.trim()
		: '';
	if (savedTqmsFingerprint) {
		return savedTqmsFingerprint === currentTqmsFingerprint;
	}

	const audits = Array.isArray(externalContent.reconciliationAudit)
		? (externalContent.reconciliationAudit as ReconciliationAuditEntry[])
		: [];
	if (audits.length === 0) return false;

	const billCreatedAtMs = Date.parse(latestBill.bill.createdAt);
	return audits.some((entry) => {
		if (entry.action !== 'UPDATE_TQMS' && entry.action !== 'CREATE_NEW_MEMBER') {
			return false;
		}
		if (Number.isNaN(billCreatedAtMs)) return true;
		const auditAtMs = Date.parse(entry.timestamp);
		return !Number.isNaN(auditAtMs) && auditAtMs >= billCreatedAtMs;
	});
}

export async function reconcileVehicleLookup(
	vehicleNumber: string,
	options?: {
		signal?: AbortSignal;
		preloadedMatch?: TqmsVehicleSearchMatch;
		fallbackSmsPhone?: string;
		receipts?: ReceiptRecord[];
		loadFallbackReceipts?: (
			tqmsVehicle: BillingVehicle,
			billingVehicle: BillingVehicle,
		) => Promise<ReceiptRecord[]>;
	},
): Promise<ReconciliationLookupResult> {
	const query = vehicleNumber.trim();
	if (!query) throw new Error('सवारी नम्बर आवश्यक छ।');

	const matches = options?.preloadedMatch
		? [options.preloadedMatch]
		: await searchTqmsVehicleMatches(query, options?.signal);
	const normalizedQuery = canonicalizeVehicleNumber(query);
	const match = matches.find((candidate) => (
		canonicalizeVehicleNumber(candidate.tqmsVehicle.vehicleNumber) === normalizedQuery
	)) ?? matches[0];
	const tqmsVehicle = match?.tqmsVehicle ?? null;
	if (!tqmsVehicle) {
		throw new Error(`सवारी नम्बर "${query}" TQMS मा फेला परेन।`);
	}

	let billingResource: VehicleResourceDocument | null = null;
	let billingVehicle: BillingVehicle | null = null;
	let usedFallbackResource = false;
	if (match.cacheRecord && match.cacheVehicle) {
		const cacheId = match.cacheId?.trim();
		if (!cacheId) {
			throw new Error(`Billing cache record for TQMS VehicleId ${tqmsVehicle.tqmsVehicleId} is missing cache_id.`);
		}
		const innerContent = cleanVehicleInnerContent(match.cacheRecord);
		const externalContentValue = match.cacheRecord.external_content ?? match.cacheRecord.externalContent;
		const externalContent = externalContentValue && typeof externalContentValue === 'object'
			&& !Array.isArray(externalContentValue)
			? externalContentValue as Record<string, unknown>
			: {};
		billingResource = buildVehicleResourceEnvelope(cacheId, innerContent, externalContent);
		const cachedBillingVehicle = vehicleResourceToBillingVehicle(
			billingResource,
			options?.fallbackSmsPhone,
		);
		billingVehicle = {
			...cachedBillingVehicle,
			...match.cacheVehicle,
			id: cacheId,
			vehicleResourceId: cacheId,
			cacheId,
			smsPhone: cachedBillingVehicle.smsPhone
				|| match.cacheVehicle.smsPhone
				|| options?.fallbackSmsPhone
				|| match.cacheVehicle.phone,
		};
	} else {
		const fallbackResource = await findVehicleResource(
			tqmsVehicle.tqmsVehicleId,
			tqmsVehicle.vehicleNumber,
			{ allowFullScan: false },
		).catch(() => null);
		if (fallbackResource) {
			usedFallbackResource = true;
			billingResource = fallbackResource;
			billingVehicle = vehicleResourceToBillingVehicle(
				fallbackResource,
				options?.fallbackSmsPhone,
			);
		}
	}

	const hasReceiptsContext = options?.receipts !== undefined;
	let effectiveReceipts = options?.receipts ?? [];
	let hasBillingHistory = hasVehicleBillingHistory(
		effectiveReceipts,
		[tqmsVehicle.tqmsVehicleId, billingVehicle?.tqmsVehicleId ?? ''],
		[query, tqmsVehicle.vehicleNumber, billingVehicle?.vehicleNumber ?? ''],
	);

	if (
		usedFallbackResource
		&& hasReceiptsContext
		&& !hasBillingHistory
		&& billingVehicle
		&& options?.loadFallbackReceipts
	) {
		const fallbackReceipts = await options.loadFallbackReceipts(tqmsVehicle, billingVehicle);
		if (fallbackReceipts.length > 0) {
			const mergedById = new Map<string, ReceiptRecord>();
			for (const receipt of effectiveReceipts) {
				mergedById.set(receipt.id, receipt);
			}
			for (const receipt of fallbackReceipts) {
				mergedById.set(receipt.id, receipt);
			}
			effectiveReceipts = Array.from(mergedById.values());
			hasBillingHistory = hasVehicleBillingHistory(
				effectiveReceipts,
				[tqmsVehicle.tqmsVehicleId, billingVehicle.tqmsVehicleId],
				[query, tqmsVehicle.vehicleNumber, billingVehicle.vehicleNumber],
			);
		}
	}

	if (!billingResource || !billingVehicle) {
		return {
			type: 'RESOURCE_MISSING',
			tqmsVehicle,
			hasBillingHistory,
		};
	}

	let diffs = compareVehiclesForReconciliation(billingVehicle, tqmsVehicle);
	let changedDiffs = diffs.filter((d) => d.isChanged);
	let healedCacheUpdated = false;
	let healedFromLiveResource = false;

	if (changedDiffs.length > 0 && !usedFallbackResource && billingResource.id) {
		const liveResource = await readVehicleResource(
			tqmsVehicle.tqmsVehicleId || billingVehicle.tqmsVehicleId,
			tqmsVehicle.vehicleNumber,
			billingResource.id,
		).catch(() => null);
		if (liveResource) {
			billingResource = liveResource;
			const liveVehicle = vehicleResourceToBillingVehicle(
				liveResource,
				billingVehicle.smsPhone || options?.fallbackSmsPhone,
			);
			billingVehicle = {
				...liveVehicle,
				id: liveResource.id,
				vehicleResourceId: liveResource.id,
				cacheId: match.cacheId?.trim() || liveResource.id,
				smsPhone: liveVehicle.smsPhone
					|| billingVehicle.smsPhone
					|| options?.fallbackSmsPhone
					|| liveVehicle.phone,
			};
			diffs = compareVehiclesForReconciliation(billingVehicle, tqmsVehicle);
			changedDiffs = diffs.filter((d) => d.isChanged);
			healedFromLiveResource = changedDiffs.length === 0;
		}
	}

	if (changedDiffs.length > 0) {
		const tqmsId = tqmsVehicle.tqmsVehicleId || billingVehicle.tqmsVehicleId;
		const rollbackSnapshot = getReconciledOwnersRollbackSnapshot(
			billingResource.id,
			tqmsId,
			billingResource.innerContent,
			tqmsVehicle.resourceContent,
		);
		if (rollbackSnapshot) {
			const previousInnerContent = billingResource.innerContent;
			const { innerContent, externalContent } = mergeReconciledOwnersOntoResource(
				billingResource,
				rollbackSnapshot,
			);
			await updateVehicleResource(billingResource, innerContent, externalContent);
			recordReconciledVehicleSnapshot({
				cacheId: billingResource.id,
				tqmsVehicleId: tqmsId,
				innerContent,
				externalContent,
				previousInnerContent,
			});
			billingResource = {
				...billingResource,
				resource: {
					...billingResource.resource,
					inner_content: innerContent,
					external_content: externalContent,
				},
				innerContent,
				externalContent,
			};
			const healedVehicle = vehicleResourceToBillingVehicle(
				billingResource,
				billingVehicle.smsPhone || options?.fallbackSmsPhone,
			);
			billingVehicle = {
				...healedVehicle,
				id: billingResource.id,
				vehicleResourceId: billingResource.id,
				cacheId: match.cacheId?.trim() || billingResource.id,
				smsPhone: healedVehicle.smsPhone
					|| billingVehicle.smsPhone
					|| options?.fallbackSmsPhone
					|| healedVehicle.phone,
			};
			diffs = compareVehiclesForReconciliation(billingVehicle, tqmsVehicle);
			changedDiffs = diffs.filter((d) => d.isChanged);
			healedCacheUpdated = true;
		} else {
			const persistedSnapshot = getReconciledVehicleSnapshot(
				billingResource.id,
				tqmsId,
				billingResource.innerContent,
			);
			if (persistedSnapshot) {
				const persistedResource = buildVehicleResourceEnvelope(
					billingResource.id,
					persistedSnapshot.innerContent,
					persistedSnapshot.externalContent,
				);
				const persistedVehicle = vehicleResourceToBillingVehicle(
					persistedResource,
					billingVehicle.smsPhone || options?.fallbackSmsPhone,
				);
				billingResource = persistedResource;
				billingVehicle = {
					...persistedVehicle,
					id: billingResource.id,
					vehicleResourceId: billingResource.id,
					cacheId: match.cacheId?.trim() || billingResource.id,
					smsPhone: persistedVehicle.smsPhone
						|| billingVehicle.smsPhone
						|| options?.fallbackSmsPhone
						|| persistedVehicle.phone,
				};
				diffs = compareVehiclesForReconciliation(billingVehicle, tqmsVehicle);
				changedDiffs = diffs.filter((d) => d.isChanged);
			}
		}
	}

	if (changedDiffs.length > 0 && hasReceiptsContext && !hasBillingHistory) {
		const { innerContent, externalContent } = prepareFirstBillCacheSyncPayload(
			billingResource,
			tqmsVehicle,
		);
		await updateVehicleResource(billingResource, innerContent, externalContent);
		recordReconciledVehicleSnapshot({
			cacheId: billingResource.id,
			tqmsVehicleId: tqmsVehicle.tqmsVehicleId || billingVehicle.tqmsVehicleId,
			innerContent,
			externalContent,
			previousInnerContent: billingResource.innerContent,
		});
		const syncedResource = buildVehicleResourceEnvelope(
			billingResource.id,
			innerContent,
			externalContent,
		);
		const syncedVehicle = vehicleResourceToBillingVehicle(
			syncedResource,
			billingVehicle.smsPhone || options?.fallbackSmsPhone,
		);
		return {
			type: 'MATCHED',
			billingVehicle: {
				...syncedVehicle,
				id: billingResource.id,
				vehicleResourceId: billingResource.id,
				cacheId: match.cacheId?.trim() || billingResource.id,
				smsPhone: billingVehicle.smsPhone || tqmsVehicle.smsPhone || syncedVehicle.smsPhone,
			},
			tqmsVehicle,
			billingResource,
			diffs: compareVehiclesForReconciliation(syncedVehicle, tqmsVehicle),
			cacheUpdated: true,
		};
	}

	if (changedDiffs.length === 0 && !healedCacheUpdated && !healedFromLiveResource && hasBillingHistory) {
		const latestBill = getRelatedMembershipBills(
			effectiveReceipts,
			billingVehicle,
			billingResource,
			tqmsVehicle,
		)[0];
		if (latestBill && hasUnreconciledLatestBillMismatch(latestBill, tqmsVehicle)) {
			const liveResource = !usedFallbackResource && billingResource.id
				? await readVehicleResource(
					tqmsVehicle.tqmsVehicleId || billingVehicle.tqmsVehicleId,
					tqmsVehicle.vehicleNumber,
					billingResource.id,
				).catch(() => null)
				: null;
			const authoritativeResource = liveResource ?? billingResource;
			if (!isTqmsAlreadyReconciledOnResource(authoritativeResource, tqmsVehicle, latestBill)) {
				const persistedSnapshot = getReconciledVehicleSnapshot(
					authoritativeResource.id,
					tqmsVehicle.tqmsVehicleId || billingVehicle.tqmsVehicleId,
					authoritativeResource.innerContent,
				);
				if (!persistedSnapshot) {
					const historyVehicle = buildBillingVehicleFromLatestBill(billingVehicle, latestBill);
					const historyDiffs = compareVehiclesForReconciliation(historyVehicle, tqmsVehicle);
					if (historyDiffs.some((diff) => diff.isChanged)) {
						return {
							type: 'RECONCILIATION_REQUIRED',
							billingVehicle: historyVehicle,
							tqmsVehicle,
							billingResource: authoritativeResource,
							diffs: historyDiffs,
							...(hasReceiptsContext ? { receipts: effectiveReceipts } : {}),
						};
					}
				}
			}
		}
	}

	if (changedDiffs.length === 0) {
		return {
			type: 'MATCHED',
			billingVehicle: tqmsVehicle.branch
				? { ...billingVehicle, branch: tqmsVehicle.branch }
				: billingVehicle,
			tqmsVehicle,
			billingResource,
			diffs,
			...(healedCacheUpdated ? { cacheUpdated: true } : {}),
		};
	}

	return {
		type: 'RECONCILIATION_REQUIRED',
		billingVehicle,
		tqmsVehicle,
		billingResource,
		diffs,
		...(hasReceiptsContext ? { receipts: effectiveReceipts } : {}),
	};
}

export function prepareFirstBillCacheSyncPayload(
	existingResource: VehicleResourceDocument,
	tqmsVehicle: BillingVehicle,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } {
	const existingInner = existingResource.innerContent;
	const existingMetadata = (
		existingInner.metadata
		&& typeof existingInner.metadata === 'object'
		&& !Array.isArray(existingInner.metadata)
	)
		? existingInner.metadata as Record<string, unknown>
		: undefined;

	const innerContent: Record<string, unknown> = cleanVehicleInnerContent({
		...existingInner,
		...(tqmsVehicle.resourceContent || {}),
		VehicleNumber: tqmsVehicle.vehicleNumber,
		VehicleId: tqmsVehicle.tqmsVehicleId || existingInner.VehicleId,
		VehicleType: tqmsVehicle.vehicleType,
		VehicleTypeId: tqmsVehicle.tqmsVehicleTypeId || existingInner.VehicleTypeId,
		...(existingMetadata ? { metadata: { ...existingMetadata } } : {}),
	});
	sanitizeUpdatedVehicleAliases(innerContent, tqmsVehicle);

	return {
		innerContent,
		externalContent: { ...existingResource.externalContent },
	};
}

function syncOwnerBranchesFromTqms(
	existingOwnersRaw: unknown,
	tqmsOwnersRaw: unknown,
	fallbackBranch: string,
): unknown {
	if (!Array.isArray(existingOwnersRaw)) return existingOwnersRaw;
	const tqmsOwners = Array.isArray(tqmsOwnersRaw)
		? tqmsOwnersRaw.filter((o): o is Record<string, unknown> => Boolean(o && typeof o === 'object' && !Array.isArray(o)))
		: [];

	return existingOwnersRaw.map((owner, index) => {
		if (!owner || typeof owner !== 'object' || Array.isArray(owner)) return owner;
		const existing = owner as Record<string, unknown>;
		const matchedTqms = tqmsOwners[index];
		const nextBranch = String(
			matchedTqms?.SanghBranch ?? matchedTqms?.sanghBranch ?? fallbackBranch ?? '',
		).trim();
		if (!nextBranch) return existing;
		return {
			...existing,
			SanghBranch: nextBranch,
			...(Object.prototype.hasOwnProperty.call(existing, 'sanghBranch') ? { sanghBranch: nextBranch } : {}),
		};
	});
}

export function prepareTqmsUpdatePayload(
	existingResource: VehicleResourceDocument,
	tqmsVehicle: BillingVehicle,
	diffs: ReconciliationFieldDiff[],
	performedBy: string,
	reason: string,
	ownerChangeType?: OwnerChangeType | null,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } {
	const tqmsContent = { ...(tqmsVehicle.resourceContent || {}) };
	const existingBranch = resolveVehicleOwners(
		existingResource.innerContent.Owners ?? existingResource.innerContent.owners,
	).branch;
	const branchChanged = normalizeReconciliationText(existingBranch) !== normalizeReconciliationText(tqmsVehicle.branch);
	const hasOwnerChanges = diffs.some((d) => isOwnerReconciliationDiff(d) && d.isChanged);
	if (!ownerChangeType) {
		delete tqmsContent.Owners;
		delete tqmsContent.owners;
	}
	const existingOwners = existingResource.innerContent.Owners ?? existingResource.innerContent.owners;
	const tqmsOwners = tqmsVehicle.resourceContent?.Owners ?? tqmsVehicle.resourceContent?.owners;
	const syncedOwners = !ownerChangeType && branchChanged && !hasOwnerChanges && Array.isArray(existingOwners)
		? syncOwnerBranchesFromTqms(existingOwners, tqmsOwners, tqmsVehicle.branch)
		: undefined;
	const innerContent: Record<string, unknown> = cleanVehicleInnerContent({
		...existingResource.innerContent,
		...tqmsContent,
		...(syncedOwners !== undefined ? { Owners: syncedOwners } : {}),
		VehicleNumber: tqmsVehicle.vehicleNumber,
		VehicleId: tqmsVehicle.tqmsVehicleId || existingResource.innerContent.VehicleId,
		VehicleType: tqmsVehicle.vehicleType,
		VehicleTypeId: tqmsVehicle.tqmsVehicleTypeId || existingResource.innerContent.VehicleTypeId,
	});
	sanitizeUpdatedVehicleAliases(innerContent, tqmsVehicle);

	const currentAudits = Array.isArray(existingResource.externalContent?.reconciliationAudit)
		? (existingResource.externalContent.reconciliationAudit as ReconciliationAuditEntry[])
		: [];

	const auditEntry: ReconciliationAuditEntry = {
		action: 'UPDATE_TQMS',
		timestamp: new Date().toISOString(),
		performedBy,
		reason: reason.trim(),
		changedFields: diffs
			.filter((d) => d.isChanged && (ownerChangeType || !isOwnerReconciliationDiff(d)))
			.map((d) => ({
				field: d.key,
				label: d.label,
				oldValue: d.billingValue,
				newValue: d.tqmsValue,
			})),
	};

	const externalContent: Record<string, unknown> = {
		...existingResource.externalContent,
		reconciliationAudit: [...currentAudits, auditEntry],
		reconciledFingerprint: buildReconciliationFingerprint(innerContent),
		reconciledTqmsFingerprint: buildReconciliationFingerprint(tqmsVehicle.resourceContent ?? {}),
	};
	if (ownerChangeType === 'OWNERSHIP_TRANSFER') {
		const currentOwnershipHistory = Array.isArray(existingResource.externalContent?.ownershipHistory)
			? existingResource.externalContent.ownershipHistory as VehicleOwnershipHistoryEntry[]
			: [];
		externalContent.ownershipHistory = [
			...currentOwnershipHistory,
			{
				previousOwners: existingResource.innerContent.Owners ?? existingResource.innerContent.owners ?? [],
				transferredAt: new Date().toISOString(),
				performedBy,
				reason: reason.trim(),
				transferType: 'TQMS_OWNERSHIP_TRANSFER',
			},
		];
	}

	return { innerContent, externalContent };
}

export function prepareOwnerChangePayload(
	existingResource: VehicleResourceDocument,
	tqmsVehicle: BillingVehicle,
	diffs: ReconciliationFieldDiff[],
	ownerChangeType: OwnerChangeType,
	performedBy: string,
	reason: string,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } {
	const tqmsOwners = tqmsVehicle.resourceContent.Owners ?? tqmsVehicle.resourceContent.owners ?? [];
	const innerContent: Record<string, unknown> = cleanVehicleInnerContent({
		...existingResource.innerContent,
		Owners: tqmsOwners,
	});
	delete innerContent.owners;
	const changedFields = diffs.filter((diff) => isOwnerReconciliationDiff(diff) && diff.isChanged);
	const auditEntries = Array.isArray(existingResource.externalContent?.reconciliationAudit)
		? existingResource.externalContent.reconciliationAudit as ReconciliationAuditEntry[]
		: [];
	const auditEntry: ReconciliationAuditEntry = {
		action: 'UPDATE_TQMS',
		timestamp: new Date().toISOString(),
		performedBy,
		reason: reason.trim(),
		changedFields: changedFields.map((diff) => ({
			field: diff.key,
			label: diff.label,
			oldValue: diff.billingValue,
			newValue: diff.tqmsValue,
		})),
	};
	const externalContent: Record<string, unknown> = {
		...existingResource.externalContent,
		reconciliationAudit: [...auditEntries, auditEntry],
		reconciledFingerprint: buildReconciliationFingerprint(innerContent),
		reconciledTqmsFingerprint: buildReconciliationFingerprint(tqmsVehicle.resourceContent ?? {}),
	};
	if (ownerChangeType === 'OWNERSHIP_TRANSFER') {
		const ownershipHistory = Array.isArray(existingResource.externalContent?.ownershipHistory)
			? existingResource.externalContent.ownershipHistory as VehicleOwnershipHistoryEntry[]
			: [];
		externalContent.ownershipHistory = [
			...ownershipHistory,
			{
				previousOwners: existingResource.innerContent.Owners ?? existingResource.innerContent.owners ?? [],
				transferredAt: new Date().toISOString(),
				performedBy,
				reason: reason.trim(),
				transferType: 'TQMS_OWNERSHIP_TRANSFER',
			},
		];
	}
	return { innerContent, externalContent };
}

export function prepareNewMemberPayload(
	existingResource: VehicleResourceDocument,
	tqmsVehicle: BillingVehicle,
	diffs: ReconciliationFieldDiff[],
	performedBy: string,
	reason: string,
): { innerContent: Record<string, unknown>; externalContent: Record<string, unknown> } {
	const innerContent: Record<string, unknown> = cleanVehicleInnerContent({
		...existingResource.innerContent,
		...(tqmsVehicle.resourceContent || {}),
		VehicleNumber: tqmsVehicle.vehicleNumber,
		VehicleId: tqmsVehicle.tqmsVehicleId || existingResource.innerContent.VehicleId,
		VehicleType: tqmsVehicle.vehicleType,
		VehicleTypeId: tqmsVehicle.tqmsVehicleTypeId || existingResource.innerContent.VehicleTypeId,
	});
	sanitizeUpdatedVehicleAliases(innerContent, tqmsVehicle);

	const currentOwnershipHistory = Array.isArray(existingResource.externalContent?.ownershipHistory)
		? (existingResource.externalContent.ownershipHistory as VehicleOwnershipHistoryEntry[])
		: [];

	const currentAudits = Array.isArray(existingResource.externalContent?.reconciliationAudit)
		? (existingResource.externalContent.reconciliationAudit as ReconciliationAuditEntry[])
		: [];

	const previousOwners = existingResource.innerContent.Owners ?? [];
	const ownershipEntry: VehicleOwnershipHistoryEntry = {
		previousOwners,
		transferredAt: new Date().toISOString(),
		performedBy,
		reason: reason.trim(),
		transferType: 'NEW_MEMBER_RECONCILIATION',
	};

	const auditEntry: ReconciliationAuditEntry = {
		action: 'CREATE_NEW_MEMBER',
		timestamp: new Date().toISOString(),
		performedBy,
		reason: reason.trim(),
		changedFields: diffs
			.filter((d) => d.isChanged)
			.map((d) => ({
				field: d.key,
				label: d.label,
				oldValue: d.billingValue,
				newValue: d.tqmsValue,
			})),
	};

	const externalContent: Record<string, unknown> = {
		...existingResource.externalContent,
		ownershipHistory: [...currentOwnershipHistory, ownershipEntry],
		reconciliationAudit: [...currentAudits, auditEntry],
		reconciledFingerprint: buildReconciliationFingerprint(innerContent),
		reconciledTqmsFingerprint: buildReconciliationFingerprint(tqmsVehicle.resourceContent ?? {}),
	};

	return { innerContent, externalContent };
}
