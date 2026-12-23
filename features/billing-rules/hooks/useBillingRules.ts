'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useRef } from 'react';

import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { billingRulesApi } from '@/features/billing-rules/api/billingRulesApi';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { EMPTY_BILLING_RULE_CONFIG } from '@/features/billing-rules/model/defaults';
import type { BillingRuleConfig } from '@/features/billing-rules/model/types';
import {
  resolveBillingRuleVehicleCategories,
  type BillingRuleResourceDocument,
} from '@/features/billing-rules/api/billingRuleResource';
import type { VehicleTypeRecord } from '@/features/vehicle/type/types/vehicle-type.types';
import { billingRulesKeys, vehicleTypeKeys } from '@/lib/query/query-keys';

const EMPTY_VEHICLE_CATEGORIES: VehicleTypeRecord[] = [];

export function useBillingRules(options?: { enabled?: boolean }) {
  const queryClient = useQueryClient();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const groupedSettings = useMemo(
    () => buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved),
    [bootstrap?.settingsResolved],
  );

  const query = useQuery({
    queryKey: billingRulesKeys.config(),
    queryFn: () => billingRulesApi.list({ groupedSettings }),
    enabled: (options?.enabled ?? true) && !bootstrapLoading,
  });
  const cachedVehicleCategoriesQuery = useQuery<VehicleTypeRecord[]>({
    queryKey: vehicleTypeKeys.lists(),
    queryFn: () => Promise.resolve([]),
    enabled: false,
  });
  const cachedVehicleCategories = cachedVehicleCategoriesQuery.data ?? EMPTY_VEHICLE_CATEGORIES;
  const rawConfig = query.data?.config ?? EMPTY_BILLING_RULE_CONFIG;
  const resolvedConfig = useMemo(
    () => resolveBillingRuleVehicleCategories(rawConfig, cachedVehicleCategories),
    [cachedVehicleCategories, rawConfig],
  );

  const setConfig = useCallback((nextConfig: BillingRuleConfig) => {
    const current = queryClient.getQueryData<BillingRuleResourceDocument>(billingRulesKeys.config());
    const nextDocument: BillingRuleResourceDocument = {
      resourceId: current?.resourceId ?? null,
      config: nextConfig,
    };
    queryClient.setQueryData<BillingRuleResourceDocument>(billingRulesKeys.config(), nextDocument);
  }, [queryClient]);

  const activeSaveRef = useRef<Promise<BillingRuleConfig> | null>(null);

  const saveMutation = useMutation({
    mutationFn: async ({
      nextConfig,
      previousConfig,
    }: {
      nextConfig: BillingRuleConfig;
      previousConfig: BillingRuleConfig;
    }) => billingRulesApi.save(nextConfig, previousConfig),
    onMutate: async ({ nextConfig }) => {
      await queryClient.cancelQueries({ queryKey: billingRulesKeys.config() });
      const previous = queryClient.getQueryData<BillingRuleResourceDocument>(billingRulesKeys.config());
      queryClient.setQueryData<BillingRuleResourceDocument>(billingRulesKeys.config(), {
        resourceId: previous?.resourceId ?? null,
        config: nextConfig,
      });
      return { previous };
    },
    onError: (_error, _variables, context) => {
      if (context?.previous !== undefined) {
        queryClient.setQueryData(billingRulesKeys.config(), context.previous);
      }
    },
    onSuccess: (savedDocument) => {
      queryClient.setQueryData(billingRulesKeys.config(), savedDocument);
      void queryClient.invalidateQueries({
        queryKey: billingRulesKeys.all,
        predicate: (query) => query.queryKey[1] !== 'config',
      });
    },
  });

  const runSingleFlightSave = useCallback((nextConfig: BillingRuleConfig): Promise<BillingRuleConfig> => {
    if (activeSaveRef.current) {
      return activeSaveRef.current;
    }
    const rawPreviousConfig = queryClient.getQueryData<BillingRuleResourceDocument>(billingRulesKeys.config())?.config
      ?? EMPTY_BILLING_RULE_CONFIG;
    const previousConfig = resolveBillingRuleVehicleCategories(rawPreviousConfig, cachedVehicleCategories);
    const promise = saveMutation
      .mutateAsync({ nextConfig, previousConfig })
      .then((saved) => saved.config)
      .finally(() => {
        if (activeSaveRef.current === promise) {
          activeSaveRef.current = null;
        }
      });
    activeSaveRef.current = promise;
    return promise;
  }, [cachedVehicleCategories, queryClient, saveMutation]);

  const load = useCallback(() => query.refetch(), [query]);

  const loadError = query.error instanceof Error ? query.error.message : null;

  return {
    config: resolvedConfig,
    resourceId: query.data?.resourceId ?? null,
    setConfig,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    hasLoaded: query.isSuccess,
    isSaving: saveMutation.isPending,
    loadError,
    error: loadError ?? (saveMutation.error instanceof Error ? saveMutation.error.message : null),
    load,
    save: runSingleFlightSave,
    update: ({ config: nextConfig }: { id: string; config: BillingRuleConfig }) => runSingleFlightSave(nextConfig),
    remove: async (id: string) => {
      const current = queryClient.getQueryData<BillingRuleResourceDocument>(billingRulesKeys.config());
      if (!current) throw new Error('Billing rule configuration is unavailable.');
      const nextConfig = {
        ...current.config,
        rules: current.config.rules.map((rule) => rule.id === id ? { ...rule, status: 'INACTIVE' as const } : rule),
      };
      await runSingleFlightSave(nextConfig);
    },
  };
}

export function useActiveBillingRules(
  fiscalYear: string,
  options?: { enabled?: boolean },
) {
  const { bootstrap, isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const groupedSettings = useMemo(
    () => buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved),
    [bootstrap?.settingsResolved],
  );
  const normalizedFiscalYear = fiscalYear.trim();
  const enabled = (options?.enabled ?? true) && !bootstrapLoading && (!isProjectedApiEnabled || Boolean(normalizedFiscalYear));

  const query = useQuery({
    queryKey: isProjectedApiEnabled
      ? billingRulesKeys.active(normalizedFiscalYear)
      : billingRulesKeys.config(),
    queryFn: ({ signal }) => (
      isProjectedApiEnabled
        ? billingRulesApi.listActive(normalizedFiscalYear, { groupedSettings, signal })
        : billingRulesApi.list({ groupedSettings })
    ),
    enabled,
  });
  const cachedVehicleCategoriesQuery = useQuery<VehicleTypeRecord[]>({
    queryKey: vehicleTypeKeys.lists(),
    queryFn: () => Promise.resolve([]),
    enabled: false,
  });
  const cachedVehicleCategories = cachedVehicleCategoriesQuery.data ?? EMPTY_VEHICLE_CATEGORIES;
  const rawConfig = query.data?.config ?? EMPTY_BILLING_RULE_CONFIG;
  const resolvedConfig = useMemo(
    () => resolveBillingRuleVehicleCategories(rawConfig, cachedVehicleCategories),
    [cachedVehicleCategories, rawConfig],
  );

  const load = useCallback(() => query.refetch(), [query]);

  return {
    config: resolvedConfig,
    resourceId: query.data?.resourceId ?? null,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    hasLoaded: query.isSuccess,
    error: query.error instanceof Error ? query.error.message : null,
    load,
  };
}
