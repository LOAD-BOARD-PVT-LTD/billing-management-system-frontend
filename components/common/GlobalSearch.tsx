'use client';

import { Button } from '@/components/ui/button';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/components/ui/command';
import { formatCurrency } from '@/utils/numbers';
import { formatReceiptNumberWithFiscalYear } from '@/lib/receipts/receipt-number-display';
import {
  executeGlobalSearch,
  type BillingRuleSearchResult,
  type BranchSearchResult,
  type GlobalSearchResults,
  type MemberSearchResult,
  type OwnerSearchResult,
  type PageSearchResult,
  type ReceiptSearchResult,
  type VehicleTypeSearchResult,
} from '@/lib/search/global-search.service';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { buildGroupedSettingsDocumentFromResolved } from '@/features/settings/api/grouped-settings.api';
import { useTranslations } from '@/utils/translations';
import { canAccessRoute, usePermissions } from '@/features/permissions';
import { notifyUrlQueryChange } from '@/hooks/use-url-query-state';
import { globalSearchKeys } from '@/lib/query/query-keys';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  Car,
  Compass,
  FileText,
  Receipt as ReceiptIcon,
  Search,
  User,
  Users,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const INITIAL_RESULTS: GlobalSearchResults = {
  members: [],
  billingRules: [],
  receipts: [],
  owners: [],
  branches: [],
  vehicleTypes: [],
  pages: [],
};

const MIN_QUERY_LENGTH = 1;

function useKeyboardShortcut(): { shortcutText: string; shortcutLabel: string } {
  const { t } = useTranslations();
  const [isMac] = useState(() => {
    if (typeof navigator !== 'undefined') {
      return /Mac/i.test(navigator.userAgent);
    }
    return false;
  });

  const shortcutText = isMac ? '⌘ K' : 'Ctrl K';
  const shortcutLabel = t('globalSearch.shortcutHint', { shortcut: shortcutText });

  return { shortcutText, shortcutLabel };
}

function formatStatus(status: string, t: (key: string) => string) {
  if (!status) return '';
  const key = `status.${status.toLowerCase()}`;
  const translated = t(key);
  return translated === key ? status : translated;
}

function formatRuleType(ruleType: string, t: (key: string) => string) {
  const normalized = ruleType.toLowerCase();
  const key = `billing.ruleType.${normalized}`;
  const translated = t(key);
  return translated === key ? ruleType.replace(/_/g, ' ').toLowerCase() : translated;
}

function formatAmount(amount: number | null, currencySymbol: string | null | undefined) {
  if (amount === null || Number.isNaN(amount)) return '';
  if (currencySymbol) {
    return `${currencySymbol} ${formatCurrency(amount)}`;
  }
  return formatCurrency(amount);
}

function formatAdDate(dateIso: string | null) {
  if (!dateIso) return '';
  try {
    return new Date(dateIso).toLocaleDateString('ne-NP');
  } catch {
    return '';
  }
}

function buildDateMeta(bsDate?: string | null, fiscalYear?: string | null, isoDate?: string | null) {
  const parts: string[] = [];
  if (bsDate) {
    parts.push(`${bsDate} (BS)`);
  }
  if (fiscalYear) {
    parts.push(fiscalYear);
  }
  const ad = formatAdDate(isoDate ?? null);
  if (!bsDate && ad) {
    parts.push(ad);
  }
  return parts.join(' • ');
}

