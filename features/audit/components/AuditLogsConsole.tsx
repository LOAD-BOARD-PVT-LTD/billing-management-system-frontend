'use client';

import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, Eye, History, Lock, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useAuth } from '@/contexts/auth-context';
import {
  useActionLogs,
  useAuditEntityHistory,
  useAuditSummary,
  useAuditTrail,
} from '@/features/audit/hooks/useAuditLogs';
import { BillLogsRollbackPanel } from '@/features/audit/components/BillLogsRollbackPanel';
import { isValidAuditResourceName } from '@/features/audit/schemas/audit.schema';
import type { ActionLogEntry, AuditTrailEntry, AuditTrailFilters } from '@/features/audit/types/audit.types';
import { Role } from '@/types/auth';

export interface AuditLogsConsoleProps {
  /** Optional branch/sanghBranch filter used to scope audit queries (e.g. inside OrganizationWorkspace). */
  branch?: string;
}

type AuditViewTab = 'audit' | 'actions';

const RESOURCE_FILTER_OPTIONS = [
  'ALL',
  'BillResource',
  'ArchivedBillResource',
  'MemberResource',
  'VehicleResource',
  'VehicleHistoryResource',
  'VehicleCategoryResource',
  'BillingRuleResource',
  'BillingEntityResource',
  'BranchResource',
  'UserResource',
  'SettingResource',
  'PermissionResource',
  'ReportResource',
  'FileResource',
  'ActionLogsResource',
  'AuditTrailResource',
] as const;

const CATEGORY_FILTER_OPTIONS = [
  'ALL',
  'RESOURCE',
  'BILLING',
  'AUTH',
  'ACCESS_CONTROL',
  'SETTINGS',
  'NOTIFICATION',
  'INTEGRATION',
] as const;

const ACTION_FILTER_OPTIONS = [
  'ALL',
  'CREATE',
  'READ',
  'UPDATE',
  'DELETE',
  'MODIFY',
  'ROLLBACK',
  'PAYMENT',
  'LOGIN',
  'LOGOUT',
  'PERMISSION_GRANT',
  'PERMISSION_UPDATE',
  'SMS_SEND',
  'ACCESS_DENIED',
] as const;

const OUTCOME_FILTER_OPTIONS = ['ALL', 'SUCCESS', 'DENIED', 'FAILURE'] as const;

const PAGE_SIZE_OPTIONS = [25, 50, 100] as const;

function formatTimestamp(value: string): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function actionBadgeVariant(value: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  const upper = value.toUpperCase();
  if (
    upper.includes('DELETE')
    || upper.includes('CANCEL')
    || upper.includes('DENY')
    || upper.includes('DENIED')
    || upper.includes('FAIL')
    || upper.includes('ERROR')
  ) {
    return 'destructive';
  }
  if (upper.includes('CREATE') || upper.includes('APPROVE') || upper.includes('SUCCESS') || upper === 'OK') {
    return 'default';
  }
  if (upper.includes('UPDATE') || upper.includes('MODIFY') || upper.includes('ROLLBACK') || upper.includes('REMOVED')) {
    return 'secondary';
  }
  return 'outline';
}

