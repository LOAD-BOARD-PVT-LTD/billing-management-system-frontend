export type ResourceId = string | number;

export type QueryParamsRecord = Record<
  string,
  string | number | boolean | readonly string[] | undefined | null
>;

export interface ResourceEndpoints {
  list: (fields?: readonly string[]) => string;
  streamRead: (
    batchSize?: number | 'none',
    offset?: number | 'none' | 'all',
    batchCount?: number | 'all' | 'none',
    fields?: readonly string[],
  ) => string;
  read: (id: ResourceId) => string;
  create: () => string;
  createBatch: () => string;
  update: (id: ResourceId) => string;
  delete: (id: ResourceId) => string;
  search: (field: string, value: string, limit?: number | 'all') => string;
  streamSearch: (field: string, value: string, limit?: number, offset?: number) => string;
}

function buildQueryString(params?: QueryParamsRecord): string {
  if (!params) return '';
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string' && item.trim()) {
          searchParams.append(key, item.trim());
        }
      }
      continue;
    }
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  }
  const query = searchParams.toString();
  return query ? `?${query}` : '';
}

function buildFieldsQuery(fields?: readonly string[]): string {
  if (!fields || fields.length === 0) return '';
  const cleaned = fields.map((field) => field.trim()).filter(Boolean);
  return cleaned.length > 0 ? `?fields=${encodeURIComponent(cleaned.join(','))}` : '';
}

