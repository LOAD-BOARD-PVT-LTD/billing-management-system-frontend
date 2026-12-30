'use client';

import { memo, useMemo } from 'react';
import { ClipboardList } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { convertADtoBS } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

type MembershipHistoryProps = {
	vehicleId: string;
	vehicleNumber: string;
	records: ReceiptRecord[];
	isLoading: boolean;
	error: string | null;
	onReload: () => void;
	onDownloadReceipt: (receipt: ReceiptRecord) => void;
	downloadingReceiptId: string | null;
};

function displayDate(value: string) {
	const date = new Date(`${value}T00:00:00`);
	if (Number.isNaN(date.getTime())) return toNepaliDigits(value || '—');
	try {
		return toNepaliDigits(convertADtoBS(date).replaceAll('-', '/'));
	} catch {
		return toNepaliDigits(value.replaceAll('-', '/'));
	}
}

function normalizeVehicleNumberKey(value: string | undefined): string {
	return (value ?? '').trim().toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

function normalizeIdToken(value: unknown): string {
	return typeof value === 'string' || typeof value === 'number'
		? String(value).trim().toLocaleLowerCase()
		: '';
}

function extractLinkedVehicleKeys(receipt: ReceiptRecord): string[] {
	const content = receipt.bill.content;
	const raw = receipt.resourceContent;
	const keys: string[] = [];

	const vehicleId = normalizeIdToken(content.vehicle?.id);
	if (vehicleId) keys.push(`id:${vehicleId}`);

	const vehicleResourceId = normalizeIdToken(
		content.vehicle?.vehicleResourceId ?? content.vehicleResourceId ?? raw?.vehicleResourceId,
	);
	if (vehicleResourceId) keys.push(`vr:${vehicleResourceId}`);

	const cacheId = normalizeIdToken(
		content.vehicle?.cacheId ?? content.cacheId ?? raw?.cacheId,
	);
	if (cacheId) keys.push(`cache:${cacheId}`);

	return keys;
}

function directlyMatchesVehicle(receipt: ReceiptRecord, vehicleId: string, vehicleNumber: string): boolean {
	const normalizedTargetId = normalizeIdToken(vehicleId);
	const normalizedBillVehicleId = normalizeIdToken(receipt.bill.content.vehicle?.id);
	if (normalizedTargetId && normalizedBillVehicleId && normalizedBillVehicleId === normalizedTargetId) {
		return true;
	}
	if (normalizedTargetId && normalizedBillVehicleId && normalizedTargetId !== normalizedBillVehicleId) {
		return false;
	}

	const normalizedTargetNumber = normalizeVehicleNumberKey(vehicleNumber);
	const candidateNumbers = [
		receipt.bill.content.vehicle?.vehicleNumber,
		receipt.vehicleNumber,
		receipt.currentVehicleNumber,
	];
	return Boolean(
		normalizedTargetNumber
		&& candidateNumbers.some((candidate) => normalizeVehicleNumberKey(candidate) === normalizedTargetNumber),
	);
}

function dateSortValue(receipt: ReceiptRecord) {
	const billingDate = Date.parse(`${receipt.billingDate}T00:00:00`);
	return Number.isNaN(billingDate) ? Date.parse(receipt.bill.createdAt) || 0 : billingDate;
}

function timestampSortValue(receipt: ReceiptRecord): number {
	const paidAt = receipt.bill.content.paidAt ? Date.parse(receipt.bill.content.paidAt) : Number.NaN;
	if (!Number.isNaN(paidAt)) return paidAt;
	const createdAt = Date.parse(receipt.bill.createdAt);
	return Number.isNaN(createdAt) ? 0 : createdAt;
}

function compareReceiptsNewestFirst(left: ReceiptRecord, right: ReceiptRecord): number {
	const dateDiff = dateSortValue(right) - dateSortValue(left);
	if (dateDiff !== 0) return dateDiff;

	const timeDiff = timestampSortValue(right) - timestampSortValue(left);
	if (timeDiff !== 0) return timeDiff;

	const leftId = Number(left.id);
	const rightId = Number(right.id);
	if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
		return rightId - leftId;
	}
	return String(right.id).localeCompare(String(left.id));
}

export function buildVehicleReceiptsHref(vehicleNumber: string): string {
	const trimmed = vehicleNumber.trim();
	if (!trimmed) return '/dashboard/receipts';
	const params = new URLSearchParams({
		search: trimmed,
		fiscalYear: 'all',
	});
	return `/dashboard/receipts?${params.toString()}`;
}

export function buildVehicleMemberReportHref(
	vehicleNumber: string,
	vehicleId?: string,
): string {
	const trimmed = vehicleNumber.trim();
	if (!trimmed) return '/dashboard/member-transaction-report';
	const params = new URLSearchParams({
		vehicle: trimmed,
	});
	const trimmedId = vehicleId?.trim();
	if (trimmedId) {
		params.set('vehicleId', trimmedId);
	}
	return `/dashboard/member-transaction-report?${params.toString()}`;
}

