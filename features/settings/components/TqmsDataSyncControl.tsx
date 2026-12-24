'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Clock3,
  Database,
  Download,
  FileWarning,
  Gauge,
  GitBranch,
  Loader2,
  Radio,
  RefreshCw,
  Square,
  Terminal,
  Zap,
} from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useMemberVehicles } from '@/features/members/hooks/use-member-vehicles';
import {
  TqmsSyncLiveConsoleView,
  TqmsSyncPipelineView,
  TqmsSyncSummaryView,
} from '@/features/settings/components/TqmsSyncViews';
import {
  TQMS_SYNC_STAGES,
  appendMilestoneLog,
  applyTqmsStreamEvent,
  computeLiveSyncViewModel,
  createInitialLiveSyncTelemetry,
  parseTqmsDataSyncResult,
  type TqmsDataSyncResult,
  type TqmsLiveSyncTelemetry,
  type TqmsSkippedRecord,
  type TqmsSyncPhase,
  type TqmsSyncStageId,
} from '@/features/settings/utils/tqms-data-sync';
import { useVehiclesProjectedList } from '@/features/vehicle/hooks/useVehiclesProjected';
import { useTqmsVehicleTypes } from '@/features/vehicle/mappings/tqms-vehicle-type/hooks/useTqmsVehicleTypes';
import { exportReportExcel, type ReportExportTemplate } from '@/shared/report-export';
import { formatNumber, toNepaliDigits } from '@/utils/numbers';
import { useTranslations } from '@/utils/translations';

const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_CONCURRENCY = 8;

type SyncViewTab = 'pipeline' | 'console' | 'summary';

function documentCount(
  result: TqmsDataSyncResult,
  fallback: ReturnType<typeof useMemberVehicles>['vehicles'],
): number | null {
  if (result.documentRows !== null) return result.documentRows;
  if (!fallback.length) return null;
  return fallback.reduce(
    (count, vehicle) => count + Object.values(vehicle.compliance)
      .filter((period) => Boolean(period.startBs || period.startAd || period.expiryBs || period.expiryAd)).length,
    0,
  );
}

function formatSyncDate(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : toNepaliDigits(new Intl.DateTimeFormat('ne-NP', { dateStyle: 'medium', timeStyle: 'short' }).format(date));
}

function downloadSkippedRecords(
  records: TqmsSkippedRecord[],
  headings: string[],
  organizationName: string,
): void {
  const template: ReportExportTemplate<TqmsSkippedRecord> = {
    id: 'tqms-skipped-records',
    filename: 'tqms-skipped-records',
    sheetName: 'TQMS Skipped',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'TQMS Sync Skipped Records',
    },
    columns: [
      { id: 'vehicleId', label: headings[0] ?? 'Vehicle ID', width: 60, pdfValue: (r) => r.vehicleId },
      { id: 'owner', label: headings[1] ?? 'Owner', width: 95, pdfValue: (r) => r.owner },
      { id: 'phone', label: headings[2] ?? 'Phone', width: 65, pdfValue: (r) => r.phone },
      { id: 'vehicleType', label: headings[3] ?? 'Vehicle Type', width: 65, pdfValue: (r) => r.vehicleType },
      { id: 'branch', label: headings[4] ?? 'Branch', width: 65, pdfValue: (r) => r.branch },
      { id: 'address', label: headings[5] ?? 'Address', width: 85, pdfValue: (r) => r.address },
      { id: 'citizenshipNumber', label: headings[6] ?? 'Citizenship', width: 70, pdfValue: (r) => r.citizenshipNumber },
      { id: 'registrationStatus', label: headings[7] ?? 'Status', width: 55, pdfValue: (r) => r.registrationStatus },
      { id: 'reason', label: headings[8] ?? 'Reason', width: 110, pdfValue: (r) => r.reason },
    ],
  };
  exportReportExcel(template, records);
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

