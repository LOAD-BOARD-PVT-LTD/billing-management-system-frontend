'use client';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import { ReceiptColumnMenu } from '@/features/receipts/components/ReceiptColumnMenu';
import { ReceiptFilters } from '@/features/receipts/components/ReceiptFilters';
import { ReceiptHeader } from '@/features/receipts/components/ReceiptHeader';
import { ReceiptTable } from '@/features/receipts/components/ReceiptTable';
import { useBillDetailPrefetch, useBillsList } from '@/features/receipts/hooks/use-bills-list';
import { useReceiptColumns } from '@/features/receipts/hooks/use-receipt-columns';
import { useReceiptFilters } from '@/features/receipts/hooks/use-receipt-filters';
import { filterReceiptRecords } from '@/features/receipts/utils/receipt-search';
import type { ReceiptRecord, ReceiptSortDirection } from '@/features/receipts/model/receipt';
import type { ReceiptColumnId } from '@/features/receipts/utils/receipt-table-columns';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import {
  cancelReceipt,
  correctReceipt,
  receiptsKeys,
  searchReceiptsByField,
  type ReceiptCorrection,
} from '@/features/receipts/api/bill-resource.api';
import { fetchSmsTemplatesV1, normalizeSmsTemplateV1, type SmsTemplateV1 } from '@/features/notifications/api/sms-v1.api';
import {
  resolvePaidSmsTemplateId,
  sendPaidReceiptSms,
} from '@/features/receipts/api/receipt-sms.api';
import { useDownloadReceipt } from '@/features/receipts/hooks/use-download-receipt';
import { usePrintReceipt } from '@/features/receipts/hooks/use-print-receipt';
import { useFiscalYearManagement } from '@/features/settings/hooks/useFiscalYearManagement';
import { useReceiptCancelWindow } from '@/features/settings/hooks/useReceiptCancelWindow';
import { getReceiptOwnerDisplayLines } from '@/features/receipts/utils/receipt-owners';
import { createReceiptsExportTemplate } from '@/features/receipts/utils/receipt-export';
import { useDebouncedValue } from '@/hooks/use-debounced-value';
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { memberKeys } from '@/lib/query/member-keys';
import { dashboardKeys, reportsKeys, smsKeys } from '@/lib/query/query-keys';
import { exportReportExcel } from '@/shared/report-export';
import { getReceiptBillIdSortValue } from '@/lib/receipts/receipt-bill-sort';


function sortValue(receipt: ReceiptRecord, column: string): string | number {
	switch (column) {
		case 'customer': {
			const lines = getReceiptOwnerDisplayLines(
				receipt.customerName || receipt.bill.content.vehicle.ownerName,
				receipt.billingType === 'MEMBERSHIP' ? receipt.bill.content.vehicle.operatorName : '',
				receipt.billingType === 'MEMBERSHIP' ? receipt.bill.content.vehicle.phone : '',
			);
			return lines.map((line) => `${line.label} ${line.name}${line.suffix}`).join(' ');
		}
		case 'totalAmount': return receipt.totalAmount;
		case 'paymentDate': return receipt.paymentDate;
		case 'validUntil': return receipt.validUntil;
		case 'finalDigits': return receipt.finalDigits;
		case 'status': return receipt.status;
		case 'paymentMethod': return receipt.paymentMethod;
		case 'vehicleNumber': return receipt.vehicleNumber;
		default: return receipt.receiptNumber;
	}
}

function downloadCsv(
	rows: ReceiptRecord[],
	columns: ReceiptColumnId[],
	fiscalYear: string,
	organizationName: string,
) {
	exportReportExcel(createReceiptsExportTemplate(columns, fiscalYear, organizationName), rows);
}

