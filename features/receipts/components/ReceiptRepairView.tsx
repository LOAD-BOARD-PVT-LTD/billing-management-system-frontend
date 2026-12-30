'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, LoaderCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { Textarea } from '@/components/ui/textarea';
import { getFocusedAmountDraft } from '@/features/billing/utils/amount-input';
import type { ReceiptCorrection } from '@/features/receipts/api/bill-resource.api';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { formatReceiptDate } from '@/features/receipts/utils/receipt-date';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

const PAYMENT_METHODS = ['नगद', 'अनलाइन', 'QR', 'बैंक', 'eSewa', 'Fonepay', 'चेक'];

function parseAmountDraft(raw: string): { valid: boolean; value: number } {
	const trimmed = raw.trim();
	if (!trimmed) {
		return { valid: false, value: 0 };
	}
	const parsed = Number(trimmed);
	if (!Number.isFinite(parsed) || parsed < 0) {
		return { valid: false, value: 0 };
	}
	return { valid: true, value: parsed };
}

function createReceiptCorrection(receipt: ReceiptRecord): ReceiptCorrection {
	return {
		billingDate: (receipt.bill.content.billingDate || receipt.billingDate || '').trim(),
		periodStart: (receipt.bill.content.periodStart || '').trim(),
		periodEnd: (receipt.bill.content.periodEnd || receipt.validUntil || '').trim(),
		paymentMethod: (receipt.bill.content.paymentMethod || receipt.paymentMethod || '').trim(),
		items: receipt.bill.content.items.map((item) => ({ ...item })),
		note: receipt.bill.content.note ?? '',
	};
}

export function hasRepairChanges(current: ReceiptCorrection, original: ReceiptCorrection): boolean {
	if (current.paymentMethod.trim() !== original.paymentMethod.trim()) return true;
	if (current.billingDate.trim() !== original.billingDate.trim()) return true;
	if (current.periodEnd.trim() !== original.periodEnd.trim()) return true;
	if ((current.note ?? '').trim() !== (original.note ?? '').trim()) return true;
	if (current.items.length !== original.items.length) return true;
	return current.items.some((item, index) => {
		const prev = original.items[index];
		return !prev || item.title.trim() !== prev.title.trim() || item.amount !== prev.amount;
	});
}

function dateValue(value: string): Date | undefined {
	if (!value) return undefined;
	const date = new Date(`${value.slice(0, 10)}T00:00:00`);
	return Number.isNaN(date.getTime()) ? undefined : date;
}

function dateString(value: Date | undefined): string {
	if (!value) return '';
	const year = value.getFullYear();
	const month = String(value.getMonth() + 1).padStart(2, '0');
	const day = String(value.getDate()).padStart(2, '0');
	return `${year}-${month}-${day}`;
}

function formatAmount(amount: number): string {
	return `रु. ${toNepaliDigits(formatCurrency(amount))}`;
}

export interface ReceiptRepairViewProps {
	receipt: ReceiptRecord;
	onBack: () => void;
	onSubmit: (receipt: ReceiptRecord, correction: ReceiptCorrection, reason: string) => Promise<void>;
	onLoadReceipt?: (receipt: ReceiptRecord) => Promise<ReceiptRecord>;
	paymentMethodOptions?: readonly string[];
}

