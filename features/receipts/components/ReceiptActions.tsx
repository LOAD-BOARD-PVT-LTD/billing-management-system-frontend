'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ArrowLeft, Ban, Download, LoaderCircle, MessageSquareText, Pencil, Printer, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { NepaliDatePicker } from '@/components/ui/nepali-date-picker';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { ReceiptCorrection } from '@/features/receipts/api/bill-resource.api';
import { useCan, useCanAny } from '@/features/permissions';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { formatReceiptDate } from '@/features/receipts/utils/receipt-date';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';
import { formatCurrency, toNepaliDigits } from '@/utils/numbers';

type ReceiptAction = 'print' | 'download' | 'sms' | 'cancel' | 'correct' | 'delete';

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

interface ReceiptActionsProps {
	receipt: ReceiptRecord;
	onPrint: (receipt: ReceiptRecord) => Promise<void>;
	printing: boolean;
	onDownload: (receipt: ReceiptRecord) => Promise<void>;
	onSendSms: (receipt: ReceiptRecord) => Promise<void>;
	onCancel: (receipt: ReceiptRecord, reason: string) => Promise<void>;
	onCorrect: (receipt: ReceiptRecord, correction: ReceiptCorrection, reason: string) => Promise<void>;
	onDelete?: (receipt: ReceiptRecord, reason: string) => Promise<void>;
	onLoadReceipt?: (receipt: ReceiptRecord) => Promise<ReceiptRecord>;
	paymentMethodOptions?: readonly string[];
	actionAccess?: {
		canUpdate: boolean;
		canVoid: boolean;
		canDelete: boolean;
		canSendSms?: boolean;
	};
	canCancel: boolean;
	cancelUnavailableReason?: string;
}

function ActionButton({
	label,
	disabled = false,
	busy = false,
	destructive = false,
	onClick,
	children,
}: {
	label: string;
	disabled?: boolean;
	busy?: boolean;
	destructive?: boolean;
	onClick?: () => void;
	children: ReactNode;
}) {
	return (
		<Tooltip>
			<TooltipTrigger asChild>
				<span className="inline-flex">
					<TableActionIconButton
						type="button"
						aria-label={label}
						title={label}
						disabled={disabled || busy}
						className={destructive ? 'text-destructive hover:bg-destructive/10 hover:text-destructive' : undefined}
						onClick={onClick}
					>
						{busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : children}
					</TableActionIconButton>
				</span>
			</TooltipTrigger>
			<TooltipContent side="top">{label}</TooltipContent>
		</Tooltip>
	);
}