/**
 * Filters non-cancelled receipts belonging to a vehicle (including linked rename-chain bills)
 * and returns up to the 5 most recent entries.
 */
export function filterMembershipHistory(
	records: readonly ReceiptRecord[],
	vehicleId: string,
	vehicleNumber: string,
): ReceiptRecord[] {
	const linkedKeys = new Set<string>();
	const directMatches = new Set<ReceiptRecord>();

	for (const receipt of records) {
		if (!directlyMatchesVehicle(receipt, vehicleId, vehicleNumber)) continue;
		directMatches.add(receipt);
		for (const key of extractLinkedVehicleKeys(receipt)) {
			linkedKeys.add(key);
		}
	}

	return records
		.filter((receipt) => (
			receipt.status !== 'CANCELLED'
			&& (
				directMatches.has(receipt)
				|| extractLinkedVehicleKeys(receipt).some((key) => linkedKeys.has(key))
			)
		))
		.sort(compareReceiptsNewestFirst)
		.slice(0, 5);
}

export const MembershipHistory = memo(function MembershipHistory({
	vehicleId,
	vehicleNumber,
	records,
	isLoading,
	error,
	onReload,
	onDownloadReceipt,
	downloadingReceiptId,
}: MembershipHistoryProps) {
	const history = useMemo(
		() => filterMembershipHistory(records, vehicleId, vehicleNumber),
		[records, vehicleId, vehicleNumber],
	);

	return (
		<section className="overflow-hidden rounded-md border border-border bg-card">
			<header className="flex flex-wrap items-center justify-between gap-1 border-b border-border px-2 py-1">
				<h2 className="flex items-center gap-1 text-xs font-semibold text-foreground">
					<ClipboardList aria-hidden="true" className="size-3.5 text-primary" />सदस्यता विवरण
				</h2>
				<nav aria-label="सदस्यता लिङ्कहरू" className="flex items-center gap-1">
					<Button asChild size="xs" className="h-6 px-2">
						<Link href={buildVehicleReceiptsHref(vehicleNumber)}>रसीदहरू</Link>
					</Button>
					<Button asChild type="button" variant="outline" size="xs" className="h-6 px-2">
						<Link href={buildVehicleMemberReportHref(vehicleNumber, vehicleId)}>सदस्यता रिपोर्ट</Link>
					</Button>
				</nav>
			</header>
			{error ? (
				<div role="alert" className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs text-destructive">
					<span>अघिल्ला बिलहरूको विवरण लोड गर्न सकिएन: {error}</span>
					<Button type="button" variant="outline" size="sm" onClick={onReload}>
						पुनः प्रयास
					</Button>
				</div>
			) : isLoading ? (
				<p role="status" className="px-3 py-2 text-center text-xs text-muted-foreground">
					अघिल्ला बिलहरू लोड हुँदैछन्...
				</p>
			) : history.length === 0 ? (
				<p className="px-3 py-2 text-center text-xs text-muted-foreground">
					यस सवारीको अघिल्लो बिल भेटिएन।
				</p>
			) : (
				<div className="overflow-x-auto">
					<table className="w-full min-w-[1050px] text-left text-xs">
						<thead className="bg-muted/50 text-muted-foreground">
							<tr>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">मिति</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">देखि</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">सम्म</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">रसिद नं.</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 text-right font-medium">रकम</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">शाखा</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">प्रयोगकर्ता नाम (Username)</th>
								<th scope="col" className="bg-muted/95 px-2 py-1 font-medium">शुल्क विवरण</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-border">
							{history.map((receipt) => {
								const feeDescription = receipt.bill.content.items.map((item) => item.title).join(', ');
								return (
									<tr key={receipt.id} className="hover:bg-muted/30">
										<td className="whitespace-nowrap px-2 py-1">{displayDate(receipt.billingDate)}</td>
										<td className="whitespace-nowrap px-2 py-1">{displayDate(receipt.validUntil ? receipt.billingDate : '—')}</td>
										<td className="whitespace-nowrap px-2 py-1">{displayDate(receipt.validUntil || '—')}</td>
										<td className="whitespace-nowrap px-2 py-1 font-medium">
											<button
												type="button"
												className="text-primary hover:underline"
												disabled={downloadingReceiptId !== null}
												onClick={() => onDownloadReceipt(receipt)}
											>
												{receipt.receiptNumber} ({toNepaliDigits(receipt.fiscalYear)})
											</button>
										</td>
										<td className="whitespace-nowrap px-2 py-1 text-right tabular-nums">
											रु. {toNepaliDigits(formatCurrency(receipt.totalAmount))}
										</td>
										<td className="px-2 py-1">{receipt.branchName || '—'}</td>
										<td className="px-2 py-1">{receipt.userName || '—'}</td>
										<td className="max-w-72 whitespace-normal px-2 py-1">{feeDescription}</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</div>
			)}
		</section>
	);
});