export function ReceiptRepairView({
	receipt,
	onBack,
	onSubmit,
	onLoadReceipt,
	paymentMethodOptions = [],
}: ReceiptRepairViewProps) {
	const hasInitialFullDetails = (Boolean(receipt.resourceContent) && receipt.bill.content.items.length > 0) || !onLoadReceipt;
	const [loadedReceipt, setLoadedReceipt] = useState<ReceiptRecord | null>(
		hasInitialFullDetails ? receipt : null,
	);
	const [correction, setCorrection] = useState<ReceiptCorrection | null>(
		hasInitialFullDetails ? () => createReceiptCorrection(receipt) : null,
	);
	const [amountDrafts, setAmountDrafts] = useState<string[]>(
		hasInitialFullDetails ? () => receipt.bill.content.items.map((item) => String(item.amount)) : [],
	);
	const [isLoadingDetails, setIsLoadingDetails] = useState(!hasInitialFullDetails);
	const [loadDetailsError, setLoadDetailsError] = useState('');
	const [reason, setReason] = useState('');
	const [formError, setFormError] = useState('');
	const [isSaving, setIsSaving] = useState(false);

	useEffect(() => {
		if ((receipt.resourceContent && receipt.bill.content.items.length > 0) || !onLoadReceipt) {
			return;
		}
		let cancelled = false;
		onLoadReceipt(receipt)
			.then((full) => {
				if (cancelled) return;
				const initial = createReceiptCorrection(full);
				setLoadedReceipt(full);
				setCorrection(initial);
				setAmountDrafts(initial.items.map((item) => String(item.amount)));
				setLoadDetailsError('');
			})
			.catch((error: unknown) => {
				if (cancelled) return;
				setLoadDetailsError(
					error instanceof Error ? error.message : 'रसिदको पूर्ण विवरण लोड गर्न सकिएन।',
				);
			})
			.finally(() => {
				if (!cancelled) {
					setIsLoadingDetails(false);
				}
			});
		return () => {
			cancelled = true;
		};
	}, [onLoadReceipt, receipt]);

	const retryLoadDetails = async () => {
		if (!onLoadReceipt) return;
		setFormError('');
		setLoadDetailsError('');
		setIsLoadingDetails(true);
		try {
			const full = await onLoadReceipt(receipt);
			const initial = createReceiptCorrection(full);
			setLoadedReceipt(full);
			setCorrection(initial);
			setAmountDrafts(initial.items.map((item) => String(item.amount)));
		} catch (error) {
			setLoadDetailsError(
				error instanceof Error ? error.message : 'रसिदको पूर्ण विवरण लोड गर्न सकिएन।',
			);
		} finally {
			setIsLoadingDetails(false);
		}
	};

	const activeReceipt = loadedReceipt ?? receipt;
	const correctionValues = correction ?? createReceiptCorrection(activeReceipt);
	const originalValues = createReceiptCorrection(activeReceipt);
	const trimmedReason = reason.trim();
	const hasChanges = hasRepairChanges(correctionValues, originalValues);
	const invalidAmountRow = correctionValues.items.some((_, index) => (
		!parseAmountDraft(amountDrafts[index] ?? String(correctionValues.items[index]?.amount ?? '')).valid
	));
	const paymentMethodChoices = Array.from(new Set([
		...PAYMENT_METHODS,
		...paymentMethodOptions,
		correctionValues.paymentMethod,
	].map((value) => value.trim()).filter(Boolean)));
	const subtotal = correctionValues.items.reduce(
		(sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0),
		0,
	);
	const discount = activeReceipt.bill.content.discount;
	const correctionVat = calculateConfiguredVat({
		items: correctionValues.items,
		subtotal,
		discount,
		enabled: (activeReceipt.bill.content.vatRatePct ?? 0) > 0,
		rate: activeReceipt.bill.content.vatRatePct ?? 0,
		billingEntityIds: activeReceipt.bill.content.vatBillingEntityIds ?? [],
	});
	const total = Math.max(0, subtotal - discount + correctionVat.vatAmount);
	const amountDelta = total - activeReceipt.totalAmount;
	const hasOnlyFiscalYearEndItems = correctionValues.items.length > 0
		&& correctionValues.items.every((item) => item.validity === 'END_OF_FISCAL_YEAR');

	const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setFormError('');
		if (invalidAmountRow) {
			setFormError('सबै शुल्क शीर्षकमा मान्य रकम (० वा सोभन्दा बढी) लेख्नुहोस्।');
			return;
		}
		if (!hasChanges) {
			setFormError('सुधार गर्न कम्तीमा एउटा विवरण परिवर्तन गर्नुहोस्।');
			return;
		}
		if (!trimmedReason) {
			setFormError('सुधार गर्ने कारण अनिवार्य छ।');
			return;
		}
		setIsSaving(true);
		try {
			await onSubmit(activeReceipt, correctionValues, trimmedReason);
			onBack();
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'रसिद सुधार गर्न सकिएन।');
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<section className="space-y-4 pb-8" aria-label="रसिद सुधार">
			<header className="flex flex-col gap-3 rounded-lg border border-border/80 bg-card p-4 shadow-sm sm:flex-row sm:items-start sm:justify-between">
				<div className="space-y-1">
					<h1 className="text-2xl font-semibold">रसिद सुधार</h1>
					<p className="text-sm text-muted-foreground">
						रसिदको भुक्तानी प्रकार, भुक्तानी मिति, समाप्ति मिति, शुल्क शीर्षक रकम र टिप्पणी सच्याउनुहोस्।
					</p>
				</div>
				<Button
					type="button"
					variant="outline"
					className="shrink-0 self-start"
					disabled={isSaving}
					onClick={onBack}
				>
					<ArrowLeft aria-hidden="true" className="mr-2 size-4" />
					रसिदमा फर्कनुहोस्
				</Button>
			</header>

			<section className="rounded-lg border border-border/80 bg-card p-4 shadow-sm" aria-label="रसिद विवरण">
				<dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
					<div>
						<dt className="text-sm text-muted-foreground">रसिद नम्बर</dt>
						<dd className="font-semibold">{activeReceipt.receiptNumber}</dd>
					</div>
					<div>
						<dt className="text-sm text-muted-foreground">नाम</dt>
						<dd className="font-semibold">{activeReceipt.customerName}</dd>
					</div>
					<div>
						<dt className="text-sm text-muted-foreground">सवारी साधन नम्बर</dt>
						<dd className="font-semibold">
							{activeReceipt.billingType === 'GENERAL' ? 'सामान्य बिल' : activeReceipt.vehicleNumber}
						</dd>
					</div>
					<div>
						<dt className="text-sm text-muted-foreground">शाखा (Branch)</dt>
						<dd className="font-semibold">{activeReceipt.branchName}</dd>
					</div>
					<div>
						<dt className="text-sm text-muted-foreground">देखि मिति (BS)</dt>
						<dd className="font-semibold">
							{originalValues.periodStart ? toNepaliDigits(formatReceiptDate(originalValues.periodStart)) : '—'}
						</dd>
					</div>
				</dl>
				<div className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
					<span>स्थिति</span>
					<span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
						भुक्तानी
					</span>
				</div>
			</section>

			{isLoadingDetails ? (
				<div role="status" className="flex items-center gap-2 rounded-lg border border-border/80 bg-card p-6 text-sm text-muted-foreground shadow-sm">
					<LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
					रसिदको शुल्क शीर्षक र विवरण लोड हुँदैछ...
				</div>
			) : loadDetailsError ? (
				<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
					<span>{loadDetailsError}</span>
					<Button type="button" variant="outline" size="sm" onClick={() => void retryLoadDetails()}>
						पुनः प्रयास गर्नुहोस्
					</Button>
				</div>
			) : (
				<form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
					<section className="space-y-4 rounded-lg border border-border/80 bg-card p-4 shadow-sm sm:p-5">
						<h2 className="font-semibold">सच्याउने विवरण</h2>
						<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
							<div className="space-y-1.5">
								<label htmlFor={`correction-method-${activeReceipt.id}`} className="text-sm font-medium">
									भुक्तानी प्रकार
								</label>
								<select
									id={`correction-method-${activeReceipt.id}`}
									required
									value={correctionValues.paymentMethod}
									onChange={(event) => setCorrection({ ...correctionValues, paymentMethod: event.target.value })}
									className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
								>
									{paymentMethodChoices.map((method) => (
										<option key={method} value={method}>{method}</option>
									))}
								</select>
							</div>
							<div className="space-y-1.5">
								<label htmlFor={`correction-billing-date-${activeReceipt.id}`} className="text-sm font-medium">
									भुक्तानी मिति
								</label>
								<NepaliDatePicker
									id={`correction-billing-date-${activeReceipt.id}`}
									required
									value={dateValue(correctionValues.billingDate)}
									onChange={(date) => setCorrection({ ...correctionValues, billingDate: dateString(date) })}
								/>
							</div>
							{activeReceipt.billingType === 'MEMBERSHIP' || Boolean(originalValues.periodEnd) ? (
								<div className="space-y-1.5">
									<label htmlFor={`correction-period-end-${activeReceipt.id}`} className="text-sm font-medium">
										सम्म मिति (BS)
									</label>
									<NepaliDatePicker
										id={`correction-period-end-${activeReceipt.id}`}
										required
										value={dateValue(correctionValues.periodEnd)}
										isDisabled={hasOnlyFiscalYearEndItems}
										onChange={(date) => setCorrection({ ...correctionValues, periodEnd: dateString(date) })}
									/>
									{hasOnlyFiscalYearEndItems ? (
										<p className="text-[11px] text-muted-foreground">
											आर्थिक वर्ष अन्त्य नियम भएकाले समाप्ति मिति स्थिर छ।
										</p>
									) : null}
								</div>
							) : null}
						</div>

						<div className="overflow-x-auto rounded-lg border">
							<table className="w-full min-w-[40rem] text-sm">
								<thead className="bg-muted/40 text-left">
									<tr>
										<th className="px-3 py-2 font-medium">सि.नं.</th>
										<th className="px-3 py-2 font-medium">शुल्क शीर्षक</th>
										<th className="px-3 py-2 font-medium">विवरण</th>
										<th className="px-3 py-2 text-right font-medium">पहिलेको रकम</th>
										<th className="px-3 py-2 text-right font-medium">नयाँ रकम</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{correctionValues.items.length === 0 ? (
										<tr>
											<td colSpan={5} className="px-3 py-4 text-center text-muted-foreground">
												शुल्क शीर्षक उपलब्ध छैन।
											</td>
										</tr>
									) : correctionValues.items.map((item, index) => {
										const draft = amountDrafts[index] ?? String(item.amount);
										const draftValid = parseAmountDraft(draft).valid;
										const prevAmount = originalValues.items[index]?.amount ?? item.amount;
										return (
											<tr key={`${item.feeHeadId}-${index}`}>
												<td className="px-3 py-2">{toNepaliDigits(index + 1)}</td>
												<td className="px-3 py-2 font-medium">{item.title}</td>
												<td className="px-3 py-2">{item.billingEntity || '—'}</td>
												<td className="px-3 py-2 text-right tabular-nums text-muted-foreground">
													{formatAmount(prevAmount)}
												</td>
												<td className="w-48 px-3 py-2">
													<Input
														aria-label={`${item.title} रकम`}
														type="number"
														min="0"
														step="0.01"
														required
														aria-invalid={!draftValid ? 'true' : undefined}
														value={draft}
														onFocus={() => {
															const focusedDraft = getFocusedAmountDraft(draft);
															if (focusedDraft !== draft) {
																setAmountDrafts((current) => {
																	const next = correctionValues.items.map((it, idx) => current[idx] ?? String(it.amount));
																	next[index] = focusedDraft;
																	return next;
																});
															}
														}}
														onBlur={() => {
															if (!draft.trim()) {
																setAmountDrafts((current) => {
																	const next = correctionValues.items.map((it, idx) => current[idx] ?? String(it.amount));
																	next[index] = '0';
																	return next;
																});
																setCorrection({
																	...correctionValues,
																	items: correctionValues.items.map((current, itemIndex) => (
																		itemIndex === index ? { ...current, amount: 0 } : current
																	)),
																});
															}
														}}
														onChange={(event) => {
															const rawValue = event.target.value;
															setAmountDrafts((current) => {
																const next = correctionValues.items.map((it, idx) => current[idx] ?? String(it.amount));
																next[index] = rawValue;
																return next;
															});
															const parsed = parseAmountDraft(rawValue);
															if (parsed.valid) {
																setCorrection({
																	...correctionValues,
																	items: correctionValues.items.map((current, itemIndex) => (
																		itemIndex === index ? { ...current, amount: parsed.value } : current
																	)),
																});
															}
														}}
														className="text-right tabular-nums"
													/>
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>

						<div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
							<details className="text-sm">
								<summary className="cursor-pointer text-muted-foreground">
									सुधारअघि रहेको रकम हेर्नुहोस्
								</summary>
								<dl className="mt-2 space-y-1 rounded-lg border p-3">
									{originalValues.items.map((item, index) => (
										<div key={`${item.feeHeadId}-${index}`} className="flex justify-between gap-6">
											<dt>{item.title}</dt>
											<dd>{formatAmount(item.amount)}</dd>
										</div>
									))}
									<div className="flex justify-between gap-6 border-t pt-1 font-medium">
										<dt>कुल रकम</dt>
										<dd>{formatAmount(activeReceipt.totalAmount)}</dd>
									</div>
								</dl>
							</details>
							<dl className="w-full max-w-sm space-y-1 rounded-lg border p-3 text-sm">
								<div className="flex justify-between gap-4">
									<dt className="text-muted-foreground">जम्मा रकम</dt>
									<dd className="tabular-nums">{formatAmount(subtotal)}</dd>
								</div>
								<div className="flex justify-between gap-4">
									<dt className="text-muted-foreground">छुट</dt>
									<dd className="tabular-nums">{formatAmount(discount)}</dd>
								</div>
								{correctionVat.vatAmount > 0 ? (
									<div className="flex justify-between gap-4">
										<dt className="text-muted-foreground">मू.अ.कर ({correctionVat.vatRatePct}%)</dt>
										<dd className="tabular-nums">{formatAmount(correctionVat.vatAmount)}</dd>
									</div>
								) : null}
								<div className="flex justify-between gap-4 border-t pt-1 font-semibold">
									<dt>कुल रकम</dt>
									<dd className="tabular-nums">{formatAmount(total)}</dd>
								</div>
								<div className="flex justify-between gap-4 pt-1 text-xs text-muted-foreground">
									<dt>रकमको फरक</dt>
									<dd className="tabular-nums">
										{amountDelta > 0 ? '+' : ''}{toNepaliDigits(formatCurrency(amountDelta))}
									</dd>
								</div>
							</dl>
						</div>

						<div className="space-y-1.5">
							<label htmlFor={`correction-note-${activeReceipt.id}`} className="text-sm font-medium">
								टिप्पणी (ऐच्छिक)
							</label>
							<Textarea
								id={`correction-note-${activeReceipt.id}`}
								value={correctionValues.note ?? ''}
								onChange={(event) => {
									setCorrection({ ...correctionValues, note: event.target.value });
									if (formError) setFormError('');
								}}
								placeholder="टिप्पणी लेख्नुहोस् (ऐच्छिक)"
								rows={3}
								maxLength={500}
							/>
						</div>
					</section>

					<section className="space-y-3 rounded-lg border border-border/80 bg-card p-4 shadow-sm sm:p-5" aria-label="परिवर्तनको समीक्षा">
						<div className="flex flex-wrap items-center justify-between gap-2">
							<h2 className="font-semibold">परिवर्तनको समीक्षा</h2>
							<span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-medium ${
								hasChanges
									? 'border border-amber-200 bg-amber-50 text-amber-800'
									: 'border border-border bg-muted/40 text-muted-foreground'
							}`}>
								{hasChanges ? 'परिवर्तन गरिएको' : 'कुनै परिवर्तन छैन'}
							</span>
						</div>
						<div className="overflow-x-auto rounded-lg border">
							<table className="w-full min-w-[36rem] text-sm">
								<thead className="bg-muted/40 text-left">
									<tr>
										<th className="px-3 py-2 font-medium">विवरण</th>
										<th className="px-3 py-2 font-medium">हालको विवरण</th>
										<th className="px-3 py-2 font-medium">तपाईंको सुधार</th>
									</tr>
								</thead>
								<tbody className="divide-y">
									{(() => {
										const methodChanged = correctionValues.paymentMethod.trim() !== originalValues.paymentMethod.trim();
										const billingDateChanged = correctionValues.billingDate.trim() !== originalValues.billingDate.trim();
										const showPeriodEndRow = activeReceipt.billingType === 'MEMBERSHIP' || Boolean(originalValues.periodEnd);
										const periodEndChanged = correctionValues.periodEnd.trim() !== originalValues.periodEnd.trim();
										const itemsChanged = correctionValues.items.length !== originalValues.items.length
											|| correctionValues.items.some((item, index) => {
												const prev = originalValues.items[index];
												return !prev || item.title.trim() !== prev.title.trim() || item.amount !== prev.amount;
											});
										const noteChanged = (correctionValues.note ?? '').trim() !== (originalValues.note ?? '').trim();
										const originalBillingDateLabel = originalValues.billingDate
											? toNepaliDigits(formatReceiptDate(originalValues.billingDate))
											: '—';
										const nextBillingDateLabel = correctionValues.billingDate
											? toNepaliDigits(formatReceiptDate(correctionValues.billingDate))
											: '—';
										const originalPeriodEndLabel = originalValues.periodEnd
											? toNepaliDigits(formatReceiptDate(originalValues.periodEnd))
											: '—';
										const nextPeriodEndLabel = correctionValues.periodEnd
											? toNepaliDigits(formatReceiptDate(correctionValues.periodEnd))
											: '—';

										return (
											<>
												<tr className={methodChanged ? 'bg-amber-50/40' : undefined}>
													<td className="px-3 py-2 font-medium">भुक्तानी प्रकार</td>
													<td className="px-3 py-2 text-muted-foreground">{originalValues.paymentMethod || '—'}</td>
													<td className={`px-3 py-2 ${methodChanged ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
														{correctionValues.paymentMethod || '—'}
													</td>
												</tr>
												<tr className={billingDateChanged ? 'bg-amber-50/40' : undefined}>
													<td className="px-3 py-2 font-medium">भुक्तानी मिति</td>
													<td className="px-3 py-2 text-muted-foreground">{originalBillingDateLabel}</td>
													<td className={`px-3 py-2 ${billingDateChanged ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
														{nextBillingDateLabel}
													</td>
												</tr>
												{showPeriodEndRow ? (
													<tr className={periodEndChanged ? 'bg-amber-50/40' : undefined}>
														<td className="px-3 py-2 font-medium">सम्म मिति (BS)</td>
														<td className="px-3 py-2 text-muted-foreground">{originalPeriodEndLabel}</td>
														<td className={`px-3 py-2 ${periodEndChanged ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
															{nextPeriodEndLabel}
														</td>
													</tr>
												) : null}
												<tr className={itemsChanged ? 'bg-amber-50/40' : undefined}>
													<td className="px-3 py-2 align-top font-medium">शुल्क शीर्षक र कुल रकम</td>
													<td className="px-3 py-2 align-top text-muted-foreground">
														<ul className="space-y-0.5 text-xs">
															{originalValues.items.map((item, idx) => (
																<li key={`orig-${item.feeHeadId}-${idx}`}>
																	{item.title}: {formatAmount(item.amount)}
																</li>
															))}
														</ul>
														<p className="mt-1 font-medium text-foreground">कुल: {formatAmount(activeReceipt.totalAmount)}</p>
													</td>
													<td className={`px-3 py-2 align-top ${itemsChanged ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
														<ul className="space-y-0.5 text-xs">
															{correctionValues.items.map((item, idx) => (
																<li key={`next-${item.feeHeadId}-${idx}`}>
																	{item.title}: {formatAmount(item.amount)}
																</li>
															))}
														</ul>
														<p className="mt-1 font-semibold text-foreground">कुल: {formatAmount(total)}</p>
													</td>
												</tr>
												<tr className={noteChanged ? 'bg-amber-50/40' : undefined}>
													<td className="px-3 py-2 font-medium">टिप्पणी</td>
													<td className="px-3 py-2 text-muted-foreground">{originalValues.note?.trim() || '—'}</td>
													<td className={`px-3 py-2 ${noteChanged ? 'font-semibold text-foreground' : 'text-muted-foreground'}`}>
														{correctionValues.note?.trim() || '—'}
													</td>
												</tr>
											</>
										);
									})()}
								</tbody>
							</table>
						</div>
					</section>

					<section className="space-y-4 rounded-lg border border-border/80 bg-card p-4 shadow-sm sm:p-5">
						<div className="space-y-1.5">
							<label htmlFor={`repair-reason-${activeReceipt.id}`} className="text-sm font-medium">
								कारण <span className="text-destructive">*</span>
							</label>
							<Input
								id={`repair-reason-${activeReceipt.id}`}
								required
								value={reason}
								onChange={(event) => {
									setReason(event.target.value);
									if (formError) setFormError('');
								}}
								placeholder="उदाहरण: भुक्तानी मिति गलत थियो"
								maxLength={500}
							/>
						</div>

						{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}

						<div className="flex flex-col-reverse gap-3 border-t pt-4 sm:flex-row sm:items-center sm:justify-between">
							<p className="text-sm text-muted-foreground">
								{invalidAmountRow
									? 'सबै शुल्क शीर्षकमा मान्य रकम लेख्नुहोस्।'
									: !hasChanges
										? 'सुरक्षित गर्न कुनै परिवर्तन छैन।'
										: !trimmedReason
											? 'सुधार गर्ने कारण अनिवार्य छ।'
											: 'परिवर्तन सुरक्षित गर्न तयार छ।'}
							</p>
							<div className="flex items-center justify-end gap-2">
								<Button type="button" variant="outline" disabled={isSaving} onClick={onBack}>
									रद्द गर्नुहोस्
								</Button>
								<Button
									type="submit"
									loading={isSaving}
									disabled={invalidAmountRow || !hasChanges || !trimmedReason || correctionValues.items.length === 0}
								>
									सुधार सुरक्षित गर्नुहोस्
								</Button>
							</div>
						</div>
					</section>
				</form>
			)}
		</section>
	);
}
