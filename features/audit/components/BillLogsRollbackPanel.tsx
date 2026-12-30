'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, History, RefreshCw, RotateCcw, Search, ShieldAlert, X } from 'lucide-react';

import { LoadingSpinner } from '@/components/common/LoadingSpinner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import {
  fetchBillLogs,
  rollbackBillV1,
  type BillLogEntry,
} from '@/features/billing/api/bills-v1.api';
import { memberKeys } from '@/lib/query/member-keys';
import {
  auditKeys,
  billsV1Keys,
  dashboardKeys,
  receiptsKeys,
  reportsKeys,
} from '@/lib/query/query-keys';
import { Role } from '@/types/auth';
import { cn } from '@/utils/cn';

export interface BillLogsRollbackPanelProps {
  isSuperAdmin?: boolean;
}

export function matchesBillRollbackConfirmation(
  target: Pick<BillLogEntry, 'billId' | 'receiptNumber'>,
  typedConfirmation: string,
): boolean {
  const trimmed = typedConfirmation.trim();
  if (!trimmed) return false;
  const candidates = [target.billId.trim(), target.receiptNumber?.trim() ?? ''].filter(Boolean);
  return candidates.includes(trimmed);
}

function formatLogTimestamp(value: string): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatTotalAmount(value: number | undefined): string {
  if (value === undefined || !Number.isFinite(value)) return '—';
  return `Rs. ${value.toLocaleString('en-IN')}`;
}

export function BillLogsRollbackPanelContent({ isSuperAdmin }: { isSuperAdmin: boolean }) {
  if (!isSuperAdmin) {
    return null;
  }
  return <BillLogsRollbackPanelInner />;
}

export function BillLogsRollbackPanel({ isSuperAdmin: isSuperAdminOverride }: BillLogsRollbackPanelProps) {
  const { user, hasRole } = useAuth();
  const isSuperAdmin = isSuperAdminOverride ?? (
    hasRole(Role.SuperAdmin) || user?.role?.trim().toLowerCase() === 'superadmin'
  );

  return <BillLogsRollbackPanelContent isSuperAdmin={isSuperAdmin} />;
}