export function ReceiptActions({
	receipt,
	onPrint,
	printing,
	onDownload,
	onSendSms,
	onCancel,
	onCorrect,
	onDelete,
	onLoadReceipt,
	paymentMethodOptions = [],
	actionAccess,
	canCancel,
	cancelUnavailableReason,
}: ReceiptActionsProps) {
	const [pending, setPending] = useState<ReceiptAction | null>(null);
	const [cancelOpen, setCancelOpen] = useState(false);
	const [correctOpen, setCorrectOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
	const [loadedReceipt, setLoadedReceipt] = useState<ReceiptRecord | null>(null);
	const [isLoadingDetails, setIsLoadingDetails] = useState(false);
	const [loadDetailsError, setLoadDetailsError] = useState('');
	const [amountDrafts, setAmountDrafts] = useState<string[]>([]);
	const receiptBranchId = receipt.bill.content.branch?.id || receipt.branchName || undefined;
	const fallbackCanUpdate = useCanAny([
		{ resource: 'BillResource', action: 'UPDATE', branchId: receiptBranchId },
		{ resource: 'BillResource', action: 'CORRECT', branchId: receiptBranchId },
		{ resource: 'BillResource', action: 'REPAIR_INVOICE', branchId: receiptBranchId },
	]);
	const fallbackCanVoid = useCanAny([
		{ resource: 'BillResource', action: 'VOID', branchId: receiptBranchId },
		{ resource: 'BillResource', action: 'CANCEL', branchId: receiptBranchId },
	]);
	const fallbackCanDelete = useCanAny([
		{ resource: 'BillResource', action: 'DELETE', branchId: receiptBranchId },
	]);
	const fallbackCanSendSms = useCan('SettingResource', 'MANAGE_SMS', receiptBranchId);
	const allowUpdate = actionAccess ? actionAccess.canUpdate : fallbackCanUpdate;
	const allowVoid = actionAccess ? actionAccess.canVoid : fallbackCanVoid;
	const allowDelete = actionAccess ? actionAccess.canDelete : fallbackCanDelete;
	const allowSendSms = actionAccess?.canSendSms !== undefined ? actionAccess.canSendSms : fallbackCanSendSms;
	const [reason, setReason] = useState('');
	const [repairReason, setRepairReason] = useState('');
	const [formError, setFormError] = useState('');
	const [correction, setCorrection] = useState<ReceiptCorrection | null>(null);
	const activeReceipt = loadedReceipt ?? receipt;
	const correctionValues = correction ?? createReceiptCorrection(activeReceipt);
	const originalValues = createReceiptCorrection(activeReceipt);
	const hasChanges = hasRepairChanges(correctionValues, originalValues);
	const hasRepairReason = repairReason.trim().length > 0;
	const invalidAmountRow = correctionValues.items.some((_, index) => (
		!parseAmountDraft(amountDrafts[index] ?? String(correctionValues.items[index]?.amount ?? '')).valid
	));
	const paymentMethodChoices = Array.from(new Set([
		...PAYMENT_METHODS,
		...paymentMethodOptions,
		correctionValues.paymentMethod,
	].map((value) => value.trim()).filter(Boolean)));
	const subtotal = correctionValues.items.reduce((sum, item) => sum + (Number.isFinite(item.amount) ? item.amount : 0), 0);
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

	const loadRepairDetails = async () => {
		setFormError('');
		setLoadDetailsError('');
		if (receipt.resourceContent || !onLoadReceipt) {
			const initial = createReceiptCorrection(receipt);
			setLoadedReceipt(receipt);
			setCorrection(initial);
			setAmountDrafts(initial.items.map((item) => String(item.amount)));
			return;
		}
		setIsLoadingDetails(true);
		setLoadedReceipt(null);
		setCorrection(null);
		setAmountDrafts([]);
		try {
			const full = await onLoadReceipt(receipt);
			const initial = createReceiptCorrection(full);
			setLoadedReceipt(full);
			setCorrection(initial);
			setAmountDrafts(initial.items.map((item) => String(item.amount)));
		} catch (error) {
			setLoadDetailsError(error instanceof Error ? error.message : 'रसिदको पूर्ण विवरण लोड गर्न सकिएन।');
		} finally {
			setIsLoadingDetails(false);
		}
	};

	const openRepairDialog = () => {
		setReason('');
		setRepairReason('');
		setCorrectOpen(true);
		void loadRepairDetails();
	};

	const runAction = async (action: 'print' | 'download' | 'sms', callback: () => Promise<void>) => {
		setPending(action);
		try {
			await callback();
		} finally {
			setPending(null);
		}
	};

	const submitCancellation = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		setFormError('');
		setPending('cancel');
		try {
			await onCancel(receipt, reason);
			setCancelOpen(false);
			setReason('');
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'रसिद रद्द गर्न सकिएन।');
		} finally {
			setPending(null);
		}
	};

	const submitCorrection = async (event: FormEvent<HTMLFormElement>) => {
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
		const trimmedReason = repairReason.trim();
		if (!trimmedReason) {
			setFormError('रसिद सुधारको कारण आवश्यक छ।');
			return;
		}
		setPending('correct');
		try {
			await onCorrect(activeReceipt, correctionValues, trimmedReason);
			setCorrectOpen(false);
			setRepairReason('');
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'रसिद सुधार गर्न सकिएन।');
		} finally {
			setPending(null);
		}
	};

	const submitDeletion = async (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!onDelete) return;
		setFormError('');
		setPending('delete');
		try {
			await onDelete(receipt, reason);
			setDeleteOpen(false);
			setReason('');
		} catch (error) {
			setFormError(error instanceof Error ? error.message : 'रसिद हटाउन सकिएन।');
		} finally {
			setPending(null);
		}
	};

	return (
		<TooltipProvider delayDuration={200}>
			<div className="flex items-center justify-end gap-1">
				<ActionButton
					label="रसिद प्रिन्ट"
					busy={printing || pending === 'print'}
					onClick={() => void runAction('print', () => onPrint(receipt))}
				>
					<Printer className="size-4" aria-hidden="true" />
				</ActionButton>
				<ActionButton
					label="Download PDF"
					busy={pending === 'download'}
					onClick={() => void runAction('download', () => onDownload(receipt))}
				>
					<Download className="size-4" aria-hidden="true" />
				</ActionButton>
				{receipt.status === 'PAID' ? (
					<>
				{allowUpdate ? (
					<ActionButton
						label="रसिद सुधार"
						onClick={openRepairDialog}
					>
						<Pencil className="size-4" aria-hidden="true" />
					</ActionButton>
				) : null}
				{receipt.billingType === 'MEMBERSHIP' && allowSendSms ? (
					<ActionButton
						label="भुक्तानी प्राप्त SMS पठाउनुहोस्"
						busy={pending === 'sms'}
						onClick={() => void runAction('sms', () => onSendSms(receipt))}
					>
						<MessageSquareText className="size-4" aria-hidden="true" />
					</ActionButton>
				) : null}
				{allowVoid ? (
					<ActionButton
						label={receipt.status !== 'PAID' ? 'भुक्तानी भएको रसिद मात्र रद्द गर्न मिल्छ' : canCancel ? 'रसिद रद्द' : cancelUnavailableReason ?? 'रसिद रद्द गर्न मिल्दैन'}
						destructive
						disabled={!canCancel}
						onClick={() => {
							setReason('');
							setFormError('');
							setCancelOpen(true);
						}}
					>
						<Ban className="size-4" aria-hidden="true" />
					</ActionButton>
				) : null}
				{onDelete && allowDelete ? (
					<ActionButton
						label="रसिद हटाउनुहोस्"
						destructive
						onClick={() => {
							setReason('');
							setFormError('');
							setDeleteOpen(true);
						}}
					>
						<Trash2 className="size-4" aria-hidden="true" />
					</ActionButton>
				) : null}
					</>
				) : null}
			</div>

			{receipt.status === 'PAID' && allowVoid ? <Dialog open={cancelOpen} onOpenChange={(open) => { if (pending !== 'cancel') setCancelOpen(open); }}>
				<DialogContent className="max-w-2xl">
					<form onSubmit={(event) => void submitCancellation(event)} className="space-y-4">
						<DialogHeader>
							<DialogTitle>रसिद रद्द गर्नुहोस्</DialogTitle>
							<DialogDescription>यो काम फिर्ता गर्न मिल्दैन। रद्द गरिएको रसिद नम्बर पुनः प्रयोग हुँदैन।</DialogDescription>
						</DialogHeader>
						<div className="space-y-2">
							<label htmlFor={`cancel-reason-${receipt.id}`} className="text-sm font-medium">रद्द गर्ने कारण</label>
							<Input id={`cancel-reason-${receipt.id}`} autoFocus required value={reason} onChange={(event) => setReason(event.target.value)} placeholder="उदाहरण: गलत रसिद/गलत रकम" maxLength={500} />
						</div>
						{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
						<DialogFooter>
							<Button type="button" variant="outline" disabled={pending === 'cancel'} onClick={() => setCancelOpen(false)}>रद्द गर्नुहोस्</Button>
							<Button type="submit" variant="destructive" loading={pending === 'cancel'} disabled={!reason.trim()}>रसिद रद्द गर्नुहोस्</Button>
						</DialogFooter>
					</form>
				</DialogContent>
			</Dialog> : null}

			{receipt.status === 'PAID' && allowUpdate ? <Dialog open={correctOpen} onOpenChange={(open) => { if (pending !== 'correct') setCorrectOpen(open); }}>
				<DialogContent className="max-h-[92vh] max-w-6xl gap-0 overflow-y-auto p-0 sm:max-w-6xl">
					<form onSubmit={(event) => void submitCorrection(event)} className="space-y-4 p-5 sm:p-6">
						<div className="flex items-start justify-between gap-4">
							<DialogHeader>
								<DialogTitle className="text-2xl">रसिद सुधार</DialogTitle>
								<DialogDescription>रसिदको भुक्तानी प्रकार, भुक्तानी मिति, समाप्ति मिति, टिप्पणी र शुल्क शीर्षक रकम सच्याउनुहोस्।</DialogDescription>
							</DialogHeader>
							<Button type="button" variant="outline" className="shrink-0" disabled={pending === 'correct'} onClick={() => setCorrectOpen(false)}>
								<ArrowLeft aria-hidden="true" className="mr-2 size-4" /> रसिदमा फर्कनुहोस्
							</Button>
						</div>

						<section className="rounded-xl border bg-muted/20 p-4" aria-label="रसिद विवरण">
							<dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
								<div><dt className="text-sm text-muted-foreground">रसिद नम्बर</dt><dd className="font-semibold">{activeReceipt.receiptNumber}</dd></div>
								<div><dt className="text-sm text-muted-foreground">नाम</dt><dd className="font-semibold">{activeReceipt.customerName}</dd></div>
								<div><dt className="text-sm text-muted-foreground">सवारी साधन नम्बर</dt><dd className="font-semibold">{activeReceipt.billingType === 'GENERAL' ? 'सामान्य बिल' : activeReceipt.vehicleNumber}</dd></div>
								<div><dt className="text-sm text-muted-foreground">शाखा (Branch)</dt><dd className="font-semibold">{activeReceipt.branchName}</dd></div>
								<div><dt className="text-sm text-muted-foreground">देखि मिति (BS)</dt><dd className="font-semibold">{originalValues.periodStart ? toNepaliDigits(formatReceiptDate(originalValues.periodStart)) : '—'}</dd></div>
							</dl>
							<p className="mt-3 text-sm text-muted-foreground">स्थिति: <span className="font-medium text-emerald-700">भुक्तानी</span></p>
						</section>

						{isLoadingDetails ? (
							<div role="status" className="flex items-center gap-2 rounded-xl border p-6 text-sm text-muted-foreground">
								<LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
								रसिदको शुल्क शीर्षक र विवरण लोड हुँदैछ...
							</div>
						) : loadDetailsError ? (
							<div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
								<span>{loadDetailsError}</span>
								<Button type="button" variant="outline" size="sm" onClick={() => void loadRepairDetails()}>
									पुनः प्रयास गर्नुहोस्
								</Button>
							</div>
						) : (
						<section className="space-y-4 rounded-xl border p-4">
							<h3 className="font-semibold">सच्याउने विवरण</h3>
							<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
								<div className="space-y-1.5">
									<label htmlFor={`correction-method-${activeReceipt.id}`} className="text-sm font-medium">भुक्तानी प्रकार</label>
									<select
										id={`correction-method-${activeReceipt.id}`}
										required
										value={correctionValues.paymentMethod}
										onChange={(event) => setCorrection({ ...correctionValues, paymentMethod: event.target.value })}
										className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									>
										{paymentMethodChoices.map((method) => <option key={method} value={method}>{method}</option>)}
									</select>
								</div>
								<div className="space-y-1.5">
									<label htmlFor={`correction-billing-date-${activeReceipt.id}`} className="text-sm font-medium">भुक्तानी मिति</label>
									<NepaliDatePicker id={`correction-billing-date-${activeReceipt.id}`} required value={dateValue(correctionValues.billingDate)} onChange={(date) => setCorrection({ ...correctionValues, billingDate: dateString(date) })} />
								</div>
								{activeReceipt.billingType === 'MEMBERSHIP' || Boolean(originalValues.periodEnd) ? (
								<div className="space-y-1.5">
									<label htmlFor={`correction-period-end-${activeReceipt.id}`} className="text-sm font-medium">सम्म मिति (BS)</label>
									{(() => {
										const hasOnlyFiscalYearEndItems = correctionValues.items.length > 0
											&& correctionValues.items.every((item) => item.validity === 'END_OF_FISCAL_YEAR');
										return (
											<>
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
											</>
										);
									})()}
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
												<td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{formatAmount(prevAmount)}</td>
												<td className="w-48 px-3 py-2">
													<Input
														aria-label={`${item.title} रकम`}
														type="number"
														min="0"
														step="0.01"
														required
														aria-invalid={!draftValid ? 'true' : undefined}
														value={draft}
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
									<summary className="cursor-pointer text-muted-foreground">सुधारअघि रहेको रकम हेर्नुहोस्</summary>
									<dl className="mt-2 space-y-1 rounded-lg border p-3">
										{originalValues.items.map((item, index) => <div key={`${item.feeHeadId}-${index}`} className="flex justify-between gap-6"><dt>{item.title}</dt><dd>{formatAmount(item.amount)}</dd></div>)}
										<div className="flex justify-between gap-6 border-t pt-1 font-medium"><dt>कुल रकम</dt><dd>{formatAmount(activeReceipt.totalAmount)}</dd></div>
									</dl>
								</details>
								<dl className="w-full max-w-sm space-y-1 rounded-lg border p-3 text-sm">
									<div className="flex justify-between gap-4"><dt className="text-muted-foreground">जम्मा रकम</dt><dd>{formatAmount(subtotal)}</dd></div>
									<div className="flex justify-between gap-4"><dt className="text-muted-foreground">छुट</dt><dd>{formatAmount(discount)}</dd></div>
									{correctionVat.vatAmount > 0 ? <div className="flex justify-between gap-4"><dt className="text-muted-foreground">मू.अ.कर ({correctionVat.vatRatePct}%)</dt><dd>{formatAmount(correctionVat.vatAmount)}</dd></div> : null}
									<div className="flex justify-between gap-4 border-t pt-1 font-semibold"><dt>कुल रकम</dt><dd>{formatAmount(total)}</dd></div>
								</dl>
							</div>

							<div className="grid gap-3 md:grid-cols-2">
								<div className="space-y-1.5">
									<label htmlFor={`correction-note-${activeReceipt.id}`} className="text-sm font-medium">टिप्पणी (Note)</label>
									<textarea
										id={`correction-note-${activeReceipt.id}`}
										rows={3}
										maxLength={500}
										value={correctionValues.note ?? ''}
										onChange={(event) => setCorrection({ ...correctionValues, note: event.target.value })}
										placeholder="उदाहरण: बा.प्र०१।००६ख १९०२ बाट नं परिवर्तन भएको ।"
										className="flex min-h-20 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
									/>
								</div>
								<div className="space-y-1.5">
									<label htmlFor={`correction-reason-${activeReceipt.id}`} className="text-sm font-medium">
										सुधारको कारण (Reason) <span className="text-destructive" aria-hidden="true">*</span>
									</label>
									<Input
										id={`correction-reason-${activeReceipt.id}`}
										required
										maxLength={500}
										value={repairReason}
										onChange={(event) => setRepairReason(event.target.value)}
										placeholder="उदाहरण: भुक्तानी मिति/रकम/टिप्पणी सच्याइएको"
									/>
									<p className="text-[11px] text-muted-foreground">
										अभिलेख र लेखापरीक्षणका लागि सुधारको कारण अनिवार्य छ।
									</p>
								</div>
							</div>

							{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
							<DialogFooter className="border-t pt-4 sm:justify-between">
								<p className="self-center text-sm text-muted-foreground">
									{invalidAmountRow
										? 'सबै शुल्क शीर्षकमा मान्य रकम लेख्नुहोस्।'
										: !hasChanges
											? 'सुरक्षित गर्न कुनै परिवर्तन छैन।'
											: !hasRepairReason
												? 'सुरक्षित गर्न सुधारको कारण अनिवार्य छ।'
												: 'परिवर्तन सुरक्षित गर्न तयार छ।'}
								</p>
								<Button type="submit" loading={pending === 'correct'} disabled={invalidAmountRow || !hasChanges || !hasRepairReason || correctionValues.items.length === 0}>
									सुधार सुरक्षित गर्नुहोस्
								</Button>
							</DialogFooter>
						</section>
						)}
					</form>
				</DialogContent>
			</Dialog> : null}

			{onDelete && allowDelete ? (
				<Dialog open={deleteOpen} onOpenChange={(open) => { if (pending !== 'delete') setDeleteOpen(open); }}>
					<DialogContent className="max-w-lg">
						<form onSubmit={(event) => void submitDeletion(event)} className="space-y-4">
							<DialogHeader>
								<DialogTitle>रसिद हटाउनुहोस्</DialogTitle>
								<DialogDescription>
									यो कार्यले रसिद नं. {receipt.receiptNumber} स्थायी रूपमा हटाउँछ। कृपया हटाउने कारण उल्लेख गर्नुहोस्।
								</DialogDescription>
							</DialogHeader>
							<div className="space-y-2">
								<label htmlFor={`delete-reason-${receipt.id}`} className="text-sm font-medium">हटाउने कारण</label>
								<Input
									id={`delete-reason-${receipt.id}`}
									autoFocus
									required
									value={reason}
									onChange={(event) => setReason(event.target.value)}
									placeholder="उदाहरण: दोहोरिएको / परीक्षण रसिद"
									maxLength={500}
								/>
							</div>
							{formError ? <p role="alert" className="text-sm text-destructive">{formError}</p> : null}
							<DialogFooter>
								<Button type="button" variant="outline" disabled={pending === 'delete'} onClick={() => setDeleteOpen(false)}>रद्द गर्नुहोस्</Button>
								<Button type="submit" variant="destructive" loading={pending === 'delete'} disabled={!reason.trim()}>रसिद हटाउनुहोस्</Button>
							</DialogFooter>
						</form>
					</DialogContent>
				</Dialog>
			) : null}
		</TooltipProvider>
	);
}
