'use client';

import { useMemo, useState } from 'react';
import { Activity, AlertCircle, Eye, History, RefreshCw, Search, ShieldCheck } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  useActionLogs,
  useAuditEntityHistory,
  useAuditSummary,
  useAuditTrail,
} from '@/features/audit/hooks/useAuditLogs';
import type { ActionLogEntry, AuditTrailEntry } from '@/features/audit/types/audit.types';

type AuditViewTab = 'audit' | 'actions';

const RESOURCE_FILTER_OPTIONS = [
  'ALL',
  'BillResource',
  'MemberResource',
  'VehicleResource',
  'BillingRuleResource',
  'BillingEntityResource',
  'BranchResource',
  'UserResource',
  'SettingResource',
  'PermissionResource',
  'ReportResource',
] as const;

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

function actionBadgeVariant(action: string): 'default' | 'secondary' | 'destructive' | 'outline' {
  const upper = action.toUpperCase();
  if (upper.includes('DELETE') || upper.includes('CANCEL') || upper.includes('DENY') || upper.includes('FAIL')) {
    return 'destructive';
  }
  if (upper.includes('CREATE') || upper.includes('APPROVE') || upper.includes('SUCCESS')) {
    return 'default';
  }
  if (upper.includes('UPDATE') || upper.includes('MODIFY') || upper.includes('ROLLBACK')) {
    return 'secondary';
  }
  return 'outline';
}

