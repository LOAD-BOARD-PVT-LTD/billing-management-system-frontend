import { memo, useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { FeeHead } from '@/features/billing-rules/model/types';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { BillingLine } from '@/features/billing/model/types';
import {
	getFocusedAmountDraft,
	parseBillingAmountInput,
} from '@/features/billing/utils/amount-input';

type BillingItemRowProps = {
	index: number;
	item: BillingLine;
	feeHeads: FeeHead[];
	entities: BillingEntityRecord[];
	showBillingMonths: boolean;
	billingMonths: number;
	allowManualAmountOverride: boolean;
	allowSelection: boolean;
	isSelected: boolean;
	isLinkedAutoSelected: boolean;
	isPaidInFiscalYear?: boolean;
	onChange: (id: string, changes: Partial<BillingLine>) => void;
	onSelectForReceipt: (id: string) => void;
	onDeselectFromReceipt: (id: string, isLinkedAutoSelected?: boolean) => void;
	onDeleteManualItem: (id: string) => void;
};

export const BillingItemRow = memo(function BillingItemRow({
	index,
	item,
	feeHeads,
	entities,
	showBillingMonths,
	billingMonths,
	allowManualAmountOverride,
	allowSelection,
	isSelected,
	isLinkedAutoSelected,
	isPaidInFiscalYear = false,
	onChange,
	onSelectForReceipt,
	onDeselectFromReceipt,
	onDeleteManualItem,
}: BillingItemRowProps) {
	const [isAmountFocused, setIsAmountFocused] = useState(false);
	const [amountDraft, setAmountDraft] = useState<string | null>(null);
	const suppressNextMouseUpRef = useRef(false);
	const displayedAmount = isAmountFocused && amountDraft !== null ? amountDraft : String(item.amount);

	return (
		<div
			className={`grid grid-cols-[42px_minmax(0,1fr)] items-center gap-x-1 gap-y-0.5 border-b border-border/70 px-1.5 py-0.5 last:border-b-0 sm:grid-cols-[44px_minmax(0,1fr)_minmax(130px,0.8fr)_minmax(160px,1fr)] sm:gap-1 ${allowSelection && isSelected ? 'border-l-4 border-l-sky-600 bg-sky-50/80' : ''}`}
		>
			<div className="row-span-3 flex items-center gap-1.5 sm:row-span-1">
				{allowSelection ? (
					<Checkbox
						checked={isSelected}
						onCheckedChange={(checked) => {
							if (checked === true) {
								onSelectForReceipt(item.id);
							} else {
								onDeselectFromReceipt(item.id, isLinkedAutoSelected);
							}
						}}
						aria-label={`${item.title || `शुल्क ${index + 1}`} छान्नुहोस्`}
					/>
				) : null}
				<span className="text-xs tabular-nums text-muted-foreground">{index + 1}</span>
			</div>
			{item.isManual ? (
				<div className="col-start-2 min-w-0 sm:col-start-auto">
					<Select
						value={item.feeHeadId ?? ''}
						onValueChange={(feeHeadId) => {
							const feeHead = feeHeads.find((head) => head.id === feeHeadId);
							if (feeHead) onChange(item.id, { feeHeadId, title: feeHead.name });
						}}
						disabled={feeHeads.length === 0}
					>
						<SelectTrigger aria-label={`शुल्क शीर्षक ${index + 1}`} className="h-7 px-2 py-0 text-sm">
							<SelectValue placeholder="शीर्षक छान्नुहोस्" />
						</SelectTrigger>
						<SelectContent>
							{feeHeads.map((feeHead) => (
								<SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
							))}
						</SelectContent>
					</Select>
				</div>
			) : (
				<span className="col-start-2 flex min-w-0 items-center justify-between gap-2 sm:col-start-auto">
					<span className="truncate text-sm" title={item.title}>{item.title}</span>
					<span className="flex shrink-0 items-center gap-1.5">
						{item.frequency === 'ONE_TIME' && item.validity === 'END_OF_FISCAL_YEAR' ? (
							<span className="rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 whitespace-nowrap">
								आर्थिक वर्ष अन्त्य
							</span>
						) : null}
						{item.frequency === 'ONE_TIME' && item.validity === 'END_OF_FISCAL_YEAR' && isPaidInFiscalYear ? (
							<span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 whitespace-nowrap">
								यस आ.व. मा भुक्तानी भइसकेको
							</span>
						) : null}
						{item.isUnconfigured ? (
							<span className="whitespace-nowrap text-xs text-muted-foreground">नियम छैन</span>
						) : null}
						{showBillingMonths ? (
							<label className="flex items-center gap-1 whitespace-nowrap text-xs font-medium text-foreground">
								महिना
								<Input
									aria-label={`${item.title} को बिलिङ महिना संख्या`}
									type="number"
									min="1"
									max="12"
									value={billingMonths}
									onChange={(event) => onChange(
										item.id,
										{ billingMonths: Math.max(1, Math.min(12, Number(event.target.value) || 1)) },
									)}
									className="h-6 w-12 rounded-md px-1 py-0 text-center text-xs"
								/>
							</label>
						) : null}
					</span>
				</span>
			)}
			<div className="col-start-2 flex min-w-0 items-center gap-2 sm:col-start-auto">
				<Input
					aria-label={`${item.title} रकम`}
					type="number"
					min="0"
					step="1"
					placeholder="0"
					value={displayedAmount}
					onClick={() => {
						if (allowSelection && !isLinkedAutoSelected) onSelectForReceipt(item.id);
					}}
					onFocus={(event) => {
						setIsAmountFocused(true);
						const nextDraft = getFocusedAmountDraft(item.amount);
						setAmountDraft(nextDraft);
						if (nextDraft !== '') {
							suppressNextMouseUpRef.current = true;
							event.currentTarget.select();
						}
					}}
					onMouseUp={(event) => {
						if (suppressNextMouseUpRef.current) {
							event.preventDefault();
							suppressNextMouseUpRef.current = false;
						}
					}}
					onBlur={() => {
						suppressNextMouseUpRef.current = false;
						setIsAmountFocused(false);
						setAmountDraft(null);
					}}
					onChange={(event) => {
						const raw = event.target.value;
						setAmountDraft(raw);
						onChange(item.id, { amount: parseBillingAmountInput(raw) });
					}}
					disabled={!allowManualAmountOverride}
					title={!allowManualAmountOverride ? 'यो शाखामा रसिद रकम परिवर्तन गर्न अनुमति छैन।' : undefined}
					className={isLinkedAutoSelected
						? 'h-7 min-w-0 flex-1 rounded-md border-ring px-2 py-0 text-right text-sm tabular-nums ring-1 ring-inset ring-ring focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-offset-0'
						: 'h-7 min-w-0 flex-1 rounded-md px-2 py-0 text-right text-sm tabular-nums focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-offset-0'}
				/>
				{!item.isManual && allowSelection && isSelected && (isAmountFocused || isLinkedAutoSelected) ? (
					<button
						type="button"
						aria-label={`${item.title || 'शुल्क'} लाई रसिदबाट हटाउनुहोस्`}
						title="रसीदबाट हटाउनुहोस्"
						onPointerDown={(event) => event.preventDefault()}
						onClick={() => onDeselectFromReceipt(item.id, isLinkedAutoSelected)}
						className="grid size-7 shrink-0 place-items-center rounded-md border border-destructive/40 bg-background text-destructive shadow-xs transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
					>
						<Trash2 aria-hidden="true" className="size-4" />
					</button>
				) : null}
				{item.isManual ? (
					<button
						type="button"
						aria-label={`${item.title || 'Manual शुल्क'} हटाउनुहोस्`}
						title="Manual शुल्क हटाउनुहोस्"
						onClick={() => onDeleteManualItem(item.id)}
						className="grid size-7 shrink-0 place-items-center rounded-md border border-destructive/40 bg-background text-destructive shadow-xs transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive"
					>
						<Trash2 aria-hidden="true" className="size-4" />
					</button>
				) : null}
			</div>
			<div className="col-start-2 min-w-0 sm:col-start-auto">
				{item.isManual ? (
					<Select
						value={item.entityId ?? ''}
						onValueChange={(entityId) => {
							const entity = entities.find((record) => record.id === entityId);
							if (entity) onChange(item.id, { entityId, entity: entity.entity });
						}}
						disabled={entities.length === 0}
					>
						<SelectTrigger aria-label={`Billing Entity ${index + 1}`} className="h-7 w-full px-2 py-0 text-sm">
							<SelectValue placeholder="संस्था छान्नुहोस्" />
						</SelectTrigger>
						<SelectContent>
							{entities.map((entity) => (
								<SelectItem key={entity.id} value={entity.id}>{entity.entity}</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : (
					<div
						aria-label={`Billing Entity ${index + 1}`}
						className="flex h-7 w-full items-center truncate rounded-md border border-input bg-muted/40 px-2 text-sm"
						title={item.entity || 'Billing Entity उपलब्ध छैन'}
					>
						{item.entity || 'Billing Entity उपलब्ध छैन'}
					</div>
				)}
			</div>
		</div>
	);
});
