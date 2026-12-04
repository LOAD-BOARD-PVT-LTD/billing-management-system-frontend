export interface AuditTrailEntry {
  id: string;
  action: string;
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
  before?: unknown;
  after?: unknown;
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
  status: string;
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
  todayEvents: number;
  uniqueActors: number;
  uniqueResources: number;
  byAction: AuditSummaryCount[];
  byResource: AuditSummaryCount[];
}

export interface AuditListResult<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