function formatJsonBlock(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatInlineValue(value: unknown): string {
  if (value === undefined) return '—';
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function toBoundaryIso(dateInput: string, endOfDay: boolean): string | undefined {
  const trimmed = dateInput.trim();
  if (!trimmed) return undefined;
  if (/^\d{4}-\d{2}-\d{2}$/u.test(trimmed)) {
    return endOfDay ? `${trimmed}T23:59:59.999Z` : `${trimmed}T00:00:00.000Z`;
  }
  return trimmed;
}

export function AuditLogsConsole({ branch }: AuditLogsConsoleProps = {}) {
  const { user, hasRole } = useAuth();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin';

  const [activeTab, setActiveTab] = useState<AuditViewTab>('audit');
  const [resourceFilter, setResourceFilter] = useState<string>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [actionFilter, setActionFilter] = useState<string>('ALL');
  const [outcomeFilter, setOutcomeFilter] = useState<string>('ALL');
  const [actorFilter, setActorFilter] = useState('');
  const [branchFilter, setBranchFilter] = useState(branch?.trim() ?? '');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedAudit, setSelectedAudit] = useState<AuditTrailEntry | null>(null);
  const [selectedAction, setSelectedAction] = useState<ActionLogEntry | null>(null);

  const [prevBranch, setPrevBranch] = useState(branch);
  if (prevBranch !== branch) {
    setPrevBranch(branch);
    setBranchFilter(branch?.trim() ?? '');
    setPage(1);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const offset = (page - 1) * pageSize;

  const auditFilters = useMemo<AuditTrailFilters>(() => ({
    category: categoryFilter !== 'ALL' ? categoryFilter : undefined,
    action: actionFilter !== 'ALL' ? actionFilter : undefined,
    outcome: outcomeFilter !== 'ALL' ? outcomeFilter : undefined,
    resource: resourceFilter !== 'ALL' ? resourceFilter : undefined,
    actor: actorFilter.trim() || undefined,
    branch: branchFilter.trim() || undefined,
    search: debouncedSearch || undefined,
    from: toBoundaryIso(fromDate, false),
    to: toBoundaryIso(toDate, true),
  }), [actionFilter, actorFilter, branchFilter, categoryFilter, debouncedSearch, fromDate, outcomeFilter, resourceFilter, toDate]);

  const summaryParams = useMemo(() => ({
    branch: branchFilter.trim() || undefined,
    from: toBoundaryIso(fromDate, false),
    to: toBoundaryIso(toDate, true),
  }), [branchFilter, fromDate, toDate]);

  const summaryQuery = useAuditSummary(isSuperAdmin, summaryParams);
  const auditQuery = useAuditTrail(pageSize, offset, isSuperAdmin && activeTab === 'audit', auditFilters);
  const actionLogsQuery = useActionLogs(resourceFilter, pageSize, offset, isSuperAdmin && activeTab === 'actions');

  const inspectedResourceName = selectedAudit?.resourceName ?? selectedAction?.resourceName ?? '';
  const inspectedResourceId = selectedAudit?.resourceId ?? selectedAction?.resourceId ?? '';
  const canInspectEntityHistory = isValidAuditResourceName(inspectedResourceName)
    && Boolean(inspectedResourceId.trim())
    && inspectedResourceId.trim() !== '—';
  const entityHistoryQuery = useAuditEntityHistory(
    inspectedResourceName,
    inspectedResourceId,
    isSuperAdmin && Boolean(selectedAudit || selectedAction),
  );

  const auditItems = auditQuery.data?.items ?? [];

  const filteredActionItems = useMemo(() => {
    const items = actionLogsQuery.data?.items ?? [];
    const term = searchInput.trim().toLowerCase();
    return items.filter((item) => {
      if (!term) return true;
      return [
        item.action,
        item.resourceName,
        item.resourceId,
        item.actorName,
        item.role,
        item.status,
        item.statusCode !== null ? String(item.statusCode) : '',
        item.message,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [actionLogsQuery.data?.items, searchInput]);

  const activeQuery = activeTab === 'audit' ? auditQuery : actionLogsQuery;
  const activeTotal = activeTab === 'audit'
    ? (auditQuery.data?.total ?? 0)
    : (actionLogsQuery.data?.total ?? 0);
  const errorMessage = activeQuery.error instanceof Error
    ? activeQuery.error.message
    : summaryQuery.error instanceof Error
      ? summaryQuery.error.message
      : null;

  const summary = summaryQuery.data;

  const hasActiveFilters = Boolean(
    resourceFilter !== 'ALL'
    || categoryFilter !== 'ALL'
    || actionFilter !== 'ALL'
    || outcomeFilter !== 'ALL'
    || actorFilter.trim()
    || branchFilter.trim()
    || searchInput.trim()
    || fromDate.trim()
    || toDate.trim(),
  );

  const handleResetFilters = () => {
    setResourceFilter('ALL');
    setCategoryFilter('ALL');
    setActionFilter('ALL');
    setOutcomeFilter('ALL');
    setActorFilter('');
    setBranchFilter(branch?.trim() ?? '');
    setSearchInput('');
    setDebouncedSearch('');
    setFromDate('');
    setToDate('');
    setPage(1);
  };

  const handleRefresh = () => {
    if (!isSuperAdmin) return;
    void summaryQuery.refetch();
    void activeQuery.refetch();
  };

  if (!isSuperAdmin) {
    return (
      <section className="space-y-4">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Audit Logs & Action Trail</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect tamper-evident resource audit trails, entity change history, and administrative action logs.
          </p>
        </header>
        <Card className="border-amber-300/70 bg-amber-50/70 shadow-none">
          <CardContent className="flex items-start gap-3 p-5 text-sm text-amber-950">
            <Lock className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden="true" />
            <div>
              <p className="font-medium">SuperAdmin access required</p>
              <p className="mt-1 text-xs text-amber-900/90">
                Backend endpoints <code className="font-mono">/api/v1/audit</code> and{' '}
                <code className="font-mono">/api/v1/logs/actions</code> are restricted to SuperAdmin accounts.
              </p>
            </div>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit Logs & Action Trail</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Inspect tamper-evident resource audit trails, entity change history, and administrative action logs.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={activeQuery.isFetching || summaryQuery.isFetching}
        >
          <RefreshCw
            className={`mr-1.5 size-4 ${activeQuery.isFetching || summaryQuery.isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="shadow-none hover:shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Audited Entries</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums">
              {summaryQuery.isLoading ? '—' : (summary?.totalEntries ?? 0).toLocaleString()}
            </div>
            {summary?.latestTimestamp ? (
              <p className="mt-1 truncate text-[11px] text-muted-foreground">
                Latest: {formatTimestamp(summary.latestTimestamp)}
              </p>
            ) : null}
          </CardContent>
        </Card>
        <Card className="shadow-none hover:shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Today&apos;s Events</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {summaryQuery.isLoading ? '—' : (summary?.todayEvents ?? 0).toLocaleString()}
          </CardContent>
        </Card>
        <Card className="shadow-none hover:shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Unique Actors</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {summaryQuery.isLoading ? '—' : (summary?.uniqueActors ?? 0).toLocaleString()}
          </CardContent>
        </Card>
        <Card className="shadow-none hover:shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">Tracked Resources</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {summaryQuery.isLoading ? '—' : (summary?.uniqueResources ?? 0).toLocaleString()}
          </CardContent>
        </Card>
      </div>

      {summary && (
        summary.byCategory.length > 0
        || summary.byOutcome.length > 0
        || summary.byAction.length > 0
        || summary.byResource.length > 0
      ) ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-card px-4 py-2.5 text-xs">
          <span className="font-medium text-muted-foreground">Breakdown:</span>
          {summary.byOutcome.map((entry) => (
            <Badge key={`out-${entry.label}`} variant={actionBadgeVariant(entry.label)}>
              {entry.label}: {entry.count}
            </Badge>
          ))}
          {summary.byCategory.slice(0, 6).map((entry) => (
            <Badge key={`cat-${entry.label}`} variant="secondary">
              {entry.label}: {entry.count}
            </Badge>
          ))}
          {summary.byAction.slice(0, 6).map((entry) => (
            <Badge key={`act-${entry.label}`} variant={actionBadgeVariant(entry.label)}>
              {entry.label}: {entry.count}
            </Badge>
          ))}
          {summary.byResource.slice(0, 5).map((entry) => (
            <Badge key={`res-${entry.label}`} variant="outline">
              {entry.label}: {entry.count}
            </Badge>
          ))}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      <Card className="overflow-hidden shadow-none hover:shadow-none">
        <CardHeader className="space-y-3 border-b border-border/70 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-lg border border-border/80 bg-muted/40 p-1" role="tablist" aria-label="Log view selector">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'audit'}
                onClick={() => {
                  setActiveTab('audit');
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'audit'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Audit Trail
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'actions'}
                onClick={() => {
                  setActiveTab('actions');
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeTab === 'actions'
                    ? 'bg-background text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Activity className="size-3.5" aria-hidden="true" />
                Action Logs
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-56">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={searchInput}
                  onChange={(event) => {
                    setSearchInput(event.target.value);
                    setPage(1);
                  }}
                  placeholder={activeTab === 'audit' ? 'Search audit trail...' : 'Filter loaded actions...'}
                  aria-label={activeTab === 'audit' ? 'Search audit trail' : 'Filter loaded action logs'}
                  className="h-9 pl-8 text-xs"
                />
              </div>

              <Select
                value={resourceFilter}
                onValueChange={(value) => {
                  setResourceFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-9 w-48 text-xs" aria-label="Resource filter">
                  <SelectValue placeholder="All Resources" />
                </SelectTrigger>
                <SelectContent>
                  {RESOURCE_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === 'ALL' ? 'All Resources' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters ? (
                <Button type="button" variant="ghost" size="sm" onClick={handleResetFilters} className="h-9 gap-1 text-xs">
                  <X className="size-3.5" aria-hidden="true" />
                  Clear
                </Button>
              ) : null}
            </div>
          </div>

          {activeTab === 'audit' ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
              <Select
                value={categoryFilter}
                onValueChange={(value) => {
                  setCategoryFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 text-xs" aria-label="Category filter">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  {CATEGORY_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === 'ALL' ? 'All Categories' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={actionFilter}
                onValueChange={(value) => {
                  setActionFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 text-xs" aria-label="Action filter">
                  <SelectValue placeholder="All Actions" />
                </SelectTrigger>
                <SelectContent>
                  {ACTION_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === 'ALL' ? 'All Actions' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={outcomeFilter}
                onValueChange={(value) => {
                  setOutcomeFilter(value);
                  setPage(1);
                }}
              >
                <SelectTrigger className="h-8 text-xs" aria-label="Outcome filter">
                  <SelectValue placeholder="All Outcomes" />
                </SelectTrigger>
                <SelectContent>
                  {OUTCOME_FILTER_OPTIONS.map((option) => (
                    <SelectItem key={option} value={option}>
                      {option === 'ALL' ? 'All Outcomes' : option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Input
                value={actorFilter}
                onChange={(event) => {
                  setActorFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="Actor email or ID"
                aria-label="Actor filter"
                className="h-8 text-xs"
              />

              <Input
                value={branchFilter}
                onChange={(event) => {
                  setBranchFilter(event.target.value);
                  setPage(1);
                }}
                placeholder="Branch / Sangh"
                aria-label="Branch filter"
                className="h-8 text-xs"
              />

              <Input
                type="date"
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.target.value);
                  setPage(1);
                }}
                aria-label="From date"
                className="h-8 text-xs"
              />

              <Input
                type="date"
                value={toDate}
                onChange={(event) => {
                  setToDate(event.target.value);
                  setPage(1);
                }}
                aria-label="To date"
                className="h-8 text-xs"
              />
            </div>
          ) : null}
        </CardHeader>

        <CardContent className="p-0">
          {activeQuery.isLoading ? (
            <div className="flex min-h-48 items-center justify-center p-6">
              <LoadingSpinner label="Loading audit records..." />
            </div>
          ) : activeTab === 'audit' ? (
            auditItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No audit trail entries matched the current filters.
              </div>
            ) : (
              <Table className="min-w-[1040px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Action / Category</TableHead>
                    <TableHead>Outcome</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Branch / IP</TableHead>
                    <TableHead>Summary</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {auditItems.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                        {formatTimestamp(entry.timestamp)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <Badge variant={actionBadgeVariant(entry.action)}>{entry.action}</Badge>
                          {entry.category ? (
                            <span className="text-[10px] font-medium text-muted-foreground">{entry.category}</span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="flex flex-col items-start gap-0.5">
                          <Badge variant={actionBadgeVariant(entry.outcome || 'UNKNOWN')}>
                            {entry.outcome || '—'}
                          </Badge>
                          {(entry.statusCode !== null || entry.request?.durationMs !== undefined) ? (
                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {[
                                entry.statusCode !== null ? String(entry.statusCode) : '',
                                entry.request?.durationMs !== undefined ? `${entry.request.durationMs}ms` : '',
                              ].filter(Boolean).join(' · ')}
                            </span>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{entry.resourceName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{entry.resourceId}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{entry.actorName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {[entry.actorEmail, entry.actorRole].filter(Boolean).join(' · ') || entry.actorId || '—'}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <div>{entry.branchName || entry.branchId || '—'}</div>
                        {entry.ipAddress ? <div className="font-mono text-[11px]">{entry.ipAddress}</div> : null}
                      </TableCell>
                      <TableCell className="max-w-72 truncate text-xs text-foreground" title={entry.summary}>
                        {entry.summary}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setSelectedAudit(entry)}
                        >
                          <Eye className="mr-1 size-3.5" aria-hidden="true" />
                          Inspect
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )
          ) : filteredActionItems.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No action log entries matched the current filters.
            </div>
          ) : (
            <Table className="min-w-[960px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Resource</TableHead>
                  <TableHead>Actor / Role</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Code / Latency</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead className="text-right">Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredActionItems.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                      {formatTimestamp(entry.timestamp)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={actionBadgeVariant(entry.action)}>{entry.action}</Badge>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-foreground">{entry.resourceName}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">{entry.resourceId || '—'}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-foreground">{entry.actorName}</div>
                      <div className="text-[11px] text-muted-foreground">
                        {[entry.role, entry.actorId].filter(Boolean).join(' · ') || '—'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={actionBadgeVariant(entry.status)}>{entry.status}</Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-[11px] text-muted-foreground tabular-nums">
                      <div>{entry.statusCode !== null ? entry.statusCode : '—'}</div>
                      {entry.durationMs !== null ? <div>{entry.durationMs}ms</div> : null}
                    </TableCell>
                    <TableCell className="max-w-72 truncate text-xs text-foreground" title={entry.message}>
                      {entry.message}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setSelectedAction(entry)}
                      >
                        <Eye className="mr-1 size-3.5" aria-hidden="true" />
                        Inspect
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <DataTablePagination
            page={page}
            pageSize={pageSize}
            total={activeTotal}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            onPageChange={setPage}
            onPageSizeChange={(nextSize) => {
              setPageSize(nextSize);
              setPage(1);
            }}
            formatNumber={(value) => String(value)}
            labels={{
              ariaLabel: 'Audit log pagination',
              recordsPerPage: 'Rows per page',
              page: 'Page',
              firstPage: 'First',
              previousPage: 'Previous',
              nextPage: 'Next',
              lastPage: 'Last',
            }}
          />
        </CardContent>
      </Card>

      {selectedAudit || selectedAction ? (
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="flex flex-col gap-3 border-b bg-muted/30 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4 text-primary" aria-hidden="true" />
                {selectedAudit
                  ? `${selectedAudit.action} · ${selectedAudit.resourceName} (${selectedAudit.resourceId})`
                  : selectedAction
                    ? `${selectedAction.action} · ${selectedAction.resourceName}${selectedAction.resourceId ? ` (${selectedAction.resourceId})` : ''}`
                    : 'Event Details'}
              </CardTitle>
              <p className="mt-1 text-xs text-muted-foreground">
                {formatTimestamp(selectedAudit?.timestamp ?? selectedAction?.timestamp ?? '')}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 self-start sm:self-auto"
              onClick={() => {
                setSelectedAudit(null);
                setSelectedAction(null);
              }}
            >
              <X className="size-3.5" aria-hidden="true" />
              Close Details
            </Button>
          </CardHeader>

          <CardContent className="space-y-4 p-5">
            {selectedAudit ? (
              <div className="space-y-4 text-xs">
                <div className="grid gap-2 rounded-md border border-border/70 bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div><span className="text-muted-foreground">Actor:</span> {selectedAudit.actorName}</div>
                  <div><span className="text-muted-foreground">Email:</span> {selectedAudit.actorEmail || '—'}</div>
                  <div><span className="text-muted-foreground">Role:</span> {selectedAudit.actorRole || '—'}</div>
                  <div><span className="text-muted-foreground">Tenant:</span> {selectedAudit.tenantId || '—'}</div>
                  <div><span className="text-muted-foreground">Branch:</span> {selectedAudit.branchName || selectedAudit.branchId || '—'}</div>
                  <div><span className="text-muted-foreground">IP:</span> {selectedAudit.ipAddress || '—'}</div>
                  <div><span className="text-muted-foreground">Category:</span> {selectedAudit.category || '—'}</div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Outcome:</span>
                    <Badge variant={actionBadgeVariant(selectedAudit.outcome || 'UNKNOWN')}>
                      {selectedAudit.outcome || '—'}
                    </Badge>
                  </div>
                  <div><span className="text-muted-foreground">Status Code:</span> {selectedAudit.statusCode ?? '—'}</div>
                  <div className="sm:col-span-2 lg:col-span-2">
                    <span className="text-muted-foreground">Request:</span>{' '}
                    <span className="font-mono">
                      {[selectedAudit.request?.method, selectedAudit.request?.path].filter(Boolean).join(' ') || '—'}
                    </span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Duration:</span>{' '}
                    {selectedAudit.request?.durationMs !== undefined ? `${selectedAudit.request.durationMs}ms` : '—'}
                  </div>
                  {selectedAudit.request?.requestId ? (
                    <div className="sm:col-span-2 lg:col-span-3">
                      <span className="text-muted-foreground">Request ID:</span>{' '}
                      <span className="font-mono">{selectedAudit.request.requestId}</span>
                    </div>
                  ) : null}
                </div>

                {selectedAudit.changes.length > 0 ? (
                  <div>
                    <p className="mb-1.5 font-medium text-muted-foreground">
                      Changes ({selectedAudit.changes.length})
                    </p>
                    <div className="overflow-x-auto rounded-md border border-border">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-muted/40 text-[10px] uppercase tracking-wide text-muted-foreground">
                          <tr>
                            <th className="px-3 py-1.5 font-medium">Field Path</th>
                            <th className="px-2 py-1.5 font-medium">Type</th>
                            <th className="px-2 py-1.5 font-medium">Old Value</th>
                            <th className="px-3 py-1.5 font-medium">New Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                          {selectedAudit.changes.map((change, idx) => (
                            <tr key={`${change.path}-${idx}`}>
                              <td className="px-3 py-1.5 font-mono font-medium">{change.path}</td>
                              <td className="px-2 py-1.5">
                                <Badge variant={actionBadgeVariant(change.changeType)}>
                                  {change.changeType}
                                </Badge>
                              </td>
                              <td className="max-w-48 truncate px-2 py-1.5 font-mono text-muted-foreground" title={formatInlineValue(change.oldValue)}>
                                {formatInlineValue(change.oldValue)}
                              </td>
                              <td className="max-w-48 truncate px-3 py-1.5 font-mono" title={formatInlineValue(change.newValue)}>
                                {formatInlineValue(change.newValue)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}

                {selectedAudit.before !== undefined ? (
                  <div>
                    <p className="mb-1 font-medium text-muted-foreground">Before State</p>
                    <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                      {formatJsonBlock(selectedAudit.before)}
                    </pre>
                  </div>
                ) : null}

                {selectedAudit.after !== undefined ? (
                  <div>
                    <p className="mb-1 font-medium text-muted-foreground">After State</p>
                    <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                      {formatJsonBlock(selectedAudit.after)}
                    </pre>
                  </div>
                ) : null}

                <div>
                  <p className="mb-1 font-medium text-muted-foreground">Raw Payload</p>
                  <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                    {formatJsonBlock(selectedAudit.raw)}
                  </pre>
                </div>
              </div>
            ) : selectedAction ? (
              <div className="space-y-4 text-xs">
                <div className="grid gap-2 rounded-md border border-border/70 bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div><span className="text-muted-foreground">Actor:</span> {selectedAction.actorName}</div>
                  <div><span className="text-muted-foreground">Role:</span> {selectedAction.role || '—'}</div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-muted-foreground">Status:</span>
                    <Badge variant={actionBadgeVariant(selectedAction.status)}>{selectedAction.status}</Badge>
                  </div>
                  <div><span className="text-muted-foreground">Status Code:</span> {selectedAction.statusCode ?? '—'}</div>
                  <div>
                    <span className="text-muted-foreground">Duration:</span>{' '}
                    {selectedAction.durationMs !== null ? `${selectedAction.durationMs}ms` : '—'}
                  </div>
                  <div className="sm:col-span-2 lg:col-span-3">
                    <span className="text-muted-foreground">Message:</span> {selectedAction.message}
                  </div>
                </div>
                <div>
                  <p className="mb-1 font-medium text-muted-foreground">Raw Payload</p>
                  <pre className="overflow-x-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                    {formatJsonBlock(selectedAction.raw)}
                  </pre>
                </div>
              </div>
            ) : null}

            <div className="space-y-2 border-t border-border/70 pt-3">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Entity History ({inspectedResourceName || '—'} / {inspectedResourceId || '—'})
              </h3>
              {!canInspectEntityHistory ? (
                <p className="text-xs text-muted-foreground">
                  Entity history is only available for tracked resource types with a valid ID.
                </p>
              ) : entityHistoryQuery.isLoading ? (
                <p className="text-xs text-muted-foreground">Loading entity history...</p>
              ) : entityHistoryQuery.error instanceof Error ? (
                <p className="text-xs text-destructive">{entityHistoryQuery.error.message}</p>
              ) : (entityHistoryQuery.data?.length ?? 0) === 0 ? (
                <p className="text-xs text-muted-foreground">No additional entity history returned.</p>
              ) : (
                <div className="space-y-1.5">
                  {entityHistoryQuery.data?.map((item) => (
                    <div
                      key={`hist-${item.id}`}
                      className="flex items-center justify-between gap-2 rounded border border-border/70 px-2.5 py-1.5 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-medium">{item.action}</span>
                        <span className="mx-1.5 text-muted-foreground">by</span>
                        <span>{item.actorName}</span>
                      </div>
                      <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                        {formatTimestamp(item.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      <BillLogsRollbackPanel isSuperAdmin={isSuperAdmin} />
    </section>
  );
}