export function GlobalSearch() {
  const { t } = useTranslations();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { bootstrap } = useBootstrapContext();
  const { organization } = useOrganization();
  const { currencySymbol } = organization;
  const { permissions, can } = usePermissions();
  const canReadReceipts = can('BillResource', 'READ');
  const canViewBillingRules = canAccessRoute('/dashboard/billing-rules', permissions);
  const canViewBranches = canAccessRoute('/dashboard/branches', permissions);
  const canViewVehicleTypes = canAccessRoute('/dashboard/vehicle-types', permissions);
  const bootstrapBranches = bootstrap?.hasCompleteBranchDetails && bootstrap.branches.length > 0
    ? bootstrap.branches
    : undefined;
  const bootstrapGroupedSettings = useMemo(
    () => buildGroupedSettingsDocumentFromResolved(bootstrap?.settingsResolved),
    [bootstrap?.settingsResolved],
  );
  const [open, setOpen] = useState(false);
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  }, [open]);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const { shortcutText, shortcutLabel } = useKeyboardShortcut();

  const trimmedSearch = searchTerm.trim();

  useEffect(() => {
    if (trimmedSearch.length < MIN_QUERY_LENGTH) {
      const clearTimer = window.setTimeout(() => {
        setDebouncedSearch('');
      }, 0);
      return () => window.clearTimeout(clearTimer);
    }
    const timer = window.setTimeout(() => {
      setDebouncedSearch(trimmedSearch);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [trimmedSearch]);

  const activeDebouncedSearch = trimmedSearch.length >= MIN_QUERY_LENGTH ? debouncedSearch : '';
  const searchQuery = useQuery({
    queryKey: [
      ...globalSearchKeys.search(activeDebouncedSearch),
      canReadReceipts ? 'bills-yes' : 'bills-no',
      canViewBillingRules ? 'rules-yes' : 'rules-no',
      canViewBranches ? 'branches-yes' : 'branches-no',
      canViewVehicleTypes ? 'vtypes-yes' : 'vtypes-no',
    ],
    enabled: open && activeDebouncedSearch.length >= MIN_QUERY_LENGTH,
    queryFn: ({ signal }) => executeGlobalSearch(activeDebouncedSearch, {
      queryClient,
      signal,
      canReadReceipts,
      canAccessPage: (href) => canAccessRoute(href, permissions),
      branches: bootstrapBranches,
      groupedSettings: bootstrapGroupedSettings,
    }),
  });
  const results = searchQuery.data ?? INITIAL_RESULTS;
  const isLoading = searchQuery.isFetching;
  const errorMessage = searchQuery.error ? t('globalSearch.error') : null;

  const emptyMessage = useMemo(() => {
    if (errorMessage) return errorMessage;
    if (trimmedSearch.length < MIN_QUERY_LENGTH) {
      return t('globalSearch.typeToSearch');
    }
    if (isLoading || trimmedSearch !== activeDebouncedSearch) {
      return t('globalSearch.loading');
    }
    return t('globalSearch.noResults');
  }, [activeDebouncedSearch, errorMessage, isLoading, trimmedSearch, t]);

  const closeAndReset = useCallback(() => {
    setOpen(false);
    setSearchTerm('');
    setDebouncedSearch('');
  }, []);

  const navigateTo = (href: string) => {
    closeAndReset();
    router.push(href);
    queueMicrotask(notifyUrlQueryChange);
  };

  const handleMemberSelect = (member: MemberSearchResult) => {
    const targetSearch = member.vehicleNumber || member.membershipNumber || member.name || trimmedSearch;
    navigateTo(`/dashboard/members?search=${encodeURIComponent(targetSearch)}`);
  };

  const handleBillingRuleSelect = (rule: BillingRuleSearchResult) => {
    const params = new URLSearchParams();
    params.set('search', rule.ruleName);
    navigateTo(`/dashboard/billing-rules?${params.toString()}`);
  };

  const handleReceiptSelect = (receipt: ReceiptSearchResult) => {
    const fallback = trimmedSearch || receipt.vehicleNumber || '';
    const target =
      receipt.receiptNumber || receipt.vehicleNumber || receipt.membershipNumber || fallback;
    navigateTo(`/dashboard/receipts?search=${encodeURIComponent(target)}`);
  };

  const handleOwnerSelect = (owner: OwnerSearchResult) => {
    const targetSearch = owner.phone || owner.name || owner.vehicles[0] || trimmedSearch;
    navigateTo(`/dashboard/tqms-owner-directory?search=${encodeURIComponent(targetSearch)}`);
  };

  const handleBranchSelect = (branch: BranchSearchResult) => {
    void branch;
    navigateTo('/dashboard/branches');
  };

  const handleVehicleTypeSelect = (vehicleType: VehicleTypeSearchResult) => {
    void vehicleType;
    navigateTo('/dashboard/vehicle-types');
  };

  const handlePageSelect = (page: PageSearchResult) => {
    navigateTo(page.href);
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        if (openRef.current) {
          closeAndReset();
        } else {
          setOpen(true);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeAndReset]);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        onClick={() => setOpen(true)}
        aria-label={shortcutLabel}
        className="group flex h-10 w-full items-center gap-3 rounded-md border-border/60 bg-background/70 pl-3 pr-2 text-left text-sm text-muted-foreground transition hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <Search className="h-4 w-4 text-muted-foreground transition group-hover:text-foreground" />
        <span className="flex-1 truncate">{t('globalSearch.triggerPlaceholder')}</span>
        <kbd className="hidden rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow-sm md:inline-flex">
          {shortcutText}
        </kbd>
      </Button>

      <CommandDialog
        open={open}
        shouldFilter={false}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (!nextOpen) {
            setSearchTerm('');
            setDebouncedSearch('');
          }
        }}
        title={t('globalSearch.dialogTitle')}
        description={t('globalSearch.typeToSearch')}
      >
        <CommandInput
          value={searchTerm}
          onValueChange={(value) => {
            setSearchTerm(value);
            if (value.trim().length < MIN_QUERY_LENGTH) {
              setDebouncedSearch('');
            }
          }}
          placeholder={t('globalSearch.inputPlaceholder')}
        />
        <CommandList>
          <CommandEmpty>{emptyMessage}</CommandEmpty>

          {results.members.length ? (
            <CommandGroup heading={t('globalSearch.membersGroup')}>
              {results.members.map((member) => {
                const detailLine = [
                  member.membershipNumber ? `सदस्य नं. ${member.membershipNumber}` : '',
                  member.vehicleNumber,
                  member.phone ?? '',
                ]
                  .filter(Boolean)
                  .join(' | ');
                const metaLine = buildDateMeta(
                  member.registrationDateBs,
                  member.registrationFiscalYear || member.branch,
                );

                return (
                  <CommandItem
                    key={`member-${member.id}-${member.vehicleNumber}`}
                    value={`${member.name} ${member.membershipNumber} ${member.vehicleNumber} ${member.phone ?? ''}`}
                    onSelect={() => handleMemberSelect(member)}
                  >
                    <User className="h-4 w-4 text-muted-foreground" />
                    <div className="flex flex-1 flex-col overflow-hidden">
                      <span className="truncate text-sm font-medium text-foreground">{member.name}</span>
                      <span className="truncate text-xs text-muted-foreground">{detailLine}</span>
                      {metaLine ? (
                        <span className="truncate text-[10px] text-muted-foreground">{metaLine}</span>
                      ) : null}
                    </div>
                    <CommandShortcut className="text-xs uppercase tracking-wide text-muted-foreground">
                      {formatStatus(member.status, t)}
                    </CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {canReadReceipts && results.receipts.length ? (
            <CommandGroup heading={t('globalSearch.receiptsGroup')}>
              {results.receipts.map((receipt) => {
                const secondaryLine = [
                  receipt.memberName || receipt.membershipNumber,
                  receipt.membershipNumber && receipt.memberName ? `सदस्य नं. ${receipt.membershipNumber}` : '',
                  receipt.vehicleNumber,
                ]
                  .filter(Boolean)
                  .join(' • ');

                const metaLine = [
                  formatAmount(receipt.totalAmount, currencySymbol),
                  buildDateMeta(receipt.dueDateBs, receipt.dueDateFiscalYear, receipt.dueDate),
                ]
                  .filter(Boolean)
                  .join(' • ');

                return (
                  <CommandItem
                    key={`receipt-${receipt.id}`}
                    value={`${receipt.receiptNumber ?? ''} ${receipt.membershipNumber ?? ''} ${receipt.vehicleNumber} ${receipt.memberName ?? ''}`}
                    onSelect={() => handleReceiptSelect(receipt)}
                  >
                    <ReceiptIcon className="h-4 w-4 text-muted-foreground" />
                    <div className="flex flex-1 flex-col overflow-hidden">
                      <span className="truncate text-sm font-medium text-foreground">
                        {formatReceiptNumberWithFiscalYear(receipt.receiptNumber, receipt.fiscalYear) || t('globalSearch.receiptFallback')}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">
                        {secondaryLine || t('globalSearch.receiptNoDetails')}
                      </span>
                      {metaLine ? (
                        <span className="truncate text-[10px] text-muted-foreground">{metaLine}</span>
                      ) : null}
                    </div>
                    <CommandShortcut className="text-xs uppercase tracking-wide text-muted-foreground">
                      {formatStatus(receipt.status, t)}
                    </CommandShortcut>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          ) : null}

          {results.owners.length ? (
            <CommandGroup heading={t('globalSearch.ownersGroup')}>
              {results.owners.map((owner) => (
                <CommandItem
                  key={`owner-${owner.key}`}
                  value={`${owner.name} ${owner.phone} ${owner.identityNumber} ${owner.vehicles.join(' ')}`}
                  onSelect={() => handleOwnerSelect(owner)}
                >
                  <Users className="h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <span className="truncate text-sm font-medium text-foreground">{owner.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[owner.phone, owner.address, owner.vehicles.slice(0, 3).join(', ')].filter(Boolean).join(' • ')}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {canViewBillingRules && results.billingRules.length ? (
            <CommandGroup heading={t('globalSearch.billingRulesGroup')}>
              {results.billingRules.map((rule) => (
                <CommandItem
                  key={`rule-${rule.id}`}
                  value={`${rule.ruleName} ${rule.fiscalYear} ${rule.ruleType}`}
                  onSelect={() => handleBillingRuleSelect(rule)}
                >
                  <FileText className="h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <span className="truncate text-sm font-medium text-foreground">{rule.ruleName}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[rule.fiscalYear, formatRuleType(rule.ruleType, t)].filter(Boolean).join(' • ')}
                    </span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {buildDateMeta(rule.effectiveDateBs, rule.effectiveDateFiscalYear, rule.effectiveDate)}
                    </span>
                  </div>
                  <CommandShortcut className="text-xs uppercase tracking-wide text-muted-foreground">
                    {formatStatus(rule.isActive ? 'active' : 'inactive', t)}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {canViewBranches && results.branches.length ? (
            <CommandGroup heading={t('globalSearch.branchesGroup')}>
              {results.branches.map((branch) => (
                <CommandItem
                  key={`branch-${branch.id}`}
                  value={`${branch.name} ${branch.code} ${branch.phone} ${branch.address}`}
                  onSelect={() => handleBranchSelect(branch)}
                >
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <span className="truncate text-sm font-medium text-foreground">
                      {branch.name} {branch.code ? `(${branch.code})` : ''}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[branch.phone, branch.address].filter(Boolean).join(' • ')}
                    </span>
                  </div>
                  <CommandShortcut className="text-xs uppercase tracking-wide text-muted-foreground">
                    {formatStatus(branch.status, t)}
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {canViewVehicleTypes && results.vehicleTypes.length ? (
            <CommandGroup heading={t('globalSearch.vehicleTypesGroup')}>
              {results.vehicleTypes.map((vehicleType) => (
                <CommandItem
                  key={`vehicle-type-${vehicleType.id}`}
                  value={`${vehicleType.category} ${vehicleType.vehicleTypes.join(' ')}`}
                  onSelect={() => handleVehicleTypeSelect(vehicleType)}
                >
                  <Car className="h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <span className="truncate text-sm font-medium text-foreground">{vehicleType.category}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {vehicleType.vehicleTypes.slice(0, 4).join(', ')}
                    </span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}

          {results.pages.length ? (
            <CommandGroup heading={t('globalSearch.pagesGroup')}>
              {results.pages.map((page) => (
                <CommandItem
                  key={`page-${page.id}`}
                  value={`${page.title} ${page.subtitle} ${page.href}`}
                  onSelect={() => handlePageSelect(page)}
                >
                  <Compass className="h-4 w-4 text-muted-foreground" />
                  <div className="flex flex-1 flex-col overflow-hidden">
                    <span className="truncate text-sm font-medium text-foreground">{page.title}</span>
                    <span className="truncate text-xs text-muted-foreground">{page.subtitle}</span>
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </CommandDialog>
    </>
  );
}
