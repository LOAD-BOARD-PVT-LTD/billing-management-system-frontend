'use client';

import { Button } from '@/components/ui/button';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { useToast } from '@/components/ui/use-toast';
import type { FeeHead } from '@/features/billing-rules/model/types';
import type { BillingRule, FiscalYear } from '@/features/billing-rules/model/types';
import { ArrowDown, ArrowUp, Pencil, Plus, Power, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import { FeeHeadDialog } from '@/features/billing-rules/components/configuration/FeeHeadDialog';
import {
  buildFiscalYearIdentityResolver,
  findDuplicateFeeHead,
} from '@/features/billing-rules/utils/fee-head-name-validation';
import { sortFeeHeadsByDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';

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
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FeeHead | null>(null);
  const [deactivating, setDeactivating] = useState<FeeHead | null>(null);
  const [isChangingStatus, setIsChangingStatus] = useState(false);
  const isSubmittingFeeHeadRef = useRef(false);
  const [emptyValue] = useState<FeeHead>(() => ({ id: '', code: '', fiscalYear: null, name: '', status: 'ACTIVE' }));
  const { toast } = useToast();
  const resolveFiscalYearIdentity = buildFiscalYearIdentityResolver(fiscalYears);
  const fiscalYearNames = new Map(fiscalYears.map((year) => [year.id, year.name]));
  const allOrderedFeeHeads = sortFeeHeadsByDisplayOrder(feeHeads);
  const orderedFeeHeads = fiscalYear && fiscalYear !== 'all'
    ? allOrderedFeeHeads.filter((feeHead) => feeHead.fiscalYear === fiscalYear)
    : allOrderedFeeHeads;
  const defaultFiscalYear = fiscalYears.find((year) => year.id === fiscalYear)?.id
    ?? fiscalYears.find((year) => year.status === 'ACTIVE' && year.isDefault)?.id
    ?? fiscalYears.find((year) => year.status === 'ACTIVE')?.id
    ?? fiscalYears[0]?.id
    ?? null;
  const dialogInitialValue = useMemo<FeeHead>(
    () => editing ?? { ...emptyValue, fiscalYear: defaultFiscalYear },
    [defaultFiscalYear, editing, emptyValue],
  );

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
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">शुल्क शीर्षक <span className="font-normal text-muted-foreground">({feeHeads.length})</span></h2>
        <Button
          type="button"
          variant="outline"
          size="xs"
          disabled={isSaving}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
          onClick={() => { setEditing(null); setOpen(true); }}
        >
          थप्नुहोस्
        </Button>
      </div>
      {feeHeads.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">कुनै शुल्क शीर्षक छैन।</p>
      ) : (
        <ol className="flex max-w-full flex-row flex-wrap gap-2">
          {orderedFeeHeads.map((feeHead, index) => (
            <li key={feeHead.id} className="flex max-w-full items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-xs">
              <span className="shrink-0 text-muted-foreground">{index + 1}.</span>
              <span className="min-w-0 font-medium">
                {feeHead.name}
                <span className="ml-1 font-normal text-muted-foreground">
                  ({fiscalYearNames.get(feeHead.fiscalYear ?? '') ?? 'तोकिएको छैन'})
                </span>
                {feeHead.status === 'INACTIVE' ? (
                  <span className="ml-2 rounded-full bg-muted px-2 py-0.5 font-normal text-muted-foreground">निष्क्रिय</span>
                ) : null}
              </span>
              <TableActionIconButton
                className="h-7 w-7 shrink-0"
                aria-label={`${feeHead.name} माथि सार्नुहोस्`}
                title="माथि सार्नुहोस्"
                disabled={isSaving || index === 0}
                onClick={() => void moveFeeHead(index, -1)}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </TableActionIconButton>
              <TableActionIconButton
                className="h-7 w-7 shrink-0"
                aria-label={`${feeHead.name} तल सार्नुहोस्`}
                title="तल सार्नुहोस्"
                disabled={isSaving || index === orderedFeeHeads.length - 1}
                onClick={() => void moveFeeHead(index, 1)}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </TableActionIconButton>
              <TableActionIconButton
                className="h-7 w-7 shrink-0"
                disabled={isSaving}
                aria-label={`${feeHead.name} सम्पादन गर्नुहोस्`}
                onClick={() => { setEditing(feeHead); setOpen(true); }}
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              </TableActionIconButton>
              <TableActionIconButton
                className="h-7 w-7 shrink-0"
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
                  ? <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  : <Power className="h-3.5 w-3.5" aria-hidden="true" />}
              </TableActionIconButton>
            </li>
          ))}
        </ol>
      )}
      <FeeHeadDialog
        open={open}
        onOpenChange={setOpen}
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
            setOpen(false);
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
