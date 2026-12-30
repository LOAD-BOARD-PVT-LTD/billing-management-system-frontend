'use client';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { useToast } from '@/components/ui/use-toast';
import type { FeeHead, BillingRule, FiscalYear } from '@/features/billing-rules/model/types';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Power, Trash2, X } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { FeeHeadDialog } from '@/features/billing-rules/components/configuration/FeeHeadDialog';
import {
  buildFiscalYearIdentityResolver,
  findDuplicateFeeHead,
} from '@/features/billing-rules/utils/fee-head-name-validation';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';

interface FeeHeadManagerProps {
  feeHeads: FeeHead[];
  fiscalYears: FiscalYear[];
  fiscalYear?: string;
  rules: BillingRule[];
  onCreate: (feeHead: FeeHead) => Promise<unknown> | void;
  onUpdate: (feeHead: FeeHead) => Promise<unknown> | void;
  onReorder: (feeHeads: FeeHead[]) => Promise<unknown> | void;
  isSaving: boolean;
}

export function FeeHeadManager({
  feeHeads,
  fiscalYears,
  fiscalYear,
  rules,
  onCreate,
  onUpdate,
  onReorder,
  isSaving,
}: FeeHeadManagerProps) {
  const [selectedFiscalYear, setSelectedFiscalYear] = useState<string | null>(null);
  const [isAddingInline, setIsAddingInline] = useState(false);
  const [inlineName, setInlineName] = useState('');
  const [inlineFiscalYear, setInlineFiscalYear] = useState<string | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | null>(null);
  const [editing, setEditing] = useState<FeeHead | null>(null);
  const [deactivating, setDeactivating] = useState<FeeHead | null>(null);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const [isSubmittingInline, setIsSubmittingInline] = useState(false);
  const isSubmittingFeeHeadRef = useRef(false);
  const [emptyValue] = useState<FeeHead>(() => ({ id: '', code: '', fiscalYear: null, name: '', status: 'ACTIVE' }));
  const { toast } = useToast();

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedFiscalYear(null);
  }, [fiscalYear]);

  const resolveFiscalYearIdentity = useMemo(
    () => buildFiscalYearIdentityResolver(fiscalYears),
    [fiscalYears],
  );
  const fiscalYearNames = useMemo(
    () => new Map(
      fiscalYears.flatMap((year) => {
        const label = formatFiscalYearForDisplay(year.name);
        const identity = resolveFiscalYearIdentity(year.id);
        return identity && identity !== year.id
          ? [[year.id, label] as const, [identity, label] as const]
          : [[year.id, label] as const];
      }),
    ),
    [fiscalYears, resolveFiscalYearIdentity],
  );
  const defaultFiscalYear = fiscalYears.find((year) => year.id === fiscalYear)?.id
    ?? fiscalYears.find((year) => year.status === 'ACTIVE' && year.isDefault)?.id
    ?? fiscalYears.find((year) => year.status === 'ACTIVE')?.id
    ?? fiscalYears[0]?.id
    ?? null;
  const activeFiscalYear = selectedFiscalYear ?? fiscalYear ?? defaultFiscalYear ?? 'all';
  const allOrderedFeeHeads = sortFeeHeadsByDisplayOrder(feeHeads);
  const activeFiscalYearIdentity = activeFiscalYear !== 'all'
    ? resolveFiscalYearIdentity(activeFiscalYear)
    : '';
  const orderedFeeHeads = activeFiscalYear !== 'all'
    ? allOrderedFeeHeads.filter(
        (feeHead) => resolveFiscalYearIdentity(feeHead.fiscalYear) === activeFiscalYearIdentity,
      )
    : allOrderedFeeHeads;
  const effectiveInlineFiscalYear = inlineFiscalYear
    ?? (activeFiscalYear !== 'all' ? activeFiscalYear : defaultFiscalYear);

  const inlineDuplicateFeeHead = useMemo(() => (
    findDuplicateFeeHead(feeHeads, {
      id: '',
      name: inlineName,
      fiscalYear: effectiveInlineFiscalYear,
    }, resolveFiscalYearIdentity)
  ), [effectiveInlineFiscalYear, feeHeads, inlineName, resolveFiscalYearIdentity]);

  const inlineSubmitting = isSaving || isSubmittingInline;
  const inlineDuplicateError = !inlineSubmitting && inlineDuplicateFeeHead
    ? `"${inlineName.trim()}" नामको शुल्क शीर्षक यो आर्थिक वर्षमा पहिले नै छ।`
    : null;

  const dialogInitialValue = useMemo<FeeHead>(
    () => editing ?? { ...emptyValue, fiscalYear: defaultFiscalYear },
    [defaultFiscalYear, editing, emptyValue],
  );

  const openInlineAdd = () => {
    setInlineName('');
    setInlineFiscalYear(activeFiscalYear !== 'all' ? activeFiscalYear : defaultFiscalYear);
    setIsAddingInline(true);
    setTimeout(() => inlineInputRef.current?.focus(), 0);
  };

  const handleInlineCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedName = inlineName.trim();
    if (
      isSubmittingFeeHeadRef.current
      || isSubmittingInline
      || isSaving
      || !trimmedName
      || !effectiveInlineFiscalYear
      || inlineDuplicateFeeHead
    ) {
      return;
    }
    isSubmittingFeeHeadRef.current = true;
    setIsSubmittingInline(true);
    try {
      await onCreate({
        id: crypto.randomUUID(),
        code: '',
        name: trimmedName,
        fiscalYear: effectiveInlineFiscalYear,
        status: 'ACTIVE',
      });
      setInlineName('');
      setIsAddingInline(false);
      toast({
        title: 'शुल्क शीर्षक सुरक्षित भयो',
        description: trimmedName,
      });
    } catch (error) {
      toast({
        title: 'शुल्क शीर्षक सुरक्षित हुन सकेन',
        description: error instanceof Error ? error.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    } finally {
      isSubmittingFeeHeadRef.current = false;
      setIsSubmittingInline(false);
    }
  };

  const moveFeeHead = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= orderedFeeHeads.length) return;
    const reorderedVisibleFeeHeads = [...orderedFeeHeads];
    [reorderedVisibleFeeHeads[index], reorderedVisibleFeeHeads[targetIndex]] = [
      reorderedVisibleFeeHeads[targetIndex],
      reorderedVisibleFeeHeads[index],
    ];
    const visibleFeeHeadIds = new Set(orderedFeeHeads.map((feeHead) => feeHead.id));
    let visibleIndex = 0;
    const reordered = allOrderedFeeHeads.map((feeHead) => (
      visibleFeeHeadIds.has(feeHead.id) ? reorderedVisibleFeeHeads[visibleIndex++] : feeHead
    ));
    try {
      await onReorder(reordered.map((feeHead, displayOrder) => ({ ...feeHead, displayOrder })));
    } catch (error) {
      toast({
        title: 'शुल्क शीर्षकको क्रम परिवर्तन गर्न सकिएन',
        description: error instanceof Error ? error.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  return (
    <section className="space-y-2" aria-label="शुल्क शीर्षक">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold">
            शुल्क शीर्षक <span className="font-normal text-muted-foreground">({orderedFeeHeads.length})</span>
          </h2>
          <Select value={activeFiscalYear} onValueChange={setSelectedFiscalYear}>
            <SelectTrigger
              aria-label="शुल्क शीर्षक आर्थिक वर्ष छान्नुहोस्"
              className="h-7 w-auto min-w-[120px] px-2 text-xs"
            >
              <SelectValue placeholder="आर्थिक वर्ष" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">सबै आर्थिक वर्ष</SelectItem>
              {fiscalYears.map((year) => (
                <SelectItem key={year.id} value={year.id}>
                  {formatFiscalYearForDisplay(year.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="h-8 w-8 shrink-0"
          disabled={isSaving}
          aria-label="शुल्क शीर्षक थप्नुहोस्"
          title="शुल्क शीर्षक थप्नुहोस्"
          onClick={() => {
            if (isAddingInline) {
              setIsAddingInline(false);
              setInlineName('');
            } else {
              openInlineAdd();
            }
          }}
        >
          <Plus className="h-5 w-5" aria-hidden="true" />
        </Button>
      </div>

      {isAddingInline ? (
        <form
          className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-card p-2"
          onSubmit={(event) => void handleInlineCreate(event)}
        >
          <Input
            ref={inlineInputRef}
            value={inlineName}
            disabled={inlineSubmitting}
            placeholder="नयाँ शुल्क शीर्षकको नाम लेख्नुहोस्..."
            aria-label="नयाँ शुल्क शीर्षकको नाम"
            aria-invalid={Boolean(inlineDuplicateError)}
            className="h-8 min-w-[180px] flex-1 text-xs"
            onChange={(event) => setInlineName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !inlineSubmitting) {
                setIsAddingInline(false);
                setInlineName('');
              }
            }}
          />
          <Select
            value={effectiveInlineFiscalYear ?? '__unassigned__'}
            onValueChange={(next) => setInlineFiscalYear(next === '__unassigned__' ? null : next)}
            disabled={inlineSubmitting}
          >
            <SelectTrigger
              aria-label="नयाँ शुल्क शीर्षक आर्थिक वर्ष"
              className="h-8 w-auto min-w-[120px] px-2 text-xs"
            >
              <SelectValue placeholder="आर्थिक वर्ष" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__unassigned__">आर्थिक वर्ष</SelectItem>
              {fiscalYears.map((year) => (
                <SelectItem key={year.id} value={year.id}>
                  {formatFiscalYearForDisplay(year.name)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            type="submit"
            size="icon"
            className="h-8 w-8 shrink-0"
            disabled={inlineSubmitting || !inlineName.trim() || !effectiveInlineFiscalYear || Boolean(inlineDuplicateFeeHead)}
            aria-label="सुरक्षित गर्नुहोस्"
            title="सुरक्षित गर्नुहोस्"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0"
            disabled={inlineSubmitting}
            aria-label="रद्द गर्नुहोस्"
            title="रद्द गर्नुहोस्"
            onClick={() => {
              setIsAddingInline(false);
              setInlineName('');
            }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </Button>
          {inlineDuplicateError ? (
            <p role="alert" className="w-full text-xs text-destructive">
              {inlineDuplicateError}
            </p>
          ) : null}
        </form>
      ) : null}

      {orderedFeeHeads.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">कुनै शुल्क शीर्षक छैन।</p>
      ) : (
        <div className="max-h-40 overflow-y-auto rounded-md border border-border/70 bg-muted/15 p-2">
          <ol className="flex max-w-full flex-row flex-wrap gap-1.5">
            {orderedFeeHeads.map((feeHead, index) => (
              <li key={feeHead.id} className="flex max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-2 py-1 text-xs">
                <span className="shrink-0 text-muted-foreground">{index + 1}.</span>
                <span className="min-w-0 font-medium">
                  {feeHead.name}
                  <span className="ml-1 font-normal text-muted-foreground">
                    ({fiscalYearNames.get(feeHead.fiscalYear ?? '') ?? fiscalYearNames.get(resolveFiscalYearIdentity(feeHead.fiscalYear)) ?? 'तोकिएको छैन'})
                  </span>
                  {feeHead.status === 'INACTIVE' ? (
                    <span className="ml-1.5 rounded-full bg-muted px-1.5 py-0.5 font-normal text-muted-foreground">निष्क्रिय</span>
                  ) : null}
                </span>
                <TableActionIconButton
                  className="h-6 w-6 shrink-0"
                  aria-label={`${feeHead.name} माथि सार्नुहोस्`}
                  title="माथि सार्नुहोस्"
                  disabled={isSaving || index === 0}
                  onClick={() => void moveFeeHead(index, -1)}
                >
                  <ArrowUp className="h-3 w-3" aria-hidden="true" />
                </TableActionIconButton>
                <TableActionIconButton
                  className="h-6 w-6 shrink-0"
                  aria-label={`${feeHead.name} तल सार्नुहोस्`}
                  title="तल सार्नुहोस्"
                  disabled={isSaving || index === orderedFeeHeads.length - 1}
                  onClick={() => void moveFeeHead(index, 1)}
                >
                  <ArrowDown className="h-3 w-3" aria-hidden="true" />
                </TableActionIconButton>
                <TableActionIconButton
                  className="h-6 w-6 shrink-0"
                  disabled={isSaving}
                  aria-label={`${feeHead.name} सम्पादन गर्नुहोस्`}
                  onClick={() => setEditing(feeHead)}
                >
                  <Pencil className="h-3 w-3" aria-hidden="true" />
                </TableActionIconButton>
                <TableActionIconButton
                  className="h-6 w-6 shrink-0"
                  disabled={isSaving}
                  tone={feeHead.status === 'ACTIVE' ? 'destructive' : 'default'}
                  aria-label={feeHead.status === 'ACTIVE' ? `${feeHead.name} निष्क्रिय गर्नुहोस्` : `${feeHead.name} पुनः सक्रिय गर्नुहोस्`}
                  title={feeHead.status === 'ACTIVE' ? 'निष्क्रिय गर्नुहोस्' : 'पुनः सक्रिय गर्नुहोस्'}
                  onClick={() => {
                    if (feeHead.status === 'ACTIVE') {
                      setDeactivating(feeHead);
                      return;
                    }
                    const activeDuplicate = findDuplicateFeeHead(
                      feeHeads.filter((item) => item.status === 'ACTIVE'),
                      feeHead,
                      resolveFiscalYearIdentity,
                    );
                    if (activeDuplicate) {
                      toast({
                        title: 'शुल्क शीर्षक सक्रिय गर्न सकिएन',
                        description: `"${feeHead.name.trim()}" नामको सक्रिय शुल्क शीर्षक यो आर्थिक वर्षमा पहिले नै छ।`,
                        variant: 'destructive',
                      });
                      return;
                    }
                    void (async () => {
                      try {
                        await onUpdate({ ...feeHead, status: 'ACTIVE' });
                        toast({ title: 'शुल्क शीर्षक पुनः सक्रिय भयो', description: `${feeHead.name} फेरि प्रयोग गर्न सकिन्छ।` });
                      } catch (error) {
                        toast({
                          title: 'शुल्क शीर्षक सक्रिय गर्न सकिएन',
                          description: error instanceof Error ? error.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
                          variant: 'destructive',
                        });
                      }
                    })();
                  }}
                >
                  {feeHead.status === 'ACTIVE'
                    ? <Trash2 className="h-3 w-3" aria-hidden="true" />
                    : <Power className="h-3 w-3" aria-hidden="true" />}
                </TableActionIconButton>
              </li>
            ))}
          </ol>
        </div>
      )}
      <FeeHeadDialog
        open={Boolean(editing)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setEditing(null);
        }}
        initialValue={dialogInitialValue}
        existingFeeHeads={feeHeads}
        fiscalYears={fiscalYears}
        fiscalYearLocked={Boolean(editing && rules.some((rule) => rule.feeHeadId === editing.id))}
        isSaving={isSaving}
        onSubmit={async (value) => {
          if (isSubmittingFeeHeadRef.current || isSaving) return;
          isSubmittingFeeHeadRef.current = true;
          try {
            if (editing) await onUpdate(value);
            else await onCreate(value);
            setEditing(null);
          } catch (error) {
            toast({
              title: 'शुल्क शीर्षक सुरक्षित हुन सकेन',
              description: error instanceof Error ? error.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
              variant: 'destructive',
            });
          } finally {
            isSubmittingFeeHeadRef.current = false;
          }
        }}
      />
      <ConfirmDialog
        open={Boolean(deactivating)}
        onOpenChange={(nextOpen) => { if (!nextOpen) setDeactivating(null); }}
        title="शुल्क शीर्षक निष्क्रिय गर्ने?"
        description="यो शुल्क शीर्षक नयाँ बिलिङका लागि उपलब्ध हुने छैन। यससँग जोडिएका नियम र पुराना बिलिङ अभिलेख सुरक्षित रहनेछन्।"
        confirmLabel="निष्क्रिय गर्नुहोस्"
        confirmVariant="destructive"
        isLoading={isChangingStatus}
        onConfirm={async () => {
          if (!deactivating) return;
          setIsChangingStatus(true);
          try {
            await onUpdate({ ...deactivating, status: 'INACTIVE' });
            toast({ title: 'शुल्क शीर्षक निष्क्रिय भयो', description: `${deactivating.name} नयाँ बिलिङका लागि उपलब्ध हुनेछैन।` });
            setDeactivating(null);
          } finally {
            setIsChangingStatus(false);
          }
        }}
        onError={(error) => toast({
          title: 'शुल्क शीर्षक निष्क्रिय गर्न सकिएन',
          description: error instanceof Error ? error.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
          variant: 'destructive',
        })}
      />
    </section>
  );
}
