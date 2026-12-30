'use client';

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import { BillingRuleDetailsDialog } from '@/features/billing-rules/components/BillingRuleDetailsDialog';
import type { BillingRule, FeeHead, FiscalYear } from '@/features/billing-rules/model/types';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';

export interface BillingRulesDialogsProps {
  viewingRule: BillingRule | null;
  viewingBillingEntityIds?: string[];
  onCloseViewingRule: () => void;
  statusRule: BillingRule | null;
  onCloseStatusRule: () => void;
  deletingRule: BillingRule | null;
  onCloseDeletingRule: () => void;
  feeHeads: FeeHead[];
  fiscalYears: FiscalYear[];
  billingEntities: BillingEntityRecord[];
  vehicleCategories: readonly VehicleTypeRecord[];
  isSaving: boolean;
  onConfirmToggleStatus: () => Promise<void>;
  onConfirmDeleteVehicleRule: () => Promise<void>;
  onDeleteError: (error: unknown) => void;
}

export function BillingRulesDialogs({
  viewingRule,
  viewingBillingEntityIds,
  onCloseViewingRule,
  statusRule,
  onCloseStatusRule,
  deletingRule,
  onCloseDeletingRule,
  feeHeads,
  fiscalYears,
  billingEntities,
  vehicleCategories,
  isSaving,
  onConfirmToggleStatus,
  onConfirmDeleteVehicleRule,
  onDeleteError,
}: BillingRulesDialogsProps) {
  return (
    <>
      <BillingRuleDetailsDialog
        open={Boolean(viewingRule)}
        onOpenChange={(open) => { if (!open) onCloseViewingRule(); }}
        rule={viewingRule}
        billingEntityIds={viewingBillingEntityIds}
        feeHeads={feeHeads}
        fiscalYears={fiscalYears}
        billingEntities={billingEntities}
        vehicleCategoryName={viewingRule?.vehicleCategoryId
          ? vehicleCategories.find((category) => category.id === viewingRule.vehicleCategoryId)?.category
          : undefined}
      />

      <ConfirmDialog
        open={Boolean(statusRule)}
        onOpenChange={(open) => { if (!open) onCloseStatusRule(); }}
        title={statusRule?.status === 'ACTIVE' ? 'नियम निष्क्रिय गर्ने?' : 'नियम सक्रिय गर्ने?'}
        description={statusRule?.status === 'ACTIVE'
          ? 'यो नियम नयाँ बिलिङमा लागू हुने छैन। पुरानो नियम तथा बिलिङ इतिहास सुरक्षित रहनेछ।'
          : 'यो नियम आगामी बिलिङका लागि फेरि लागू हुनेछ।'}
        confirmLabel={statusRule?.status === 'ACTIVE' ? 'निष्क्रिय गर्नुहोस्' : 'सक्रिय गर्नुहोस्'}
        confirmVariant={statusRule?.status === 'ACTIVE' ? 'destructive' : 'default'}
        isLoading={isSaving}
        onConfirm={onConfirmToggleStatus}
      />

      <ConfirmDialog
        open={Boolean(deletingRule)}
        onOpenChange={(open) => { if (!open) onCloseDeletingRule(); }}
        title="सवारी प्रकारको नियम हटाउने?"
        description="यो सवारी प्रकारका लागि सेट गरिएको रकम, Billing Entity र नियम विवरण हट्नेछ। शुल्क शीर्षक र पहिलेका बिलिङ अभिलेख सुरक्षित रहनेछन्।"
        confirmLabel="नियम हटाउनुहोस्"
        confirmVariant="destructive"
        isLoading={isSaving}
        onConfirm={onConfirmDeleteVehicleRule}
        onError={onDeleteError}
      />
    </>
  );
}