export function ReceiptList() {
	const { organization } = useOrganization();
	const { bootstrap, isProjectedApiEnabled } = useBootstrapContext();
	const { sanghBranch, tenantId } = useTenantContext();
	const queryClient = useQueryClient();
	const { state: queryState, setQueryValues } = useUrlQueryState({
		page: '1',
		pageSize: String(DEFAULT_PAGE_SIZE),
		fiscalYear: 'all',
		sortBy: 'receiptNumber',
		sortDir: 'desc',
		search: '',
	});
	const fiscalYear = queryState.fiscalYear || 'all';
	const setFiscalYear = (value: string) => setQueryValues({ fiscalYear: value, page: '1' });
	const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
	const setPage = (value: number) => setQueryValues({ page: String(Math.max(1, value)) });
	const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
	const setPageSize = (value: number) => setQueryValues({ pageSize: String(Math.max(1, value)), page: '1' });
	const sortColumn = queryState.sortBy || 'receiptNumber';
	const sortDirection: ReceiptSortDirection = queryState.sortDir === 'asc'
		? 'asc'
		: queryState.sortDir === 'desc'
			? 'desc'
			: null;

	const [copyCount, setCopyCount] = useState(1);
	const { fiscalYears: managedFiscalYears } = useFiscalYearManagement();
	const { records: branches } = useBranches();
	const { records: users } = useUsers();
	const { showBranchFilter, showUserFilter } = useFilterVisibility();
	const { downloadReceipt: downloadReceiptFile } = useDownloadReceipt();
	const { policy: cancelWindow, error: cancelWindowError } = useReceiptCancelWindow();
	const { toast } = useToast();
	const { printReceipt, printingReceiptId } = usePrintReceipt();
	const { visibleColumns, applyColumns } = useReceiptColumns();
	const { prefetchBill, ensureFullReceipt } = useBillDetailPrefetch();

	const { filters, updateFilter, flushSearch, clearFilters, filteredRecords: baseFilteredRecords, isFiltered } = useReceiptFilters([], fiscalYear, users);
	const debouncedSearch = useDebouncedValue(filters.search, 300);
	const syncedUrlSearchRef = useRef(queryState.search);

	useEffect(() => {
		if (queryState.search !== syncedUrlSearchRef.current) {
			syncedUrlSearchRef.current = queryState.search;
			updateFilter('search', queryState.search);
		}
	}, [queryState.search, updateFilter]);

	useEffect(() => {
		const trimmed = debouncedSearch.trim();
		if (trimmed !== syncedUrlSearchRef.current) {
			syncedUrlSearchRef.current = trimmed;
			setQueryValues({ search: trimmed, page: '1' });
		}
	}, [debouncedSearch, setQueryValues]);

	const includeFilterOptions = !(
		page > 1
		|| Boolean(debouncedSearch.trim())
		|| filters.branch !== 'all'
		|| filters.user !== 'all'
		|| filters.status !== 'all'
		|| Boolean(filters.dateFrom)
		|| Boolean(filters.dateTo)
	);
	const billsListQuery = useBillsList({
		page,
		pageSize,
		fiscalYear: fiscalYear !== 'all' ? fiscalYear : undefined,
		search: debouncedSearch.trim() || undefined,
		branch: filters.branch !== 'all' ? filters.branch : undefined,
		user: filters.user !== 'all' ? filters.user : undefined,
		status: filters.status !== 'all' ? filters.status : undefined,
		dateFrom: filters.dateFrom || undefined,
		dateTo: filters.dateTo || undefined,
		sortBy: sortColumn || undefined,
		sortDir: sortDirection ?? undefined,
		...(includeFilterOptions ? {} : { includeFilterOptions: false }),
	}, isProjectedApiEnabled);

	const projectedBillsPage = isProjectedApiEnabled ? (billsListQuery.data ?? null) : null;
	const useProjectedList = Boolean(isProjectedApiEnabled && projectedBillsPage);
	const shouldRunLegacyReceipts = !isProjectedApiEnabled || (!billsListQuery.isLoading && !billsListQuery.data);

	const { records: streamRecords, isLoading: legacyLoading, error: legacyError, reload: legacyReload } = useReceipts({
		fiscalYear: fiscalYear !== 'all' ? fiscalYear : undefined,
		enabled: shouldRunLegacyReceipts,
	});
	const legacyFilteredRecords = useMemo(() => filterReceiptRecords({
		records: streamRecords,
		filters: { ...filters, search: debouncedSearch },
		fiscalYear,
		systemUsers: users,
	}), [debouncedSearch, filters, fiscalYear, streamRecords, users]);

	const trimmedSearch = filters.search.trim();
	const quickSearchQuery = useQuery({
		queryKey: receiptsKeys.search('vehicleNumber', trimmedSearch),
		queryFn: ({ signal }) => searchReceiptsByField('vehicleNumber', trimmedSearch, { searchLimit: 25, signal }),
		enabled: shouldRunLegacyReceipts && legacyLoading && streamRecords.length === 0 && trimmedSearch.length >= 3,
		staleTime: 30 * 1000,
		gcTime: typeof window === 'undefined' ? Infinity : 10 * 60 * 1000,
	});
	const records = useMemo(() => {
		if (useProjectedList && projectedBillsPage) return projectedBillsPage.rows;
		return streamRecords.length > 0 ? streamRecords : (quickSearchQuery.data ?? []);
	}, [projectedBillsPage, quickSearchQuery.data, streamRecords, useProjectedList]);
	const fiscalYears = useMemo(
		() => Array.from(new Set([
			...(bootstrap?.fiscalYears?.selectableYears ?? []),
			...records.map((receipt) => receipt.fiscalYear).filter(Boolean),
			...managedFiscalYears.map((year) => year.name || year.id).filter(Boolean),
		])),
		[bootstrap?.fiscalYears?.selectableYears, managedFiscalYears, records],
	);
	const activeFilteredRecords = useMemo(() => {
		if (useProjectedList && projectedBillsPage) return projectedBillsPage.rows;
		if (streamRecords.length > 0) return legacyFilteredRecords;
		if (!quickSearchQuery.data?.length) return baseFilteredRecords;
		return filterReceiptRecords({
			records: quickSearchQuery.data,
			filters: { ...filters, search: debouncedSearch },
			fiscalYear,
			systemUsers: users,
		});
	}, [baseFilteredRecords, debouncedSearch, filters, fiscalYear, legacyFilteredRecords, projectedBillsPage, quickSearchQuery.data, streamRecords.length, useProjectedList, users]);
	const error = useProjectedList
		? (billsListQuery.error instanceof Error ? billsListQuery.error.message : null)
		: legacyError;
	const reload = useProjectedList ? () => billsListQuery.refetch() : legacyReload;
	const tableLoading = useProjectedList
		? (billsListQuery.isLoading && !billsListQuery.data)
		: (legacyLoading && records.length === 0);

	const deferredFilteredRecords = useDeferredValue(activeFilteredRecords);
	const sortedRecords = useMemo(() => {
		if (useProjectedList) return deferredFilteredRecords;
		if (!sortDirection) return deferredFilteredRecords;
		const direction = sortDirection === 'asc' ? 1 : -1;
		return [...deferredFilteredRecords].sort((first, second) => {
			if (sortColumn === 'receiptNumber') {
				const left = getReceiptBillIdSortValue(first.bill.id, first.receiptNumber);
				const right = getReceiptBillIdSortValue(second.bill.id, second.receiptNumber);
				if (left !== null && right !== null) return (left < right ? -1 : left > right ? 1 : 0) * direction;
				if (left !== null) return -1 * direction;
				if (right !== null) return 1 * direction;
				return String(first.receiptNumber).localeCompare(String(second.receiptNumber), 'ne') * direction;
			}
			const left = sortValue(first, sortColumn);
			const right = sortValue(second, sortColumn);
			return (typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right), 'ne')) * direction;
		});
	}, [deferredFilteredRecords, sortColumn, sortDirection, useProjectedList]);
	const totalRecordsCount = useProjectedList && projectedBillsPage ? projectedBillsPage.total : sortedRecords.length;
	const pageCount = Math.max(1, Math.ceil(totalRecordsCount / pageSize));
	const currentPage = Math.min(page, pageCount);
	const pageRecords = useProjectedList
		? sortedRecords
		: sortedRecords.slice((currentPage - 1) * pageSize, currentPage * pageSize);
	const updateReceiptFilter = <K extends keyof typeof filters>(key: K, value: (typeof filters)[K]) => {
		updateFilter(key, value);
		if (key === 'branch') {
			updateFilter('user', 'all');
		}
		setPage(1);
	};
	const invalidateRelatedQueries = async () => {
		await Promise.all([
			queryClient.invalidateQueries({ queryKey: receiptsKeys.all }),
			queryClient.invalidateQueries({ queryKey: dashboardKeys.all }),
			queryClient.invalidateQueries({ queryKey: memberKeys.all }),
			queryClient.invalidateQueries({ queryKey: reportsKeys.all }),
		]);
	};
	const printSelectedReceipt = async (receipt: ReceiptRecord) => {
		const fullReceipt = await ensureFullReceipt(receipt);
		return printReceipt(fullReceipt, copyCount);
	};
	const handleSort = (column: string, direction: ReceiptSortDirection) => {
		setQueryValues({
			sortBy: column,
			sortDir: direction ?? '',
			page: '1',
		});
	};
	const downloadReceipt = async (receipt: ReceiptRecord) => {
		const fullReceipt = await ensureFullReceipt(receipt);
		return downloadReceiptFile(fullReceipt);
	};
	const sendReceiptSms = async (receipt: ReceiptRecord) => {
		try {
			const fullReceipt = await ensureFullReceipt(receipt);
			let templates = queryClient.getQueryData<SmsTemplateV1[]>(smsKeys.templates());
			if (!templates) {
				const rawBootstrapTemplates = (bootstrap?.settingsResolved as {
					notifications?: { sms?: { templates?: unknown } };
				} | null | undefined)?.notifications?.sms?.templates;
				if (Array.isArray(rawBootstrapTemplates) && rawBootstrapTemplates.length > 0) {
					templates = rawBootstrapTemplates.map((entry, index) => normalizeSmsTemplateV1(entry, index));
					queryClient.setQueryData(smsKeys.templates(), templates);
				}
			}
			if (!templates) {
				try {
					templates = await queryClient.fetchQuery({
						queryKey: smsKeys.templates(),
						queryFn: ({ signal }) => fetchSmsTemplatesV1(signal),
						staleTime: 15 * 60 * 1000,
					});
				} catch {
					templates = undefined;
				}
			}
			const templateId = resolvePaidSmsTemplateId(templates);
			const result = await sendPaidReceiptSms({
				billingType: fullReceipt.billingType,
				status: fullReceipt.status,
				vehicleId: fullReceipt.bill.content.vehicle.id,
				vehicleNumber: fullReceipt.vehicleNumber,
				amount: fullReceipt.totalAmount,
				expiryBs: fullReceipt.validUntil || fullReceipt.bill.content.periodEnd,
				sanghBranch: sanghBranch || tenantId || undefined,
				templateId,
				fallbackPhone: fullReceipt.customerPhone
					|| fullReceipt.bill.content.vehicle.smsPhone
					|| fullReceipt.bill.content.vehicle.phone,
			});
			toast({
				title: 'सन्देश पठाइयो',
				description: `${fullReceipt.vehicleNumber} को सक्रिय SMS नम्बर ${result.receiver} मा भुक्तानी प्राप्त सन्देश पठाइयो।${result.shootId ? ` (${result.shootId})` : ''}`,
			});
		} catch (cause) {
			toast({
				title: 'सन्देश पठाउन सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
		}
	};
	const cancelReceiptRecord = async (receipt: ReceiptRecord, reason: string) => {
		try {
			const fullReceipt = await ensureFullReceipt(receipt);
			if (!canCancel(fullReceipt)) {
				throw new Error(cancelUnavailableReason(fullReceipt) ?? 'रसिद रद्द गर्ने समय सीमा सकिएको छ।');
			}
			await cancelReceipt(fullReceipt, reason);
			toast({ title: 'रसिद रद्द भयो', description: `${fullReceipt.receiptNumber} रद्द गरिएको छ।` });
			await Promise.all([reload(), invalidateRelatedQueries()]);
		} catch (cause) {
			toast({
				title: 'रसिद रद्द गर्न सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
			throw cause;
		}
	};
	const correctReceiptRecord = async (receipt: ReceiptRecord, correction: ReceiptCorrection, reason: string) => {
		try {
			const fullReceipt = await ensureFullReceipt(receipt);
			await correctReceipt(fullReceipt, correction, reason);
			toast({ title: 'रसिद सुधार भयो', description: `${fullReceipt.receiptNumber} सुधार गरिएको छ।` });
			await Promise.all([reload(), invalidateRelatedQueries()]);
		} catch (cause) {
			toast({
				title: 'रसिद सुधार गर्न सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
			throw cause;
		}
	};
	const canCancel = (receipt: ReceiptRecord) => {
		if (!cancelWindow) return false;
		if (!cancelWindow.enabled) return true;
		const paidAt = Date.parse(receipt.bill.createdAt);
		const elapsed = Date.now() - paidAt;
		return Number.isFinite(paidAt) && elapsed >= 0 && elapsed <= cancelWindow.hours * 60 * 60 * 1000;
	};
	const cancelUnavailableReason = (receipt: ReceiptRecord) => {
		if (cancelWindowError) return 'रद्द समय सीमा सेटिङ लोड नभएकाले रद्द गर्न मिल्दैन';
		if (!cancelWindow) return 'रद्द समय सीमा सेटिङ लोड हुँदैछ';
		if (receipt.status !== 'PAID') return 'भुक्तानी भएको रसिद मात्र रद्द गर्न मिल्छ';
		if (!cancelWindow.enabled) return undefined;
		if (!Number.isFinite(Date.parse(receipt.bill.createdAt))) return 'रसिदको भुक्तानी समय उपलब्ध छैन';
		return 'रद्द गर्ने समय सीमा सकिएको छ';
	};

	return (
		<section className="space-y-4 pb-8">
			<ReceiptHeader
				fiscalYear={fiscalYear}
				fiscalYears={fiscalYears}
				onFiscalYearChange={(value) => { setFiscalYear(value); setPage(1); }}
				copyCount={copyCount}
				onCopyCountChange={setCopyCount}
				onExport={() => downloadCsv(sortedRecords, visibleColumns, fiscalYear, organization.nameNepali)}
				columnsMenu={<ReceiptColumnMenu visibleColumns={visibleColumns} onApply={applyColumns} />}
				resultCount={totalRecordsCount}
			/>

			{error && (
				<div role="alert" className="flex flex-col gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between">
					<span className="flex items-start gap-2"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{error}</span>
					<Button type="button" variant="outline" size="sm" onClick={() => void reload()}>पुनः प्रयास</Button>
				</div>
			)}

			<ReceiptFilters
				records={records}
				branches={branches}
				users={users}
				filters={filters}
				showBranchFilter={showBranchFilter}
				showUserFilter={showUserFilter}
				onUpdate={updateReceiptFilter}
				onSearchCommit={flushSearch}
				onClear={() => { clearFilters(); setQueryValues({ search: '', page: '1' }); }}
				isFiltered={isFiltered}
			/>

			<section className="rounded-lg border border-border/80 bg-card p-3 shadow-sm sm:p-4" aria-label="रसिद तालिका">
				<div className="mb-3 flex items-center justify-between gap-3">
					<p className="text-xs text-muted-foreground" aria-live="polite">{totalRecordsCount} रसिद</p>
					<p className="text-[10px] text-muted-foreground">देखाइएका स्तम्भ: {visibleColumns.length}</p>
				</div>
				<ReceiptTable
					rows={pageRecords}
					visibleColumns={visibleColumns}
					sortColumn={sortColumn}
					sortDirection={sortDirection}
					onSort={handleSort}
					onPrint={printSelectedReceipt}
					printingReceiptId={printingReceiptId}
					onDownload={downloadReceipt}
					onSendSms={sendReceiptSms}
					onCancel={cancelReceiptRecord}
					onCorrect={correctReceiptRecord}
					canCancel={canCancel}
					cancelUnavailableReason={cancelUnavailableReason}
					onPrefetchReceipt={(receipt) => prefetchBill(receipt.id)}
					isLoading={tableLoading}
				/>
				<DataTablePagination
					page={currentPage}
					pageSize={pageSize}
					total={totalRecordsCount}
					onPageChange={setPage}
					onPageSizeChange={(size) => {
						setPageSize(size);
						setPage(1);
					}}
					labels={{ ariaLabel: 'रसिद सूची पृष्ठहरू' }}
					className="mt-3"
				/>
			</section>

		</section>
	);
}
