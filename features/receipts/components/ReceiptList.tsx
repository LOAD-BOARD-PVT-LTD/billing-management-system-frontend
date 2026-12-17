'use client';
import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useAuth } from '@/contexts/auth-context';
import { useBootstrapContext } from '@/contexts/bootstrap-context';
import { useOrganization } from '@/contexts/organization-context';
import { useTenantContext } from '@/contexts/tenant-context';
import { DEFAULT_PAGE_SIZE, DataTablePagination } from '@/components/data-tables/DataTablePagination';
import {
  ForbiddenState,
  evaluatePermission,
  filterAllowedBranches,
  usePermissions,
} from '@/features/permissions';
import { ReceiptColumnMenu } from '@/features/receipts/components/ReceiptColumnMenu';
import { ReceiptFilters } from '@/features/receipts/components/ReceiptFilters';
import { ReceiptHeader } from '@/features/receipts/components/ReceiptHeader';
import { ReceiptTable } from '@/features/receipts/components/ReceiptTable';
import { useBillDetailPrefetch, useBillsFilterOptions, useBillsList } from '@/features/receipts/hooks/use-bills-list';
import { useReceiptColumns } from '@/features/receipts/hooks/use-receipt-columns';
import { useReceiptFilters } from '@/features/receipts/hooks/use-receipt-filters';
import { resolveReceiptApiUserFilter } from '@/features/receipts/utils/receipt-filter-options';
import {
	compareReceiptsLatestFirst,
	filterReceiptRecords,
	hasEffectiveReceiptSearchQuery,
	normalizeReceiptApiSearchQuery,
	shouldRunProjectedSearchFallback,
	stripReceiptSearchLabels,
} from '@/features/receipts/utils/receipt-search';
import type { ReceiptRecord, ReceiptSortDirection } from '@/features/receipts/model/receipt';
import { useReceipts } from '@/features/receipts/hooks/use-receipts';
import { useBranches } from '@/features/administration/branches/hooks/useBranches';
import { useUsers } from '@/features/administration/users/hooks/useUsers';
import { useFilterVisibility } from '@/features/permissions/hooks/useFilterVisibility';
import {
  cancelReceipt,
  correctReceipt,
  deleteReceipt,
  receiptsKeys,
  searchReceiptsByField,
  type ReceiptCorrection,
} from '@/features/receipts/api/bill-resource.api';
import { fetchAllBillsList } from '@/features/receipts/api/bills-list.api';
import {
  canViewReceiptByScope,
  resolveLockedReceiptBranchName,
  resolveReceiptActionPermissions,
} from '@/features/receipts/utils/receipt-permissions';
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
import { useUrlQueryState } from '@/hooks/use-url-query-state';
import { memberKeys } from '@/lib/query/member-keys';
import { dashboardKeys, reportsKeys } from '@/lib/query/query-keys';
import { exportReportExcel } from '@/shared/report-export';
import { getReceiptBillIdSortValue } from '@/lib/receipts/receipt-bill-sort';
import { toNepaliDigits } from '@/utils/numbers';
import { getNepaliFiscalYear } from '@/utils/nepali-calender-dates/nepali-fiscal-year';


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
		case 'memberNumber': return receipt.memberNumber || (receipt.billingType === 'GENERAL' ? '' : receipt.bill.content.vehicle.id);
		case 'billingType': return receipt.billingType === 'GENERAL' ? 'सामान्य बिल' : 'सदस्यता बिल';
		case 'fiscalYear': return receipt.fiscalYear;
		default: return receipt.receiptNumber;
	}
}

