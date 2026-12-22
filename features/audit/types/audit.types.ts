export interface AuditFieldChange {
  path: string;
  changeType: string;
  oldValue?: unknown;
  newValue?: unknown;
}

export interface AuditRequestContext {
  method?: string;
  path?: string;
  requestId?: string;
  durationMs?: number;
}

export interface AuditTrailEntry {
  id: string;
  category: string;
  action: string;
  outcome: string;
  statusCode: number | null;
  resourceName: string;
  resourceId: string;
  actorName: string;
  actorEmail: string;
  actorRole: string;
  actorId: string;
  tenantId: string;
  branchId: string;
  branchName: string;
  ipAddress: string;
  timestamp: string;
  summary: string;
  request?: AuditRequestContext;
  before?: unknown;
  after?: unknown;
  changes: AuditFieldChange[];
  metadata?: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface ActionLogEntry {
  id: string;
  action: string;
  resourceName: string;
  resourceId: string;
  actorName: string;
  actorId: string;
  role: string;
  status: string;
  statusCode: number | null;
  success: boolean | null;
  durationMs: number | null;
  message: string;
  timestamp: string;
  metadata?: Record<string, unknown>;
  raw: Record<string, unknown>;
}

export interface AuditSummaryCount {
  label: string;
  count: number;
}

export interface AuditSummary {
  totalEvents: number;
  totalEntries: number;
  todayEvents: number;
  uniqueActors: number;
  uniqueResources: number;
  byCategory: AuditSummaryCount[];
  byAction: AuditSummaryCount[];
  byOutcome: AuditSummaryCount[];
  byResource: AuditSummaryCount[];
  latestTimestamp: string | null;
}

export interface AuditListResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditTrailFilters {
  category?: string;
  action?: string;
  outcome?: string;
  resource?: string;
  actor?: string;
  branch?: string;
  search?: string;
  from?: string;
  to?: string;
}
