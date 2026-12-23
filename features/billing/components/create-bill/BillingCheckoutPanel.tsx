'use client';

import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { FiscalYear } from '@/features/billing-rules/model/types';
import { BillingItems } from '@/features/billing/components/create-bill/BillingItems';
import { PaymentSection } from '@/features/billing/components/create-bill/PaymentSection';
import { VehicleBilling } from '@/features/billing/components/create-bill/VehicleBilling';
import { MembershipHistory } from '@/features/billing/components/membership/MembershipHistory';
import { VehicleSummary } from '@/features/billing/components/vehicle-summary/VehicleSummary';
import type { BillDetails } from '@/features/billing/model/bill.types';
import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import type { WorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';

export interface BillingCheckoutPanelProps {
  selectedVehicle: BillingVehicle;
  mappedCategoryId: string;
  summary: WorkspaceBillingSummary;
  availableFiscalYears: FiscalYear[];
  fiscalYear: string;
  isLoadingBillingRules: boolean;
  billingRulesError: string | null;
  billingMonths: number;
  allowManualAmountOverride: boolean;
  billingEntities: BillingEntityRecord[];
  discount: number;
  vatEnabled: boolean;
  isSavingBill: boolean;
  isCheckingDuplicates: boolean;
  isLoadingExistingBills: boolean;
  disableSubmit?: boolean;
  saveError: string | null;
  selectedVehicleIsBlacklisted: boolean;
  blacklistError: string | null;
  assignedBranchId?: string;
  defaultBranchId?: string;
  userRole?: string | null;
  existingBills: ReceiptRecord[];
  existingBillsError: string | null;
  downloadingReceiptId: string | null;
  onFiscalYearChange: (fiscalYear: string) => void;
  onBillingMonthsChange?: (months: number) => void;
  onReloadBillingRules: () => void;
  onBillingDetailsChange: (details: BillDetails) => void;
  onUpdateItem: (id: string, changes: Partial<BillingLine>) => void;
  onSelectItemForReceipt: (id: string) => void;
  onDeselectItemFromReceipt: (id: string, isAutoLinked: boolean) => void;
  onAddManualItem: () => void;
  onDeleteManualItem: (id: string) => void;
  onDiscountChange: (discount: number) => void;
  onSaveBill: (paymentMethod: string, note: string) => void;
  onReloadBills: () => void;
  onDownloadReceipt: (receipt: ReceiptRecord) => void;
}

export function BillingCheckoutPanel({
  selectedVehicle,
  summary,
  availableFiscalYears,
  fiscalYear,
  isLoadingBillingRules,
  billingRulesError,
  billingMonths,
  allowManualAmountOverride,
  billingEntities,
  discount,
  vatEnabled,
  isSavingBill,
  isCheckingDuplicates,
  isLoadingExistingBills,
  disableSubmit = false,
  saveError,
  selectedVehicleIsBlacklisted,
  blacklistError,
  assignedBranchId,
  defaultBranchId,
  userRole,
  existingBills,
  existingBillsError,
  downloadingReceiptId,
  onFiscalYearChange,
  onBillingMonthsChange,
  onReloadBillingRules,
  onBillingDetailsChange,
  onUpdateItem,
  onSelectItemForReceipt,
  onDeselectItemFromReceipt,
  onAddManualItem,
  onDeleteManualItem,
  onDiscountChange,
  onSaveBill,
  onReloadBills,
  onDownloadReceipt,
}: BillingCheckoutPanelProps) {
  return (
    <div className="space-y-1 pt-0.5">
      {selectedVehicleIsBlacklisted ? (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          यो सवारी कालोसूचीमा छ। यसका लागि बिल बनाउन मिल्दैन।
        </div>
      ) : null}
      {blacklistError ? (
        <div role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          कालोसूची अवस्था जाँच गर्न सकिएन: {blacklistError}
        </div>
      ) : null}

      <VehicleBilling
        key={selectedVehicle.id}
        vehicle={selectedVehicle}
        fiscalYears={availableFiscalYears}
        selectedFiscalYear={fiscalYear}
        isLoadingBillingRules={isLoadingBillingRules}
        billingRulesError={billingRulesError}
        billingMonths={billingMonths}
        hasRecurringRule={summary.hasRecurringBillingRule}
        periodEndStrategy={summary.periodEndStrategy}
        defaultPeriodEndStrategy={summary.defaultPeriodEndStrategy}
        lockPeriodEndToFiscalYearEnd={summary.shouldLockPeriodEndToFiscalYearEnd}
        onFiscalYearChange={onFiscalYearChange}
        onBillingMonthsChange={onBillingMonthsChange}
        onReloadBillingRules={onReloadBillingRules}
        onBillingDetailsChange={onBillingDetailsChange}
        assignedBranchId={assignedBranchId}
        defaultBranchId={defaultBranchId}
        userRole={userRole}
      />

      <div className="grid items-start gap-1 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-1">
          <BillingItems
            items={summary.items}
            feeHeads={summary.feeHeads}
            entities={billingEntities}
            isLoadingRules={isLoadingBillingRules}
            rulesError={billingRulesError}
            periodicRuleId={summary.periodicRuleId}
            monthlyPeriodicRuleIds={summary.availableMonthlyPeriodicRuleIds}
            billingMonths={billingMonths}
            allowManualAmountOverride={allowManualAmountOverride}
            selectedItemIds={summary.selectedLinkedItemIds}
            autoLinkedItemIds={summary.autoLinkedItemIds}
            paidFiscalYearFeeHeadIds={summary.paidFiscalYearFeeHeadIds}
            onChange={onUpdateItem}
            onSelectItemForReceipt={onSelectItemForReceipt}
            onDeselectItemFromReceipt={(id) => onDeselectItemFromReceipt(id, summary.autoLinkedItemIds.has(id))}
            onAddManualItem={onAddManualItem}
            onDeleteManualItem={onDeleteManualItem}
            onReloadRules={onReloadBillingRules}
          />
          <PaymentSection
            total={summary.subtotal}
            discount={discount}
            vatAmount={summary.vat.vatAmount}
            vatRatePct={summary.vat.vatRatePct}
            vatEnabled={vatEnabled}
            vatApplicable={summary.vat.vatApplicable}
            onDiscountChange={onDiscountChange}
            onSave={onSaveBill}
            isSaving={isSavingBill}
            isCheckingDuplicate={isCheckingDuplicates || isLoadingExistingBills}
            disableSubmit={disableSubmit}
            disabledReason={summary.saveValidationMessages.length ? summary.saveValidationMessages.join(' ') : null}
            error={saveError}
          />
        </div>
        <VehicleSummary vehicle={selectedVehicle} />
      </div>

      <MembershipHistory
        vehicleId={selectedVehicle.tqmsVehicleId}
        vehicleNumber={selectedVehicle.vehicleNumber}
        records={existingBills}
        isLoading={isLoadingExistingBills}
        error={existingBillsError}
        onReload={onReloadBills}
        onDownloadReceipt={onDownloadReceipt}
        downloadingReceiptId={downloadingReceiptId}
      />
    </div>
  );
}
