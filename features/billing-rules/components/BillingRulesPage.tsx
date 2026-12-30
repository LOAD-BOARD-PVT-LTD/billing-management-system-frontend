'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Plus, RefreshCw } from 'lucide-react';

import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/components/ui/use-toast';
import { useBillingEntities } from '@/features/administration/billing-entities/hooks/useBillingEntities';
import { BillingRuleForm } from '@/features/billing-rules/components/BillingRuleForm';
import { BillingRulesDialogs } from '@/features/billing-rules/components/BillingRulesDialogs';
import { BillingRulesFilterBar } from '@/features/billing-rules/components/BillingRulesFilterBar';
import type { VehicleRuleSubmission } from '@/features/billing-rules/components/VehicleTypeRuleMatrix';
import { BillingRulesTable } from '@/features/billing-rules/components/BillingRulesTable';
import { FeeHeadManager } from '@/features/billing-rules/components/configuration/FeeHeadManager';
import { useBillingRuleConfig } from '@/features/billing-rules/hooks/useBillingRuleConfig';
import type { BillingRule, FeeHead, Frequency, RuleStatus, Scope } from '@/features/billing-rules/model/types';
import {
  findCrossScopeFeeHeadRule,
  findDuplicateRule,
} from '@/features/billing-rules/schemas/billingRuleSchema';
import { buildFiscalYearIdentityResolver, normalizeFiscalYear } from '@/features/billing-rules/utils/fee-head-name-validation';
import { appendNewRuleFeeHeadsToDisplayOrder } from '@/features/billing-rules/utils/fee-head-order';
import { filterBillingRules, groupVehicleTypeRules, sortBillingRules, type BillingRuleSortColumn } from '@/features/billing-rules/utils/rule-grouping';
import { resolveActiveEditingRule, type RetainedEditingRule } from '@/features/billing-rules/utils/vehicle-rule-edit-state';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { useTranslations } from '@/utils/translations';
import { useVehicleTypes } from '@/features/vehicle/type/hooks/useVehicleTypes';
import { useRouter } from 'next/navigation';


type BillingRulesPageProps = {
  editRuleId?: string;
};

