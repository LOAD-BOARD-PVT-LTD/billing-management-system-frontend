export const billingRulesKeys = {
  all: ['billing-rules'] as const,
  config: () => [...billingRulesKeys.all, 'config'] as const,
  active: (fiscalYear?: string) => [...billingRulesKeys.all, 'active', fiscalYear ?? 'all'] as const,
  detail: (id: string) => [...billingRulesKeys.all, 'detail', id] as const,
};

export const billingKeys = {
  all: ['billing'] as const,
  tqmsVehicleSearch: (vehicleNumber: string, branchName = '') => [...billingKeys.all, 'tqms-vehicle-search', vehicleNumber, branchName] as const,
  tqmsVehicleDetails: (vehicleNumber: string) => [...billingKeys.all, 'tqms-vehicle-details', vehicleNumber] as const,
  tqmsVehicleDocuments: (vehicleNumber: string) => [...billingKeys.all, 'tqms-vehicle-documents', vehicleNumber] as const,
};

export const bootstrapKeys = {
  all: ['bootstrap'] as const,
  session: (userId?: string, tenantId?: string) => (
    [...bootstrapKeys.all, 'session', userId ?? 'anonymous', tenantId ?? 'default'] as const
  ),
};

export const platformKeys = {
  all: ['platform'] as const,
  overview: () => [...platformKeys.all, 'overview'] as const,
};

export const receiptsKeys = {
  all: ['receipts'] as const,
  lists: () => [...receiptsKeys.all, 'list'] as const,
  projectedList: (params?: Record<string, unknown>) => ['bills', 'list', params ?? {}] as const,
  detail: (billId: string | number) => ['bill', String(billId)] as const,
  byFiscalYear: (fiscalYear: string) => [...receiptsKeys.all, 'fiscal-year', fiscalYear] as const,
  byVehicle: (vehicleNumber: string, vehicleId = '') => (
    [...receiptsKeys.all, 'vehicle', vehicleNumber.trim().toLowerCase(), vehicleId.trim()] as const
  ),
  search: (field: string, value: string) => [...receiptsKeys.all, 'search', field, value] as const,
};

export const dashboardKeys = {
  all: ['dashboard'] as const,
  statistics: (fiscalYear?: string) => [...dashboardKeys.all, 'statistics', fiscalYear ?? 'all-years'] as const,
  overview: (fiscalYear?: string, branch?: string, fullBreakdown = false) => (
    fullBreakdown
      ? [...dashboardKeys.all, 'overview', fiscalYear ?? 'current', branch ?? 'all', 'full'] as const
      : [...dashboardKeys.all, 'overview', fiscalYear ?? 'current', branch ?? 'all'] as const
  ),
};

export const settingsKeys = {
  all: ['settings'] as const,
  grouped: () => [...settingsKeys.all, 'grouped-document'] as const,
  resolvedGrouped: () => [...settingsKeys.all, 'resolved-grouped'] as const,
  resolved: () => [...settingsKeys.all, 'resolved'] as const,
  receiptCancelWindow: () => [...settingsKeys.all, 'receipt-cancel-window'] as const,
  linkedFeeRules: () => [...settingsKeys.all, 'linked-fee-rules'] as const,
  tqmsSanghBranchFilter: () => [...settingsKeys.all, 'tqms-sangh-branch-filter'] as const,
  displacedTagging: () => [...settingsKeys.all, 'displaced-tagging'] as const,
  arrearsRuleSettings: () => [...settingsKeys.all, 'arrears-list-rules'] as const,
  fiscalYearSelector: () => [...settingsKeys.all, 'fiscal-year-selector'] as const,
  fiscalYearManagement: () => [...settingsKeys.all, 'fiscal-year-management'] as const,
  notificationManagement: () => [...settingsKeys.all, 'notification-management'] as const,
  mahasangReport: () => [...settingsKeys.all, 'mahasang-report'] as const,
};

export const permissionsKeys = {
  all: ['permissions'] as const,
  me: (userId?: string, tenantId?: string, role?: string) => (
    [...permissionsKeys.all, 'me', userId ?? 'anonymous', tenantId ?? 'default', role ?? 'none'] as const
  ),
  byUser: (userId?: string | number) => (
    [...permissionsKeys.all, 'user', userId ? String(userId) : 'none'] as const
  ),
  catalog: () => [...permissionsKeys.all, 'catalog'] as const,
  policies: (tenantId?: string) => [...permissionsKeys.all, 'policies', tenantId ?? 'all'] as const,
  byTenantRole: (tenantId?: string, role?: string) => (
    [...permissionsKeys.all, 'policy', tenantId ?? 'default', (role ?? '').trim().toLowerCase()] as const
  ),
};

export const accessKeys = {
  all: ['access'] as const,
  selectableBranches: () => [...accessKeys.all, 'selectable-branches'] as const,
  userBranches: (userId: string | number) => [...accessKeys.all, 'user-branches', String(userId)] as const,
};

export const auditKeys = {
  all: ['audit'] as const,
  trail: (limit = 50, offset = 0) => [...auditKeys.all, 'trail', limit, offset] as const,
  summary: () => [...auditKeys.all, 'summary'] as const,
  actions: (resourceName = 'all', limit = 50, offset = 0) => [...auditKeys.all, 'actions', resourceName, limit, offset] as const,
  entity: (resourceName: string, resourceId: string) => [...auditKeys.all, 'entity', resourceName, resourceId] as const,
  loginLogs: (tenantScope: string, limit = 200) => [...auditKeys.all, 'login-logs', tenantScope || 'default', limit] as const,
};

