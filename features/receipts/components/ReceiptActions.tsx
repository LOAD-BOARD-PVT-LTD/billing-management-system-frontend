'use client';

import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Ban, Download, LoaderCircle, MessageSquareText, Pencil, Printer, Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useCan, useCanAny } from '@/features/permissions';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
export { hasRepairChanges } from '@/features/receipts/components/ReceiptRepairView';

type ReceiptAction = 'print' | 'download' | 'sms' | 'cancel' | 'delete';

interface ReceiptActionsProps {
	receipt: ReceiptRecord;
	onPrint: (receipt: ReceiptRecord) => Promise<void>;
	printing: boolean;
	onDownload: (receipt: ReceiptRecord) => Promise<void>;
	onSendSms: (receipt: ReceiptRecord) => Promise<void>;
	onCancel: (receipt: ReceiptRecord, reason: string) => Promise<void>;
	onRepair?: (receipt: ReceiptRecord) => void;
	onDelete?: (receipt: ReceiptRecord, reason: string) => Promise<void>;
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
	onRepair,
	onDelete,
	actionAccess,
	canCancel,
	cancelUnavailableReason,
}: ReceiptActionsProps) {
	const [pending, setPending] = useState<ReceiptAction | null>(null);
	const [cancelOpen, setCancelOpen] = useState(false);
	const [deleteOpen, setDeleteOpen] = useState(false);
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
	const [formError, setFormError] = useState('');
	const isRepaired = Boolean(receipt.isRepaired || receipt.lastCorrection);
	const repairedTooltipParts = [
		receipt.lastCorrection?.reason ? `कारण: ${receipt.lastCorrection.reason}` : '',
		receipt.lastCorrection?.at ? `सुधार मिति: ${receipt.lastCorrection.at}` : '',
	].filter(Boolean);
	const repairedTooltipText = repairedTooltipParts.length > 0
		? repairedTooltipParts.join(' · ')
		: 'यो रसिद सुधार गरिएको छ।';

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
				{isRepaired ? (
					<Tooltip>
						<TooltipTrigger asChild>
							<span
								className="mr-1 inline-flex items-center whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium leading-tight text-slate-700 shadow-2xs"
								data-testid="receipt-repaired-badge"
							>
								सुधार भयो
							</span>
						</TooltipTrigger>
						<TooltipContent side="top">{repairedTooltipText}</TooltipContent>
					</Tooltip>
				) : null}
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
						{allowUpdate && onRepair ? (
							<ActionButton
								label="रसिद सुधार"
								onClick={() => onRepair(receipt)}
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