function BillLogsRollbackPanelInner() {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [billIdInput, setBillIdInput] = useState('');
  const [appliedBillId, setAppliedBillId] = useState('');
  const [rollbackTarget, setRollbackTarget] = useState<BillLogEntry | null>(null);
  const [confirmationInput, setConfirmationInput] = useState('');
  const [reasonInput, setReasonInput] = useState('');
  const [rollbackError, setRollbackError] = useState<string | null>(null);

  const logsQuery = useQuery({
    queryKey: billsV1Keys.logs(appliedBillId || undefined),
    queryFn: ({ signal }) => fetchBillLogs(appliedBillId || undefined, signal),
  });

  const rollbackMutation = useMutation({
    mutationFn: ({ billId, reason }: { billId: string; reason?: string }) => (
      rollbackBillV1(billId, reason)
    ),
    onSuccess: async (_data, variables) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: billsV1Keys.all }),
        queryClient.invalidateQueries({ queryKey: receiptsKeys.all }),
        queryClient.invalidateQueries({ queryKey: auditKeys.all }),
        queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
        queryClient.invalidateQueries({ queryKey: reportsKeys.all }),
        queryClient.invalidateQueries({ queryKey: memberKeys.all }),
      ]);
      toast({
        title: `Bill #${variables.billId} rolled back`,
        description: 'Pre-repair archived snapshot restored and caches invalidated.',
      });
      setRollbackTarget(null);
      setConfirmationInput('');
      setReasonInput('');
      setRollbackError(null);
    },
    onError: (error) => {
      const message = error instanceof Error ? error.message : 'Unable to roll back bill.';
      setRollbackError(message);
      toast({
        title: 'Bill rollback failed',
        description: message,
        variant: 'destructive',
      });
    },
  });

  const logs = logsQuery.data ?? [];
  const isConfirmationValid = rollbackTarget
    ? matchesBillRollbackConfirmation(rollbackTarget, confirmationInput)
    : false;

  const handleApplyFilter = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAppliedBillId(billIdInput.trim());
    setRollbackTarget(null);
    setConfirmationInput('');
    setReasonInput('');
    setRollbackError(null);
  };

  const handleResetFilter = () => {
    setBillIdInput('');
    setAppliedBillId('');
    setRollbackTarget(null);
    setConfirmationInput('');
    setReasonInput('');
    setRollbackError(null);
  };

  const handleSelectRollback = (entry: BillLogEntry) => {
    setRollbackTarget(entry);
    setConfirmationInput('');
    setReasonInput('');
    setRollbackError(null);
  };

  const handleConfirmRollback = async () => {
    if (!rollbackTarget || !rollbackTarget.billId || !isConfirmationValid || rollbackMutation.isPending) {
      return;
    }
    setRollbackError(null);
    await rollbackMutation.mutateAsync({
      billId: rollbackTarget.billId,
      reason: reasonInput.trim() || undefined,
    });
  };

  return (
    <Card className="overflow-hidden border-border/80 bg-white shadow-none">
      <CardHeader className="space-y-3 border-b border-border/70 pb-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#FFF6F0] text-[#EA5A29]">
              <History className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base font-semibold text-[#111215]">
                  Bill Logs &amp; Rollback (SuperAdmin)
                </CardTitle>
                <Badge variant="outline" size="sm" className="border-[#EA5A29]/30 bg-[#FFF6F0] text-[#EA5A29]">
                  /api/v1/bills/logs &amp; rollback
                </Badge>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                Inspect bill modifications and repairs, or restore a bill to its archived pre-repair snapshot with inline ID verification.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5 self-start sm:self-auto"
            disabled={logsQuery.isFetching || rollbackMutation.isPending}
            onClick={() => void logsQuery.refetch()}
          >
            <RefreshCw className={cn('size-3.5', logsQuery.isFetching && 'animate-spin')} aria-hidden="true" />
            Refresh Bill Logs
          </Button>
        </div>

        <form onSubmit={handleApplyFilter} className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={billIdInput}
              onChange={(event) => setBillIdInput(event.target.value)}
              placeholder="Filter by Bill ID (e.g. 1204)"
              aria-label="Filter bill logs by Bill ID"
              className="h-9 pl-8 text-xs"
            />
          </div>
          <Button type="submit" size="sm" className="h-9 bg-[#EA5A29] text-white hover:bg-[#CE4522]">
            {billIdInput.trim() ? 'Filter Bill ID' : 'All Bill Logs'}
          </Button>
          {appliedBillId ? (
            <Button type="button" variant="ghost" size="sm" onClick={handleResetFilter} className="h-9 gap-1 text-xs">
              <X className="size-3.5" aria-hidden="true" />
              All Logs
            </Button>
          ) : null}
        </form>
      </CardHeader>

      <CardContent className="space-y-4 p-0">
        {rollbackTarget ? (
          <div
            role="region"
            aria-label="Inline Bill Rollback Confirmation"
            className="m-4 space-y-3 rounded-xl border border-[#EA5A29]/40 bg-[#FFF6F0]/70 p-4 text-xs"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#EA5A29]" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[#111215]">
                    Confirm Rollback for Bill #{rollbackTarget.billId}
                    {rollbackTarget.receiptNumber ? ` (Receipt ${rollbackTarget.receiptNumber})` : ''}
                  </p>
                  <p className="mt-0.5 text-muted-foreground">
                    Previous Total: <strong>{formatTotalAmount(rollbackTarget.previousTotal)}</strong> · Current Total:{' '}
                    <strong>{formatTotalAmount(rollbackTarget.newTotal)}</strong>
                    {rollbackTarget.archivedBillId ? ` · Archived Snapshot #${rollbackTarget.archivedBillId}` : ''}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={rollbackMutation.isPending}
                onClick={() => {
                  setRollbackTarget(null);
                  setConfirmationInput('');
                  setReasonInput('');
                  setRollbackError(null);
                }}
              >
                <X className="mr-1 size-3.5" aria-hidden="true" />
                Cancel
              </Button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="bill-rollback-confirm-id" className="text-xs font-medium text-[#111215]">
                  Type exact Bill ID ({rollbackTarget.billId})
                  {rollbackTarget.receiptNumber ? ` or Receipt No. (${rollbackTarget.receiptNumber})` : ''} *
                </Label>
                <Input
                  id="bill-rollback-confirm-id"
                  value={confirmationInput}
                  onChange={(event) => setConfirmationInput(event.target.value)}
                  placeholder={rollbackTarget.billId}
                  disabled={rollbackMutation.isPending}
                  className="h-8 bg-white font-mono text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="bill-rollback-reason" className="text-xs font-medium text-[#111215]">
                  Rollback Reason (Optional)
                </Label>
                <Input
                  id="bill-rollback-reason"
                  value={reasonInput}
                  onChange={(event) => setReasonInput(event.target.value)}
                  placeholder="e.g. Restore pre-repair bill snapshot"
                  disabled={rollbackMutation.isPending}
                  className="h-8 bg-white text-xs"
                />
              </div>
            </div>

            {rollbackError ? (
              <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {rollbackError}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={rollbackMutation.isPending}
                onClick={() => {
                  setRollbackTarget(null);
                  setConfirmationInput('');
                  setReasonInput('');
                  setRollbackError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={!isConfirmationValid || rollbackMutation.isPending}
                loading={rollbackMutation.isPending}
                onClick={() => void handleConfirmRollback()}
                className="gap-1.5 bg-[#EA5A29] text-white hover:bg-[#CE4522]"
              >
                <RotateCcw className="size-3.5" aria-hidden="true" />
                Confirm Rollback
              </Button>
            </div>
          </div>
        ) : null}

        {logsQuery.error instanceof Error ? (
          <div
            role="alert"
            className="m-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-xs text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{logsQuery.error.message}</span>
          </div>
        ) : logsQuery.isLoading ? (
          <div className="flex min-h-36 items-center justify-center p-6">
            <LoadingSpinner label="Loading bill logs..." size="sm" />
          </div>
        ) : logs.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            {appliedBillId
              ? `No modification or repair logs found for Bill #${appliedBillId}.`
              : 'No bill modification or repair logs found.'}
          </div>
        ) : (
          <Table className="min-w-[880px]">
            <TableHeader>
              <TableRow>
                <TableHead>Timestamp</TableHead>
                <TableHead>Bill / Receipt</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Actor</TableHead>
                <TableHead>Totals</TableHead>
                <TableHead>Remarks</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {logs.map((entry) => {
                const isSelected = rollbackTarget?.id === entry.id;
                const canRollback = Boolean(entry.billId) && entry.rolledBack !== true;

                return (
                  <TableRow key={entry.id} className={cn(isSelected && 'bg-[#FFF6F0]/60')}>
                    <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                      {formatLogTimestamp(entry.timestamp)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="font-mono font-semibold text-foreground">
                        {entry.billId ? `#${entry.billId}` : '—'}
                      </div>
                      {entry.receiptNumber ? (
                        <div className="font-mono text-[11px] text-muted-foreground">
                          {entry.receiptNumber}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline" size="sm">
                        {entry.action}
                      </Badge>
                      {entry.rolledBack ? (
                        <p className="mt-1 text-[10px] font-medium text-emerald-700">Rolled back</p>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs text-foreground">{entry.actorName}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs tabular-nums">
                      <span>{formatTotalAmount(entry.previousTotal)}</span>
                      <span className="mx-1 text-muted-foreground">→</span>
                      <span className="font-medium text-foreground">{formatTotalAmount(entry.newTotal)}</span>
                    </TableCell>
                    <TableCell className="max-w-64 truncate text-xs text-muted-foreground" title={entry.remarks}>
                      {entry.remarks || '—'}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={!canRollback || rollbackMutation.isPending}
                        onClick={() => handleSelectRollback(entry)}
                        className="gap-1 border-[#EA5A29]/40 text-[#EA5A29] hover:bg-[#FFF6F0] hover:text-[#CE4522]"
                      >
                        <RotateCcw className="size-3" aria-hidden="true" />
                        Rollback
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
