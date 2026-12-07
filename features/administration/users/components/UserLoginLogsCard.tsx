'use client';

import { useMemo, useState } from 'react';
import { AlertCircle, Search, ShieldCheck } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import type { UserLoginLogEntry } from '../api/user-login-logs.api';
import type { UserRecord } from '../types/user.types';
import { formatLastLogin } from '../utils/user-management';
import { toNepaliDigits } from '@/utils/numbers';

type LoginOutcomeFilter = 'all' | 'SUCCESS' | 'FAILURE';

function formatOutcomeLabel(outcome: UserLoginLogEntry['outcome']): string {
  if (outcome === 'SUCCESS') return 'सफल';
  if (outcome === 'FAILURE') return 'असफल';
  return 'अज्ञात';
}

function outcomeBadgeClassName(outcome: UserLoginLogEntry['outcome']): string {
  if (outcome === 'SUCCESS') {
    return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  }
  if (outcome === 'FAILURE') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'border-border bg-muted text-muted-foreground';
}

export function UserLoginLogsCard({
  logs,
  users,
  tenantLabel,
  canReadAudit,
  isLoading,
  isForbidden,
  error,
}: {
  logs: readonly UserLoginLogEntry[];
  users: readonly UserRecord[];
  tenantLabel: string;
  canReadAudit: boolean;
  isLoading: boolean;
  isForbidden: boolean;
  error: string | null;
}) {
  const [search, setSearch] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState<LoginOutcomeFilter>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  const usersById = useMemo(
    () => new Map(users.map((user) => [user.id.trim(), user])),
    [users],
  );
  const usersByEmail = useMemo(
    () => new Map(users.map((user) => [user.email.trim().toLowerCase(), user])),
    [users],
  );

  const enrichedLogs = useMemo(() => logs.map((entry) => {
    const matchedUser = (entry.actorId ? usersById.get(entry.actorId.trim()) : undefined)
      ?? (entry.resourceId && entry.resourceId !== '—' ? usersById.get(entry.resourceId.trim()) : undefined)
      ?? (entry.actorEmail ? usersByEmail.get(entry.actorEmail.trim().toLowerCase()) : undefined);

    const resolvedName = entry.actorName && entry.actorName !== entry.actorEmail && entry.actorName.toLowerCase() !== 'system'
      ? entry.actorName
      : (matchedUser?.name || entry.actorName || matchedUser?.email || '—');
    const resolvedEmail = entry.actorEmail || matchedUser?.email || '';
    const resolvedRole = entry.actorRole || matchedUser?.role || '';
    const resolvedBranch = entry.branchName || matchedUser?.branchName || entry.sanghBranch || '—';

    return {
      entry,
      resolvedName,
      resolvedEmail,
      resolvedRole,
      resolvedBranch,
    };
  }), [logs, usersByEmail, usersById]);

  const filteredLogs = useMemo(() => {
    const term = search.trim().toLowerCase();
    return enrichedLogs.filter(({ entry, resolvedName, resolvedEmail, resolvedRole, resolvedBranch }) => {
      if (outcomeFilter !== 'all' && entry.outcome !== outcomeFilter) {
        return false;
      }
      if (!term) return true;
      return [
        resolvedName,
        resolvedEmail,
        resolvedRole,
        resolvedBranch,
        entry.ipAddress,
        entry.userAgent,
        entry.summary,
        entry.auditId,
      ]
        .join(' ')
        .toLowerCase()
        .includes(term);
    });
  }, [enrichedLogs, outcomeFilter, search]);

  const pageCount = Math.max(1, Math.ceil(filteredLogs.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageLogs = filteredLogs.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">प्रयोगकर्ता लगइन लग</h2>
            {tenantLabel ? (
              <Badge variant="outline" className="gap-1 text-xs font-medium">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                टेनेन्ट: {tenantLabel}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground" aria-live="polite">
            {toNepaliDigits(filteredLogs.length)}/{toNepaliDigits(logs.length)} लग देखाइएको
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1 sm:flex-initial">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="प्रयोगकर्ता, इमेल, शाखा वा IP खोज्नुहोस्..."
              aria-label="लगइन लग खोज्नुहोस्"
              className="h-9 pl-8"
            />
          </div>
          <Select
            value={outcomeFilter}
            onValueChange={(value) => {
              setOutcomeFilter(value as LoginOutcomeFilter);
              setPage(1);
            }}
          >
            <SelectTrigger className="h-9 w-36" aria-label="लगइन अवस्था फिल्टर">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">सबै अवस्था</SelectItem>
              <SelectItem value="SUCCESS">सफल</SelectItem>
              <SelectItem value="FAILURE">असफल</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {!canReadAudit || isForbidden ? (
        <div
          role="status"
          className="rounded-lg border border-border bg-muted/30 px-4 py-6 text-center text-sm text-muted-foreground"
        >
          लगइन अडिट लग हेर्न AuditTrailResource (READ) अनुमति आवश्यक छ।
        </div>
      ) : error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : isLoading ? (
        <div className="flex min-h-40 items-center justify-center p-6">
          <LoadingSpinner label="लगइन लग लोड हुँदैछ..." size="sm" />
        </div>
      ) : filteredLogs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-sm text-muted-foreground">
          यो टेनेन्टका लागि कुनै लगइन लग भेटिएन।
        </div>
      ) : (
        <>
          <Table className="min-w-[820px]">
            <TableHeader>
              <TableRow>
                <TableHead>समय</TableHead>
                <TableHead>प्रयोगकर्ता</TableHead>
                <TableHead>भूमिका</TableHead>
                <TableHead>शाखा</TableHead>
                <TableHead>अवस्था</TableHead>
                <TableHead>IP / विवरण</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pageLogs.map(({ entry, resolvedName, resolvedEmail, resolvedRole, resolvedBranch }) => (
                <TableRow key={entry.id}>
                  <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                    {formatLastLogin(entry.timestamp, entry.timestamp || '—')}
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="font-medium text-foreground">{resolvedName}</div>
                    {resolvedEmail ? (
                      <div className="break-all text-xs text-muted-foreground">{resolvedEmail}</div>
                    ) : null}
                  </TableCell>
                  <TableCell>
                    {resolvedRole ? (
                      <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium">
                        {resolvedRole}
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{resolvedBranch}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${outcomeBadgeClassName(entry.outcome)}`}
                    >
                      {formatOutcomeLabel(entry.outcome)}
                      {entry.statusCode ? ` (${entry.statusCode})` : ''}
                    </Badge>
                  </TableCell>
                  <TableCell className="max-w-64 text-xs text-muted-foreground">
                    {entry.ipAddress ? (
                      <div className="font-mono text-foreground">{entry.ipAddress}</div>
                    ) : null}
                    <div className="truncate" title={entry.userAgent || entry.summary}>
                      {entry.userAgent || entry.summary}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <DataTablePagination
            page={currentPage}
            pageSize={pageSize}
            total={filteredLogs.length}
            pageSizeOptions={[10, 25, 50]}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            labels={{ ariaLabel: 'लगइन लग पृष्ठहरू' }}
          />
        </>
      )}
    </Card>
  );
}