export function TqmsDataSyncControl() {
  const { t } = useTranslations();
  const { isLoading: bootstrapLoading, isProjectedApiEnabled } = useBootstrapContext();
  const { organization } = useOrganization();
  const { toast } = useToast();
  const projectedVehiclesQuery = useVehiclesProjectedList(
    { page: 1, pageSize: 1 },
    isProjectedApiEnabled,
  );
  const useProjectedVehicles = Boolean(isProjectedApiEnabled && projectedVehiclesQuery.data);
  const shouldRunLegacyVehicles = !bootstrapLoading && (
    !isProjectedApiEnabled
    || (projectedVehiclesQuery.isFetched && !projectedVehiclesQuery.isFetching && !projectedVehiclesQuery.data)
  );
  const {
    vehicles,
    isLoading: legacyVehiclesLoading,
    error: legacyVehiclesError,
    reload: reloadLegacyVehicles,
  } = useMemberVehicles(shouldRunLegacyVehicles);
  const isVehiclesLoading = useProjectedVehicles
    ? projectedVehiclesQuery.isLoading
    : ((isProjectedApiEnabled && projectedVehiclesQuery.isLoading) || legacyVehiclesLoading);
  const vehiclesError = useProjectedVehicles
    ? (projectedVehiclesQuery.error instanceof Error ? projectedVehiclesQuery.error.message : null)
    : legacyVehiclesError;
  const reloadVehicles = useProjectedVehicles
    ? () => projectedVehiclesQuery.refetch()
    : reloadLegacyVehicles;
  const { isSyncing: mutationSyncing, sync } = useTqmsVehicleTypes(false);

  const [result, setResult] = useState<TqmsDataSyncResult | null>(null);
  const [lastSuccessfulAt, setLastSuccessfulAt] = useState('');
  const [syncFailed, setSyncFailed] = useState(false);
  const [phase, setPhase] = useState<TqmsSyncPhase>('idle');
  const [activeView, setActiveView] = useState<SyncViewTab>('pipeline');
  const [manualStageId, setManualStageId] = useState<TqmsSyncStageId | null>(null);
  const [telemetry, setTelemetry] = useState<TqmsLiveSyncTelemetry>(() => (
    createInitialLiveSyncTelemetry({
      batchSize: DEFAULT_BATCH_SIZE,
      concurrency: DEFAULT_CONCURRENCY,
      nowMs: 0,
    })
  ));

  const abortControllerRef = useRef<AbortController | null>(null);
  const lastMilestoneStageRef = useRef<TqmsSyncStageId | null>(null);

  useEffect(() => () => {
    abortControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    if (phase !== 'syncing') return;
    const timer = window.setInterval(() => {
      setTelemetry((current) => {
        const nextElapsedMs = Math.max(0, Date.now() - current.startedAtMs);
        let updated: TqmsLiveSyncTelemetry = { ...current, elapsedMs: nextElapsedMs };
        const snapshot = computeLiveSyncViewModel({
          phase: 'syncing',
          telemetry: updated,
          result: null,
          fallbackVehicleCount: null,
        });
        if (lastMilestoneStageRef.current !== snapshot.activeStageId) {
          lastMilestoneStageRef.current = snapshot.activeStageId;
          const stageDef = TQMS_SYNC_STAGES.find((stage) => stage.id === snapshot.activeStageId);
          if (stageDef) {
            updated = appendMilestoneLog(updated, {
              id: `milestone-${stageDef.id}`,
              timestamp: new Date().toISOString(),
              stage: stageDef.id,
              tone: stageDef.id === 'finalize' ? 'success' : 'info',
              title: `${stageDef.label} चरण सुरु भयो`,
              detail: stageDef.description,
            });
          }
        }
        return updated;
      });
    }, 250);
    return () => window.clearInterval(timer);
  }, [phase]);

  const isSyncing = phase === 'syncing' || mutationSyncing;

  const projectedTotal = useProjectedVehicles ? (projectedVehiclesQuery.data?.total ?? null) : null;
  const fallbackVehicleCount = projectedTotal !== null ? projectedTotal : (vehicles.length ? vehicles.length : null);

  const viewModel = useMemo(
    () => computeLiveSyncViewModel({
      phase: isSyncing ? 'syncing' : phase,
      telemetry,
      result,
      fallbackVehicleCount,
    }),
    [fallbackVehicleCount, isSyncing, phase, result, telemetry],
  );

  const syncNow = async () => {
    if (isSyncing) return;
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    lastMilestoneStageRef.current = 'connect';

    const startedAtMs = Date.now();
    const initialTelemetry = appendMilestoneLog(
      createInitialLiveSyncTelemetry({
        batchSize: DEFAULT_BATCH_SIZE,
        concurrency: DEFAULT_CONCURRENCY,
        nowMs: startedAtMs,
      }),
      {
        id: 'milestone-connect',
        timestamp: new Date(startedAtMs).toISOString(),
        stage: 'connect',
        tone: 'info',
        title: 'TQMS जडान चरण सुरु भयो',
        detail: `ब्याच आकार ${DEFAULT_BATCH_SIZE} · ${DEFAULT_CONCURRENCY} समानान्तर वर्करमार्फत स्ट्रिम जडान हुँदैछ।`,
      },
    );

    setSyncFailed(false);
    setResult(null);
    setManualStageId(null);
    setTelemetry(initialTelemetry);
    setPhase('syncing');

    try {
      const response = await sync({
        batchSize: DEFAULT_BATCH_SIZE,
        concurrency: DEFAULT_CONCURRENCY,
        signal: controller.signal,
        onTransportChange: (transport) => {
          setTelemetry((current) => {
            const next: TqmsLiveSyncTelemetry = { ...current, transport };
            if (transport === 'fallback') {
              return appendMilestoneLog(next, {
                id: 'transport-fallback',
                timestamp: new Date().toISOString(),
                stage: 'connect',
                tone: 'warning',
                title: 'स्ट्रिम उपलब्ध छैन — स्ट्यान्डर्ड सिंक प्रयोग हुँदैछ',
                detail: 'GET /api/v1/tqms/sync मार्फत सिंक जारी छ।',
              });
            }
            return next;
          });
        },
        onEvent: (event) => {
          setTelemetry((current) => {
            const next = applyTqmsStreamEvent(
              { ...current, elapsedMs: Math.max(current.elapsedMs, Date.now() - current.startedAtMs) },
              event,
            );
            if (next.serverStage && next.serverStage !== lastMilestoneStageRef.current) {
              lastMilestoneStageRef.current = next.serverStage;
            }
            return next;
          });
        },
      });

      if (controller.signal.aborted) return;

      const nextResult = parseTqmsDataSyncResult(response);
      setResult(nextResult);
      const responseStatus = nextResult.status.toLocaleLowerCase();
      const isStillRunning = ['running', 'in_progress', 'in progress', 'processing', 'already_running', 'already running'].includes(responseStatus);
      const isFailed = ['failed', 'failure', 'error'].includes(responseStatus);

      setSyncFailed(isFailed);
      setTelemetry((current) => {
        const finalElapsed = Math.max(current.elapsedMs, Date.now() - current.startedAtMs);
        const withCounts: TqmsLiveSyncTelemetry = {
          ...current,
          elapsedMs: finalElapsed,
          foundCount: nextResult.foundCount ?? current.foundCount,
          syncedCount: nextResult.syncedCount ?? current.syncedCount,
          createdCount: nextResult.createdCount ?? current.createdCount,
          updatedCount: nextResult.updatedCount ?? current.updatedCount,
          failedCount: nextResult.failedCount ?? current.failedCount,
          duplicatesFiltered: nextResult.duplicatesFiltered ?? current.duplicatesFiltered,
          skippedCount: nextResult.skippedCount ?? current.skippedCount,
          registryRows: nextResult.registryRows ?? current.registryRows,
          documentRows: nextResult.documentRows ?? current.documentRows,
          branchFilter: nextResult.branchFilter || current.branchFilter,
          skippedRecords: current.skippedRecords.length >= nextResult.skippedRecords.length
            ? current.skippedRecords
            : nextResult.skippedRecords,
        };
        return appendMilestoneLog(withCounts, {
          id: `final-${startedAtMs}`,
          timestamp: new Date().toISOString(),
          stage: isFailed ? (lastMilestoneStageRef.current ?? 'sync') : 'finalize',
          tone: isFailed ? 'error' : isStillRunning ? 'warning' : 'success',
          title: isFailed
            ? 'TQMS सिंक असफल भयो'
            : isStillRunning
              ? 'अर्को सिंक प्रक्रिया पहिल्यै चलिरहेको छ'
              : responseStatus === 'up_to_date'
                ? 'डाटा पहिल्यै अद्यावधिक छ'
                : 'TQMS सिंक र क्यास प्रमाणीकरण सम्पन्न भयो',
          detail: nextResult.lastError || (
            nextResult.foundCount !== null
              ? `भेटिएको: ${nextResult.foundCount} · सिंक: ${nextResult.syncedCount ?? 0} · छोडिएको: ${nextResult.skippedCount ?? 0}`
              : undefined
          ),
        });
      });

      if (isFailed) {
        setPhase('failed');
      } else if (isStillRunning) {
        setPhase('already_running');
      } else {
        setPhase('completed');
        setManualStageId(null);
        setLastSuccessfulAt(nextResult.lastSuccessfulAt || new Date().toISOString());
      }
      await reloadVehicles();
    } catch (error) {
      if (isAbortError(error) || controller.signal.aborted) {
        setPhase('cancelled');
        setTelemetry((current) => appendMilestoneLog(
          { ...current, elapsedMs: Math.max(current.elapsedMs, Date.now() - current.startedAtMs) },
          {
            id: `cancelled-${Date.now()}`,
            timestamp: new Date().toISOString(),
            stage: lastMilestoneStageRef.current ?? 'connect',
            tone: 'warning',
            title: 'प्रयोगकर्ताद्वारा सिंक रद्द गरियो',
            detail: 'बाँकी प्रक्रिया रोकिएको छ।',
          },
        ));
        return;
      }
      setSyncFailed(true);
      setPhase('failed');
      setTelemetry((current) => appendMilestoneLog(
        { ...current, elapsedMs: Math.max(current.elapsedMs, Date.now() - current.startedAtMs) },
        {
          id: `error-${Date.now()}`,
          timestamp: new Date().toISOString(),
          stage: lastMilestoneStageRef.current ?? 'connect',
          tone: 'error',
          title: 'सिंक त्रुटि देखापर्‍यो',
          detail: error instanceof Error ? error.message : t('billing.tqmsSnapshotSyncFailed'),
        },
      ));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
    }
  };

  const cancelSync = () => {
    abortControllerRef.current?.abort();
  };

  const skippedHeadings = [
    t('billing.tqmsSnapshotSyncVehicleId'),
    t('billing.tqmsSnapshotSyncOwner'),
    t('billing.tqmsSnapshotSyncPhone'),
    t('billing.tqmsSnapshotSyncVehicleType'),
    t('billing.tqmsSnapshotSyncSanghBranch'),
    t('billing.tqmsSnapshotSyncAddress'),
    t('billing.tqmsSnapshotSyncCitizenshipNo'),
    t('billing.tqmsSnapshotSyncRegistrationStatus'),
    t('billing.tqmsSnapshotSyncSkippedReason'),
  ];

  const exportSkipped = () => {
    const records = telemetry.skippedRecords.length >= (result?.skippedRecords.length ?? 0)
      ? telemetry.skippedRecords
      : (result?.skippedRecords ?? []);
    try {
      downloadSkippedRecords(records, skippedHeadings, organization.nameNepali);
    } catch (error) {
      toast({
        title: t('billing.tqmsSnapshotSyncExportSkippedFailed'),
        description: error instanceof Error ? error.message : t('billing.tqmsSnapshotSyncExportSkippedFailed'),
        variant: 'destructive',
      });
    }
  };

  const skippedCount = result?.skippedCount
    ?? telemetry.skippedCount
    ?? (result?.skippedRecords.length ? result.skippedRecords.length : null);
  const recordCount = result?.registryRows
    ?? result?.syncedCount
    ?? telemetry.registryRows
    ?? telemetry.syncedCount
    ?? fallbackVehicleCount;
  const liveFoundCount = result?.foundCount ?? telemetry.foundCount;
  const liveSyncedCount = result?.syncedCount ?? telemetry.syncedCount;
  const documentRows = documentCount(
    {
      ...(result ?? parseTqmsDataSyncResult(undefined)),
      documentRows: result?.documentRows ?? telemetry.documentRows,
    },
    vehicles,
  );
  const responseStatus = result?.status.toLocaleLowerCase() ?? '';
  const serverRunning = ['running', 'in_progress', 'in progress', 'processing', 'already_running', 'already running'].includes(responseStatus);
  const serverCompleted = ['success', 'successful', 'completed', 'complete', 'ok'].includes(responseStatus);

  const status = isSyncing
    ? t('billing.tqmsSnapshotSyncRunning')
    : syncFailed
      ? t('billing.tqmsSnapshotSyncFailed')
      : phase === 'cancelled'
        ? 'सिंक रोकियो'
        : serverRunning
          ? t('billing.tqmsSnapshotSyncAlreadyRunning')
          : responseStatus === 'up_to_date'
            ? t('billing.tqmsSnapshotSyncUpToDate')
            : serverCompleted || phase === 'completed'
              ? t('billing.tqmsSnapshotSyncCompleted')
              : result
                ? t('billing.tqmsSnapshotSyncUnknownStatus')
                : lastSuccessfulAt
                  ? t('billing.tqmsSnapshotSyncSuccess')
                  : t('billing.tqmsSnapshotSyncNotStarted');

  const selectedStageId = manualStageId ?? viewModel.activeStageId;
  const handleSelectStage = (stageId: TqmsSyncStageId) => {
    setManualStageId(stageId);
  };

  return (
    <section className="space-y-5 rounded-lg border border-border/80 bg-card p-4 shadow-sm sm:p-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span
            className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
              isSyncing
                ? 'bg-blue-600 text-white shadow-sm'
                : syncFailed
                  ? 'bg-destructive/10 text-destructive'
                  : phase === 'completed'
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-blue-50 text-blue-700'
            }`}
          >
            {isSyncing ? (
              <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Database className="h-4 w-4" aria-hidden="true" />
            )}
            {isSyncing ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
              </span>
            ) : null}
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">{t('billing.tqmsSnapshotSyncTitle')}</h3>
              {isSyncing ? (
                <Badge className="gap-1 bg-blue-600 text-[10px] text-white hover:bg-blue-600">
                  <Radio className="h-3 w-3 animate-pulse" aria-hidden="true" />
                  लाइभ
                </Badge>
              ) : null}
              <Badge variant="outline" className="text-[10px]">
                {telemetry.transport === 'stream'
                  ? `लाइभ स्ट्रिम · ${toNepaliDigits(DEFAULT_CONCURRENCY)} वर्कर`
                  : 'स्ट्यान्डर्ड सिंक'}
              </Badge>
            </div>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              {t('billing.tqmsSnapshotSyncDescription')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {isSyncing ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cancelSync}
              className="gap-1.5 border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
            >
              <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              रोक्नुहोस्
            </Button>
          ) : null}
          <Button
            type="button"
            onClick={() => void syncNow()}
            loading={isSyncing}
            disabled={isSyncing}
            className="shrink-0 gap-2"
          >
            {!isSyncing ? <RefreshCw className="h-4 w-4" aria-hidden="true" /> : null}
            {isSyncing ? t('billing.tqmsSnapshotSyncRunning') : t('billing.tqmsSnapshotSyncRefresh')}
          </Button>
        </div>
      </header>

      <div
        className={`space-y-3 rounded-lg border p-4 transition-colors ${
          isSyncing
            ? 'border-blue-300 bg-gradient-to-br from-blue-50/90 via-sky-50/50 to-white'
            : phase === 'completed'
              ? 'border-emerald-200 bg-emerald-50/40'
              : phase === 'failed'
                ? 'border-destructive/30 bg-destructive/5'
                : phase === 'cancelled' || phase === 'already_running'
                  ? 'border-amber-200 bg-amber-50/40'
                  : 'border-border/70 bg-muted/20'
        }`}
        aria-live="polite"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              {isSyncing ? (
                <Loader2 className="h-4 w-4 animate-spin text-blue-600" aria-hidden="true" />
              ) : phase === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-hidden="true" />
              ) : phase === 'failed' ? (
                <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />
              ) : (
                <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              )}
              <span className="text-sm font-semibold text-foreground">{viewModel.headline}</span>
              {telemetry.activeVehicle ? (
                <Badge variant="secondary" className="font-mono text-[10px]">
                  {telemetry.activeVehicle}
                </Badge>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">{viewModel.detail}</p>
          </div>

          <div className="flex items-baseline gap-1 sm:text-right">
            <span className="text-2xl font-bold tabular-nums text-foreground">
              {toNepaliDigits(viewModel.percent)}%
            </span>
            <span className="text-[11px] text-muted-foreground">पूर्ण</span>
          </div>
        </div>

        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={viewModel.percent}
          aria-label="TQMS सिंक प्रगति"
        >
          <div
            className={`relative h-full overflow-hidden rounded-full transition-all duration-300 ${
              phase === 'completed'
                ? 'bg-emerald-500'
                : phase === 'failed'
                  ? 'bg-destructive'
                  : phase === 'cancelled' || phase === 'already_running'
                    ? 'bg-amber-500'
                    : 'bg-gradient-to-r from-blue-600 via-sky-500 to-cyan-500'
            }`}
            style={{ width: `${viewModel.percent}%` }}
          >
            {isSyncing ? (
              <span className="animate-tqms-shimmer absolute inset-y-0 w-1/2 bg-gradient-to-r from-transparent via-white/55 to-transparent" />
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5">
            <Clock3 className="h-3 w-3" aria-hidden="true" />
            बितेको समय: <strong className="font-mono text-foreground">{toNepaliDigits(viewModel.elapsedFormatted)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5">
            <GitBranch className="h-3 w-3" aria-hidden="true" />
            ब्याच: <strong className="text-foreground">{toNepaliDigits(viewModel.batchLabel)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5">
            <Gauge className="h-3 w-3" aria-hidden="true" />
            गति: <strong className="text-foreground">{toNepaliDigits(viewModel.rateLabel)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-card/80 px-2 py-0.5">
            <Zap className="h-3 w-3" aria-hidden="true" />
            इभेन्ट: <strong className="text-foreground">{toNepaliDigits(telemetry.serverEventCount)}</strong>
          </span>
        </div>
      </div>

      {syncFailed ? (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t('billing.tqmsSnapshotSyncFailed')}</span>
        </div>
      ) : null}
      {vehiclesError ? (
        <div role="status" className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{t('billing.tqmsSnapshotSyncVehiclesLoadFailed')}</span>
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <article className="rounded-md border border-border/70 p-3">
          <p className="text-xs text-muted-foreground">{t('billing.tqmsSnapshotSyncStatus')}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
            {isSyncing ? (
              <Loader2 className="size-4 animate-spin text-blue-600" aria-hidden="true" />
            ) : syncFailed ? (
              <AlertCircle className="size-4 text-destructive" aria-hidden="true" />
            ) : lastSuccessfulAt ? (
              <CheckCircle2 className="size-4 text-emerald-600" aria-hidden="true" />
            ) : null}
            {status}
          </p>
        </article>
        <article className="rounded-md border border-border/70 p-3">
          <p className="text-xs text-muted-foreground">{t('billing.tqmsSnapshotSyncLastSuccessful')}</p>
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium">
            <Clock3 className="size-4 text-muted-foreground" aria-hidden="true" />
            {formatSyncDate(result?.lastSuccessfulAt || lastSuccessfulAt)}
          </p>
        </article>
        <article className="rounded-md border border-border/70 p-3">
          <p className="text-xs text-muted-foreground">{t('billing.tqmsSnapshotSyncRegistryRows')}</p>
          <p className="mt-1 text-sm font-medium tabular-nums">
            {isVehiclesLoading && recordCount === null
              ? t('billing.tqmsSnapshotSyncRunning')
              : recordCount === null
                ? '—'
                : toNepaliDigits(formatNumber(recordCount))}
          </p>
          {liveFoundCount !== null ? (
            <p className="mt-1 text-[11px] text-muted-foreground">
              {toNepaliDigits(t('billing.tqmsSnapshotSyncFound', {
                found: formatNumber(liveFoundCount),
                synced: formatNumber(liveSyncedCount ?? 0),
                skipped: formatNumber(skippedCount ?? 0),
              }))}
            </p>
          ) : null}
        </article>
        <article className="rounded-md border border-border/70 p-3">
          <p className="text-xs text-muted-foreground">{t('billing.tqmsSnapshotSyncDocumentRows')}</p>
          <p className="mt-1 text-sm font-medium tabular-nums">
            {isVehiclesLoading && documentRows === null
              ? t('billing.tqmsSnapshotSyncRunning')
              : documentRows === null
                ? '—'
                : toNepaliDigits(formatNumber(documentRows))}
          </p>
        </article>
      </div>

      {skippedCount !== null && skippedCount > 0 && activeView !== 'summary' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
          <span className="inline-flex items-center gap-1.5">
            <FileWarning className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            {toNepaliDigits(t('billing.tqmsSnapshotSyncSkippedCount', { count: formatNumber(skippedCount) }))}
          </span>
          <div className="flex items-center gap-2">
            {(result?.skippedRecords.length || telemetry.skippedRecords.length) ? (
              <Button type="button" variant="outline" size="xs" onClick={exportSkipped} className="gap-1.5">
                <Download className="h-3 w-3" aria-hidden="true" />
                {t('billing.tqmsSnapshotSyncExportSkippedExcel')}
              </Button>
            ) : null}
            <Button type="button" size="xs" onClick={() => setActiveView('summary')}>
              विवरण हेर्नुहोस्
            </Button>
          </div>
        </div>
      ) : null}

      <Tabs value={activeView} onValueChange={(value) => setActiveView(value as SyncViewTab)}>
        <div className="overflow-x-auto">
          <TabsList className="inline-flex h-auto w-full justify-start gap-1 bg-muted/60 p-1 sm:w-auto">
            <TabsTrigger value="pipeline" className="gap-1.5 text-xs">
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
              <span>प्रगति पाइपलाइन</span>
            </TabsTrigger>
            <TabsTrigger value="console" className="gap-1.5 text-xs">
              <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>लाइभ गतिविधि</span>
              {telemetry.logs.length > 0 ? (
                <Badge variant="secondary" className="ml-0.5 px-1.5 py-0 text-[10px]">
                  {toNepaliDigits(telemetry.logs.length)}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="summary" className="gap-1.5 text-xs">
              <FileWarning className="h-3.5 w-3.5" aria-hidden="true" />
              <span>सारांश र छोडिएका रेकर्ड</span>
              {skippedCount !== null && skippedCount > 0 ? (
                <Badge variant="warning" className="ml-0.5 px-1.5 py-0 text-[10px]">
                  {toNepaliDigits(formatNumber(skippedCount))}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="pipeline" className="mt-3 focus-visible:outline-none">
          <TqmsSyncPipelineView
            viewModel={viewModel}
            telemetry={telemetry}
            selectedStageId={selectedStageId}
            onSelectStage={handleSelectStage}
          />
        </TabsContent>

        <TabsContent value="console" className="mt-3 focus-visible:outline-none">
          <TqmsSyncLiveConsoleView viewModel={viewModel} telemetry={telemetry} />
        </TabsContent>

        <TabsContent value="summary" className="mt-3 focus-visible:outline-none">
          <TqmsSyncSummaryView
            viewModel={viewModel}
            telemetry={telemetry}
            result={result}
            skippedHeadings={skippedHeadings}
            skippedCount={skippedCount}
            skippedHelpText={t('billing.tqmsSnapshotSyncSkippedHelp')}
            exportLabel={t('billing.tqmsSnapshotSyncExportSkippedExcel')}
            branchFilterLabel={t('billing.tqmsSnapshotSyncBranchFilter')}
            lastErrorLabel={t('billing.tqmsSnapshotSyncLastError')}
            onExportSkipped={exportSkipped}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