function formatJsonBlock(value: unknown): string {
  if (value === undefined || value === null) return '—';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function AuditLogsConsole() {
  const [activeTab, setActiveTab] = useState<AuditViewTab>('audit');
  const [resourceFilter, setResourceFilter] = useState<string>('ALL');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selectedAudit, setSelectedAudit] = useState<AuditTrailEntry | null>(null);
  const [selectedAction, setSelectedAction] = useState<ActionLogEntry | null>(null);

  const offset = (page - 1) * pageSize;

  const summaryQuery = useAuditSummary();
  const auditQuery = useAuditTrail(pageSize, offset, activeTab === 'audit');
  const actionLogsQuery = useActionLogs(resourceFilter, pageSize, offset, activeTab === 'actions');

  const inspectedResourceName = selectedAudit?.resourceName ?? selectedAction?.resourceName ?? '';
  const inspectedResourceId = selectedAudit?.resourceId ?? selectedAction?.resourceId ?? '';
  const entityHistoryQuery = useAuditEntityHistory(
    inspectedResourceName,
    inspectedResourceId,
    Boolean(selectedAudit || selectedAction),
  );

  const filteredAuditItems = useMemo(() => {
    const items = auditQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (resourceFilter !== 'ALL' && item.resourceName !== resourceFilter) {
        return false;
      }
      if (!term) return true;
      return [
        item.action,
        item.resourceName,
        item.resourceId,
        item.actorName,
        item.actorEmail,
        item.branchName,
        item.summary,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [auditQuery.data?.items, resourceFilter, search]);

  const filteredActionItems = useMemo(() => {
    const items = actionLogsQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    return items.filter((item) => {
      if (!term) return true;
      return [
        item.action,
        item.resourceName,
        item.resourceId,
        item.actorName,
        item.status,
        item.message,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [actionLogsQuery.data?.items, search]);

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

  const handleRefresh = () => {
    void summaryQuery.refetch();
    void activeQuery.refetch();
  };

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
            <CardTitle className="text-xs font-medium text-muted-foreground">Total Audited Events</CardTitle>
          </CardHeader>
          <CardContent className="text-2xl font-semibold tabular-nums">
            {summaryQuery.isLoading ? '—' : (summary?.totalEvents ?? 0).toLocaleString()}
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

      {summary && (summary.byAction.length > 0 || summary.byResource.length > 0) ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border/70 bg-card px-4 py-2.5 text-xs">
          <span className="font-medium text-muted-foreground">Breakdown:</span>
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
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter loaded entries..."
                  aria-label="Filter loaded audit entries"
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
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {activeQuery.isLoading ? (
            <div className="flex min-h-48 items-center justify-center p-6">
              <LoadingSpinner label="Loading audit records..." />
            </div>
          ) : activeTab === 'audit' ? (
            filteredAuditItems.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">
                No audit trail entries matched the current filters.
              </div>
            ) : (
              <Table className="min-w-[920px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Resource</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Branch / IP</TableHead>
                    <TableHead>Summary</TableHead>
                    <TableHead className="text-right">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredAuditItems.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                        {formatTimestamp(entry.timestamp)}
                      </TableCell>
                      <TableCell>
                        <Badge variant={actionBadgeVariant(entry.action)}>{entry.action}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{entry.resourceName}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{entry.resourceId}</div>
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-foreground">{entry.actorName}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {entry.actorEmail || entry.actorRole || entry.actorId || '—'}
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
            <Table className="min-w-[860px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Resource</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Status</TableHead>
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
                      <div className="font-mono text-[11px] text-muted-foreground">{entry.resourceId}</div>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-medium text-foreground">{entry.actorName}</div>
                      {entry.actorId ? <div className="font-mono text-[11px] text-muted-foreground">{entry.actorId}</div> : null}
                    </TableCell>
                    <TableCell>
                      <Badge variant={actionBadgeVariant(entry.status)}>{entry.status}</Badge>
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

      <Dialog
        open={Boolean(selectedAudit || selectedAction)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedAudit(null);
            setSelectedAction(null);
          }
        }}
      >
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <History className="size-4 text-primary" aria-hidden="true" />
              {selectedAudit
                ? `${selectedAudit.action} · ${selectedAudit.resourceName} (${selectedAudit.resourceId})`
                : selectedAction
                  ? `${selectedAction.action} · ${selectedAction.resourceName} (${selectedAction.resourceId})`
                  : 'Event Details'}
            </DialogTitle>
            <DialogDescription>
              {formatTimestamp(selectedAudit?.timestamp ?? selectedAction?.timestamp ?? '')}
            </DialogDescription>
          </DialogHeader>

          {selectedAudit ? (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 rounded-md border border-border/70 bg-muted/20 p-3 sm:grid-cols-2">
                <div><span className="text-muted-foreground">Actor:</span> {selectedAudit.actorName}</div>
                <div><span className="text-muted-foreground">Email:</span> {selectedAudit.actorEmail || '—'}</div>
                <div><span className="text-muted-foreground">Tenant:</span> {selectedAudit.tenantId || '—'}</div>
                <div><span className="text-muted-foreground">Branch:</span> {selectedAudit.branchName || selectedAudit.branchId || '—'}</div>
                <div><span className="text-muted-foreground">IP:</span> {selectedAudit.ipAddress || '—'}</div>
                <div><span className="text-muted-foreground">Role:</span> {selectedAudit.actorRole || '—'}</div>
              </div>

              {selectedAudit.before !== undefined ? (
                <div>
                  <p className="mb-1 font-medium text-muted-foreground">Before</p>
                  <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                    {formatJsonBlock(selectedAudit.before)}
                  </pre>
                </div>
              ) : null}

              {selectedAudit.after !== undefined ? (
                <div>
                  <p className="mb-1 font-medium text-muted-foreground">After</p>
                  <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                    {formatJsonBlock(selectedAudit.after)}
                  </pre>
                </div>
              ) : null}

              <div>
                <p className="mb-1 font-medium text-muted-foreground">Raw Payload</p>
                <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                  {formatJsonBlock(selectedAudit.raw)}
                </pre>
              </div>
            </div>
          ) : selectedAction ? (
            <div className="space-y-4 text-xs">
              <div className="grid gap-2 rounded-md border border-border/70 bg-muted/20 p-3 sm:grid-cols-2">
                <div><span className="text-muted-foreground">Actor:</span> {selectedAction.actorName}</div>
                <div><span className="text-muted-foreground">Status:</span> {selectedAction.status}</div>
                <div className="sm:col-span-2"><span className="text-muted-foreground">Message:</span> {selectedAction.message}</div>
              </div>
              <div>
                <p className="mb-1 font-medium text-muted-foreground">Raw Payload</p>
                <pre className="max-h-48 overflow-auto rounded-md border border-border bg-muted/30 p-2.5 text-[11px]">
                  {formatJsonBlock(selectedAction.raw)}
                </pre>
              </div>
            </div>
          ) : null}

          <div className="space-y-2 border-t border-border/70 pt-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Entity History ({inspectedResourceName} / {inspectedResourceId})
            </h3>
            {entityHistoryQuery.isLoading ? (
              <p className="text-xs text-muted-foreground">Loading entity history...</p>
            ) : entityHistoryQuery.error instanceof Error ? (
              <p className="text-xs text-destructive">{entityHistoryQuery.error.message}</p>
            ) : (entityHistoryQuery.data?.length ?? 0) === 0 ? (
              <p className="text-xs text-muted-foreground">No additional entity history returned.</p>
            ) : (
              <div className="max-h-44 space-y-1.5 overflow-auto pr-1">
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
        </DialogContent>
      </Dialog>
    </section>
  );
}
