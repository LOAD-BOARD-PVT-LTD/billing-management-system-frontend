export type ResourceId = string | number;

export interface ResourceEndpoints {
  list: () => string;
  read: (id: ResourceId) => string;
  create: () => string;
  update: (id: ResourceId) => string;
  delete: (id: ResourceId) => string;
  search: (field: string, value: string, limit?: number | 'all') => string;
  streamSearch: (field?: string, value?: string, limit?: number, offset?: number) => string;
}

function buildQueryString(params?: Record<string, string | number | boolean | undefined | null>): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const query = searchParams.toString();
  return query ? `?${query}` : '';
}

export function resourceEndpoints(resourceName: string): ResourceEndpoints {
  const pathName = encodeURIComponent(resourceName);

  return {
    list: () => `read/${pathName}/all`,
    read: (id) => `read/${pathName}/${encodeURIComponent(String(id))}`,
    create: () => `create/${pathName}`,
    update: (id) => `update/${pathName}/${encodeURIComponent(String(id))}`,
    delete: (id) => `delete/${pathName}/${encodeURIComponent(String(id))}`,
    search: (field, value, limit = 'all') => [
      'search',
      encodeURIComponent(resourceName),
      encodeURIComponent(field),
      encodeURIComponent(value),
      encodeURIComponent(String(limit)),
    ].join('/'),
    streamSearch: (field = 'all', value = 'all', limit = 50, offset = 0) => [
      'streams',
      'search',
      encodeURIComponent(resourceName),
      encodeURIComponent(field),
      encodeURIComponent(value),
      encodeURIComponent(String(limit)),
      encodeURIComponent(String(offset)),
    ].join('/'),
  };
}

function fiscalYearEndpoint(path: string, fiscalYear?: string): string {
  return fiscalYear
    ? `${path}/${encodeURIComponent(fiscalYear)}`
    : path;
}

function memberStatisticEndpoints(prefix: string) {
  return {
    all: (fiscalYear?: string) => fiscalYearEndpoint(prefix, fiscalYear),
    totalUsers: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/total_users`, fiscalYear),
    total: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/total`, fiscalYear),
    totalActiveUsers: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/total_active_users`, fiscalYear),
    active: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/active`, fiscalYear),
    newUsers: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/new_users`, fiscalYear),
    new: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/new`, fiscalYear),
    displacedUsers: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/displaced_users`, fiscalYear),
    displaced: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/displaced`, fiscalYear),
    inactiveYear: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/inactive_year`, fiscalYear),
    totalInactiveUsers: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/total_inactive_users`, fiscalYear),
    inactive: (fiscalYear?: string) => fiscalYearEndpoint(`${prefix}/inactive`, fiscalYear),
  };
}