export function BillingRulesPage({ editRuleId }: BillingRulesPageProps) {
  const router = useRouter();
  const {
    config,
    isLoading,
    isFetching,
    hasLoaded,
    isSaving,
    loadError,
    reload,
    save,
    addFeeHead,
    updateFeeHead,
  } = useBillingRuleConfig();
  const { t } = useTranslations();
  const {
    records: billingEntities,
    isLoading: isLoadingBillingEntities,
    isFetching: isFetchingBillingEntities,
    error: billingEntitiesError,
    reload: reloadBillingEntities,
  } = useBillingEntities();
  const {
    records: vehicleCategories,
    isFetching: isFetchingVehicleTypes,
    error: vehicleError,
    reload: reloadVehicleTypes,
  } = useVehicleTypes();
  const { toast } = useToast();
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);
  const isRefreshing = isManualRefreshing || isFetching || isFetchingBillingEntities || isFetchingVehicleTypes;

  const handleRefresh = async () => {
    if (isRefreshing) return;
    setIsManualRefreshing(true);
    try {
      const [rulesRes, entitiesRes, vehiclesRes] = await Promise.all([
        reload(),
        reloadBillingEntities(),
        reloadVehicleTypes(),
      ]);
      const refreshError = rulesRes.error ?? entitiesRes.error ?? vehiclesRes.error;
      if (refreshError) {
        toast({
          title: 'बिलिङ नियम ताजा गर्न सकिएन',
          description: refreshError instanceof Error ? refreshError.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
          variant: 'destructive',
        });
      } else {
        toast({ title: 'बिलिङ नियम सूची अद्यावधिक भयो' });
      }
    } catch (refreshError) {
      toast({
        title: 'बिलिङ नियम ताजा गर्न सकिएन',
        description: refreshError instanceof Error ? refreshError.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    } finally {
      setIsManualRefreshing(false);
    }
  };

  const [scope, setScope] = useState<Scope>('VEHICLE_TYPE');
  const [fiscalYearChoice, setFiscalYearChoice] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [feeHeadChoice, setFeeHeadChoice] = useState<string | null>(null);
  const [vehicleCategoryFilter, setVehicleCategoryFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [frequencyFilter, setFrequencyFilter] = useState<Frequency | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<RuleStatus | 'all'>('all');
  const [sortColumn, setSortColumn] = useState<BillingRuleSortColumn>('feeHead');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc' | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [createRuleScope, setCreateRuleScope] = useState<Scope>('VEHICLE_TYPE');
  const [viewingRuleSelection, setViewingRuleSelection] = useState<{
    rule: BillingRule;
    billingEntityIds?: string[];
  } | null>(null);
  const [statusRule, setStatusRule] = useState<BillingRule | null>(null);
  const [deletingRule, setDeletingRule] = useState<BillingRule | null>(null);
  const [retainedEditingRule, setRetainedEditingRule] = useState<RetainedEditingRule | null>(null);
  const [isClosingEditRoute, setIsClosingEditRoute] = useState(false);

  const { normalizedEditRuleId, editingRule } = resolveActiveEditingRule({
    editRuleId,
    rules: config.rules,
    retainedRule: retainedEditingRule,
  });
  const isRuleEditorOpen = Boolean(normalizedEditRuleId) || ruleEditorOpen;

  const availableFiscalYears = config.fiscalYears;
  const defaultFiscalYear = availableFiscalYears.find((year) => year.status === 'ACTIVE' && year.isDefault)
    ?? availableFiscalYears.find((year) => year.status === 'ACTIVE')
    ?? availableFiscalYears[0];
  const fiscalYearFilter = fiscalYearChoice === 'all' || availableFiscalYears.some((year) => year.id === fiscalYearChoice)
    ? fiscalYearChoice ?? defaultFiscalYear?.id ?? 'all'
    : defaultFiscalYear?.id ?? 'all';
  const feeHeadFilter = feeHeadChoice ?? 'all';
  const vehicleCategoryIds = vehicleCategories.map((category) => category.id);
  const activeVehicleCategoryFilter = vehicleCategoryIds.includes(vehicleCategoryFilter) ? vehicleCategoryFilter : 'all';
  const hasSearch = search.trim().length > 0;
  const contextRules = config.rules.filter((rule) => fiscalYearFilter === 'all' || rule.fiscalYear === fiscalYearFilter);
  const contextVehicleGroups = groupVehicleTypeRules(contextRules.filter((rule) =>
    rule.scope === 'VEHICLE_TYPE' && rule.status === 'ACTIVE',
  ));
  const contextCommonRules = contextRules.filter((rule) => rule.scope === 'COMMON');
  const vehicleTypeFeeHeadIds = Array.from(new Set(
    config.rules
      .filter((rule) => rule.scope === 'VEHICLE_TYPE'
        && rule.status === 'ACTIVE'
        && (fiscalYearFilter === 'all' || rule.fiscalYear === fiscalYearFilter))
      .map((rule) => rule.feeHeadId),
  ));
  const totalRules = contextVehicleGroups.length + contextCommonRules.length;
  const vehicleTypeRules = contextVehicleGroups.length;
  const commonRules = contextCommonRules.length;
  const activeRules = contextVehicleGroups.filter((group) => group.every((rule) => rule.status === 'ACTIVE')).length
    + contextCommonRules.filter((rule) => rule.status === 'ACTIVE').length;

  const rulesForDisplay = config.rules.filter((rule) =>
    scope !== 'VEHICLE_TYPE' || rule.status === 'ACTIVE',
  );
  const filteredRules = useMemo(() => filterBillingRules(rulesForDisplay, config, {
    scope,
    fiscalYear: fiscalYearFilter,
    feeHeadId: scope === 'VEHICLE_TYPE' ? 'all' : feeHeadFilter,
    vehicleCategoryId: scope === 'VEHICLE_TYPE' ? activeVehicleCategoryFilter : 'all',
    billingEntityId: entityFilter,
    frequency: frequencyFilter,
    status: statusFilter,
    search,
  }, vehicleCategories, billingEntities), [
    rulesForDisplay,
    config,
    scope,
    fiscalYearFilter,
    feeHeadFilter,
    activeVehicleCategoryFilter,
    entityFilter,
    frequencyFilter,
    statusFilter,
    search,
    vehicleCategories,
    billingEntities,
  ]);

  const sortedRules = useMemo(() => sortBillingRules(filteredRules, config, {
    column: sortColumn,
    direction: sortDirection,
  }, vehicleCategories), [filteredRules, config, sortColumn, sortDirection, vehicleCategories]);

  const vehicleRuleGroups = useMemo(() => groupVehicleTypeRules(sortedRules), [sortedRules]);
  const pageCount = Math.max(1, Math.ceil((scope === 'VEHICLE_TYPE' ? vehicleRuleGroups.length : sortedRules.length) / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageRules = scope === 'VEHICLE_TYPE'
    ? vehicleRuleGroups.slice((currentPage - 1) * pageSize, currentPage * pageSize).flat()
    : sortedRules.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const pageTotal = scope === 'VEHICLE_TYPE' ? vehicleRuleGroups.length : sortedRules.length;
  const resetFilters = () => {
    setSearch('');
    setFeeHeadChoice(null);
    setVehicleCategoryFilter('all');
    setEntityFilter('all');
    setFrequencyFilter('all');
    setStatusFilter('all');
    setPage(1);
  };

  const openCreateDialog = () => {
    setCreateRuleScope(scope);
    setRuleEditorOpen(true);
  };

  const openEditDialog = (rule: BillingRule) => {
    router.push(`/dashboard/billing-rules/${encodeURIComponent(rule.id)}/edit`);
  };

  const resolveFiscalYearIdentity = buildFiscalYearIdentityResolver(config.fiscalYears);

  const handleSaveRule = async (rule: BillingRule, feeHead: FeeHead) => {
    const billingEntity = billingEntities.find((entity) => entity.id === rule.billingEntityId);
    const existingRule = config.rules.find((item) =>
      item.id === rule.id && item.billingEntityId === rule.billingEntityId,
    );
    if (!billingEntity && !existingRule) {
      toast({
        title: 'Billing Entity चयन आवश्यक छ',
        description: billingEntitiesError ?? 'नियम सुरक्षित गर्न सक्रिय Billing Entity पुनः चयन गर्नुहोस्।',
        variant: 'destructive',
      });
      return;
    }

    const ruleWithEntity: BillingRule = {
      ...rule,
      billingEntityId: billingEntity?.id ?? existingRule?.billingEntityId ?? null,
    };
    if (findCrossScopeFeeHeadRule(config.rules, ruleWithEntity, resolveFiscalYearIdentity)) {
      toast({
        title: 'शुल्क शीर्षक द्वन्द्व',
        description: `"${feeHead.name}" शुल्क शीर्षकलाई Common र Vehicle Type दुवै Billing Rule मा प्रयोग गर्न मिल्दैन।`,
        variant: 'destructive',
      });
      return;
    }
    if (findDuplicateRule(config.rules, ruleWithEntity, resolveFiscalYearIdentity)) {
      toast({
        title: 'यस्तै बिलिङ नियम पहिले नै छ',
        description: `"${feeHead.name}" का लागि समान विवरण भएको बिलिङ नियम सुरक्षित गर्न सकिँदैन।`,
        variant: 'destructive',
      });
      return;
    }
    const updatedFeeHeads = [
      ...config.feeHeads.filter((item) => item.id !== feeHead.id),
      feeHead,
    ];
    const updatedRules = [
      ...config.rules.filter((item) => item.id !== ruleWithEntity.id),
      ruleWithEntity,
    ];
    const nextConfig = {
      ...config,
      feeHeads: appendNewRuleFeeHeadsToDisplayOrder(
        updatedFeeHeads,
        config.rules,
        updatedRules,
        resolveFiscalYearIdentity,
      ),
      rules: updatedRules,
    };
    try {
      if (normalizedEditRuleId && editingRule) {
        setRetainedEditingRule({ editRuleId: normalizedEditRuleId, rule: editingRule });
      }
      await save(nextConfig);
      toast({
        title: editingRule ? 'बिलिङ नियम परिवर्तन सुरक्षित भयो' : 'बिलिङ नियम सिर्जना भयो',
        description: `${feeHead.name} सफलतापूर्वक सुरक्षित भयो।`,
      });
      closeRuleEditor();
    } catch (saveError) {
      setRetainedEditingRule(null);
      setIsClosingEditRoute(false);
      toast({
        title: 'बिलिङ नियम सुरक्षित हुन सकेन',
        description: saveError instanceof Error ? saveError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleSaveCommonRules = async (items: Array<{ rule: BillingRule; feeHead: FeeHead }>) => {
    const rules = [...config.rules];
    for (const { rule, feeHead } of items) {
      if (!billingEntities.some((entity) => entity.id === rule.billingEntityId)) {
        toast({
          title: 'Billing Entity चयन आवश्यक छ',
          description: billingEntitiesError ?? 'हरेक Common Rule का लागि Billing Entity छान्नुहोस्।',
          variant: 'destructive',
        });
        return;
      }
      if (findCrossScopeFeeHeadRule(rules, rule, resolveFiscalYearIdentity)) {
        const feeHeadName = config.feeHeads.find((item) => item.id === rule.feeHeadId)?.name ?? feeHead.name;
        toast({
          title: 'शुल्क शीर्षक द्वन्द्व',
          description: `"${feeHeadName}" शुल्क शीर्षकलाई Common र Vehicle Type दुवै Billing Rule मा प्रयोग गर्न मिल्दैन।`,
          variant: 'destructive',
        });
        return;
      }
      if (findDuplicateRule(rules, rule, resolveFiscalYearIdentity)) {
        const feeHeadName = config.feeHeads.find((item) => item.id === rule.feeHeadId)?.name ?? feeHead.name;
        toast({
          title: 'यस्तै Common Rule पहिले नै छ',
          description: `${feeHeadName} का लागि समान विवरण भएको नियम सुरक्षित गर्न सकिँदैन।`,
          variant: 'destructive',
        });
        return;
      }
      rules.push(rule);
    }

    const feeHeadsById = new Map(config.feeHeads.map((feeHead) => [feeHead.id, feeHead]));
    for (const { feeHead } of items) {
      if (!feeHeadsById.has(feeHead.id)) {
        feeHeadsById.set(feeHead.id, feeHead);
      }
    }

    try {
      await save({
        ...config,
        feeHeads: appendNewRuleFeeHeadsToDisplayOrder(
          Array.from(feeHeadsById.values()),
          config.rules,
          rules,
          resolveFiscalYearIdentity,
        ),
        rules,
      });
      toast({
        title: 'Common Rules सिर्जना भए',
        description: `${items.length} वटा नियम सफलतापूर्वक सुरक्षित भए।`,
      });
      closeRuleEditor();
    } catch (saveError) {
      toast({
        title: 'Common Rules सुरक्षित हुन सकेनन्',
        description: saveError instanceof Error ? saveError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleSaveVehicleRules = async ({
    fiscalYear,
    editingVehicleCategoryId,
    entries,
  }: VehicleRuleSubmission) => {
    const invalidEntry = entries.find((entry) =>
      !billingEntities.some((entity) => entity.id === entry.rule.billingEntityId),
    );
    if (invalidEntry) {
      toast({
        title: 'Billing Entity चयन आवश्यक छ',
        description: billingEntitiesError ?? `${invalidEntry.feeHead.name} शुल्क शीर्षकका लागि उपलब्ध Billing Entity छान्नुहोस्।`,
        variant: 'destructive',
      });
      return;
    }

    const feeHeadsById = new Map(config.feeHeads.map((feeHead) => [feeHead.id, feeHead]));
    for (const { feeHead } of entries) feeHeadsById.set(feeHead.id, feeHead);
    const rulesById = new Map(config.rules.map((rule) => [rule.id, rule]));
    for (const { rule } of entries) rulesById.set(rule.id, rule);
    const submittedRuleIds = new Set(entries.map(({ rule }) => rule.id));
    const normalizedSubmissionFiscalYear = normalizeFiscalYear(fiscalYear, resolveFiscalYearIdentity);
    for (const rule of config.rules) {
      if (rule.scope === 'VEHICLE_TYPE'
        && normalizeFiscalYear(rule.fiscalYear, resolveFiscalYearIdentity) === normalizedSubmissionFiscalYear
        && editingVehicleCategoryId
        && rule.vehicleCategoryId === editingVehicleCategoryId
        && !submittedRuleIds.has(rule.id)) {
        rulesById.delete(rule.id);
      }
    }

    const nextRules = Array.from(rulesById.values());

    try {
      if (normalizedEditRuleId && editingRule) {
        setRetainedEditingRule({ editRuleId: normalizedEditRuleId, rule: editingRule });
      }
      await save({
        ...config,
        feeHeads: appendNewRuleFeeHeadsToDisplayOrder(
          Array.from(feeHeadsById.values()),
          config.rules,
          nextRules,
          resolveFiscalYearIdentity,
        ),
        rules: nextRules,
      });
      toast({
        title: editingRule ? 'बिलिङ नियम परिवर्तन सुरक्षित भयो' : 'बिलिङ नियम सिर्जना भयो',
        description: entries.length > 0
          ? `${entries.length} सवारी शुल्क नियम सुरक्षित भयो।`
          : 'खाली रकम भएका सवारी शुल्क नियम हटाइयो।',
      });
      closeRuleEditor();
    } catch (saveError) {
      setRetainedEditingRule(null);
      setIsClosingEditRoute(false);
      toast({
        title: 'बिलिङ नियम सुरक्षित हुन सकेन',
        description: saveError instanceof Error ? saveError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const handleBillingEntityChange = async (rule: BillingRule, billingEntityId: string) => {
    const billingEntity = billingEntities.find((entity) => entity.id === billingEntityId);
    if (!billingEntity) {
      toast({
        title: 'Billing Entity भेटिएन',
        description: 'कृपया सूचीबाट उपलब्ध संस्था चयन गर्नुहोस्।',
        variant: 'destructive',
      });
      return;
    }

    const updatedRule = { ...rule, billingEntityId: billingEntity.id };
    if (findDuplicateRule(config.rules, updatedRule, resolveFiscalYearIdentity)) {
      const feeHeadName = config.feeHeads.find((item) => item.id === rule.feeHeadId)?.name ?? rule.feeHeadId;
      toast({
        title: 'यस्तै बिलिङ नियम पहिले नै छ',
        description: `"${feeHeadName}" र "${billingEntity.entity}" का लागि समान विवरण भएको नियम पहिले नै छ।`,
        variant: 'destructive',
      });
      return;
    }
    const nextConfig = {
      ...config,
      rules: config.rules.map((item) => item.id === rule.id ? updatedRule : item),
    };

    try {
      await save(nextConfig);
      toast({
        title: 'Billing Entity अद्यावधिक भयो',
        description: `${billingEntity.entity} नियममा सुरक्षित भयो।`,
      });
    } catch (saveError) {
      toast({
        title: 'Billing Entity अद्यावधिक हुन सकेन',
        description: saveError instanceof Error ? saveError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
    }
  };

  const closeRuleEditor = () => {
    if (normalizedEditRuleId) {
      setIsClosingEditRoute(true);
      router.replace('/dashboard/billing-rules');
      return;
    }
    setRuleEditorOpen(false);
  };

  const handleToggleStatus = async () => {
    if (!statusRule) return;
    const nextStatus: RuleStatus = statusRule.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    const updatedRule = { ...statusRule, status: nextStatus };
    const updatedRules = [updatedRule];
    if (findCrossScopeFeeHeadRule(config.rules, updatedRule, resolveFiscalYearIdentity)) {
      const feeHeadName = config.feeHeads.find((item) => item.id === statusRule.feeHeadId)?.name ?? statusRule.feeHeadId;
      toast({
        title: 'नियम सक्रिय गर्न सकिएन',
        description: `"${feeHeadName}" शुल्क शीर्षकलाई Common र Vehicle Type दुवै Billing Rule मा प्रयोग गर्न मिल्दैन।`,
        variant: 'destructive',
      });
      setStatusRule(null);
      return;
    }
    const duplicate = updatedRules.find((rule) => findDuplicateRule(config.rules, rule, resolveFiscalYearIdentity));
    if (duplicate) {
      toast({
        title: 'नियम सक्रिय गर्न सकिएन',
        description: 'यस्तै सक्रिय नियम पहिले नै छ। सक्रिय गर्नुअघि अर्को नियम निष्क्रिय गर्नुहोस्।',
        variant: 'destructive',
      });
      setStatusRule(null);
      return;
    }
    const nextConfig = {
      ...config,
      rules: config.rules.map((rule) => updatedRules.find((updated) => updated.id === rule.id) ?? rule),
    };
    try {
      await save(nextConfig);
      toast({
        title: nextStatus === 'ACTIVE' ? 'नियम सक्रिय गरियो' : 'नियम निष्क्रिय गरियो',
        description: 'नियमको इतिहास सुरक्षित राखिएको छ।',
      });
      setStatusRule(null);
    } catch (toggleError) {
      toast({
        title: 'नियमको स्थिति परिवर्तन गर्न सकिएन',
        description: toggleError instanceof Error ? toggleError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
        variant: 'destructive',
      });
      setStatusRule(null);
    }
  };

  const handleDeleteVehicleRule = async () => {
    if (!deletingRule || deletingRule.scope !== 'VEHICLE_TYPE') return;
    const nextConfig = {
      ...config,
      rules: config.rules.filter((rule) => rule.id !== deletingRule.id),
    };
    await save(nextConfig);
    const feeHeadName = config.feeHeads.find((feeHead) => feeHead.id === deletingRule.feeHeadId)?.name
      ?? deletingRule.feeHeadId;
    const vehicleCategoryName = vehicleCategories.find((category) => category.id === deletingRule.vehicleCategoryId)?.category
      ?? deletingRule.vehicleCategoryId
      ?? '';
    toast({
      title: 'सवारी प्रकारको नियम हटाइयो',
      description: `${feeHeadName} को ${vehicleCategoryName} सवारी प्रकारसँगको शुल्क नियम हटाइयो। शुल्क शीर्षक सुरक्षित छ।`,
    });
    setDeletingRule(null);
  };

  const handleSortChange = (column: BillingRuleSortColumn, direction: 'asc' | 'desc' | null) => {
    setSortColumn(column);
    setSortDirection(direction);
  };

  const handleUpdatePolicy = (rule: BillingRule) => {
    const feeHeadName = config.feeHeads.find((item) => item.id === rule.feeHeadId)?.name ?? rule.feeHeadId;
    toast({
      title: 'पॉलिसी अपडेट',
      description: `${feeHeadName} को पॉलिसी अपडेट इन्टरफेस आगामी विकासको लागि तयार गरिएको छ।`,
    });
  };

  const summaryCards = [
    { label: 'कुल नियमहरू', value: totalRules, accent: 'text-foreground' },
    { label: 'सवारी प्रकारका नियम', value: vehicleTypeRules, accent: 'text-primary' },
    { label: 'साझा नियम', value: commonRules, accent: 'text-amber-600' },
    { label: 'सक्रिय नियम', value: activeRules, accent: 'text-emerald-600' },
  ];

  const tableEmptyState = hasSearch
    ? {
        title: 'खोजिएका नियम भेटिएनन्',
        description: 'खोजिएको मापदण्डसँग मिल्ने नियमहरू छैनन्। अर्को खोज वा फिल्टर प्रयोग गर्नुहोस्।',
      }
    : totalRules === 0
      ? {
          title: 'बिलिङ नियम खाली छ',
          description: 'पहिलो बिलिङ नियम बनाउन “नयाँ नियम थप्नुहोस्” चयन गर्नुहोस्।',
        }
    : {
        title: scope === 'VEHICLE_TYPE' ? 'सवारी प्रकारका नियम भेटिएनन्' : 'साझा नियम भेटिएनन्',
        description: 'फिल्टर परिवर्तन गर्नुहोस् वा नयाँ बिलिङ नियम थप्नुहोस्।',
      };

  return (
    <div className="mx-auto max-w-7xl space-y-5 pb-10">
      <header className="flex flex-col gap-4 border-b border-border/70 pb-5 md:flex-row md:items-end md:justify-between">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold text-foreground">Billing Rules</h1>
          <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
            आर्थिक वर्ष, शुल्क शीर्षक, सवारी प्रकार र Billing Entity अनुसार लागु हुने शुल्क नियमहरू व्यवस्थापन गर्नुहोस्।
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-end md:items-end">
          <div className="w-full space-y-2 sm:max-w-xs">
            <label className="text-sm font-medium text-foreground" htmlFor="billing-rules-fiscal-year">आर्थिक वर्ष</label>
            <Select value={fiscalYearFilter} onValueChange={(value) => {
              setFiscalYearChoice(value);
              setFeeHeadChoice(null);
              setPage(1);
            }}>
              <SelectTrigger id="billing-rules-fiscal-year" aria-label={t('forms.selectFiscalYear')}>
                <SelectValue placeholder={t('forms.selectFiscalYear')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('filters.allFiscalYears')}</SelectItem>
                {availableFiscalYears.map((year) => (
                  <SelectItem key={year.id} value={year.id}>
                    {formatFiscalYearForDisplay(year.code ?? year.name)}{year.isDefault ? ' · चालु' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRefresh()}
              disabled={isRefreshing}
              className="gap-2 shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              ताजा गर्नुहोस्
            </Button>
            {!isRuleEditorOpen ? (
              <Button type="button" onClick={openCreateDialog} disabled={!hasLoaded} leftIcon={<Plus className="h-4 w-4" />} className="shrink-0">
                नयाँ नियम थप्नुहोस्
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      <div className="flex items-start gap-3 rounded-lg border border-primary/15 bg-primary/[0.035] px-4 py-3.5">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-sm leading-relaxed text-muted-foreground">
          बिलिङ नियमहरू परिवर्तन गर्न सकिन्छ। नयाँ परिवर्तन भविष्यका बिलिङमा लागू हुनेछ। अघिल्लो आर्थिक वर्षका नियमहरू इतिहास तथा अडिटका लागि सुरक्षित राख्नुहोस्।
        </p>
      </div>

      {vehicleError ? (
        <div className="rounded-md border border-warning/30 bg-warning/5 px-3 py-2 text-sm text-foreground" role="status">
          सवारी प्रकारको सूची लोड भएन। साझा नियमहरू उपलब्ध छन्; सवारी नियमका लागि सूची फेरि लोड गर्नुहोस्।
        </div>
      ) : null}

      {isRuleEditorOpen ? (
        <section className="space-y-5 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-6" aria-label="बिलिङ नियम सम्पादन">
          <div>
            <h2 className="text-xl font-semibold text-foreground">{normalizedEditRuleId || editingRule ? 'बिलिङ नियम सम्पादन' : 'नयाँ बिलिङ नियम'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {normalizedEditRuleId || editingRule ? 'नियमका विवरण परिवर्तन गरी सुरक्षित गर्नुहोस्।' : 'नयाँ Common Rule वा Vehicle Type Rule तयार गर्नुहोस्।'}
            </p>
          </div>
          {normalizedEditRuleId && loadError ? (
            <ErrorState
              title="बिलिङ नियम लोड हुन सकेन"
              description={loadError}
              retryLabel="फेरि प्रयास गर्नुहोस्"
              onRetry={() => void reload()}
            />
          ) : normalizedEditRuleId && !hasLoaded ? (
            <p role="status" className="text-sm text-muted-foreground">बिलिङ नियम लोड हुँदैछ...</p>
          ) : normalizedEditRuleId && !editingRule && !isSaving && !isClosingEditRoute ? (
            <ErrorState
              title="बिलिङ नियम भेटिएन"
              description="यो नियम हटाइएको वा उपलब्ध नभएको हुन सक्छ।"
              retryLabel="फेरि प्रयास गर्नुहोस्"
              onRetry={() => void reload()}
            />
          ) : (
            <BillingRuleForm
              key={editingRule?.id ?? `new-${createRuleScope}`}
              initialRule={editingRule}
              initialRules={config.rules.filter((rule) => rule.scope === 'VEHICLE_TYPE')}
              config={config}
              vehicleCategories={vehicleCategories}
              billingEntities={billingEntities}
              isLoadingBillingEntities={isLoadingBillingEntities}
              billingEntitiesError={billingEntitiesError}
              onReloadBillingEntities={() => void reloadBillingEntities()}
              currentFiscalYear={editingRule?.fiscalYear ?? fiscalYearFilter}
              currentScope={editingRule?.scope ?? createRuleScope}
              isSaving={isSaving || isClosingEditRoute}
              onCancel={closeRuleEditor}
              onSubmit={handleSaveRule}
              onSubmitCommonRules={handleSaveCommonRules}
              onSubmitVehicleRules={handleSaveVehicleRules}
            />
          )}
        </section>
      ) : loadError ? (
        <ErrorState
          title="बिलिङ नियम लोड हुन सकेन"
          description={loadError}
          retryLabel="फेरि प्रयास गर्नुहोस्"
          onRetry={() => void reload()}
        />
      ) : (
      <section className="space-y-4 rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5" aria-label="Billing Rules">
        <div className="grid gap-3 md:grid-cols-4">
          {summaryCards.map((card) => (
            <Card key={card.label} className="border-border/70 bg-background/60">
              <CardContent className="flex items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-sm text-muted-foreground">{card.label}</p>
                  <p className={`mt-2 text-2xl font-semibold ${card.accent}`}>{card.value}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        <BillingRulesFilterBar
          scope={scope}
          onScopeChange={(nextScope) => { setScope(nextScope); setPage(1); }}
          search={search}
          onSearchChange={(value) => { setSearch(value); setPage(1); }}
          feeHeadFilter={feeHeadFilter}
          onFeeHeadFilterChange={(value) => { setFeeHeadChoice(value); setPage(1); }}
          feeHeads={config.feeHeads}
          entityFilter={entityFilter}
          onEntityFilterChange={(value) => { setEntityFilter(value); setPage(1); }}
          billingEntities={billingEntities}
          isLoadingBillingEntities={isLoadingBillingEntities}
          billingEntitiesError={billingEntitiesError}
          onReloadBillingEntities={() => void reloadBillingEntities()}
          frequencyFilter={frequencyFilter}
          onFrequencyFilterChange={(value) => { setFrequencyFilter(value); setPage(1); }}
          onResetFilters={resetFilters}
        />

        <BillingRulesTable
          rules={pageRules}
          vehicleTypeFeeHeadIds={vehicleTypeFeeHeadIds}
          feeHeads={config.feeHeads}
          fiscalYears={config.fiscalYears}
          fiscalYearFilter={fiscalYearFilter}
          vehicleCategories={vehicleCategories}
          billingEntities={billingEntities}
          scope={scope}
          vehicleCategoryFilter={activeVehicleCategoryFilter}
          onVehicleCategoryFilterChange={(value) => { setVehicleCategoryFilter(value); setPage(1); }}
          isLoading={isLoading}
          firstRowNumber={(currentPage - 1) * pageSize + 1}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          onView={(rule, billingEntityIds) => setViewingRuleSelection({ rule, billingEntityIds })}
          onEdit={openEditDialog}
          onDeleteRule={setDeletingRule}
          onBillingEntityChange={(rule, billingEntityId) => void handleBillingEntityChange(rule, billingEntityId)}
          onUpdatePolicy={handleUpdatePolicy}
          onToggleStatus={setStatusRule}
          isSaving={isSaving}
          emptyState={tableEmptyState}
        />

        <DataTablePagination
          page={currentPage}
          pageSize={pageSize}
          total={pageTotal}
          onPageChange={setPage}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          labels={{ ariaLabel: 'बिलिङ नियम पृष्ठहरू' }}
        />
      </section>
      )}

      <FeeHeadManager
        feeHeads={config.feeHeads}
        fiscalYears={config.fiscalYears}
        fiscalYear={fiscalYearFilter}
        rules={config.rules}
        onCreate={addFeeHead}
        onUpdate={updateFeeHead}
        onReorder={(feeHeads) => save({ ...config, feeHeads })}
        isSaving={isSaving}
      />

      <BillingRulesDialogs
        viewingRule={viewingRuleSelection?.rule ?? null}
        viewingBillingEntityIds={viewingRuleSelection?.billingEntityIds}
        onCloseViewingRule={() => setViewingRuleSelection(null)}
        statusRule={statusRule}
        onCloseStatusRule={() => setStatusRule(null)}
        deletingRule={deletingRule}
        onCloseDeletingRule={() => setDeletingRule(null)}
        feeHeads={config.feeHeads}
        fiscalYears={config.fiscalYears}
        billingEntities={billingEntities}
        vehicleCategories={vehicleCategories}
        isSaving={isSaving}
        onConfirmToggleStatus={handleToggleStatus}
        onConfirmDeleteVehicleRule={handleDeleteVehicleRule}
        onDeleteError={(deleteError) => toast({
          title: 'सवारी प्रकारको नियम हटाउन सकिएन',
          description: deleteError instanceof Error ? deleteError.message : 'कृपया फेरि प्रयास गर्नुहोस्।',
          variant: 'destructive',
        })}
      />
    </div>
  );
}