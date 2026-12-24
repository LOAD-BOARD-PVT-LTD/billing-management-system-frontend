'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Cpu,
  Download,
  Info,
  Loader2,
  Search,
  Terminal,
  XCircle,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  TQMS_SYNC_STAGES,
  type TqmsDataSyncResult,
  type TqmsLiveSyncTelemetry,
  type TqmsLiveSyncViewModel,
  type TqmsSyncLogTone,
  type TqmsSyncStageId,
} from '@/features/settings/utils/tqms-data-sync';
import { formatNumber, toNepaliDigits } from '@/utils/numbers';

function formatLogTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '--:--:--';
  return toNepaliDigits(new Intl.DateTimeFormat('en-GB', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(date));
}

const STAGE_LABEL_BY_ID: Record<TqmsSyncStageId, string> = Object.fromEntries(
  TQMS_SYNC_STAGES.map((stage) => [stage.id, stage.shortLabel]),
) as Record<TqmsSyncStageId, string>;

function toneBadgeClass(tone: TqmsSyncLogTone): string {
  switch (tone) {
    case 'success':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700';
    case 'warning':
      return 'border-amber-200 bg-amber-50 text-amber-800';
    case 'error':
      return 'border-destructive/30 bg-destructive/10 text-destructive';
    case 'progress':
      return 'border-blue-200 bg-blue-50 text-blue-700';
    default:
      return 'border-border bg-muted text-muted-foreground';
  }
}

