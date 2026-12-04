'use client';

import { RotateCcw } from 'lucide-react';

import { DataTableToolbar } from '@/components/data-tables/DataTableToolbar';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { BillingEntityRecord } from '@/features/administration/billing-entities/types/billing-entity.types';
import type { FeeHead, Frequency, Scope } from '@/features/billing-rules/model/types';

export interface BillingRulesFilterBarProps {
  scope: Scope;
  onScopeChange: (scope: Scope) => void;
  search: string;
  onSearchChange: (search: string) => void;
  feeHeadFilter: string;
  onFeeHeadFilterChange: (value: string) => void;
  feeHeads: readonly FeeHead[];
  entityFilter: string;
  onEntityFilterChange: (value: string) => void;
  billingEntities: readonly BillingEntityRecord[];
  isLoadingBillingEntities: boolean;
  billingEntitiesError: string | null;
  onReloadBillingEntities: () => void;
  frequencyFilter: Frequency | 'all';
  onFrequencyFilterChange: (value: Frequency | 'all') => void;
  onResetFilters: () => void;
}

export function BillingRulesFilterBar({
  scope,
  onScopeChange,
  search,
  onSearchChange,
  feeHeadFilter,
  onFeeHeadFilterChange,
  feeHeads,
  entityFilter,
  onEntityFilterChange,
  billingEntities,
  isLoadingBillingEntities,
  billingEntitiesError,
  onReloadBillingEntities,
  frequencyFilter,
  onFrequencyFilterChange,
  onResetFilters,
}: BillingRulesFilterBarProps) {
  return (
    <div className="space-y-3">
      <Tabs value={scope} onValueChange={(value: string) => onScopeChange(value as Scope)}>
        <TabsList className="grid h-auto w-full grid-cols-2 sm:inline-grid sm:w-auto">
          <TabsTrigger value="VEHICLE_TYPE">Vehicle Type Rules</TabsTrigger>
          <TabsTrigger value="COMMON">Common Rules</TabsTrigger>
        </TabsList>
      </Tabs>

      <DataTableToolbar
        searchValue={search}
        onSearchChange={onSearchChange}
        searchPlaceholder="शुल्क शीर्षक, आर्थिक वर्ष, सवारी प्रकार खोज्नुहोस्"
        compact
      >
        <div className="flex min-w-0 items-center gap-2">
          {scope === 'COMMON' ? (
            <Select value={feeHeadFilter} onValueChange={onFeeHeadFilterChange}>
              <SelectTrigger className="w-44" aria-label="शुल्क शीर्षक अनुसार फिल्टर">
                <SelectValue placeholder="सबै शुल्क शीर्षक" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">सबै शुल्क शीर्षक</SelectItem>
                {feeHeads.map((feeHead) => (
                  <SelectItem key={feeHead.id} value={feeHead.id}>{feeHead.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}

          <Select
            value={entityFilter}
            onValueChange={onEntityFilterChange}
            disabled={isLoadingBillingEntities || Boolean(billingEntitiesError)}
          >
            <SelectTrigger className="w-44" aria-label="Billing Entity अनुसार फिल्टर">
              <SelectValue placeholder="सबै Billing Entity" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">सबै Billing Entity</SelectItem>
              {billingEntities.map((entity) => (
                <SelectItem key={entity.id} value={entity.id}>
                  {entity.entity}{entity.status === 'INACTIVE' ? ' · निष्क्रिय' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          {billingEntitiesError ? (
            <span role="alert" className="text-xs text-destructive">
              Billing Entity लोड गर्न सकिएन: {billingEntitiesError}
              <Button type="button" variant="link" size="xs" className="h-auto p-0" onClick={onReloadBillingEntities}>
                पुनः प्रयास
              </Button>
            </span>
          ) : null}

          <Select
            value={frequencyFilter}
            onValueChange={(value) => onFrequencyFilterChange(value as Frequency | 'all')}
          >
            <SelectTrigger className="w-40" aria-label="शुल्क प्रकार अनुसार फिल्टर">
              <SelectValue placeholder="सबै शुल्क प्रकार" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">सबै शुल्क प्रकार</SelectItem>
              <SelectItem value="ONE_TIME">एकपटक</SelectItem>
              <SelectItem value="PERIODIC">आवधिक</SelectItem>
            </SelectContent>
          </Select>

          <Button type="button" variant="ghost" size="sm" onClick={onResetFilters}>
            <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
            फिल्टर हटाउनुहोस्
          </Button>
        </div>
      </DataTableToolbar>
    </div>
  );
}