export const administrationKeys = {
  all: ['administration'] as const,
  billingEntities: () => [...administrationKeys.all, 'billing-entities'] as const,
  branches: () => [...administrationKeys.all, 'branches'] as const,
  branchesAll: () => [...administrationKeys.all, 'branches', 'all'] as const,
  users: () => [...administrationKeys.all, 'users'] as const,
};

export const vehicleTypeKeys = {
  all: ['vehicle-types'] as const,
  lists: () => [...vehicleTypeKeys.all, 'list'] as const,
};

export const tqmsVehicleTypeKeys = {
  all: ['tqms-vehicle-types'] as const,
  lists: () => [...tqmsVehicleTypeKeys.all, 'list'] as const,
};

export const vehicleResourceKeys = {
  all: ['vehicle-resources'] as const,
  list: () => [...vehicleResourceKeys.all, 'list'] as const,
  detail: (vehicleResourceId: string | number) => ['vehicle', String(vehicleResourceId)] as const,
  projectedList: (params?: Record<string, unknown>) => ['vehicles', 'list', params ?? {}] as const,
  owners: (params?: Record<string, unknown>) => ['vehicles', 'owners', params ?? {}] as const,
  complianceArrears: (params?: Record<string, unknown>) => ['vehicles', 'compliance-arrears', params ?? {}] as const,
  memberVehicleList: (branchName = '') => [...vehicleResourceKeys.all, 'member-list', branchName] as const,
  tqmsMemberRegistry: (branchName = '') => [...vehicleResourceKeys.all, 'tqms-member-registry', branchName] as const,
  search: (field: string, value: string, limit = 50) => (
    [...vehicleResourceKeys.all, 'search', field, value, String(limit)] as const
  ),
};

export const tqmsMemberRegistryKeys = {
  all: vehicleResourceKeys.all,
  lists: (branchName = '') => vehicleResourceKeys.tqmsMemberRegistry(branchName),
};

export const vehicleBlacklistKeys = {
  all: vehicleResourceKeys.all,
  list: (branchName = '', fiscalYear = '') => (
    vehicleResourceKeys.search('blacklisted-members', `${fiscalYear}:${branchName}`)
  ),
};

export const globalSearchKeys = {
  all: ['global-search'] as const,
  search: (term: string) => [...globalSearchKeys.all, term] as const,
};

export const reportsKeys = {
  all: ['reports'] as const,
  filterOptions: (reportType?: string, fiscalYear?: string, branch?: string) => {
    const base = reportType
      ? (fiscalYear
        ? [...reportsKeys.all, 'filter-options', reportType, fiscalYear] as const
        : [...reportsKeys.all, 'filter-options', reportType] as const)
      : (fiscalYear
        ? [...reportsKeys.all, 'filter-options', 'default', fiscalYear] as const
        : [...reportsKeys.all, 'filter-options'] as const);
    const normalizedBranch = branch?.trim();
    return normalizedBranch ? ([...base, normalizedBranch] as const) : base;
  },
  income: (params?: Record<string, unknown>) => [...reportsKeys.all, 'income', params ?? {}] as const,
  feeHeadWise: (params?: Record<string, unknown>) => [...reportsKeys.all, 'fee-head-wise', params ?? {}] as const,
  vehicleCategory: (params?: Record<string, unknown>) => [...reportsKeys.all, 'vehicle-category', params ?? {}] as const,
  mahasang: (params?: Record<string, unknown>) => [...reportsKeys.all, 'mahasang', params ?? {}] as const,
  memberSearch: (query: string) => [...reportsKeys.all, 'member-search', query] as const,
  memberTransactions: (vehicleNumber: string, params?: Record<string, unknown>) => (
    [...reportsKeys.all, 'member-transactions', vehicleNumber, params ?? {}] as const
  ),
};

export const billsV1Keys = {
  all: ['bills-v1'] as const,
  logs: (billId?: string | number) => [...billsV1Keys.all, 'logs', billId ?? 'all'] as const,
};

export const vehicleHistoryKeys = {
  all: ['vehicle-history'] as const,
  list: () => [...vehicleHistoryKeys.all, 'list'] as const,
  byIdentifier: (identifier: string) => [...vehicleHistoryKeys.all, 'identifier', identifier] as const,
};

export const smsKeys = {
  all: ['sms'] as const,
  templates: () => [...smsKeys.all, 'templates'] as const,
  templateById: (templateId: string) => [...smsKeys.all, 'template', templateId] as const,
};

export const queryKeys = {
  access: accessKeys,
  bootstrap: bootstrapKeys,
  platform: platformKeys,
  billing: billingKeys,
  billingRules: billingRulesKeys,
  billsV1: billsV1Keys,
  receipts: receiptsKeys,
  reports: reportsKeys,
  dashboard: dashboardKeys,
  settings: settingsKeys,
  sms: smsKeys,
  permissions: permissionsKeys,
  audit: auditKeys,
  administration: administrationKeys,
  vehicleTypes: vehicleTypeKeys,
  tqmsVehicleTypes: tqmsVehicleTypeKeys,
  tqmsMemberRegistry: tqmsMemberRegistryKeys,
  vehicleBlacklist: vehicleBlacklistKeys,
  vehicleHistory: vehicleHistoryKeys,
  vehicleResources: vehicleResourceKeys,
  globalSearch: globalSearchKeys,
};
