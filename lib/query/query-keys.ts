export const billingRulesKeys = {
  all: ['billing-rules'] as const,
  config: () => [...billingRulesKeys.all, 'config'] as const,
  detail: (id: string) => [...billingRulesKeys.all, 'detail', id] as const,
};

export const billingKeys = {
  all: ['billing'] as const,
  tqmsVehicleSearch: (vehicleNumber: string, branchName = '') => [...billingKeys.all, 'tqms-vehicle-search', vehicleNumber, branchName] as const,
  tqmsVehicleDetails: (vehicleNumber: string) => [...billingKeys.all, 'tqms-vehicle-details', vehicleNumber] as const,
  tqmsVehicleDocuments: (vehicleNumber: string) => [...billingKeys.all, 'tqms-vehicle-documents', vehicleNumber] as const,
};

export const receiptsKeys = {
  all: ['receipts'] as const,
  lists: () => [...receiptsKeys.all, 'list'] as const,
};

export const dashboardKeys = {
  all: ['dashboard'] as const,
  statistics: (fiscalYear?: string) => [...dashboardKeys.all, 'statistics', fiscalYear ?? 'all-years'] as const,
};

export const settingsKeys = {
  all: ['settings'] as const,
  grouped: () => [...settingsKeys.all, 'grouped-document'] as const,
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
  catalog: () => [...permissionsKeys.all, 'catalog'] as const,
  policies: (tenantId?: string) => [...permissionsKeys.all, 'policies', tenantId ?? 'all'] as const,
};

export const auditKeys = {
  all: ['audit'] as const,
  trail: (limit = 50, offset = 0) => [...auditKeys.all, 'trail', limit, offset] as const,
  summary: () => [...auditKeys.all, 'summary'] as const,
  actions: (resourceName = 'all', limit = 50, offset = 0) => [...auditKeys.all, 'actions', resourceName, limit, offset] as const,
};

export const administrationKeys = {
  all: ['administration'] as const,
  billingEntities: () => [...administrationKeys.all, 'billing-entities'] as const,
  branches: () => [...administrationKeys.all, 'branches'] as const,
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
  memberVehicleList: (branchName = '') => [...vehicleResourceKeys.all, 'member-list', branchName] as const,
  tqmsMemberRegistry: (branchName = '') => [...vehicleResourceKeys.all, 'tqms-member-registry', branchName] as const,
  search: (field: string, value: string, limit: number | 'all' = 'all') => (
    [...vehicleResourceKeys.all, 'search', field, value, String(limit)] as const
  ),
};

export const tqmsMemberRegistryKeys = {
  all: vehicleResourceKeys.all,
  lists: (branchName = '') => vehicleResourceKeys.tqmsMemberRegistry(branchName),
};

export const vehicleBlacklistKeys = {
  all: vehicleResourceKeys.all,
  list: (branchName = '') => vehicleResourceKeys.search('isBlacklisted', `true:${branchName}`),
};

export const globalSearchKeys = {
  all: ['global-search'] as const,
  search: (term: string) => [...globalSearchKeys.all, term] as const,
};

export const queryKeys = {
  billing: billingKeys,
  billingRules: billingRulesKeys,
  receipts: receiptsKeys,
  dashboard: dashboardKeys,
  settings: settingsKeys,
  permissions: permissionsKeys,
  audit: auditKeys,
  administration: administrationKeys,
  vehicleTypes: vehicleTypeKeys,
  tqmsVehicleTypes: tqmsVehicleTypeKeys,
  tqmsMemberRegistry: tqmsMemberRegistryKeys,
  vehicleBlacklist: vehicleBlacklistKeys,
  vehicleResources: vehicleResourceKeys,
  globalSearch: globalSearchKeys,
};