export const endpoints = {
  resources: {
    billingEntity: resourceEndpoints('BillingEntityResource'),
    billingRule: resourceEndpoints('BillingRuleResource'),
    bill: resourceEndpoints('BillResource'),
    member: resourceEndpoints('MemberResource'),
    branch: resourceEndpoints('BranchResource'),
    setting: resourceEndpoints('SettingResource'),
    user: resourceEndpoints('UserResource'),
    vehicle: resourceEndpoints('VehicleResource'),
    vehicleCategory: resourceEndpoints('VehicleCategoryResource'),
    permission: resourceEndpoints('PermissionResource'),
    report: resourceEndpoints('ReportResource'),
    actionLogs: resourceEndpoints('ActionLogsResource'),
    auditTrail: resourceEndpoints('AuditTrailResource'),
    vehicleHistory: resourceEndpoints('VehicleHistoryResource'),
    file: resourceEndpoints('FileResource'),
  },
  auth: {
    login: 'auth/login',
    logout: 'auth/logout',
  },
  access: {
    me: 'access/me',
    byUser: (userId: ResourceId) => `access/user/${encodeURIComponent(String(userId))}`,
    createPermission: 'access/permission',
  },
  permissions: {
    catalog: 'permissions/catalog',
    me: 'permissions/me',
    list: (tenantId?: string) => `permissions${buildQueryString({ tenant_id: tenantId })}`,
    create: 'permissions',
    byTenantRole: (tenantId: string, role: string) => (
      `permissions/${encodeURIComponent(tenantId)}/${encodeURIComponent(role)}`
    ),
    update: (permissionId: ResourceId) => `permissions/${encodeURIComponent(String(permissionId))}`,
    check: 'permissions/check',
    seedDefaults: 'permissions/seed-defaults',
    repair: 'permissions/repair',
  },
  bills: {
    create: 'bills/create',
    modify: (billId: ResourceId) => `bills/modify/${encodeURIComponent(String(billId))}`,
    delete: (billId: ResourceId) => `bills/delete/${encodeURIComponent(String(billId))}`,
    rollback: (billId: ResourceId) => `bills/rollback/${encodeURIComponent(String(billId))}`,
    logs: (billId?: ResourceId) => (
      billId !== undefined && billId !== ''
        ? `bills/logs/${encodeURIComponent(String(billId))}`
        : 'bills/logs'
    ),
  },
  sms: {
    templates: 'sms/templates',
    templateById: (templateId: string) => `sms/templates/${encodeURIComponent(templateId)}`,
    preview: 'sms/preview',
    send: 'sms/send',
    sendRaw: 'sms/send-raw',
  },
  logs: {
    actions: (params?: { limit?: number; offset?: number }) => `logs/actions${buildQueryString(params)}`,
    actionsByResource: (resourceName: string, params?: { limit?: number; offset?: number }) => (
      `logs/actions/${encodeURIComponent(resourceName)}${buildQueryString(params)}`
    ),
  },
  audit: {
    list: (params?: { limit?: number; offset?: number }) => `audit${buildQueryString(params)}`,
    entity: (resourceName: string, resourceId: ResourceId) => (
      `audit/entity/${encodeURIComponent(resourceName)}/${encodeURIComponent(String(resourceId))}`
    ),
    summary: 'audit/summary',
  },
  settings: {
    resolved: 'settings/resolved',
    calculateVat: 'settings/billing/calculate-vat',
    arrears: (vehicleNumber: string) => `settings/billing/arrears/${encodeURIComponent(vehicleNumber)}`,
    evaluateLinkedFees: 'settings/billing/linked-fees/evaluate',
    cancellationCheck: (billId: ResourceId) => `settings/receipts/cancellation-check/${encodeURIComponent(String(billId))}`,
    insuranceEligibility: (vehicleNumber: string) => `settings/insurance/eligibility/${encodeURIComponent(vehicleNumber)}`,
    fiscalYearSelector: 'settings/fiscal-year/selector',
    fiscalYearAccess: (fiscalYear: string) => `settings/fiscal-year/access/${encodeURIComponent(fiscalYear)}`,
    displacedTagging: 'settings/vehicle-management/displaced-tagging',
  },
  reports: {
    filterOptions: 'reports/filter-options',
    income: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/income${buildQueryString(params)}`,
    incomeExport: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/income/export${buildQueryString(params)}`,
    feeHeadWise: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/fee-head-wise${buildQueryString(params)}`,
    feeHeadWiseExport: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/fee-head-wise/export${buildQueryString(params)}`,
    vehicleCategory: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/vehicle-category${buildQueryString(params)}`,
    vehicleCategoryExport: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/vehicle-category/export${buildQueryString(params)}`,
    mahasang: (params?: Record<string, string | number | boolean | undefined | null>) => `reports/mahasang${buildQueryString(params)}`,
    mahasangExport: 'reports/mahasang/export',
    memberTransactionsSearch: (query: string) => `reports/member-transactions/search${buildQueryString({ q: query })}`,
    memberTransactions: (vehicleNumber: string, params?: Record<string, string | number | boolean | undefined | null>) => (
      `reports/member-transactions/${encodeURIComponent(vehicleNumber)}${buildQueryString(params)}`
    ),
    memberTransactionsExport: (vehicleNumber: string, params?: Record<string, string | number | boolean | undefined | null>) => (
      `reports/member-transactions/${encodeURIComponent(vehicleNumber)}/export${buildQueryString(params)}`
    ),
  },
  vehicles: {
    historyList: 'vehicles/history',
    historyRecord: 'vehicles/history/record',
    historyByIdentifier: (identifier: string) => `vehicles/history/${encodeURIComponent(identifier)}`,
  },
  files: {
    upload: 'files/upload',
    publicFile: (filename: string) => `/files/${encodeURIComponent(filename)}`,
    publicUpload: (filename: string) => `/uploads/${encodeURIComponent(filename)}`,
  },
  tqms: {
    searchVehicles: 'tqms/search',
    validate: (vehicleNumber: string) => `tqms/validate/${encodeURIComponent(vehicleNumber)}`,
    vehicleDetails: (vehicleNumber: string) => (
      `tqms/vehicle_details/${encodeURIComponent(vehicleNumber)}`
    ),
    vehicleDocuments: (vehicleNumber: string) => (
      `tqms/vehicle_documents/${encodeURIComponent(vehicleNumber)}`
    ),
    vehicleTypes: 'read_all/VehicleTypes',
    syncVehicleTypes: 'tqms/sync',
    syncWithConcurrency: (concurrency = 8) => `tqms/sync/${encodeURIComponent(String(concurrency))}`,
    streamSync: (batchSize = 100, concurrency = 8) => (
      `tqms/stream_sync/${encodeURIComponent(String(batchSize))}/${encodeURIComponent(String(concurrency))}`
    ),
    vehiclesStatus: 'get_vehicles_tqms',
  },
  dashboard: {
    statistics: (fiscalYear?: string) => fiscalYearEndpoint('dashboard/statistics', fiscalYear),
    members: memberStatisticEndpoints('dashboard/members'),
  },
  members: memberStatisticEndpoints('members'),
  internal: {
    globalSearch: (query: string) => `/api/search?q=${encodeURIComponent(query)}`,
  },
} as const;
