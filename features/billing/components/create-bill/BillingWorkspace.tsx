'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { getDefaultBillingEntityId } from '@/features/administration/billing-entities/utils/billing-entity-default';
import { useActiveBillingRules } from '@/features/billing-rules/hooks/useBillingRules';
import { normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { buildBillResourceContent } from '@/features/billing/api/bill-resource.api';
import { BillingCheckoutPanel } from '@/features/billing/components/create-bill/BillingCheckoutPanel';
import { useCreateBill } from '@/features/billing/hooks/useCreateBill';
import { useTqmsVehicleDetails } from '@/features/billing/hooks/useTqmsVehicleDetails';
import { BillingHeader } from '@/features/billing/components/create-bill/BillingHeader';
import { useToast } from '@/components/ui/use-toast';
import {
  buildSmsPhoneMetadata,
  createVehicleResource,
  ensureVehicleResourceId,
  findVehicleResource,
  type VehicleManagementTag,
  type VehicleResourceDocument,
} from '@/features/billing/api/vehicle-resource.api';
import {
  applySelectedDhaniOwner,
  extractVehicleOwnersList,
  requiresDhaniOwnerSelection,
} from '@/features/billing/utils/resolve-tqms-vehicle-owners';
import { VehicleOwnerSelectDialog } from '@/features/billing/components/create-bill/VehicleOwnerSelectDialog';
import {
  VehicleReconciliationView,
  mapEvaluateResponseToLookupResult,
  ReconciliationConflictError,
  useVehicleReconciliation,
  type ReconciliationFieldDiff,
  type ReconciliationOption,
  type ReconciliationV2LookupMetadata,
  type OwnerChangeType,
} from '@/features/reconciliation';
import { invalidateVehicleReconciliationCaches } from '@/features/reconciliation/utils/reconciliation-cache';
import { DuplicateBillWarningDialog } from '@/features/billing/components/create-bill/DuplicateBillWarningDialog';
import { VehicleCategoryMappingGate } from '@/features/billing/components/create-bill/VehicleCategoryMappingGate';
import { computeWorkspaceBillingSummary } from '@/features/billing/utils/compute-workspace-billing-summary';
import type { BillingLine, BillingVehicle } from '@/features/billing/model/types';
import type { BillDetails, MembershipBillInput, SavedBill } from '@/features/billing/model/bill.types';
import { findDuplicateBillItems, type DuplicateBillMatch } from '@/features/billing/utils/duplicate-bill-check';
import { useVehicleReceipts } from '@/features/receipts/hooks/use-receipts';
import type { ReceiptRecord } from '@/features/receipts/model/receipt';
import { useDownloadReceipt } from '@/features/receipts/hooks/use-download-receipt';
import { useLinkedFeeRules } from '@/features/settings/hooks/useLinkedFeeRules';
import { useVehicleBlacklist } from '@/features/vehicle/blacklist/hooks/useVehicleBlacklist';
import {
  buildVerifiedDistinctKey,
  canonicalizeVehicleNumber,
  findSimilarPhysicalVehicleCandidates,
  linkPhysicalVehicleIdentity,
  linkVehicleIdentityV2,
  markVehicleDistinctV2,
  matchesBlacklistRecord,
  SamePhysicalVehicleDialog,
  type SimilarPhysicalVehicleCandidate,
} from '@/features/vehicle/identity';
import { PrintableBillReceipt } from '@/features/receipts/components/PrintableBillReceipt';
import { extractResolvedLogoUrl, resolveBillBranding } from '@/shared/document-generation/utils/resolve-bill-branding';
import { useVatSettings } from '@/features/settings/hooks/useVatSettings';
import { useCan } from '@/features/permissions';
import { calculateConfiguredVat } from '@/lib/receipts/vat-apply-rule';
import {
  isBillingBranchAllowed,
  resolveBillingAssignedBranchRestriction,
} from '@/features/billing/utils/billing-branch-access';

import {
  getBillValidationMessages,
  getValidityOverlapMessages,
  vehicleMatchesActiveTenant,
} from '@/features/billing/utils/bill-validation';
import { resolveFiscalYearEndPeriodToDateBs } from '@/lib/receipts/period';
import { bikramSambatToGregorian, parseBikramSambatDate } from '@/utils/nepali-calender-dates/nepali-date';

export function BillingWorkspace() {
  const queryClient = useQueryClient();
  const { user: authUser } = useAuth();
  const { bootstrap, isLoading: bootstrapLoading, isVehicleReconciliationV2Enabled } = useBootstrapContext();
  const { organization } = useOrganization();
  const tenant = useOptionalTenantContext();
  const activeSanghBranch = tenant?.sanghBranch?.trim() || null;
  const canConfirmNumberChange = useCan('VehicleResource', 'CONFIRM_NUMBER_CHANGE');
  const canReconcileVehicle = useCan('VehicleResource', 'RECONCILE');
  const rawBootstrapBranchId = bootstrap?.user?.branchId ?? bootstrap?.user?.branch_id;
  const bootstrapBranchId = typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
    ? String(rawBootstrapBranchId).trim()
    : '';
  const bootstrapUserName = typeof bootstrap?.user?.name === 'string' ? bootstrap.user.name.trim() : '';
  const { records: users } = useUsers({
    enabled: !bootstrapLoading && !bootstrap && (!authUser?.branchId?.trim() || !authUser?.name?.trim()),
  });
  const fiscalYearManagement = useFiscalYearManagement();
  const [selectedFiscalYear, setSelectedFiscalYear] = useState('');
  const availableFiscalYears = useMemo(
    () => fiscalYearManagement.billingFiscalYears,
    [fiscalYearManagement.billingFiscalYears],
  );
  const defaultFiscalYear = availableFiscalYears.find((year) => year.isDefault) ?? availableFiscalYears[0];
  const fiscalYear = availableFiscalYears.some((year) => year.id === selectedFiscalYear)
    ? selectedFiscalYear
    : defaultFiscalYear?.id ?? '';
  const billingRules = useActiveBillingRules(fiscalYear, { enabled: Boolean(fiscalYear) });
  const isLoadingRules = fiscalYearManagement.isLoading || billingRules.isLoading;
  const billingRulesError = billingRules.error ?? fiscalYearManagement.error;
  const reloadBillingRules = useCallback(() => {
    billingRules.load();
    void fiscalYearManagement.reload();
  }, [billingRules, fiscalYearManagement]);
  const linkedFeeRuleSettings = useLinkedFeeRules();
  const vatSettings = useVatSettings();
  const { records: billingEntities } = useBillingEntities();
  const [selectedVehicle, setSelectedVehicle] = useState<BillingVehicle | null>(null);
  const {
    records: blacklistedVehicles,
    isLoading: isLoadingBlacklist,
    error: blacklistError,
    ensureRecords: ensureBlacklist,
  } = useVehicleBlacklist({ enabled: Boolean(selectedVehicle) });
  const [missingVehicleResourceId, setMissingVehicleResourceId] = useState<string | null>(null);
  const { details: tqmsVehicleDetails, reload: reloadTqmsVehicleDetails } = useTqmsVehicleDetails(
    selectedVehicle?.vehicleNumber ?? '',
  );
  const [manualItems, setManualItems] = useState<BillingLine[]>([]);
  const [itemOverrides, setItemOverrides] = useState<Record<string, Partial<BillingLine>>>({});
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(() => new Set());
  const [suppressedLinkedItemIds, setSuppressedLinkedItemIds] = useState<Set<string>>(() => new Set());
  const [billingMonths, setBillingMonths] = useState(1);
  const [discount, setDiscount] = useState(0);
  const [billingDetails, setBillingDetails] = useState<BillDetails | null>(null);
  const billingDetailsRef = useRef<BillDetails | null>(null);
  const [savedBill, setSavedBill] = useState<SavedBill | null>(null);
  const {
    records: existingBills,
    isLoading: isLoadingExistingBills,
    error: existingBillsError,
    ensureRecordsForVehicle: ensureVehicleReceipts,
    reload: reloadBills,
  } = useVehicleReceipts(
    selectedVehicle
      ? { vehicleNumber: selectedVehicle.vehicleNumber, vehicleId: selectedVehicle.tqmsVehicleId }
      : null,
  );
  const [duplicateMatches, setDuplicateMatches] = useState<DuplicateBillMatch[]>([]);
  const [pendingSubmit, setPendingSubmit] = useState<MembershipBillInput | null>(null);
  const [pendingMappedCategoryId, setPendingMappedCategoryId] = useState('');
  const [isCheckingDuplicates, setIsCheckingDuplicates] = useState(false);
  const [duplicateCheckError, setDuplicateCheckError] = useState<string | null>(null);
  const createBill = useCreateBill();
  const { downloadReceipt, downloadingReceiptId } = useDownloadReceipt();
  const { toast } = useToast();
  const [reconciliationData, setReconciliationData] = useState<{
    billingVehicle: BillingVehicle;
    tqmsVehicle: BillingVehicle;
    billingResource: VehicleResourceDocument;
    diffs: ReconciliationFieldDiff[];
    receipts: ReceiptRecord[];
    v2?: ReconciliationV2LookupMetadata;
    conflictMessage?: string | null;
  } | null>(null);
  const [ownerSelectDialog, setOwnerSelectDialog] = useState<{
    mode: 'initial' | 'change';
    selectedIndex: number;
  } | null>(null);
  const confirmedOwnerByVehicleRef = useRef<Map<string, number>>(new Map());
  const manuallyConfirmedOwnerRef = useRef<Set<string>>(new Set());
  const [verifiedDistinctKeys, setVerifiedDistinctKeys] = useState<Set<string>>(() => new Set());
  const [linkedBlacklistedKeys, setLinkedBlacklistedKeys] = useState<Set<string>>(() => new Set());
  const [similarVehicleState, setSimilarVehicleState] = useState<{
    tqmsVehicle: BillingVehicle;
    candidate: SimilarPhysicalVehicleCandidate;
  } | null>(null);
  const [isLinkingSimilarVehicle, setIsLinkingSimilarVehicle] = useState(false);
  const [similarVehicleError, setSimilarVehicleError] = useState<string | null>(null);
  const {
    reconcileLookup,
    applyDecision,
    isApplying: isSubmittingReconciliation,
  } = useVehicleReconciliation();
  const buildVehicleIdentityKey = useCallback(
    (vehicle: Pick<BillingVehicle, 'tqmsVehicleId' | 'vehicleNumber'>) => (
      `${vehicle.tqmsVehicleId.trim().toLocaleLowerCase()}|${canonicalizeVehicleNumber(vehicle.vehicleNumber)}`
    ),
    [],
  );
  const selectedVehicleIsBlacklisted = Boolean(
    selectedVehicle
    && (
      linkedBlacklistedKeys.has(buildVehicleIdentityKey(selectedVehicle))
      || matchesBlacklistRecord(selectedVehicle, blacklistedVehicles)
    ),
  );
  const verifyVehicleCanBeBilled = async (vehicle: BillingVehicle): Promise<boolean> => {
    if (!vehicle.tqmsVehicleId.trim()) {
      setDuplicateCheckError('TQMS सवारी ID उपलब्ध नभएकाले कालोसूची जाँच गर्न सकिएन।');
      return false;
    }
    if (isLoadingBlacklist) {
      setDuplicateCheckError('सवारीको कालोसूची अवस्था जाँच हुँदैछ।');
      return false;
    }
    if (blacklistError) {
      setDuplicateCheckError(`कालोसूची अवस्था जाँच गर्न सकिएन: ${blacklistError}`);
      return false;
    }
    try {
      const currentBlacklist = await ensureBlacklist();
      const isBlacklisted = Boolean(
        linkedBlacklistedKeys.has(buildVehicleIdentityKey(vehicle))
        || matchesBlacklistRecord(vehicle, currentBlacklist),
      );
      if (isBlacklisted) {
        setDuplicateCheckError('यो सवारी कालोसूचीमा छ। यसका लागि बिल बनाउन मिल्दैन।');
        return false;
      }
      return true;
    } catch (error) {
      setDuplicateCheckError(
        `कालोसूची अवस्था जाँच गर्न सकिएन: ${error instanceof Error ? error.message : 'पुनः प्रयास गर्नुहोस्।'}`,
      );
      return false;
    }
  };
  const currentUserRecord = useMemo(
    () => users.find((user) => user.email.toLocaleLowerCase() === authUser?.email.toLocaleLowerCase()),
    [users, authUser?.email],
  );
  const userAssignedBranchId = authUser?.branchId?.trim() || bootstrapBranchId || currentUserRecord?.branchId?.trim();
  const restrictedAssignedBranchId = resolveBillingAssignedBranchRestriction(userAssignedBranchId, authUser?.role);
  const billCreator = useMemo(() => (authUser ? {
    id: currentUserRecord?.id ?? authUser.id,
    name: currentUserRecord?.name.trim() || authUser.name?.trim() || bootstrapUserName || authUser.email,
    username: currentUserRecord?.email || authUser.email,
  } : undefined), [authUser, bootstrapUserName, currentUserRecord]);

  const updateItem = useCallback((id: string, changes: Partial<BillingLine>) => {
    if ('amount' in changes && !billingDetailsRef.current?.allowManualReceiptAmountOverride) return;
    if (id.startsWith('manual-')) {
      setManualItems((current) => current.map((item) => (item.id === id ? { ...item, ...changes } : item)));
      return;
    }
    setItemOverrides((current) => ({ ...current, [id]: { ...current[id], ...changes } }));
  }, []);

  const selectItemForReceipt = useCallback((id: string) => {
    setSelectedItemIds((current) => new Set(current).add(id));
    setSuppressedLinkedItemIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const deselectItemFromReceipt = useCallback((id: string, isLinkedAutoSelected = false) => {
    setSelectedItemIds((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    if (isLinkedAutoSelected) {
      setSuppressedLinkedItemIds((current) => new Set(current).add(id));
      return;
    }

    const sourceRule = billingRules.config.rules.find((rule) => rule.id === id);
    if (!sourceRule) return;
    const normalizedCurrentFiscalYear = normalizeFiscalYear(fiscalYear);
    const linkedFeeHeadIds = new Set(linkedFeeRuleSettings.settings?.rules
      .filter((rule) => (
        rule.active
        && (rule.fiscalYear === fiscalYear || (normalizedCurrentFiscalYear !== '' && normalizeFiscalYear(rule.fiscalYear) === normalizedCurrentFiscalYear))
        && rule.sourceFeeHeadId === sourceRule.feeHeadId
      ))
      .map((rule) => rule.linkedFeeHeadId) ?? []);
    const linkedRuleIds = new Set(billingRules.config.rules
      .filter((rule) => (
        (rule.fiscalYear === fiscalYear || (normalizedCurrentFiscalYear !== '' && normalizeFiscalYear(rule.fiscalYear) === normalizedCurrentFiscalYear))
        && linkedFeeHeadIds.has(rule.feeHeadId)
      ))
      .map((rule) => rule.id));
    setSuppressedLinkedItemIds((current) => {
      const next = new Set(current);
      linkedRuleIds.forEach((linkedRuleId) => next.delete(linkedRuleId));
      return next;
    });
  }, [billingRules.config.rules, fiscalYear, linkedFeeRuleSettings.settings?.rules]);

  const addManualItem = useCallback(() => {
    if (!billingDetailsRef.current?.allowManualReceiptAmountOverride) return;
    setManualItems((current) => [
      ...current,
      {
        id: `manual-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        title: '',
        amount: 0,
        entity: billingEntities.find((entity) => entity.id === getDefaultBillingEntityId(billingEntities))?.entity ?? '',
        entityId: getDefaultBillingEntityId(billingEntities),
        isManual: true,
      },
    ]);
  }, [billingEntities]);

  const deleteManualItem = useCallback((id: string) => {
    setManualItems((current) => current.filter((item) => item.id !== id));
    setSelectedItemIds((current) => {
      if (!current.has(id)) return current;
      const next = new Set(current);
      next.delete(id);
      return next;
    });
  }, []);

  const getSelectedOwnerIndex = useCallback((vehicle: BillingVehicle): number => {
    const owners = extractVehicleOwnersList(
      vehicle.resourceContent?.Owners ?? vehicle.resourceContent?.owners,
    );
    if (owners.length <= 1) return 0;
    const targetName = vehicle.ownerName.trim().toLocaleLowerCase();
    const matchedIndex = owners.findIndex(
      (owner) => owner.name.trim().toLocaleLowerCase() === targetName,
    );
    return matchedIndex >= 0 ? matchedIndex : 1;
  }, []);

  const compareReceiptsNewestFirst = useCallback((left: ReceiptRecord, right: ReceiptRecord): number => {
    const parseDateValue = (receipt: ReceiptRecord) => {
      const billingDate = Date.parse(`${receipt.billingDate}T00:00:00`);
      return Number.isNaN(billingDate) ? (Date.parse(receipt.bill.createdAt) || 0) : billingDate;
    };
    const dateDiff = parseDateValue(right) - parseDateValue(left);
    if (dateDiff !== 0) return dateDiff;

    const parseTimestampValue = (receipt: ReceiptRecord) => {
      const paidAt = receipt.bill.content.paidAt ? Date.parse(receipt.bill.content.paidAt) : Number.NaN;
      if (!Number.isNaN(paidAt)) return paidAt;
      const createdAt = Date.parse(receipt.bill.createdAt);
      return Number.isNaN(createdAt) ? 0 : createdAt;
    };
    const timeDiff = parseTimestampValue(right) - parseTimestampValue(left);
    if (timeDiff !== 0) return timeDiff;

    const leftId = Number(left.id);
    const rightId = Number(right.id);
    if (Number.isFinite(leftId) && Number.isFinite(rightId) && leftId !== rightId) {
      return rightId - leftId;
    }
    return String(right.id).localeCompare(String(left.id));
  }, []);

  const resolveConfirmedOwnerIndex = useCallback((
    vehicle: BillingVehicle,
    receipts: readonly ReceiptRecord[] = existingBills,
  ): number | null => {
    const owners = extractVehicleOwnersList(
      vehicle.resourceContent?.Owners ?? vehicle.resourceContent?.owners,
    );
    if (owners.length <= 2) return null;

    const vehicleKey = buildVehicleIdentityKey(vehicle);
    const sessionIndex = confirmedOwnerByVehicleRef.current.get(vehicleKey);
    if (sessionIndex !== undefined && sessionIndex >= 0 && sessionIndex < owners.length) {
      return sessionIndex;
    }

    const targetId = vehicle.tqmsVehicleId.trim().toLocaleLowerCase();
    const targetPlate = canonicalizeVehicleNumber(vehicle.vehicleNumber);
    const matchingReceipt = receipts
      .filter((receipt) => {
        if (receipt.status === 'CANCELLED') return false;
        const receiptVehicleId = receipt.bill.content.vehicle.id.trim().toLocaleLowerCase();
        if (targetId && receiptVehicleId) {
          return receiptVehicleId === targetId;
        }
        const receiptPlate = canonicalizeVehicleNumber(
          receipt.currentVehicleNumber || receipt.bill.content.vehicle.vehicleNumber || receipt.vehicleNumber,
        );
        return Boolean(targetPlate && receiptPlate && receiptPlate === targetPlate);
      })
      .sort(compareReceiptsNewestFirst)[0];
    if (!matchingReceipt) return null;

    const billedOwnerName = (
      matchingReceipt.bill.content.vehicle.ownerName || matchingReceipt.customerName
    ).trim().toLocaleLowerCase();
    if (!billedOwnerName) return null;

    const matchedIndex = owners.findIndex(
      (owner) => owner.name.trim().toLocaleLowerCase() === billedOwnerName,
    );
    return matchedIndex >= 0 ? matchedIndex : null;
  }, [buildVehicleIdentityKey, compareReceiptsNewestFirst, existingBills]);

  const triggerOwnerSafeguardIfNeeded = useCallback((
    vehicle: BillingVehicle,
    receipts: readonly ReceiptRecord[] = existingBills,
  ) => {
    if (requiresDhaniOwnerSelection(vehicle.resourceContent?.Owners ?? vehicle.resourceContent?.owners)) {
      if (receipts === existingBills && isLoadingExistingBills) {
        setOwnerSelectDialog(null);
        return;
      }
      const confirmedIndex = resolveConfirmedOwnerIndex(vehicle, receipts);
      if (confirmedIndex !== null) {
        const vehicleKey = buildVehicleIdentityKey(vehicle);
        confirmedOwnerByVehicleRef.current.set(vehicleKey, confirmedIndex);
        manuallyConfirmedOwnerRef.current.add(vehicleKey);
        setSelectedVehicle((current) => (
          current && current.id === vehicle.id ? applySelectedDhaniOwner(current, confirmedIndex) : current
        ));
        setOwnerSelectDialog(null);
        return;
      }
      setOwnerSelectDialog({
        mode: 'initial',
        selectedIndex: getSelectedOwnerIndex(vehicle),
      });
      return;
    }
    setOwnerSelectDialog(null);
  }, [
    buildVehicleIdentityKey,
    existingBills,
    getSelectedOwnerIndex,
    isLoadingExistingBills,
    resolveConfirmedOwnerIndex,
  ]);

  useEffect(() => {
    if (!selectedVehicle || similarVehicleState || reconciliationData || ownerSelectDialog) return;
    if (isLoadingExistingBills) return;
    if (!requiresDhaniOwnerSelection(selectedVehicle.resourceContent?.Owners ?? selectedVehicle.resourceContent?.owners)) {
      return;
    }
    const vehicleKey = buildVehicleIdentityKey(selectedVehicle);
    if (manuallyConfirmedOwnerRef.current.has(vehicleKey)) return;

    const confirmedIndex = resolveConfirmedOwnerIndex(selectedVehicle, existingBills);
    if (confirmedIndex !== null) {
      confirmedOwnerByVehicleRef.current.set(vehicleKey, confirmedIndex);
      manuallyConfirmedOwnerRef.current.add(vehicleKey);
      if (getSelectedOwnerIndex(selectedVehicle) !== confirmedIndex) {
        setSelectedVehicle((current) => (
          current && current.id === selectedVehicle.id ? applySelectedDhaniOwner(current, confirmedIndex) : current
        ));
      }
      return;
    }
    setOwnerSelectDialog({
      mode: 'initial',
      selectedIndex: getSelectedOwnerIndex(selectedVehicle),
    });
  }, [
    buildVehicleIdentityKey,
    existingBills,
    getSelectedOwnerIndex,
    isLoadingExistingBills,
    ownerSelectDialog,
    reconciliationData,
    resolveConfirmedOwnerIndex,
    selectedVehicle,
    similarVehicleState,
  ]);

  const handleSelectVehicle = useCallback((
    vehicle: BillingVehicle,
    v2Meta?: ReconciliationV2LookupMetadata,
  ) => {
    setSelectedVehicle(vehicle);
    setBillingMonths(
      Number.isInteger(vehicle.billingMonths) && vehicle.billingMonths >= 1 && vehicle.billingMonths <= 12
        ? vehicle.billingMonths
        : 1,
    );
    setBillingDetails(null);
    setSavedBill(null);
    setManualItems([]);
    setItemOverrides({});
    setSelectedItemIds(new Set());
    setSuppressedLinkedItemIds(new Set());
    setDiscount(0);
    setSimilarVehicleError(null);

    const identityKey = buildVehicleIdentityKey(vehicle);
    if (v2Meta?.blacklist?.isBlacklisted) {
      setLinkedBlacklistedKeys((current) => {
        if (current.has(identityKey)) return current;
        return new Set(current).add(identityKey);
      });
    }

    const exactBlacklistMatch = (
      Boolean(v2Meta?.blacklist?.isBlacklisted)
      || linkedBlacklistedKeys.has(identityKey)
      || Boolean(matchesBlacklistRecord(vehicle, blacklistedVehicles))
    );
    if (!exactBlacklistMatch) {
      const v2Candidates = (v2Meta?.similarCandidates ?? []).filter(
        (candidate) => !verifiedDistinctKeys.has(buildVerifiedDistinctKey(vehicle, candidate.key)),
      );
      const candidates = v2Candidates.length > 0
        ? v2Candidates
        : findSimilarPhysicalVehicleCandidates({
            tqmsVehicle: vehicle,
            blacklistRecords: blacklistedVehicles,
            verifiedDistinctKeys,
          });
      if (candidates.length > 0) {
        setOwnerSelectDialog(null);
        setSimilarVehicleState({ tqmsVehicle: vehicle, candidate: candidates[0] });
        return;
      }
    }

    setSimilarVehicleState(null);
    setOwnerSelectDialog(null);
  }, [
    blacklistedVehicles,
    buildVehicleIdentityKey,
    linkedBlacklistedKeys,
    verifiedDistinctKeys,
  ]);

  const handleClearVehicleSelection = useCallback(() => {
    setSelectedVehicle(null);
    setMissingVehicleResourceId(null);
    setOwnerSelectDialog(null);
    setSimilarVehicleState(null);
    setSimilarVehicleError(null);
  }, []);

  const handleVehicleResourceStatusChange = useCallback((vehicleId: string | null) => {
    setMissingVehicleResourceId(vehicleId);
  }, []);

  const restoreVehicleResourceIfMissing = async (vehicle: BillingVehicle): Promise<string | undefined> => {
    if (missingVehicleResourceId !== vehicle.tqmsVehicleId) return undefined;
    if (activeSanghBranch && !vehicleMatchesActiveTenant(vehicle, activeSanghBranch)) {
      throw new Error(`यो सवारी हालको संघ शाखा (${activeSanghBranch}) मा दर्ता छैन। बिल बनाउन मिल्दैन।`);
    }
    const createdId = await createVehicleResource(vehicle);
    const resolvedId = createdId
      ?? (await findVehicleResource(vehicle.tqmsVehicleId, vehicle.vehicleNumber))?.id
      ?? undefined;
    setMissingVehicleResourceId((current) => (
      current === vehicle.tqmsVehicleId ? null : current
    ));
    if (resolvedId) {
      setSelectedVehicle((current) => (
        current && current.tqmsVehicleId === vehicle.tqmsVehicleId
          ? {
              ...current,
              vehicleResourceId: resolvedId,
              cacheId: current.cacheId?.trim() || resolvedId,
            }
          : current
      ));
    }
    await invalidateVehicleReconciliationCaches(queryClient);
    return resolvedId;
  };

  const resolveBillingVehicleResourceId = async (vehicle: BillingVehicle): Promise<string | undefined> => {
    if (activeSanghBranch && !vehicleMatchesActiveTenant(vehicle, activeSanghBranch)) {
      throw new Error(`यो सवारी हालको संघ शाखा (${activeSanghBranch}) मा दर्ता छैन। बिल बनाउन मिल्दैन।`);
    }
    const restoredId = await restoreVehicleResourceIfMissing(vehicle);
    const directId = restoredId
      || vehicle.vehicleResourceId?.trim()
      || vehicle.cacheId?.trim()
      || '';
    if (directId) return directId;

    const ensuredId = await ensureVehicleResourceId(vehicle);
    if (ensuredId) {
      setSelectedVehicle((current) => (
        current && current.tqmsVehicleId === vehicle.tqmsVehicleId
          ? {
              ...current,
              vehicleResourceId: ensuredId,
              cacheId: current.cacheId?.trim() || ensuredId,
            }
          : current
      ));
      await invalidateVehicleReconciliationCaches(queryClient);
    }
    return ensuredId;
  };

  const resolveBillingVehicleIds = async (
    vehicle: BillingVehicle,
  ): Promise<{ vehicleResourceId?: string; cacheId?: string }> => {
    const vehicleResourceId = await resolveBillingVehicleResourceId(vehicle);
    const cacheId = vehicle.cacheId?.trim() || vehicleResourceId || undefined;
    return {
      ...(vehicleResourceId ? { vehicleResourceId } : {}),
      ...(cacheId ? { cacheId } : {}),
    };
  };

  const handleSmsPhoneChange = useCallback((phone: string, nextVersion?: number | null) => {
    const nextPhone = phone.trim();
    setSelectedVehicle((current) => {
      if (!current) return current;
      const existingMeta = (
        current.resourceContent?.metadata
        && typeof current.resourceContent.metadata === 'object'
        && !Array.isArray(current.resourceContent.metadata)
      )
        ? current.resourceContent.metadata as Record<string, unknown>
        : {};
      return {
        ...current,
        smsPhone: nextPhone,
        ...(nextVersion !== undefined && nextVersion !== null ? { vehicleResourceVersion: nextVersion } : {}),
        resourceContent: {
          ...current.resourceContent,
          metadata: buildSmsPhoneMetadata(existingMeta, nextPhone, current.phone),
        },
      };
    });
  }, []);

  const handleManagementTagsChange = useCallback((
    nextTags: VehicleManagementTag[],
    nextVersion?: number | null,
  ) => {
    setSelectedVehicle((current) => (
      current
        ? {
            ...current,
            managementTags: [...nextTags],
            ...(nextVersion !== undefined && nextVersion !== null ? { vehicleResourceVersion: nextVersion } : {}),
          }
        : current
    ));
  }, []);

  const handleVehicleVersionSync = useCallback((nextVersion: number) => {
    setSelectedVehicle((current) => (
      current && current.vehicleResourceVersion !== nextVersion
        ? { ...current, vehicleResourceVersion: nextVersion }
        : current
    ));
  }, []);

  const handleReloadBills = useCallback(() => {
    void reloadBills();
  }, [reloadBills]);

  const handleDownloadReceipt = useCallback((receipt: ReceiptRecord) => {
    void downloadReceipt(receipt);
  }, [downloadReceipt]);

  const handleFiscalYearChange = useCallback((nextFiscalYear: string) => {
    setSelectedFiscalYear(nextFiscalYear);
    setSelectedItemIds(new Set());
    setSuppressedLinkedItemIds(new Set());
    setItemOverrides({});
    setBillingMonths(1);
  }, []);

  const handleBillingDetailsChange = useCallback((details: BillDetails) => {
    const previousDetails = billingDetailsRef.current;
    const branchChanged = previousDetails?.branchId !== details.branchId;
    const manualOverrideDisabled = !details.allowManualReceiptAmountOverride;
    const permissionRevoked = previousDetails?.allowManualReceiptAmountOverride === true
      && manualOverrideDisabled;
    if (branchChanged) {
      setSelectedItemIds(new Set());
    }
    if (manualOverrideDisabled && (branchChanged || permissionRevoked)) {
      setItemOverrides((current) => Object.fromEntries(
        Object.entries(current).map(([id, changes]) => {
          return [id, Object.fromEntries(Object.entries(changes).filter(([key]) => key !== 'amount'))];
        }).filter(([, changes]) => Object.keys(changes).length > 0),
      ));
      setManualItems([]);
    }
    billingDetailsRef.current = details;
    setBillingDetails(details);
  }, []);

  const handleSaveBill = async (
    items: BillingLine[],
    subtotal: number,
    paymentMethod: string,
    note: string,
    hasPeriodicBillingRule: boolean,
    monthlyPeriodicRuleIds: ReadonlySet<string>,
    ruleAmounts: Record<string, number>,
    mappedCategoryId: string,
  ) => {
    if (!mappedCategoryId.trim()) {
      const message = 'बिलिङ गर्नुअघि सवारी प्रकारलाई Billing Vehicle Category मा म्याप गर्नुहोस्।';
      setDuplicateCheckError(message);
      toast({
        title: 'बिल सेभ गर्न मिलेन',
        description: message,
        variant: 'destructive',
      });
      return;
    }
    const validationMessages = getBillValidationMessages({
      vehicle: selectedVehicle,
      details: billingDetails,
      items,
      activeBillingEntityIds: new Set(billingEntities.filter((entity) => entity.status === 'ACTIVE').map((entity) => entity.id)),
      subtotal,
      discount,
      isLoadingRules,
      isLoadingLinkedFeeRules: linkedFeeRuleSettings.isLoading,
      linkedFeeRulesError: linkedFeeRuleSettings.error,
      isLoadingVatSettings: vatSettings.isLoading,
      vatSettingsError: vatSettings.error,
      hasPeriodicBillingRule,
      billingMonths,
      ruleAmounts,
      isCheckingBlacklist: isLoadingBlacklist,
      blacklistError,
      isBlacklisted: selectedVehicleIsBlacklisted,
      activeSanghBranch,
      existingBills,
    });
    if (validationMessages.length > 0) {
      const validationSummary = validationMessages.join(' ');
      setDuplicateCheckError(validationSummary);
      toast({
        title: 'बिल सेभ गर्न मिलेन',
        description: validationSummary,
        variant: 'destructive',
      });
      return;
    }
    if (!selectedVehicle || !billingDetails) return;
    if (!isBillingBranchAllowed(billingDetails.branchId, userAssignedBranchId, authUser?.role)) {
      const message = 'तपाईंलाई तोकिएको शाखाबाट मात्र बिल बनाउन मिल्छ।';
      setDuplicateCheckError(message);
      toast({
        title: 'बिल सेभ गर्न मिलेन',
        description: message,
        variant: 'destructive',
      });
      return;
    }

    setDuplicateCheckError(null);
    setIsCheckingDuplicates(true);
    const canCreateBill = await verifyVehicleCanBeBilled(selectedVehicle);
    if (!canCreateBill) {
      setIsCheckingDuplicates(false);
      return;
    }

    let vehicleDetails = tqmsVehicleDetails;
    if (!vehicleDetails) {
      const result = await reloadTqmsVehicleDetails();
      if (result.error) {
        setIsCheckingDuplicates(false);
        setDuplicateCheckError(`सवारीको रुट विवरण लोड गर्न सकिएन: ${result.error.message}`);
        return;
      }
      vehicleDetails = result.data ?? null;
    }
    setIsCheckingDuplicates(false);

    const activeFiscalYear = availableFiscalYears.find((year) => year.id === fiscalYear);
    const resolveFiscalYearEndIso = (): string => {
      if (activeFiscalYear?.endDate && /^\d{4}-\d{2}-\d{2}/u.test(activeFiscalYear.endDate.trim())) {
        return activeFiscalYear.endDate.trim().slice(0, 10);
      }
      const fiscalYearEndBs = resolveFiscalYearEndPeriodToDateBs(
        activeFiscalYear?.code ?? activeFiscalYear?.name ?? billingDetails.fiscalYearName ?? billingDetails.fiscalYear,
      );
      const parsedBs = fiscalYearEndBs ? parseBikramSambatDate(fiscalYearEndBs) : null;
      if (parsedBs) {
        const endDate = bikramSambatToGregorian(parsedBs);
        return `${endDate.getFullYear()}-${String(endDate.getMonth() + 1).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;
      }
      return billingDetails.periodEnd;
    };
    const fiscalYearEndIso = resolveFiscalYearEndIso();
    const billedItems = items.map((item) => (
      item.validity === 'END_OF_FISCAL_YEAR' && fiscalYearEndIso
        ? { ...item, validUntil: fiscalYearEndIso }
        : item
    ));
    const periodBillingMonths = hasPeriodicBillingRule
      ? Math.max(1, ...items
        .filter((item) => item.ruleId && monthlyPeriodicRuleIds.has(item.ruleId))
        .map((item) => item.billingMonths ?? billingMonths))
      : 0;
    const vat = calculateConfiguredVat({
      items: billedItems,
      subtotal,
      discount,
      enabled: vatSettings.settings?.enabled ?? false,
      rate: vatSettings.settings?.rate ?? 0,
      billingEntityIds: vatSettings.settings?.billingEntityIds ?? [],
    });
    const pendingInput: MembershipBillInput = {
      vehicle: {
        ...selectedVehicle,
        route: vehicleDetails?.Compliance?.RoutePermit?.Route?.trim() ?? '',
      },
      ...(billCreator ? { createdBy: billCreator } : {}),
      details: {
        ...billingDetails,
        billingMonths: periodBillingMonths,
      },
      items: billedItems,
      subtotal,
      discount,
      vatAmount: vat.vatAmount,
      vatRatePct: vat.vatRatePct,
      vatBillingEntityIds: vat.billingEntityIds,
      paymentMethod,
      note,
    };

    setDuplicateCheckError(null);
    setIsCheckingDuplicates(true);

    try {
      const billRecords = await ensureVehicleReceipts({
        vehicleNumber: selectedVehicle.vehicleNumber,
        vehicleId: selectedVehicle.tqmsVehicleId,
      });

      const freshValidityMessages = getValidityOverlapMessages({
        vehicle: selectedVehicle,
        details: billingDetails,
        items: billedItems,
        existingBills: billRecords,
      });
      if (freshValidityMessages.length > 0) {
        const message = freshValidityMessages.join(' ');
        setDuplicateCheckError(message);
        toast({
          title: 'बिल सेभ गर्न मिलेन',
          description: message,
          variant: 'destructive',
        });
        return;
      }

      const duplicateMatches = findDuplicateBillItems(buildBillResourceContent(pendingInput), billRecords);
      if (duplicateMatches.length > 0) {
        setDuplicateMatches(duplicateMatches);
        setPendingSubmit(pendingInput);
        setPendingMappedCategoryId(mappedCategoryId);
        return;
      }

      const vehicleIds = await resolveBillingVehicleIds(pendingInput.vehicle);
      const billInput: MembershipBillInput = (vehicleIds.vehicleResourceId || vehicleIds.cacheId)
        ? { ...pendingInput, vehicle: { ...pendingInput.vehicle, ...vehicleIds } }
        : pendingInput;
      const bill = await createBill.create(billInput);
      const ownersList = extractVehicleOwnersList(
        billInput.vehicle.resourceContent?.Owners ?? billInput.vehicle.resourceContent?.owners,
      );
      if (ownersList.length > 2) {
        const billedIndex = getSelectedOwnerIndex(billInput.vehicle);
        confirmedOwnerByVehicleRef.current.set(buildVehicleIdentityKey(billInput.vehicle), billedIndex);
      }
      setSavedBill(bill);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'भिल जाँच गर्दा समस्या आयो।';
      setDuplicateCheckError(message);
    } finally {
      setIsCheckingDuplicates(false);
    }
  };

  const handleDuplicateConfirmation = async () => {
    if (!pendingSubmit) return;
    if (!isBillingBranchAllowed(pendingSubmit.details.branchId, userAssignedBranchId, authUser?.role)) {
      setDuplicateCheckError('तपाईंलाई तोकिएको शाखाबाट मात्र बिल बनाउन मिल्छ।');
      return;
    }
    if (activeSanghBranch && !vehicleMatchesActiveTenant(pendingSubmit.vehicle, activeSanghBranch)) {
      setDuplicateCheckError(`यो सवारी हालको संघ शाखा (${activeSanghBranch}) मा दर्ता छैन। बिल बनाउन मिल्दैन।`);
      return;
    }
    if (!pendingMappedCategoryId || selectedVehicle?.id !== pendingSubmit.vehicle.id) {
      setDuplicateCheckError('बिलिङ जारी राख्नुअघि चयन गरिएको सवारीको श्रेणी म्यापिङ पुष्टि गर्नुहोस्।');
      return;
    }
    setDuplicateCheckError(null);
    setIsCheckingDuplicates(true);
    try {
      if (!await verifyVehicleCanBeBilled(pendingSubmit.vehicle)) return;
      const freshReceipts = await ensureVehicleReceipts({
        vehicleNumber: pendingSubmit.vehicle.vehicleNumber,
        vehicleId: pendingSubmit.vehicle.tqmsVehicleId,
      });
      const freshValidityMessages = getValidityOverlapMessages({
        vehicle: pendingSubmit.vehicle,
        details: pendingSubmit.details,
        items: pendingSubmit.items,
        existingBills: freshReceipts,
      });
      if (freshValidityMessages.length > 0) {
        const message = freshValidityMessages.join(' ');
        setDuplicateCheckError(message);
        toast({
          title: 'बिल सेभ गर्न मिलेन',
          description: message,
          variant: 'destructive',
        });
        return;
      }
      const vehicleIds = await resolveBillingVehicleIds(pendingSubmit.vehicle);
      const billInput: MembershipBillInput = (vehicleIds.vehicleResourceId || vehicleIds.cacheId)
        ? { ...pendingSubmit, vehicle: { ...pendingSubmit.vehicle, ...vehicleIds } }
        : pendingSubmit;
      const bill = await createBill.create(billInput);
      const ownersList = extractVehicleOwnersList(
        billInput.vehicle.resourceContent?.Owners ?? billInput.vehicle.resourceContent?.owners,
      );
      if (ownersList.length > 2) {
        const billedIndex = getSelectedOwnerIndex(billInput.vehicle);
        confirmedOwnerByVehicleRef.current.set(buildVehicleIdentityKey(billInput.vehicle), billedIndex);
      }
      setSavedBill(bill);
      setDuplicateMatches([]);
      setPendingSubmit(null);
      setPendingMappedCategoryId('');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'बिल सेभ हुन सकेन।';
      setDuplicateCheckError(message);
    } finally {
      setIsCheckingDuplicates(false);
    }
  };



  const handleReconciliationConfirm = async (
    option: ReconciliationOption | null,
    ownerChangeType: OwnerChangeType | null,
    reason: string,
  ) => {
    if (!reconciliationData) return;
    const performedBy = authUser?.name?.trim() || authUser?.email || 'admin';

    try {
      const updatedVehicle = await applyDecision({
        option,
        ownerChangeType,
        reason,
        performedBy,
        billingVehicle: reconciliationData.billingVehicle,
        tqmsVehicle: reconciliationData.tqmsVehicle,
        billingResource: reconciliationData.billingResource,
        diffs: reconciliationData.diffs,
        useV2: isVehicleReconciliationV2Enabled,
        expectedVersion: reconciliationData.v2?.version ?? null,
        tqmsFingerprint: reconciliationData.v2?.tqmsFingerprint ?? null,
      });

      setSelectedVehicle(updatedVehicle);
      setReconciliationData(null);
      triggerOwnerSafeguardIfNeeded(updatedVehicle);
      void invalidateVehicleReconciliationCaches(queryClient);

      toast({
        title: 'सवारी विवरण मेलमिलाप सम्पन्न',
        description: `${updatedVehicle.vehicleNumber} को बिलिङ अगाडि बढाइयो।`,
      });
    } catch (err) {
      if (err instanceof ReconciliationConflictError) {
        if (err.latestEvaluation) {
          const refreshed = mapEvaluateResponseToLookupResult(
            err.latestEvaluation,
            reconciliationData.tqmsVehicle,
          );
          if (refreshed.type === 'RECONCILIATION_REQUIRED') {
            setReconciliationData({
              billingVehicle: refreshed.billingVehicle,
              tqmsVehicle: refreshed.tqmsVehicle,
              billingResource: refreshed.billingResource,
              diffs: refreshed.diffs,
              receipts: reconciliationData.receipts,
              v2: refreshed.v2,
              conflictMessage: err.message,
            });
          } else if (refreshed.type === 'MATCHED') {
            setSelectedVehicle(refreshed.billingVehicle);
            setReconciliationData(null);
          }
        } else {
          const refreshed = await reconcileLookup(reconciliationData.tqmsVehicle.vehicleNumber, {
            useV2: true,
            fallbackSmsPhone: reconciliationData.tqmsVehicle.smsPhone,
          }).catch(() => null);
          if (refreshed?.type === 'RECONCILIATION_REQUIRED') {
            setReconciliationData({
              billingVehicle: refreshed.billingVehicle,
              tqmsVehicle: refreshed.tqmsVehicle,
              billingResource: refreshed.billingResource,
              diffs: refreshed.diffs,
              receipts: reconciliationData.receipts,
              v2: refreshed.v2,
              conflictMessage: err.message,
            });
          } else {
            setReconciliationData((current) => (
              current ? { ...current, conflictMessage: err.message } : current
            ));
          }
        }
        toast({
          title: 'संस्करण विवाद (Version Conflict)',
          description: err.message,
          variant: 'destructive',
        });
        return;
      }

      const msg = err instanceof Error ? err.message : 'निर्णय सुरक्षित गर्न सकिएन।';
      toast({
        title: 'सवारी विवरण अपडेट असफल',
        description: msg,
        variant: 'destructive',
      });
      throw err;
    }
  };

  if (reconciliationData) {
    const canConfirmNumber = reconciliationData.v2?.permissions?.canConfirmNumberChange
      ?? reconciliationData.v2?.canConfirmNumberChange
      ?? canConfirmNumberChange;
    const canReconcile = reconciliationData.v2?.permissions?.canReconcile
      ?? reconciliationData.v2?.canReconcile
      ?? canReconcileVehicle;
    return (
      <VehicleReconciliationView
        billingVehicle={reconciliationData.billingVehicle}
        tqmsVehicle={reconciliationData.tqmsVehicle}
        billingResource={reconciliationData.billingResource}
        diffs={reconciliationData.diffs}
        receipts={reconciliationData.receipts}
        isLoadingReceipts={false}
        receiptsError={null}
        isSubmitting={isSubmittingReconciliation}
        canConfirmNumberChange={canConfirmNumber}
        canReconcile={canReconcile}
        conflictMessage={reconciliationData.conflictMessage}
        onCancel={() => setReconciliationData(null)}
        onConfirm={handleReconciliationConfirm}
      />
    );
  }

  if (savedBill) {
    const settingsLogoUrl = extractResolvedLogoUrl(bootstrap?.settingsResolved);
    return (
      <PrintableBillReceipt
        bill={savedBill}
        branding={resolveBillBranding(
          savedBill,
          billingEntities,
          organization,
          organization.receiptTemplate,
          settingsLogoUrl,
        )}
        branches={organization.branches}
        onBack={() => {
          setSavedBill(null);
          setSelectedVehicle(null);
          setOwnerSelectDialog(null);
          setBillingDetails(null);
          setManualItems([]);
          setItemOverrides({});
          setSelectedItemIds(new Set());
          setDiscount(0);
          setDuplicateMatches([]);
          setPendingSubmit(null);
          setPendingMappedCategoryId('');
          setDuplicateCheckError(null);
        }}
      />
    );
  }

  return (
    <>
      {similarVehicleState ? (
        <SamePhysicalVehicleDialog
          key={`${similarVehicleState.tqmsVehicle.id}-${similarVehicleState.candidate.key}`}
          open
          tqmsVehicle={similarVehicleState.tqmsVehicle}
          candidate={similarVehicleState.candidate}
          isSubmitting={isLinkingSimilarVehicle}
          errorMessage={similarVehicleError}
          onConfirmSameVehicle={async (candidate) => {
            const targetVehicle = similarVehicleState.tqmsVehicle;
            const performedBy = authUser?.name?.trim() || authUser?.email || 'admin';
            setIsLinkingSimilarVehicle(true);
            setSimilarVehicleError(null);
            try {
              if (isVehicleReconciliationV2Enabled && candidate.resourceId) {
                await linkVehicleIdentityV2({
                  useV2: true,
                  existingVehicleResourceId: candidate.resourceId,
                  tqmsVehicle: targetVehicle,
                  performedBy,
                  reason: candidate.reasons.join(', '),
                });
                void invalidateVehicleReconciliationCaches(queryClient);
              } else {
                const existingResource = await findVehicleResource(
                  candidate.vehicleId,
                  candidate.vehicleNumber,
                );
                if (existingResource) {
                  await linkPhysicalVehicleIdentity({
                    tqmsVehicle: targetVehicle,
                    existingResource,
                    performedBy,
                    reason: candidate.reasons.join(', '),
                  });
                  void invalidateVehicleReconciliationCaches(queryClient);
                }
              }
              if (candidate.isBlacklisted) {
                setLinkedBlacklistedKeys((current) => (
                  new Set(current).add(buildVehicleIdentityKey(targetVehicle))
                ));
                toast({
                  title: 'कालोसूची सवारी लिंक भयो',
                  description: 'यो सवारी कालोसूचीमा लिंक गरियो। यसका लागि बिल बनाउन मिल्दैन।',
                  variant: 'destructive',
                });
              } else {
                triggerOwnerSafeguardIfNeeded(targetVehicle);
              }
              setSimilarVehicleState(null);
            } catch (error) {
              setSimilarVehicleError(
                error instanceof Error ? error.message : 'सवारी पहिचान लिंक गर्न सकिएन।',
              );
            } finally {
              setIsLinkingSimilarVehicle(false);
            }
          }}
          onConfirmDifferentVehicle={(candidate) => {
            const targetVehicle = similarVehicleState.tqmsVehicle;
            setVerifiedDistinctKeys((current) => (
              new Set(current).add(buildVerifiedDistinctKey(targetVehicle, candidate.key))
            ));
            if (isVehicleReconciliationV2Enabled && (candidate.resourceId || candidate.vehicleId)) {
              void markVehicleDistinctV2({
                useV2: true,
                sourceVehicleResourceId: candidate.resourceId || candidate.vehicleId,
                tqmsVehicleId: targetVehicle.tqmsVehicleId,
                vehicleNumber: targetVehicle.vehicleNumber,
              }).catch(() => undefined);
            }
            setSimilarVehicleError(null);
            setSimilarVehicleState(null);
            triggerOwnerSafeguardIfNeeded(targetVehicle);
          }}
          onCancel={() => {
            if (!isLinkingSimilarVehicle) {
              handleClearVehicleSelection();
            }
          }}
        />
      ) : null}
      {selectedVehicle && ownerSelectDialog ? (
        <VehicleOwnerSelectDialog
          key={`${selectedVehicle.id}-${ownerSelectDialog.mode}-${ownerSelectDialog.selectedIndex}`}
          open
          vehicle={selectedVehicle}
          owners={extractVehicleOwnersList(
            selectedVehicle.resourceContent?.Owners ?? selectedVehicle.resourceContent?.owners,
          )}
          initialSelectedIndex={ownerSelectDialog.selectedIndex}
          isInitialSafeguard={ownerSelectDialog.mode === 'initial'}
          onConfirm={(selectedIndex) => {
            const key = buildVehicleIdentityKey(selectedVehicle);
            confirmedOwnerByVehicleRef.current.set(key, selectedIndex);
            manuallyConfirmedOwnerRef.current.add(key);
            setSelectedVehicle((current) => (
              current ? applySelectedDhaniOwner(current, selectedIndex) : current
            ));
            setOwnerSelectDialog(null);
          }}
          onCancel={() => {
            const wasInitial = ownerSelectDialog.mode === 'initial';
            setOwnerSelectDialog(null);
            if (wasInitial) handleClearVehicleSelection();
          }}
        />
      ) : null}
      <DuplicateBillWarningDialog
        open={duplicateMatches.length > 0}
        matches={duplicateMatches}
        isSubmitting={isCheckingDuplicates}
        onCancel={() => {
          setDuplicateMatches([]);
          setPendingSubmit(null);
          setPendingMappedCategoryId('');
          setDuplicateCheckError(null);
        }}
        onConfirm={() => {
          void handleDuplicateConfirmation();
        }}
      />
      <section className="w-full space-y-1 pb-1">
        <BillingHeader
          selectedVehicle={selectedVehicle}
          onSelectVehicle={handleSelectVehicle}
          onClearSelection={handleClearVehicleSelection}
          onSmsPhoneChange={handleSmsPhoneChange}
          onManagementTagsChange={handleManagementTagsChange}
          onVehicleVersionSync={handleVehicleVersionSync}
          onVehicleResourceStatusChange={handleVehicleResourceStatusChange}
          onOpenOwnerSelect={selectedVehicle && requiresDhaniOwnerSelection(
            selectedVehicle.resourceContent?.Owners ?? selectedVehicle.resourceContent?.owners,
          ) ? () => {
            setOwnerSelectDialog({
              mode: 'change',
              selectedIndex: getSelectedOwnerIndex(selectedVehicle),
            });
          } : undefined}
          loadReceipts={(vehicle, alternate) => ensureVehicleReceipts(
            vehicle
              ? {
                  vehicleNumber: vehicle.vehicleNumber,
                  vehicleId: vehicle.tqmsVehicleId,
                  ...(alternate?.vehicleNumber ? { alternateVehicleNumbers: [alternate.vehicleNumber] } : {}),
                  ...(alternate?.vehicleId ? { alternateVehicleIds: [alternate.vehicleId] } : {}),
                }
              : selectedVehicle
                ? { vehicleNumber: selectedVehicle.vehicleNumber, vehicleId: selectedVehicle.tqmsVehicleId }
                : null,
          )}
          onReconciliationRequired={setReconciliationData}
        />

        {selectedVehicle && (
          <VehicleCategoryMappingGate key={selectedVehicle.id} vehicle={selectedVehicle}>
            {(mappedCategoryId) => {
              const summary = computeWorkspaceBillingSummary({
                vehicle: selectedVehicle,
                mappedCategoryId,
                fiscalYear,
                billingMonths,
                discount,
                billingDetails,
                allFeeHeads: billingRules.config.feeHeads,
                allRules: billingRules.config.rules,
                billingEntities,
                manualItems,
                itemOverrides,
                selectedItemIds,
                suppressedLinkedItemIds,
                existingBills,
                linkedFeeRuleSettings: linkedFeeRuleSettings.settings,
                vatSettings: vatSettings.settings,
                isLoadingRules,
                isLoadingLinkedFeeRules: linkedFeeRuleSettings.isLoading,
                linkedFeeRulesError: linkedFeeRuleSettings.error,
                isLoadingVatSettings: vatSettings.isLoading,
                vatSettingsError: vatSettings.error,
                isCheckingBlacklist: isLoadingBlacklist,
                blacklistError,
                isBlacklisted: selectedVehicleIsBlacklisted,
                activeSanghBranch,
              });

              const validityOverlapMessages = getValidityOverlapMessages({
                vehicle: selectedVehicle,
                details: billingDetails,
                items: summary.includedItems,
                existingBills,
              });
              const effectiveSummary = validityOverlapMessages.length > 0
                ? {
                    ...summary,
                    saveValidationMessages: [
                      ...summary.saveValidationMessages,
                      ...validityOverlapMessages,
                    ],
                  }
                : summary;

              return (
                <BillingCheckoutPanel
                  selectedVehicle={selectedVehicle}
                  mappedCategoryId={mappedCategoryId}
                  summary={effectiveSummary}
                  availableFiscalYears={availableFiscalYears}
                  fiscalYear={fiscalYear}
                  isLoadingBillingRules={isLoadingRules}
                  billingRulesError={billingRulesError}
                  billingMonths={billingMonths}
                  allowManualAmountOverride={billingDetails?.allowManualReceiptAmountOverride ?? false}
                  billingEntities={billingEntities}
                  discount={discount}
                  vatEnabled={vatSettings.settings?.enabled === true}
                  isSavingBill={createBill.isSaving}
                  isCheckingDuplicates={isCheckingDuplicates}
                  isLoadingExistingBills={isLoadingExistingBills}
                  disableSubmit={validityOverlapMessages.length > 0}
                  saveError={createBill.error ?? duplicateCheckError ?? (validityOverlapMessages.length > 0 ? validityOverlapMessages.join(' ') : null)}
                  selectedVehicleIsBlacklisted={selectedVehicleIsBlacklisted}
                  blacklistError={blacklistError}
                  assignedBranchId={restrictedAssignedBranchId}
                  defaultBranchId={userAssignedBranchId || undefined}
                  userRole={authUser?.role}
                  existingBills={existingBills}
                  existingBillsError={existingBillsError}
                  downloadingReceiptId={downloadingReceiptId}
                  onFiscalYearChange={handleFiscalYearChange}
                  onBillingMonthsChange={setBillingMonths}
                  onReloadBillingRules={reloadBillingRules}
                  onBillingDetailsChange={handleBillingDetailsChange}
                  onUpdateItem={updateItem}
                  onSelectItemForReceipt={selectItemForReceipt}
                  onDeselectItemFromReceipt={deselectItemFromReceipt}
                  onAddManualItem={addManualItem}
                  onDeleteManualItem={deleteManualItem}
                  onDiscountChange={setDiscount}
                  onSaveBill={(paymentMethod, note) => void handleSaveBill(
                    summary.includedItems,
                    summary.subtotal,
                    paymentMethod,
                    note,
                    summary.hasPeriodicBillingRule,
                    summary.monthlyPeriodicRuleIds,
                    summary.ruleAmounts,
                    mappedCategoryId,
                  )}
                  onReloadBills={handleReloadBills}
                  onDownloadReceipt={handleDownloadReceipt}
                />
              );
            }}
          </VehicleCategoryMappingGate>
        )}
      </section>
    </>
  );
}