export function ReceiptList() {
	const { user } = useAuth();
	const { organization } = useOrganization();
	const { bootstrap, isProjectedApiEnabled } = useBootstrapContext();
	const { sanghBranch, tenantId } = useTenantContext();
	const { permissions, isLoading: permissionsLoading, isReady: permissionsReady } = usePermissions();
	const queryClient = useQueryClient();
	const { fiscalYears: managedFiscalYears, reload: reloadFiscalYears } = useFiscalYearManagement();
	const defaultManagedFiscalYear = managedFiscalYears.find((year) => year.isDefault)
		?? managedFiscalYears.find((year) => year.status === 'ACTIVE');
	const defaultFiscalYear = (
		bootstrap?.fiscalYears?.currentFiscalYear?.trim()
		|| defaultManagedFiscalYear?.code?.trim()
		|| defaultManagedFiscalYear?.name?.trim()
		|| defaultManagedFiscalYear?.id?.trim()
		|| getNepaliFiscalYear(new Date())
	);
	const { state: queryState, setQueryValues } = useUrlQueryState({
		page: '1',
		pageSize: String(DEFAULT_PAGE_SIZE),
		fiscalYear: '',
		sortBy: '',
		sortDir: '',
		search: '',
	});
	const fiscalYear = queryState.fiscalYear || defaultFiscalYear;
	const setFiscalYear = (value: string) => setQueryValues({ fiscalYear: value, page: '1' });
	const page = Math.max(1, Number.parseInt(queryState.page, 10) || 1);
	const setPage = (value: number) => setQueryValues({ page: String(Math.max(1, value)) });
	const pageSize = Math.max(1, Number.parseInt(queryState.pageSize, 10) || DEFAULT_PAGE_SIZE);
	const setPageSize = (value: number) => setQueryValues({ pageSize: String(Math.max(1, value)), page: '1' });
	const sortColumn = queryState.sortBy || '';
	const sortDirection: ReceiptSortDirection = sortColumn
		? (queryState.sortDir === 'asc'
			? 'asc'
			: queryState.sortDir === 'desc'
				? 'desc'
				: null)
		: null;

	const [copyCount, setCopyCount] = useState(1);
	const [isManualRefreshing, setIsManualRefreshing] = useState(false);
	const [isExportingExcel, setIsExportingExcel] = useState(false);
	const { records: branches, reload: reloadBranches } = useBranches();
	const { records: users, reload: reloadUsers } = useUsers();
	const { showBranchFilter, showUserFilter } = useFilterVisibility();
	const canReadReceipts = !permissionsLoading && evaluatePermission(permissions, { resource: 'BillResource', action: 'READ' });
	const allowedBranches = useMemo(
		() => filterAllowedBranches(branches, permissions),
		[branches, permissions],
	);
	const rawBootstrapBranchId = bootstrap?.user?.branchId;
	const fallbackAssignedBranchId = (
		permissions.assignedBranchId
		?? user?.branchId
		?? (typeof rawBootstrapBranchId === 'string' || typeof rawBootstrapBranchId === 'number'
			? String(rawBootstrapBranchId)
			: undefined)
	);
	const lockedBranchName = useMemo(
		() => resolveLockedReceiptBranchName(permissions, branches, fallbackAssignedBranchId),
		[branches, fallbackAssignedBranchId, permissions],
	);
	const { downloadReceipt: downloadReceiptFile } = useDownloadReceipt();
	const { policy: cancelWindow, error: cancelWindowError } = useReceiptCancelWindow();
	const { toast } = useToast();
	const { printReceipt, printingReceiptId } = usePrintReceipt();
	const { visibleColumns, applyColumns } = useReceiptColumns();
	const { prefetchBill, ensureFullReceipt } = useBillDetailPrefetch();

	const { filters, updateFilter, flushSearch: flushHookSearch, clearFilters, filteredRecords: baseFilteredRecords, isFiltered } = useReceiptFilters([], fiscalYear, users);
	const [debouncedSearch, setDebouncedSearch] = useState(queryState.search);
	const syncedUrlSearchRef = useRef(queryState.search);

	useEffect(() => {
		if (queryState.search !== syncedUrlSearchRef.current) {
			syncedUrlSearchRef.current = queryState.search;
			updateFilter('search', queryState.search);
			setDebouncedSearch(queryState.search);
		}
	}, [queryState.search, updateFilter]);

	useEffect(() => {
		if (filters.search === debouncedSearch) return;
		const timeout = window.setTimeout(() => {
			setDebouncedSearch(filters.search);
		}, filters.search.trim() ? 250 : 0);
		return () => window.clearTimeout(timeout);
	}, [debouncedSearch, filters.search]);

	useEffect(() => {
		if (filters.search !== debouncedSearch) return;
		const trimmed = debouncedSearch.trim();
		if (trimmed !== syncedUrlSearchRef.current) {
			syncedUrlSearchRef.current = trimmed;
			setQueryValues({ search: trimmed, page: '1' });
		}
	}, [debouncedSearch, filters.search, setQueryValues]);

	const commitSearch = () => {
		flushHookSearch();
		setDebouncedSearch(filters.search);
		const trimmed = filters.search.trim();
		if (trimmed !== syncedUrlSearchRef.current) {
			syncedUrlSearchRef.current = trimmed;
			setQueryValues({ search: trimmed, page: '1' });
		}
	};

	const filterOptionsQuery = useBillsFilterOptions(
		fiscalYear !== 'all' ? fiscalYear : undefined,
		isProjectedApiEnabled && canReadReceipts,
	);
	const serverUsers = useMemo(
		() => filterOptionsQuery.data?.filterOptions.users ?? [],
		[filterOptionsQuery.data?.filterOptions.users],
	);
	const resolvedApiUser = useMemo(
		() => resolveReceiptApiUserFilter(filters.user, users, serverUsers),
		[filters.user, serverUsers, users],
	);
	const activeBranchFilter = lockedBranchName ?? (filters.branch !== 'all' ? filters.branch : undefined);
	const hasPunctuationOnlySearch = Boolean(stripReceiptSearchLabels(debouncedSearch).trim())
		&& !hasEffectiveReceiptSearchQuery(debouncedSearch);
	const normalizedApiSearch = useMemo(
		() => (hasPunctuationOnlySearch ? '' : normalizeReceiptApiSearchQuery(debouncedSearch)),
		[debouncedSearch, hasPunctuationOnlySearch],
	);
	const includeFilterOptions = !(
		page > 1
		|| Boolean(normalizedApiSearch)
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
		search: normalizedApiSearch || undefined,
		branch: activeBranchFilter,
		user: resolvedApiUser,
		status: filters.status !== 'all' ? filters.status : undefined,
		dateFrom: filters.dateFrom || undefined,
		dateTo: filters.dateTo || undefined,
		sortBy: sortColumn || undefined,
		sortDir: sortDirection ?? undefined,
		...(includeFilterOptions ? {} : { includeFilterOptions: false }),
	}, isProjectedApiEnabled && canReadReceipts && !hasPunctuationOnlySearch);

	const projectedBillsPage = isProjectedApiEnabled ? (billsListQuery.data ?? null) : null;
	const useProjectedList = Boolean(isProjectedApiEnabled && projectedBillsPage);
	const rawProjectedRows = useMemo(
		() => projectedBillsPage?.rows ?? [],
		[projectedBillsPage],
	);
	const projectedSearchNeedsFallback = Boolean(
		useProjectedList
		&& !hasPunctuationOnlySearch
		&& normalizedApiSearch
		&& billsListQuery.isFetched
		&& !billsListQuery.isFetching
		&& shouldRunProjectedSearchFallback({
			query: debouncedSearch,
			apiSearch: normalizedApiSearch,
			rows: rawProjectedRows,
		}),
	);
	const searchFallbackQuery = useQuery<ReceiptRecord[]>({
		queryKey: receiptsKeys.projectedList({
			scope: 'searchFallback',
			fiscalYear: fiscalYear !== 'all' ? fiscalYear : 'all',
			branch: activeBranchFilter ?? 'all',
			user: resolvedApiUser ?? 'all',
			status: filters.status !== 'all' ? filters.status : 'all',
			dateFrom: filters.dateFrom || '',
			dateTo: filters.dateTo || '',
		}),
		queryFn: ({ signal }) => fetchAllBillsList({
			fiscalYear: fiscalYear !== 'all' ? fiscalYear : undefined,
			branch: activeBranchFilter,
			user: resolvedApiUser,
			status: filters.status !== 'all' ? filters.status : undefined,
			dateFrom: filters.dateFrom || undefined,
			dateTo: filters.dateTo || undefined,
		}, signal),
		enabled: projectedSearchNeedsFallback,
	});
	const useSearchFallback = Boolean(projectedSearchNeedsFallback && searchFallbackQuery.data);
	const activeServerFilterOptions = filterOptionsQuery.data?.filterOptions ?? projectedBillsPage?.filterOptions;
	const serverBranches = useMemo(() => {
		const rawBranches = activeServerFilterOptions?.branches ?? [];
		if (lockedBranchName) {
			return rawBranches.filter((name) => name.trim().toLowerCase() === lockedBranchName.trim().toLowerCase());
		}
		if (!showBranchFilter && branches.length > 0 && allowedBranches.length < branches.length) {
			const allowedNames = new Set(allowedBranches.map((branch) => branch.name.trim().toLowerCase()));
			return rawBranches.filter((name) => allowedNames.has(name.trim().toLowerCase()));
		}
		return rawBranches;
	}, [activeServerFilterOptions?.branches, allowedBranches, branches.length, lockedBranchName, showBranchFilter]);
	const resolvedServerFilterOptions = useMemo(
		() => ({
			branches: serverBranches,
			users: activeServerFilterOptions?.users ?? serverUsers,
		}),
		[activeServerFilterOptions?.users, serverBranches, serverUsers],
	);
	const shouldRunLegacyReceipts = canReadReceipts
		&& !hasPunctuationOnlySearch
		&& (!isProjectedApiEnabled || (!billsListQuery.isLoading && !billsListQuery.data));

	const { records: streamRecords, isLoading: legacyLoading, isFetching: legacyFetching, error: legacyError, reload: legacyReload } = useReceipts({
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
		enabled: canReadReceipts && shouldRunLegacyReceipts && legacyLoading && streamRecords.length === 0 && trimmedSearch.length >= 3,
	});
	const records = useMemo(() => {
		if (useProjectedList && projectedBillsPage) return projectedBillsPage.rows;
		return streamRecords.length > 0 ? streamRecords : (quickSearchQuery.data ?? []);
	}, [projectedBillsPage, quickSearchQuery.data, streamRecords, useProjectedList]);
	const fiscalYears = useMemo(
		() => Array.from(new Set([
			defaultFiscalYear,
			...(activeServerFilterOptions?.fiscalYears ?? []),
			...(bootstrap?.fiscalYears?.selectableYears ?? []),
			...records.map((receipt) => receipt.fiscalYear).filter(Boolean),
			...managedFiscalYears.map((year) => year.name || year.id).filter(Boolean),
		].filter(Boolean))),
		[activeServerFilterOptions?.fiscalYears, bootstrap?.fiscalYears?.selectableYears, defaultFiscalYear, managedFiscalYears, records],
	);
	const activeFilteredRecords = useMemo(() => {
		if (hasPunctuationOnlySearch) {
			return [];
		}
		let candidateRows: ReceiptRecord[];
		if (useSearchFallback) {
			candidateRows = filterReceiptRecords({
				records: searchFallbackQuery.data ?? [],
				filters: { ...filters, search: debouncedSearch },
				fiscalYear,
				systemUsers: users,
			});
		} else if (useProjectedList && projectedBillsPage) {
			candidateRows = projectedBillsPage.rows;
		} else if (streamRecords.length > 0) {
			candidateRows = legacyFilteredRecords;
		} else if (!quickSearchQuery.data?.length) {
			candidateRows = baseFilteredRecords;
		} else {
			candidateRows = filterReceiptRecords({
				records: quickSearchQuery.data,
				filters: { ...filters, search: debouncedSearch },
				fiscalYear,
				systemUsers: users,
			});
		}
		return candidateRows.filter((receipt) => canViewReceiptByScope(receipt, permissions, branches));
	}, [
		baseFilteredRecords,
		branches,
		debouncedSearch,
		filters,
		fiscalYear,
		hasPunctuationOnlySearch,
		legacyFilteredRecords,
		permissions,
		projectedBillsPage,
		quickSearchQuery.data,
		searchFallbackQuery.data,
		streamRecords.length,
		useProjectedList,
		useSearchFallback,
		users,
	]);
	const error = useProjectedList
		? (billsListQuery.error instanceof Error ? billsListQuery.error.message : null)
		: legacyError;
	const reload = useProjectedList ? () => billsListQuery.refetch() : legacyReload;
	const tableLoading = billsListQuery.isFetching || searchFallbackQuery.isFetching || legacyFetching || quickSearchQuery.isFetching;
	const isRefreshing = isManualRefreshing || billsListQuery.isFetching || searchFallbackQuery.isFetching || filterOptionsQuery.isFetching || legacyFetching;

	const deferredFilteredRecords = useDeferredValue(activeFilteredRecords);
	const resolvedFilteredRecords = useProjectedList ? activeFilteredRecords : deferredFilteredRecords;
	const sortedRecords = useMemo(() => {
		if (!sortColumn || !sortDirection) {
			return [...resolvedFilteredRecords].sort(compareReceiptsLatestFirst);
		}
		if (useProjectedList && !useSearchFallback) return resolvedFilteredRecords;
		const direction = sortDirection === 'asc' ? 1 : -1;
		return [...resolvedFilteredRecords].sort((first, second) => {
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
	}, [resolvedFilteredRecords, sortColumn, sortDirection, useProjectedList, useSearchFallback]);
	const totalRecordsCount = hasPunctuationOnlySearch
		? 0
		: useProjectedList && !useSearchFallback && projectedBillsPage
			? projectedBillsPage.total
			: sortedRecords.length;
	const pageCount = Math.max(1, Math.ceil(totalRecordsCount / pageSize));
	const currentPage = Math.min(page, pageCount);
	const pageRecords = useProjectedList && !useSearchFallback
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
			sortBy: direction ? column : '',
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
			let templates: SmsTemplateV1[] | undefined;
			try {
				templates = await fetchSmsTemplatesV1();
			} catch {
				const rawBootstrapTemplates = (bootstrap?.settingsResolved as {
					notifications?: { sms?: { templates?: unknown } };
				} | null | undefined)?.notifications?.sms?.templates;
				if (Array.isArray(rawBootstrapTemplates) && rawBootstrapTemplates.length > 0) {
					templates = rawBootstrapTemplates.map((entry, index) => normalizeSmsTemplateV1(entry, index));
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
			const access = resolveReceiptActionPermissions({
				receipt: fullReceipt,
				permissions,
				user,
				branches,
			});
			if (!access.canVoid) {
				throw new Error(
					access.inActionBranch
						? 'तपाईंले अन्य प्रयोगकर्ताले बनाएको वा अनुमति नभएको रसिद रद्द गर्न मिल्दैन।'
						: 'तपाईंलाई यो शाखाको रसिद रद्द गर्ने अनुमति छैन।',
				);
			}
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
	const correctReceiptRecord = async (receipt: ReceiptRecord, correction: ReceiptCorrection) => {
		try {
			const fullReceipt = await ensureFullReceipt(receipt);
			const access = resolveReceiptActionPermissions({
				receipt: fullReceipt,
				permissions,
				user,
				branches,
			});
			if (!access.canUpdate) {
				throw new Error(
					access.inActionBranch
						? 'तपाईंले अन्य प्रयोगकर्ताले बनाएको वा अनुमति नभएको रसिद सुधार गर्न मिल्दैन।'
						: 'तपाईंलाई यो शाखाको रसिद सुधार गर्ने अनुमति छैन।',
				);
			}
			const result = await correctReceipt(fullReceipt, correction);
			const fieldLabels: Record<string, string> = {
				paymentMethod: 'भुक्तानी प्रकार',
				billingDate: 'भुक्तानी मिति',
				periodEnd: 'सम्म मिति',
				items: 'शुल्क शीर्षक रकम',
			};
			const changedSummary = result.changedFields
				.map((field) => fieldLabels[field] ?? field)
				.join(', ');
			toast({
				title: 'रसिद सुधार भयो',
				description: `${fullReceipt.receiptNumber} सुधार गरिएको छ${changedSummary ? ` (${changedSummary})` : ''}${result.archivedBillId ? ` · अभिलेख नं. ${result.archivedBillId}` : ''}।`,
			});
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
	const deleteReceiptRecord = async (receipt: ReceiptRecord, reason: string) => {
		try {
			const fullReceipt = await ensureFullReceipt(receipt);
			const access = resolveReceiptActionPermissions({
				receipt: fullReceipt,
				permissions,
				user,
				branches,
			});
			if (!access.canDelete) {
				throw new Error(
					access.inActionBranch
						? 'तपाईंले अन्य प्रयोगकर्ताले बनाएको वा अनुमति नभएको रसिद हटाउन मिल्दैन।'
						: 'तपाईंलाई यो शाखाको रसिद हटाउने अनुमति छैन।',
				);
			}
			await deleteReceipt(fullReceipt, reason);
			toast({ title: 'रसिद हटाइयो', description: `${fullReceipt.receiptNumber} हटाइएको छ।` });
			await Promise.all([reload(), invalidateRelatedQueries()]);
		} catch (cause) {
			toast({
				title: 'रसिद हटाउन सकिएन',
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

	const handleRefresh = async () => {
		if (isRefreshing) return;
		setIsManualRefreshing(true);
		try {
			const tasks: Array<Promise<unknown>> = [
				reloadBranches(),
				reloadUsers(),
				reloadFiscalYears(),
			];
			if (useProjectedList || isProjectedApiEnabled) {
				tasks.push(billsListQuery.refetch(), filterOptionsQuery.refetch());
			} else {
				tasks.push(legacyReload());
			}
			await Promise.allSettled(tasks);
		} finally {
			setIsManualRefreshing(false);
		}
	};

	const handleExportExcel = async () => {
		if (isExportingExcel) return;
		setIsExportingExcel(true);
		try {
			const activeSearch = filters.search.trim();
			const activeHasPunctuationOnly = Boolean(stripReceiptSearchLabels(activeSearch).trim())
				&& !hasEffectiveReceiptSearchQuery(activeSearch);
			const activeApiSearch = activeHasPunctuationOnly ? '' : normalizeReceiptApiSearchQuery(activeSearch);
			const activeBranch = lockedBranchName ?? (filters.branch !== 'all' ? filters.branch : undefined);
			let exportRows: ReceiptRecord[];

			if (activeHasPunctuationOnly) {
				exportRows = [];
			} else if (useProjectedList) {
				let allRows = await fetchAllBillsList({
					fiscalYear: fiscalYear !== 'all' ? fiscalYear : undefined,
					search: activeApiSearch || undefined,
					branch: activeBranch,
					user: resolvedApiUser,
					status: filters.status !== 'all' ? filters.status : undefined,
					dateFrom: filters.dateFrom || undefined,
					dateTo: filters.dateTo || undefined,
					sortBy: sortColumn || undefined,
					sortDir: sortDirection ?? undefined,
				});
				if (
					activeApiSearch
					&& shouldRunProjectedSearchFallback({
						query: activeSearch,
						apiSearch: activeApiSearch,
						rows: allRows,
					})
				) {
					const unfilteredRows = await fetchAllBillsList({
						fiscalYear: fiscalYear !== 'all' ? fiscalYear : undefined,
						branch: activeBranch,
						user: resolvedApiUser,
						status: filters.status !== 'all' ? filters.status : undefined,
						dateFrom: filters.dateFrom || undefined,
						dateTo: filters.dateTo || undefined,
					});
					allRows = filterReceiptRecords({
						records: unfilteredRows,
						filters: { ...filters, search: activeSearch },
						fiscalYear,
						systemUsers: users,
					});
				}
				exportRows = allRows.filter((receipt) => canViewReceiptByScope(receipt, permissions, branches));
				if (!sortDirection) {
					exportRows = [...exportRows].sort(compareReceiptsLatestFirst);
				}
			} else {
				exportRows = activeSearch !== debouncedSearch.trim()
					? filterReceiptRecords({
							records: streamRecords,
							filters: { ...filters, search: activeSearch },
							fiscalYear,
							systemUsers: users,
						}).filter((receipt) => canViewReceiptByScope(receipt, permissions, branches))
					: sortedRecords;
			}

			exportReportExcel(
				createReceiptsExportTemplate(visibleColumns, fiscalYear, organization.nameNepali, {
					branch: activeBranch,
					user: filters.user !== 'all' ? filters.user : undefined,
					status: filters.status !== 'all' ? filters.status : undefined,
					dateFrom: filters.dateFrom || undefined,
					dateTo: filters.dateTo || undefined,
					search: activeSearch || undefined,
				}),
				exportRows,
			);
		} catch (cause) {
			toast({
				title: 'Excel निर्यात गर्न सकिएन',
				description: cause instanceof Error ? cause.message : 'कृपया पुनः प्रयास गर्नुहोस्।',
				variant: 'destructive',
			});
		} finally {
			setIsExportingExcel(false);
		}
	};

	if (permissionsReady && !permissionsLoading && !canReadReceipts) {
		return <ForbiddenState reason="तपाईंलाई रसिद हेर्ने अनुमति छैन।" />;
	}

	return (
		<section className="space-y-4 pb-8">
			<ReceiptHeader
				fiscalYear={fiscalYear}
				fiscalYears={fiscalYears}
				onFiscalYearChange={setFiscalYear}
				copyCount={copyCount}
				onCopyCountChange={setCopyCount}
				onExport={() => void handleExportExcel()}
				isExporting={isExportingExcel}
				onRefresh={() => void handleRefresh()}
				isRefreshing={isRefreshing}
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
				branches={allowedBranches}
				users={users}
				serverFilterOptions={resolvedServerFilterOptions}
				filters={filters}
				showBranchFilter={showBranchFilter}
				showUserFilter={showUserFilter}
				onUpdate={updateReceiptFilter}
				onSearchCommit={commitSearch}
				onClear={() => { clearFilters(); setDebouncedSearch(''); syncedUrlSearchRef.current = ''; setQueryValues({ search: '', page: '1' }); }}
				isFiltered={isFiltered}
			/>

			<section className="rounded-lg border border-border/80 bg-card p-3 shadow-sm sm:p-4" aria-label="रसिद तालिका">
				<div className="mb-3 flex items-center justify-between gap-3">
					<p className="text-xs text-muted-foreground" aria-live="polite">{totalRecordsCount} रसिद</p>
					<p className="text-[10px] text-muted-foreground">देखाइएका स्तम्भ: {visibleColumns.length}</p>
				</div>
				{fiscalYear !== 'all' && Boolean(debouncedSearch.trim()) && !hasPunctuationOnlySearch && !tableLoading && totalRecordsCount === 0 && (
					<div
						role="status"
						aria-live="polite"
						className="mb-3 flex flex-col gap-2 rounded-md border border-amber-300/70 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between dark:border-amber-700/60 dark:bg-amber-950/30 dark:text-amber-100"
					>
						<span>
							आर्थिक वर्ष <strong>{toNepaliDigits(fiscalYear)}</strong> मा &ldquo;{debouncedSearch.trim()}&rdquo; सँग मिल्ने रसिद भेटिएन।
						</span>
						<Button
							type="button"
							variant="outline"
							size="sm"
							onClick={() => setFiscalYear('all')}
							className="h-7 shrink-0 bg-background text-xs"
						>
							सबै आर्थिक वर्षमा खोज्नुहोस्
						</Button>
					</div>
				)}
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
					onDelete={deleteReceiptRecord}
					onLoadReceipt={ensureFullReceipt}
					paymentMethodOptions={activeServerFilterOptions?.paymentMethods}
					resolveActionAccess={(receipt) => resolveReceiptActionPermissions({
						receipt,
						permissions,
						user,
						branches,
					})}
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
					onPageSizeChange={setPageSize}
					labels={{ ariaLabel: 'रसिद सूची पृष्ठहरू' }}
					className="mt-3"
				/>
			</section>

		</section>
	);
}