export function TqmsSyncPipelineView({
  viewModel,
  telemetry,
  selectedStageId,
  onSelectStage,
}: {
  viewModel: TqmsLiveSyncViewModel;
  telemetry: TqmsLiveSyncTelemetry;
  selectedStageId: TqmsSyncStageId;
  onSelectStage: (stageId: TqmsSyncStageId) => void;
}) {
  const inspectedStage = viewModel.stages.find((stage) => stage.id === selectedStageId) ?? viewModel.stages[0];
  const inspectedLogs = useMemo(
    () => telemetry.logs.filter((entry) => entry.stage === inspectedStage.id).slice(-3).reverse(),
    [inspectedStage.id, telemetry.logs],
  );
  const activeWorkerCount = viewModel.workerSlots.filter((slot) => slot.state === 'active').length;

  return (
    <div className="space-y-4">
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
        {viewModel.stages.map((stage) => {
          const isSelected = stage.id === selectedStageId;
          const isActive = stage.status === 'active';
          const isDone = stage.status === 'completed';
          const isError = stage.status === 'error';

          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => onSelectStage(stage.id)}
              aria-pressed={isSelected}
              className={`group flex flex-col justify-between rounded-lg border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                isActive
                  ? 'border-blue-400 bg-blue-50/70 shadow-sm ring-1 ring-blue-200'
                  : isDone
                    ? 'border-emerald-200 bg-emerald-50/45 hover:bg-emerald-50/70'
                    : isError
                      ? 'border-destructive/40 bg-destructive/5 hover:bg-destructive/10'
                      : isSelected
                        ? 'border-primary/50 bg-accent/40'
                        : 'border-border/80 bg-card hover:border-border hover:bg-muted/30'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                      isActive
                        ? 'bg-blue-600 text-white'
                        : isDone
                          ? 'bg-emerald-600 text-white'
                          : isError
                            ? 'bg-destructive text-destructive-foreground'
                            : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {isDone ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : isActive ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : isError ? (
                      <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      toNepaliDigits(stage.order)
                    )}
                  </span>
                  चरण {toNepaliDigits(stage.order)}
                </span>
                <span className="text-[11px] font-semibold tabular-nums text-foreground">
                  {toNepaliDigits(stage.progress)}%
                </span>
              </div>

              <div className="mt-2.5">
                <p className="text-xs font-semibold text-foreground">{stage.label}</p>
                <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground">
                  {isActive ? 'अहिले चलिरहेको...' : isDone ? 'सफलतापूर्वक पूरा' : isError ? 'त्रुटि देखियो' : 'प्रतीक्षारत'}
                </p>
              </div>

              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className={`relative h-full rounded-full transition-all duration-300 ${
                    isDone
                      ? 'bg-emerald-500'
                      : isError
                        ? 'bg-destructive'
                        : isActive
                          ? 'bg-blue-600'
                          : 'bg-muted-foreground/20'
                  }`}
                  style={{ width: `${stage.progress}%` }}
                >
                  {isActive ? (
                    <span className="animate-tqms-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/60 to-transparent" />
                  ) : null}
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <section
        aria-label="चयन गरिएको चरणको विवरण"
        className="rounded-lg border border-border/80 bg-muted/20 p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="text-[11px]">
                चरण {toNepaliDigits(inspectedStage.order)}: {inspectedStage.label}
              </Badge>
              <span className="text-[11px] text-muted-foreground">
                {inspectedStage.status === 'active'
                  ? 'सक्रिय'
                  : inspectedStage.status === 'completed'
                    ? 'पूर्ण'
                    : inspectedStage.status === 'error'
                      ? 'त्रुटि'
                      : 'प्रतीक्षारत'}
              </span>
            </div>
            <h4 className="text-sm font-semibold text-foreground">यो चरणमा के काम हुन्छ?</h4>
            <p className="text-xs leading-5 text-muted-foreground">
              {inspectedStage.status === 'active'
                ? inspectedStage.activeDescription
                : inspectedStage.status === 'completed'
                  ? inspectedStage.completedDescription
                  : inspectedStage.description}
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <Info className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            {inspectedStage.technicalDetail}
          </span>
        </div>

        {inspectedLogs.length > 0 ? (
          <div className="mt-3 space-y-1.5 border-t border-border/70 pt-3">
            <p className="text-[11px] font-medium text-muted-foreground">यस चरणका हालका गतिविधिहरू</p>
            <ul className="space-y-1">
              {inspectedLogs.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono text-[11px] text-muted-foreground">{formatLogTime(entry.timestamp)}</span>
                  <span className="font-medium text-foreground">{entry.title}</span>
                  {entry.badge ? (
                    <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                      {toNepaliDigits(entry.badge)}
                    </Badge>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section aria-label="समानान्तर वर्कर गतिविधि" className="rounded-lg border border-border/80 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-primary" aria-hidden="true" />
            <h4 className="text-xs font-semibold text-foreground">
              समानान्तर वर्कर पूल ({toNepaliDigits(viewModel.workerSlots.length)} थ्रेड · ब्याच आकार {toNepaliDigits(telemetry.batchSize)})
            </h4>
          </div>
          <span className="text-[11px] text-muted-foreground">
            {viewModel.phase === 'syncing'
              ? `${toNepaliDigits(activeWorkerCount)} वर्कर सक्रिय`
              : viewModel.phase === 'completed'
                ? 'सबै वर्कर सम्पन्न'
                : 'स्ट्यान्डबाई'}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
          {viewModel.workerSlots.map((slot) => (
            <div
              key={slot.id}
              className={`rounded-md border px-2.5 py-2 text-center transition-colors ${
                slot.state === 'active'
                  ? 'border-blue-300 bg-blue-50/70'
                  : slot.state === 'done'
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : slot.state === 'error'
                      ? 'border-destructive/30 bg-destructive/5'
                      : 'border-border/70 bg-muted/20'
              }`}
            >
              <div className="flex items-center justify-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    slot.state === 'active'
                      ? 'animate-pulse bg-blue-600'
                      : slot.state === 'done'
                        ? 'bg-emerald-500'
                        : slot.state === 'error'
                          ? 'bg-destructive'
                          : 'bg-slate-300'
                  }`}
                />
                <span className="font-mono text-[11px] font-semibold text-foreground">{slot.label}</span>
              </div>
              <p className="mt-1 truncate text-[10px] text-muted-foreground">{slot.taskLabel}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

type LogFilterMode = 'all' | 'progress' | 'alerts';

export function TqmsSyncLiveConsoleView({
  viewModel,
  telemetry,
}: {
  viewModel: TqmsLiveSyncViewModel;
  telemetry: TqmsLiveSyncTelemetry;
}) {
  const [filter, setFilter] = useState<LogFilterMode>('all');
  const [copied, setCopied] = useState(false);
  const logViewportRef = useRef<HTMLDivElement | null>(null);

  const visibleLogs = useMemo(() => {
    if (filter === 'progress') {
      return telemetry.logs.filter((entry) => entry.tone === 'progress' || entry.tone === 'success');
    }
    if (filter === 'alerts') {
      return telemetry.logs.filter((entry) => entry.tone === 'warning' || entry.tone === 'error');
    }
    return telemetry.logs;
  }, [filter, telemetry.logs]);

  useEffect(() => {
    const node = logViewportRef.current;
    if (!node || viewModel.phase !== 'syncing') return;
    node.scrollTop = node.scrollHeight;
  }, [visibleLogs.length, viewModel.phase]);

  const handleCopy = async () => {
    if (!visibleLogs.length || typeof navigator === 'undefined' || !navigator.clipboard) return;
    const text = visibleLogs
      .map((entry) => `[${formatLogTime(entry.timestamp)}] [${STAGE_LABEL_BY_ID[entry.stage]}] ${entry.title}${entry.detail ? ` — ${entry.detail}` : ''}`)
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-border/80 bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="गतिविधि फिल्टर">
          <span className="mr-1 inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Terminal className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
            लाइभ गतिविधि
          </span>
          {(
            [
              { id: 'all', label: 'सबै' },
              { id: 'progress', label: 'प्रगति' },
              { id: 'alerts', label: 'चेतावनी / त्रुटि' },
            ] as const
          ).map((option) => (
            <Button
              key={option.id}
              type="button"
              size="xs"
              variant={filter === option.id ? 'default' : 'outline'}
              onClick={() => setFilter(option.id)}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="secondary" className="text-[11px]">
            {toNepaliDigits(visibleLogs.length)} लग
          </Badge>
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="gap-1.5"
            disabled={visibleLogs.length === 0}
            onClick={() => void handleCopy()}
          >
            {copied ? <Check className="h-3 w-3 text-emerald-600" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
            {copied ? 'प्रतिलिपि भयो' : 'लग प्रतिलिपि'}
          </Button>
        </div>
      </div>

      <div
        ref={logViewportRef}
        role="log"
        aria-live="polite"
        className="h-64 overflow-y-auto rounded-md border border-border bg-slate-950 p-3 font-mono text-[11px] text-slate-100"
      >
        {visibleLogs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 text-center text-slate-400">
            <Clock3 className="h-5 w-5 opacity-70" aria-hidden="true" />
            <p>अहिलेसम्म कुनै सिंक गतिविधि रेकर्ड भएको छैन।</p>
            <p className="text-[10px] opacity-80">सिंक सुरु गरेपछि प्रत्येक चरण र सर्भर इभेन्ट यहाँ प्रत्यक्ष देखिनेछ।</p>
          </div>
        ) : (
          <ul className="space-y-1.5">
            {visibleLogs.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-wrap items-start gap-2 rounded border border-white/5 bg-white/[0.03] px-2.5 py-1.5"
              >
                <span className="shrink-0 text-slate-400">{formatLogTime(entry.timestamp)}</span>
                <span className={`shrink-0 rounded border px-1.5 py-0 text-[10px] font-medium ${toneBadgeClass(entry.tone)}`}>
                  {STAGE_LABEL_BY_ID[entry.stage]}
                </span>
                <span className="min-w-0 flex-1 break-words text-slate-100">
                  {toNepaliDigits(entry.title)}
                  {entry.detail ? (
                    <span className="ml-1.5 text-slate-400">— {toNepaliDigits(entry.detail)}</span>
                  ) : null}
                </span>
                {entry.badge ? (
                  <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-sky-300">
                    {toNepaliDigits(entry.badge)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {viewModel.phase === 'syncing' ? (
          <div className="mt-2 flex items-center gap-2 border-t border-white/10 pt-2 text-sky-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            <span>{viewModel.headline}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function TqmsSyncSummaryView({
  viewModel,
  telemetry,
  result,
  skippedHeadings,
  skippedCount,
  skippedHelpText,
  exportLabel,
  branchFilterLabel,
  lastErrorLabel,
  onExportSkipped,
}: {
  viewModel: TqmsLiveSyncViewModel;
  telemetry: TqmsLiveSyncTelemetry;
  result: TqmsDataSyncResult | null;
  skippedHeadings: string[];
  skippedCount: number | null;
  skippedHelpText: string;
  exportLabel: string;
  branchFilterLabel: string;
  lastErrorLabel: string;
  onExportSkipped: () => void;
}) {
  const [search, setSearch] = useState('');
  const allSkippedRecords = useMemo(() => (
    telemetry.skippedRecords.length >= (result?.skippedRecords.length ?? 0)
      ? telemetry.skippedRecords
      : (result?.skippedRecords ?? [])
  ), [result?.skippedRecords, telemetry.skippedRecords]);
  const effectiveSkippedCount = skippedCount ?? (allSkippedRecords.length > 0 ? allSkippedRecords.length : null);
  const syncedCount = result?.syncedCount ?? telemetry.syncedCount ?? 0;
  const createdCount = result?.createdCount ?? telemetry.createdCount;
  const updatedCount = result?.updatedCount ?? telemetry.updatedCount;
  const failedCount = result?.failedCount ?? telemetry.failedCount;
  const duplicatesFiltered = result?.duplicatesFiltered ?? telemetry.duplicatesFiltered;
  const totalProcessed = syncedCount + (effectiveSkippedCount ?? 0) + (failedCount ?? 0);
  const syncedPercent = totalProcessed > 0 ? Math.round((syncedCount / totalProcessed) * 100) : 0;
  const skippedPercent = totalProcessed > 0 ? Math.max(0, 100 - syncedPercent) : 0;
  const activeBranchFilter = result?.branchFilter || telemetry.branchFilter;
  const MAX_VISIBLE_SKIPPED_ROWS = 100;

  const filteredSkipped = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return allSkippedRecords;
    return allSkippedRecords.filter((record) => [
      record.vehicleId,
      record.owner,
      record.phone,
      record.vehicleType,
      record.branch,
      record.address,
      record.citizenshipNumber,
      record.registrationStatus,
      record.reason,
    ].join(' ').toLowerCase().includes(query));
  }, [allSkippedRecords, search]);

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border/80 bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 className="text-sm font-semibold text-foreground">सिंक गुणस्तर र ट्रान्सपोर्ट सारांश</h4>
            <p className="mt-0.5 text-xs text-muted-foreground">
              सिंक भएका र अमान्य डाटाका कारण छोडिएका सवारीहरूको अनुपात।
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="outline" className="text-[11px]">
              {telemetry.transport === 'stream' ? 'लाइभ स्ट्रिम (SSE/NDJSON)' : 'स्ट्यान्डर्ड सिंक (Fallback)'}
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              ब्याच {toNepaliDigits(telemetry.batchSize)} · वर्कर {toNepaliDigits(telemetry.concurrency)}
            </Badge>
            <Badge variant="outline" className="text-[11px]">
              समय {toNepaliDigits(viewModel.elapsedFormatted)}
            </Badge>
          </div>
        </div>

        <div className="mt-4 space-y-2">
          <div className="flex h-3 w-full overflow-hidden rounded-full bg-muted">
            {totalProcessed > 0 ? (
              <>
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${syncedPercent}%` }}
                />
                <div
                  className="h-full bg-amber-500 transition-all duration-300"
                  style={{ width: `${skippedPercent}%` }}
                />
              </>
            ) : (
              <div className="h-full w-0 bg-emerald-500" />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              नयाँ/अद्यावधिक: <strong className="text-foreground">{toNepaliDigits(formatNumber(syncedCount))}</strong>
              {totalProcessed > 0 ? ` (${toNepaliDigits(syncedPercent)}%)` : ''}
            </span>
            {createdCount !== null ? (
              <span>नयाँ: <strong className="text-foreground">{toNepaliDigits(formatNumber(createdCount))}</strong></span>
            ) : null}
            {updatedCount !== null ? (
              <span>अद्यावधिक: <strong className="text-foreground">{toNepaliDigits(formatNumber(updatedCount))}</strong></span>
            ) : null}
            <span className="inline-flex items-center gap-1.5">
              <AlertCircle className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
              छोडिएको / अपरिवर्तित: <strong className="text-foreground">{toNepaliDigits(formatNumber(effectiveSkippedCount ?? 0))}</strong>
              {totalProcessed > 0 ? ` (${toNepaliDigits(skippedPercent)}%)` : ''}
            </span>
            {failedCount !== null && failedCount > 0 ? (
              <span className="text-destructive">असफल: <strong>{toNepaliDigits(formatNumber(failedCount))}</strong></span>
            ) : null}
            {duplicatesFiltered !== null && duplicatesFiltered > 0 ? (
              <span>दोहोरिएको हटाइएको: <strong className="text-foreground">{toNepaliDigits(formatNumber(duplicatesFiltered))}</strong></span>
            ) : null}
          </div>
        </div>

        {activeBranchFilter ? (
          <p className="mt-3 text-xs text-muted-foreground">
            {branchFilterLabel}: <span className="font-medium text-foreground">{activeBranchFilter}</span>
          </p>
        ) : null}
        {result?.lastError ? (
          <p role="status" className="mt-2 flex items-start gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{lastErrorLabel}: {result.lastError}</span>
          </p>
        ) : null}
      </div>

      {effectiveSkippedCount !== null ? (
        <section className="space-y-3 rounded-lg border border-border/80 bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold">
                {toNepaliDigits(formatNumber(effectiveSkippedCount))} वटा सवारी छोडिएको
              </h4>
              <p className="mt-1 text-xs text-muted-foreground">{skippedHelpText}</p>
            </div>
            {allSkippedRecords.length > 0 ? (
              <Button type="button" variant="outline" size="sm" onClick={onExportSkipped} className="gap-2">
                <Download className="size-4" aria-hidden="true" />{exportLabel}
              </Button>
            ) : null}
          </div>

          {allSkippedRecords.length > 0 ? (
            <>
              <div className="relative max-w-sm">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="सवारी ID, धनी वा कारण खोज्नुहोस्..."
                  aria-label="छोडिएको सवारी खोज्नुहोस्"
                  className="h-8 pl-8 text-xs"
                />
              </div>

              <div className="overflow-x-auto rounded-md border border-border/70">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead className="bg-muted">
                    <tr>
                      {skippedHeadings.map((heading) => (
                        <th key={heading} className="px-3 py-2 font-semibold">{heading}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSkipped.length > 0 ? (
                      filteredSkipped.slice(0, MAX_VISIBLE_SKIPPED_ROWS).map((record, index) => (
                        <tr key={`${record.vehicleId}-${index}`} className="border-t border-border/70">
                          {[
                            record.vehicleId,
                            record.owner,
                            record.phone,
                            record.vehicleType,
                            record.branch,
                            record.address,
                            record.citizenshipNumber,
                            record.registrationStatus,
                            record.reason,
                          ].map((value, cellIndex) => (
                            <td key={cellIndex} className="max-w-56 px-3 py-2 align-top">{value || '—'}</td>
                          ))}
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={skippedHeadings.length} className="px-3 py-6 text-center text-muted-foreground">
                          खोजसँग मिल्ने छोडिएको रेकर्ड भेटिएन।
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {filteredSkipped.length > MAX_VISIBLE_SKIPPED_ROWS ? (
                <p className="text-xs text-muted-foreground">
                  {toNepaliDigits(formatNumber(filteredSkipped.length))} मध्ये पहिलो {toNepaliDigits(MAX_VISIBLE_SKIPPED_ROWS)} रेकर्ड देखाइएको छ। पूर्ण सूचीका लागि माथिको &ldquo;{exportLabel}&rdquo; प्रयोग गर्नुहोस्।
                </p>
              ) : null}
            </>
          ) : (
            <p className="rounded-md border border-dashed border-border bg-muted/20 px-3 py-4 text-center text-xs text-muted-foreground">
              कुनै पनि छोडिएको सवारीको विस्तृत विवरण उपलब्ध छैन।
            </p>
          )}
        </section>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border bg-muted/15 px-4 py-8 text-center">
          <CheckCircle2 className="mb-2 h-6 w-6 text-muted-foreground/60" aria-hidden="true" />
          <p className="text-sm font-medium text-foreground">अहिलेसम्म छोडिएका रेकर्ड छैनन्</p>
          <p className="mt-1 text-xs text-muted-foreground">
            सिंक पूरा भएपछि कुल सिंक अनुपात, शाखा फिल्टर र कुनै छोडिएको रेकर्ड भए यहाँ देखिनेछ।
          </p>
        </div>
      )}
    </div>
  );
}
