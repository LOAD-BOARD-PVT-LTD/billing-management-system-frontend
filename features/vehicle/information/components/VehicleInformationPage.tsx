'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Flag, RefreshCw, Search, ShieldAlert, ShieldOff } from 'lucide-react';
import { DataTable, type DataTableColumn } from '@/components/data-tables/DataTable';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { ErrorState } from '@/components/feedback/ErrorState';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { TableActionIconButton } from '@/components/ui/table-action-icon-button';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useOptionalTenantContext } from '@/contexts/tenant-context';
import {
  extractEditableVehicleTags,
  formatVehicleTagLabel,
} from '@/features/billing/api/vehicle-resource.api';
import { MemberStatusBadge } from '@/features/members/components/MemberStatusBadge';
import { ForbiddenState } from '@/features/permissions';
import { isSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';
import { useDisplacedTaggingSetting } from '@/features/settings/hooks/useDisplacedTaggingSetting';
import { useVehicleInformation } from '@/features/vehicle/information/hooks/useVehicleInformation';
import type {
  VehicleInformationFilter,
  VehicleInformationRow,
} from '@/features/vehicle/information/model/vehicle-information';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { resolveVehicleFinalDigits } from '@/features/reports/utils/report-format';
import { formatDocumentNepaliDate } from '@/shared/document-generation/utils/format-date';
import { exportReportExcel, type ReportExportTemplate } from '@/shared/report-export';
import { Role } from '@/types/auth';
import { formatFiscalYearForDisplay } from '@/utils/nepali-calender-dates/nepali-fiscal-year';
import { toNepaliDigits } from '@/utils/numbers';

const PAGE_SIZE_OPTIONS = [25, 50, 100];

const FILTER_OPTIONS: ReadonlyArray<{ value: VehicleInformationFilter; label: string }> = [
  { value: 'all', label: 'सबै' },
  { value: 'members', label: 'सदस्य' },
  { value: 'non-members', label: 'गैर-सदस्य' },
  { value: 'blacklisted', label: 'कालोसूची' },
  { value: 'displaced', label: 'विस्थापित' },
];

type PendingAction = {
  kind: 'blacklist' | 'unblacklist' | 'displace' | 'undisplace';
  row: VehicleInformationRow;
};

function parseFilter(value: string): VehicleInformationFilter {
  return FILTER_OPTIONS.some((option) => option.value === value)
    ? (value as VehicleInformationFilter)
    : 'all';
}

function formatBsDate(value: string | null | undefined): string {
  if (!value) return '—';
  const formatted = formatDocumentNepaliDate(value);
  return formatted ? toNepaliDigits(formatted.replaceAll('/', '-')) : '—';
}

function exportVehicleInformation(rows: VehicleInformationRow[], organizationName: string) {
  const template: ReportExportTemplate<VehicleInformationRow> = {
    id: 'vehicle-information',
    filename: 'vehicle-information',
    sheetName: 'सवारी जानकारी',
    orientation: 'landscape',
    header: {
      organizationName,
      title: 'एकीकृत सवारी जानकारी सूची',
    },
    columns: [
      { id: 'serial', label: 'सि.नं.', width: 30, align: 'center', pdfValue: (_r, i) => toNepaliDigits(i + 1), excelValue: (_r, i) => i + 1 },
      { id: 'vehicleNumber', label: 'सवारी नं.', width: 78, pdfValue: (r) => r.vehicleNumber || '-' },
      {
        id: 'finalDigits',
        label: 'अन्तिम अंक',
        width: 44,
        align: 'center',
        pdfValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
        excelValue: (r) => resolveVehicleFinalDigits(r.vehicleNumber) || '-',
      },
      { id: 'vehicleType', label: 'प्रकार', width: 65, pdfValue: (r) => r.vehicleType || '-' },
      { id: 'ownerName', label: 'सवारी धनी', width: 85, pdfValue: (r) => r.ownerName || '-' },
      { id: 'sanchalakName', label: 'संचालक', width: 85, pdfValue: (r) => r.sanchalakName || '-' },
      { id: 'paperOwnerName', label: 'कागजी धनी', width: 85, pdfValue: (r) => r.paperOwnerName || '-' },
      { id: 'phone', label: 'फोन', width: 65, pdfValue: (r) => r.phone || '-' },
      { id: 'citizenship', label: 'नागरिकता', width: 65, pdfValue: (r) => r.citizenshipNumber || '-' },
      { id: 'branch', label: 'शाखा', width: 65, pdfValue: (r) => r.branch || '-' },
      { id: 'status', label: 'दर्ता / सदस्यता', width: 75, pdfValue: (r) => `${r.vehicleStatus} / ${r.membershipStatus}` },
      { id: 'flags', label: 'कालोसूची / विस्थापित', width: 85, pdfValue: (r) => [r.isBlacklisted ? `कालोसूची: ${r.blacklistedReason ?? ''}` : '', r.isDisplaced ? `विस्थापित: ${r.displacedReason ?? ''}` : ''].filter(Boolean).join('; ') || '-' },
      { id: 'bill', label: 'अन्तिम बिल / म्याद', width: 80, pdfValue: (r) => [r.billNumber, r.expiryDate].filter(Boolean).join(' · ') || '-' },
    ],
    summaryFooter: (list) => [{ label: `जम्मा सवारी: ${toNepaliDigits(list.length)} वटा` }],
  };
  exportReportExcel(template, rows);
}

export function VehicleInformationPage() {
  const { toast } = useToast();
  const { user, hasRole } = useAuth();
  const isSuperAdmin = hasRole(Role.SuperAdmin) || isSuperAdminRole(user?.role);
  const { organization } = useOrganization();
  const tenant = useOptionalTenantContext();
  const { bootstrap, isLoading: bootstrapLoading } = useBootstrapContext();
  const { enabled: displacedTaggingEnabled } = useDisplacedTaggingSetting();
  const { state: queryState, setQueryValues } = useUrlQueryState({
    filter: 'all',
    search: '',
    page: '1',
    pageSize: String(DEFAULT_PAGE_SIZE),
  });

  const filter = parseFilter(queryState.filter);
  const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
  const [search, setSearch] = useState(queryState.search);
  const debouncedSearch = useDebouncedValue(search, 300);
  const syncedUrlSearchRef = useRef(queryState.search);
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (queryState.search !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = queryState.search;
      setSearch(queryState.search);
    }
  }, [queryState.search]);

  useEffect(() => {
    const trimmed = debouncedSearch.trim();
    if (trimmed !== syncedUrlSearchRef.current) {
      syncedUrlSearchRef.current = trimmed;
      setQueryValues({ search: trimmed, page: '1' });
    }
  }, [debouncedSearch, setQueryValues]);

  const activeBranch = tenant?.sanghBranch?.trim() || undefined;
  const activeFiscalYear = bootstrap?.fiscalYears?.currentFiscalYear?.trim() || undefined;

  const {
    rows,
    total,
    isLoading,
    isRefreshing,
    error,
    reload,
    blacklistVehicle,
    unblacklistVehicle,
    displaceVehicle,
    undisplaceVehicle,
    isSaving,
  } = useVehicleInformation(
    {
      page,
      pageSize,
      filter,
      branch: activeBranch,
      fiscalYear: activeFiscalYear,
      search: debouncedSearch.trim() || undefined,
    },
    { enabled: isSuperAdmin && !bootstrapLoading },
  );

  const openAction = (action: PendingAction) => {
    setPendingAction(action);
    setActionReason('');
    setActionError(null);
  };

  const closeAction = () => {
    if (isSaving) return;
    setPendingAction(null);
    setActionReason('');
    setActionError(null);
  };

  const submitAction = async () => {
    if (!pendingAction) return;
    const { kind, row } = pendingAction;
    const trimmed = actionReason.trim();
    const requiresReason = kind === 'blacklist' || kind === 'unblacklist';
    if (requiresReason && (!trimmed || trimmed.length > 300)) {
      setActionError('कारण अनिवार्य छ (१–३०० अक्षर)।');
      return;
    }
    if (kind === 'displace' && trimmed.length > 300) {
      setActionError('कारण ३०० अक्षरभन्दा बढी हुनु हुँदैन।');
      return;
    }
    setActionError(null);
    try {
      if (kind === 'blacklist') {
        await blacklistVehicle({
          vehicleId: row.vehicleId,
          vehicleNumber: row.vehicleNumber,
          vehicleResourceId: row.vehicleResourceId || undefined,
          blacklistedReason: trimmed,
          at: new Date().toISOString(),
          performedBy: user?.email ?? null,
        });
        toast({ title: 'सवारी कालोसूचीमा राखियो।' });
      } else if (kind === 'unblacklist') {
        await unblacklistVehicle({
          vehicleId: row.vehicleId,
          vehicleNumber: row.vehicleNumber,
          vehicleResourceId: row.vehicleResourceId || undefined,
          blacklistRemovalReason: trimmed,
          performedBy: user?.email ?? null,
        });
        toast({ title: 'सवारीलाई कालोसूचीबाट हटाइयो।' });
      } else if (kind === 'displace') {
        await displaceVehicle({
          vehicleId: row.vehicleId,
          vehicleNumber: row.vehicleNumber,
          vehicleResourceId: row.vehicleResourceId || undefined,
          reason: trimmed || 'प्रयोगकर्ताद्वारा विस्थापित',
          taggedAt: new Date().toISOString(),
          performedBy: user?.email ?? null,
        });
        toast({ title: 'विस्थापित ट्याग लगाइयो।' });
      } else {
        await undisplaceVehicle({
          vehicleId: row.vehicleId,
          vehicleNumber: row.vehicleNumber,
          vehicleResourceId: row.vehicleResourceId || undefined,
        });
        toast({ title: 'विस्थापित ट्याग हटाइयो।' });
      }
      setPendingAction(null);
      setActionReason('');
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'कार्य पूरा गर्न सकिएन।');
    }
  };

  const columns = useMemo<DataTableColumn<VehicleInformationRow>[]>(() => [
    {
      id: 'vehicle',
      header: 'सवारी नं. / प्रकार',
      headerClassName: 'min-w-44',
      cell: (row) => (
        <div className="space-y-0.5">
          <p className="font-semibold">{row.vehicleNumber}</p>
          <p className="text-xs text-muted-foreground">
            {row.vehicleType || '—'}
            {row.tqmsVehicleType && row.tqmsVehicleType !== row.vehicleType ? ` · ${row.tqmsVehicleType}` : ''}
          </p>
          {row.memberNumber ? (
            <p className="text-[11px] text-muted-foreground">सदस्य: {row.memberNumber}</p>
          ) : null}
        </div>
      ),
    },
    {
      id: 'owners',
      header: 'धनी / संचालक / कागजी धनी',
      headerClassName: 'min-w-52',
      cell: (row) => (
        <div className="max-w-60 space-y-0.5 text-xs">
          <p className="break-words font-medium">{row.ownerName || '—'}</p>
          {row.sanchalakName && row.sanchalakName.trim() !== row.ownerName.trim() ? (
            <p className="break-words text-muted-foreground">संचालक: {row.sanchalakName}</p>
          ) : null}
          {row.paperOwnerName
            && row.paperOwnerName.trim() !== row.ownerName.trim()
            && row.paperOwnerName.trim() !== row.sanchalakName.trim() ? (
              <p className="break-words text-muted-foreground">कागजी धनी: {row.paperOwnerName}</p>
            ) : null}
        </div>
      ),
    },
    {
      id: 'contact',
      header: 'फोन / नागरिकता',
      headerClassName: 'min-w-40',
      cell: (row) => (
        <div className="space-y-0.5 text-xs">
          <p className="whitespace-nowrap">
            {row.phone || '—'}
            {row.isDummyPhoneUsed ? (
              <span className="ml-1 text-[10px] text-amber-700" title="TQMS dummy phone">(dummy)</span>
            ) : null}
          </p>
          <p className="text-muted-foreground">नागरिकता: {row.citizenshipNumber || '—'}</p>
          {row.address ? <p className="line-clamp-1 text-[11px] text-muted-foreground">{row.address}</p> : null}
        </div>
      ),
    },
    {
      id: 'branch',
      header: 'शाखा',
      headerClassName: 'min-w-32',
      cell: (row) => <span className="text-xs">{row.branch || '—'}</span>,
    },
    {
      id: 'status',
      header: 'दर्ता / सदस्यता अवस्था',
      headerClassName: 'min-w-44',
      cell: (row) => {
        const regUpper = row.vehicleStatus.trim().toUpperCase();
        const regClass = regUpper === 'ACTIVE'
          ? 'bg-emerald-50 text-emerald-700'
          : regUpper === 'BLACKLISTED'
            ? 'bg-destructive/10 text-destructive'
            : regUpper === 'DISPLACED'
              ? 'bg-amber-50 text-amber-800'
              : 'bg-slate-100 text-slate-700';
        return (
          <div className="flex flex-col items-start gap-1">
            <span className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium ${regClass}`}>
              दर्ता: {row.vehicleStatus || '—'}
            </span>
            {row.membershipStatus === 'NON_MEMBER' ? (
              <Badge variant="outline" className="rounded-full text-[11px] font-normal">गैर-सदस्य</Badge>
            ) : (
              <MemberStatusBadge
                status={row.membershipStatus}
                billingStatus={row.billingStatus === 'NON_MEMBER' ? undefined : row.billingStatus}
                isDisplaced={row.isDisplaced}
                isBlacklisted={row.isBlacklisted}
              />
            )}
          </div>
        );
      },
    },
    {
      id: 'flags',
      header: 'कालोसूची / विस्थापित / ट्याग',
      headerClassName: 'min-w-48',
      cell: (row) => {
        const editableTags = extractEditableVehicleTags(row.tags).allTags;
        const hasAny = row.isBlacklisted || row.isDisplaced || editableTags.length > 0
          || Boolean(row.blacklistRemovalReason);
        if (!hasAny) return <span className="text-xs text-muted-foreground">—</span>;
        return (
          <div className="max-w-60 space-y-1 text-xs">
            {row.isBlacklisted ? (
              <div>
                <Badge variant="destructive" className="rounded-full text-[11px]" icon={<ShieldAlert className="size-3" aria-hidden="true" />}>
                  कालोसूची
                </Badge>
                {row.blacklistedReason ? <p className="mt-0.5 line-clamp-2 text-[11px] text-destructive">{row.blacklistedReason}</p> : null}
                {row.blacklistedBy ? <p className="text-[10px] text-muted-foreground">{row.blacklistedBy}</p> : null}
              </div>
            ) : row.blacklistRemovalReason ? (
              <p className="text-[11px] text-muted-foreground">हटाइएको: {row.blacklistRemovalReason}</p>
            ) : null}
            {row.isDisplaced ? (
              <div>
                <Badge variant="outline" className="rounded-full border-amber-300 bg-amber-50 text-[11px] text-amber-800" icon={<Flag className="size-3 fill-current" aria-hidden="true" />}>
                  विस्थापित
                </Badge>
                {row.displacedReason ? <p className="mt-0.5 line-clamp-2 text-[11px] text-amber-900">{row.displacedReason}</p> : null}
                {row.displacedBy ? <p className="text-[10px] text-muted-foreground">{row.displacedBy}</p> : null}
              </div>
            ) : null}
            {editableTags.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {editableTags.map((tag) => (
                  <Badge key={tag} variant="outline" className="text-[10px] font-normal">
                    {formatVehicleTagLabel(tag)}
                  </Badge>
                ))}
              </div>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'bill',
      header: 'अन्तिम बिल / म्याद',
      headerClassName: 'min-w-44',
      cell: (row) => {
        if (!row.billNumber && !row.expiryDate && !row.billingDate) {
          return <span className="text-xs text-muted-foreground">—</span>;
        }
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-medium">{row.billNumber || '—'}</p>
            <p className="text-muted-foreground">म्याद: {formatBsDate(row.expiryDate)}</p>
            {row.billingDate ? <p className="text-[11px] text-muted-foreground">मिति: {formatBsDate(row.billingDate)}</p> : null}
            {row.fiscalYearName ? (
              <p className="text-[11px] text-muted-foreground">{formatFiscalYearForDisplay(row.fiscalYearName)}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'actions',
      header: 'कार्य',
      headerClassName: 'min-w-28',
      cell: (row) => (
        <TooltipProvider delayDuration={200}>
          <div className="flex items-center gap-1">
            {displacedTaggingEnabled ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <TableActionIconButton
                    aria-label={row.isDisplaced ? 'विस्थापित ट्याग हटाउनुहोस्' : 'विस्थापित चिन्ह लगाउनुहोस्'}
                    className={row.isDisplaced ? 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100' : undefined}
                    disabled={isSaving || !row.vehicleId}
                    onClick={() => openAction({ kind: row.isDisplaced ? 'undisplace' : 'displace', row })}
                  >
                    <Flag className={`size-4 ${row.isDisplaced ? 'fill-current' : ''}`} aria-hidden="true" />
                  </TableActionIconButton>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {row.isDisplaced ? 'विस्थापित ट्याग हटाउनुहोस्' : 'विस्थापित चिन्ह लगाउनुहोस्'}
                </TooltipContent>
              </Tooltip>
            ) : null}
            <Tooltip>
              <TooltipTrigger asChild>
                <TableActionIconButton
                  tone={row.isBlacklisted ? 'destructive' : undefined}
                  aria-label={row.isBlacklisted ? 'कालोसूची हटाउनुहोस्' : 'कालोसूचीमा राख्नुहोस्'}
                  disabled={isSaving || !row.vehicleId}
                  onClick={() => openAction({ kind: row.isBlacklisted ? 'unblacklist' : 'blacklist', row })}
                >
                  {row.isBlacklisted
                    ? <ShieldOff className="size-4" aria-hidden="true" />
                    : <ShieldAlert className="size-4" aria-hidden="true" />}
                </TableActionIconButton>
              </TooltipTrigger>
              <TooltipContent side="top">
                {row.isBlacklisted ? 'कालोसूची हटाउनुहोस्' : 'कालोसूचीमा राख्नुहोस्'}
              </TooltipContent>
            </Tooltip>
          </div>
        </TooltipProvider>
      ),
    },
  ], [displacedTaggingEnabled, isSaving]);

  const dialogTitle = pendingAction?.kind === 'blacklist'
    ? 'सवारीलाई कालोसूचीमा राख्नुहोस्'
    : pendingAction?.kind === 'unblacklist'
      ? 'कालोसूचीबाट हटाउनुहोस्'
      : pendingAction?.kind === 'displace'
        ? 'विस्थापित चिन्ह लगाउनुहोस्'
        : 'विस्थापित ट्याग हटाउनुहोस्';

  if (!isSuperAdmin) {
    return (
      <ForbiddenState
        backHref="/dashboard"
        reason="सवारी जानकारी मोड्युल SuperAdmin को लागि मात्र उपलब्ध छ।"
      />
    );
  }

  return (
    <section className="space-y-5 pb-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">सवारी जानकारी</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          सबै सवारीको दर्ता, सदस्यता, धनी/संचालक/कागजी धनी, कालोसूची, विस्थापित र अन्तिम बिल विवरण एकै तालिकामा।
        </p>
      </header>

      <Card className="space-y-4 rounded-lg border-border/80 p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="सवारी जानकारी फिल्टर">
          {FILTER_OPTIONS.map((option) => (
            <Button
              key={option.value}
              type="button"
              size="sm"
              variant={filter === option.value ? 'default' : 'outline'}
              role="tab"
              aria-selected={filter === option.value}
              onClick={() => setQueryValues({ filter: option.value, page: '1' })}
            >
              {option.label}
            </Button>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setQueryValues({ page: '1' });
              }}
              placeholder="सवारी नम्बर, धनी, संचालक, नागरिकता वा फोन खोज्नुहोस्"
              aria-label="सवारी जानकारी खोज्नुहोस्"
              className="h-10 pl-9"
            />
          </div>
          <div className="flex shrink-0 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 gap-2"
              disabled={isRefreshing}
              onClick={() => void reload()}
            >
              <RefreshCw className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
              ताजा गर्नुहोस्
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-10 gap-2"
              disabled={rows.length === 0}
              onClick={() => exportVehicleInformation(rows, organization.nameNepali)}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              Excel निकाल्नुहोस्
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
          <p aria-live="polite">
            जम्मा सवारी: <span className="font-semibold text-foreground">{toNepaliDigits(total)}</span>
          </p>
          <p>शाखा: {activeBranch || 'सबै शाखा'}</p>
        </div>
      </Card>

      {error ? (
        <ErrorState
          title="सवारी जानकारी लोड गर्न सकिएन"
          description={error}
          retryLabel="फेरि प्रयास गर्नुहोस्"
          onRetry={() => void reload()}
        />
      ) : (
        <Card className="overflow-hidden rounded-lg border-border/80 shadow-sm">
          <DataTable
            columns={columns}
            data={rows}
            getRowId={(row) => row.id}
            isLoading={isLoading}
            loadingLabel="सवारी जानकारी लोड हुँदैछ..."
            ariaLabel="एकीकृत सवारी जानकारी सूची"
            emptyState={{
              title: debouncedSearch ? 'खोजसँग मिल्ने सवारी भेटिएन' : 'सवारी जानकारी उपलब्ध छैन',
              description: debouncedSearch ? 'अर्को शब्द वा सवारी नम्बर प्रयोग गर्नुहोस्।' : 'चयन गरिएको फिल्टरमा कुनै रेकर्ड छैन।',
            }}
            tableClassName="min-w-[1150px]"
            containerClassName="rounded-none border-0"
          />
          <DataTablePagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(nextPage) => setQueryValues({ page: String(Math.max(1, nextPage)) })}
            onPageSizeChange={(size) => setQueryValues({ pageSize: String(Math.max(1, size)), page: '1' })}
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            pageSizeSelectId="vehicle-info-page-size"
            labels={{ ariaLabel: 'सवारी जानकारी पृष्ठ नेभिगेसन' }}
          />
        </Card>
      )}

      <Dialog open={pendingAction !== null} onOpenChange={(open) => { if (!open) closeAction(); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>
              {pendingAction?.row.ownerName} · {pendingAction?.row.vehicleNumber}
            </DialogDescription>
          </DialogHeader>
          {pendingAction && pendingAction.kind !== 'undisplace' ? (
            <div className="space-y-1.5">
              <label htmlFor="vehicle-info-action-reason" className="text-sm font-medium">
                {pendingAction.kind === 'displace' ? (
                  'कारण (ऐच्छिक)'
                ) : (
                  <>
                    कारण <span className="text-destructive" aria-hidden="true">*</span>
                  </>
                )}
              </label>
              <Textarea
                id="vehicle-info-action-reason"
                value={actionReason}
                maxLength={300}
                required={pendingAction.kind !== 'displace'}
                aria-required={pendingAction.kind !== 'displace'}
                onChange={(event) => {
                  setActionReason(event.target.value);
                  if (actionError && (pendingAction.kind === 'displace' || event.target.value.trim())) {
                    setActionError(null);
                  }
                }}
                placeholder={
                  pendingAction.kind === 'displace'
                    ? 'कारण लेख्नुहोस् (ऐच्छिक, अधिकतम ३०० अक्षर)'
                    : 'कारण लेख्नुहोस् (१–३०० अक्षर)'
                }
              />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              यो सवारीको विस्थापित ट्याग हटाएपछि सदस्यता अवस्था बिलिङ इतिहासअनुसार पुनः गणना हुनेछ।
            </p>
          )}
          {actionError ? <p role="alert" className="text-sm text-destructive">{actionError}</p> : null}
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isSaving} onClick={closeAction}>
              रद्द गर्नुहोस्
            </Button>
            <Button
              type="button"
              variant={pendingAction?.kind === 'blacklist' || pendingAction?.kind === 'unblacklist' || pendingAction?.kind === 'undisplace' ? 'destructive' : 'default'}
              loading={isSaving}
              disabled={
                isSaving
                || (
                  pendingAction !== null
                  && (pendingAction.kind === 'blacklist' || pendingAction.kind === 'unblacklist')
                  && !actionReason.trim()
                )
              }
              onClick={() => void submitAction()}
            >
              पुष्टि गर्नुहोस्
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