export function resourceEndpoints(resourceName: string): ResourceEndpoints {
  const pathName = encodeURIComponent(resourceName);

  return {
    list: (fields) => `read/${pathName}/all${buildFieldsQuery(fields)}`,
    streamRead: (batchSize = 100, offset = 'none', batchCount = 'all', fields) => `${[
      'streams',
      'read',
      pathName,
      encodeURIComponent(String(batchSize)),
      encodeURIComponent(String(offset)),
      encodeURIComponent(String(batchCount)),
    ].join('/')}${buildFieldsQuery(fields)}`,
    read: (id) => `read/${pathName}/${encodeURIComponent(String(id))}`,
    create: () => `create/${pathName}`,
    createBatch: () => `create-batch/${pathName}`,
    update: (id) => `update/${pathName}/${encodeURIComponent(String(id))}`,
    delete: (id) => `delete/${pathName}/${encodeURIComponent(String(id))}`,
    search: (field, value, limit = 50) => [
      'search',
      pathName,
      encodeURIComponent(field),
      encodeURIComponent(value),
      encodeURIComponent(String(limit)),
    ].join('/'),
    streamSearch: (field, value, limit = 100, offset = 0) => [
      'streams',
      'search',
      pathName,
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
    forgotPassword: 'auth/forgot-password',
    resetPassword: 'auth/reset-password',
    tenantBranding: (email: string) => `auth/tenant-branding${buildQueryString({ email: email.trim().toLowerCase() })}`,
  },
  access: {
    me: 'access/me',
    byUser: (userId: ResourceId) => `access/user/${encodeURIComponent(String(userId))}`,
    createPermission: 'access/permission',
    branches: 'access/branches',
    userBranches: (userId: ResourceId) => `access/user/${encodeURIComponent(String(userId))}/branches`,
  },
  migrations: {
    run: 'migrations/run',
  },
  lodbod: {
    vehicleBillingDetails: 'integrations/lodbod/v1/vehicles/billing-details',
    submitPaymentReceipt: 'integrations/lodbod/v1/payments/vehicle-receipts',
    paymentReceiptStatus: (paymentRef: string) => (
      `integrations/lodbod/v1/payments/${encodeURIComponent(paymentRef)}/vehicle-receipts`
    ),
    allPaymentReceiptStatuses: 'integrations/lodbod/v1/payments/all/vehicle-receipts',
    sanghBranches: 'integrations/lodbod/v1/sangh-branches',
  },
  permissions: {
    catalog: 'permissions/catalog',
    me: 'permissions/me',
    byUser: (userId: ResourceId) => `permissions/users/${encodeURIComponent(String(userId))}`,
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
  billingRules: {
    active: (params?: { fiscalYear?: string; resourceType?: string; includeInactive?: boolean }) => (
      `billing-rules/active${buildQueryString(params)}`
    ),
  },
  bills: {
    list: (params?: QueryParamsRecord) => `bills/list${buildQueryString(params)}`,
    byVehicle: (params?: QueryParamsRecord) => `bills/by-vehicle${buildQueryString(params)}`,
    create: 'bills/create',
    repair: (billId: ResourceId) => `bills/repair/${encodeURIComponent(String(billId))}`,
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
    sendBulk: 'sms/send-bulk',
    sendRaw: 'sms/send-raw',
  },
  logs: {
    actions: (params?: { limit?: number; offset?: number }) => `logs/actions${buildQueryString(params)}`,
    actionsByResource: (resourceName: string, params?: { limit?: number; offset?: number }) => (
      `logs/actions/${encodeURIComponent(resourceName)}${buildQueryString(params)}`
    ),
  },
  audit: {
    list: (params?: QueryParamsRecord) => `audit${buildQueryString(params)}`,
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
    income: (params?: QueryParamsRecord) => `reports/income${buildQueryString(params)}`,
    incomeExport: (params?: QueryParamsRecord) => `reports/income/export${buildQueryString(params)}`,
    feeHeadWise: (params?: QueryParamsRecord) => `reports/fee-head-wise${buildQueryString(params)}`,
    feeHeadWiseExport: (params?: QueryParamsRecord) => `reports/fee-head-wise/export${buildQueryString(params)}`,
    vehicleCategory: (params?: QueryParamsRecord) => `reports/vehicle-category${buildQueryString(params)}`,
    vehicleCategoryExport: (params?: QueryParamsRecord) => `reports/vehicle-category/export${buildQueryString(params)}`,
    mahasang: (params?: QueryParamsRecord) => `reports/mahasang${buildQueryString(params)}`,
    mahasangExport: 'reports/mahasang/export',
    memberTransactionsSearch: (query: string) => `reports/member-transactions/search${buildQueryString({ q: query })}`,
    memberTransactions: (vehicleNumber: string, params?: QueryParamsRecord) => (
      `reports/member-transactions/${encodeURIComponent(vehicleNumber)}${buildQueryString(params)}`
    ),
    memberTransactionsExport: (vehicleNumber: string, params?: QueryParamsRecord) => (
      `reports/member-transactions/${encodeURIComponent(vehicleNumber)}/export${buildQueryString(params)}`
    ),
  },
  vehicles: {
    list: (params?: QueryParamsRecord) => `vehicles/list${buildQueryString(params)}`,
    owners: (params?: QueryParamsRecord) => `vehicles/owners${buildQueryString(params)}`,
    complianceArrears: (params?: QueryParamsRecord) => `vehicles/compliance/arrears${buildQueryString(params)}`,
    historyList: 'vehicles/history',
    historyRecord: 'vehicles/history/record',
    historyByIdentifier: (identifier: string) => `vehicles/history/${encodeURIComponent(identifier)}`,
    reconcileEvaluate: 'vehicles/reconcile/evaluate',
    reconcileCommit: 'vehicles/reconcile/commit',
    identityLink: 'vehicles/identity/link',
    identityMarkDistinct: 'vehicles/identity/mark-distinct',
    patchSmsPhone: (id: ResourceId) => `vehicles/${encodeURIComponent(String(id))}/sms-phone`,
    patchTags: (id: ResourceId) => `vehicles/${encodeURIComponent(String(id))}/tags`,
    patchDisplacement: (id: ResourceId) => `vehicles/${encodeURIComponent(String(id))}/displacement`,
    patchBlacklist: (id: ResourceId) => `vehicles/${encodeURIComponent(String(id))}/blacklist`,
    patchAttachments: (id: ResourceId) => `vehicles/${encodeURIComponent(String(id))}/attachments`,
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
    batchCompliance: 'tqms/vehicles/batch-compliance',
    vehicleTypes: 'read_all/VehicleTypes',
    syncVehicleTypes: 'tqms/sync',
    syncWithConcurrency: (concurrency = 8) => `tqms/sync/${encodeURIComponent(String(concurrency))}`,
    streamSync: (batchSize = 100, concurrency = 8) => (
      `tqms/stream_sync/${encodeURIComponent(String(batchSize))}/${encodeURIComponent(String(concurrency))}`
    ),
    vehiclesStatus: 'get_vehicles_tqms',
  },
  bootstrap: 'bootstrap',
  platform: {
    overview: 'platform/overview',
    createTenantAdmin: 'platform/tenants/admin',
    uploadLogo: 'platform/tenants/logo',
  },
  users: {
    list: (params?: QueryParamsRecord) => `users/list${buildQueryString(params)}`,
  },
  dashboard: {
    overview: (params?: { fiscalYear?: string; branch?: string; fullBreakdown?: boolean }) => (
      `dashboard/overview${buildQueryString(params)}`
    ),
    statistics: (fiscalYear?: string) => fiscalYearEndpoint('dashboard/statistics', fiscalYear),
    members: memberStatisticEndpoints('dashboard/members'),
  },
  members: {
    ...memberStatisticEndpoints('members'),
    counts: (params?: { fiscalYear?: string }) => `members/counts${buildQueryString(params)}`,
    list: (params?: QueryParamsRecord) => `members/list${buildQueryString(params)}`,
  },
  internal: {
    globalSearch: (query: string) => `/api/search?q=${encodeURIComponent(query)}`,
  },
} as const;
