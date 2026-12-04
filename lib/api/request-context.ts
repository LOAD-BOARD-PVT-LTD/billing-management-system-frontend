export interface ApiRequestContext {
  tenantId: string | null;
  branchId: string | null;
}

let activeContext: ApiRequestContext = {
  tenantId: null,
  branchId: null,
};

function normalizeContextValue(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const sanitized = value.replace(/[\r\n]+/gu, ' ').trim();
  return sanitized || null;
}

export function resolveTenantHeaderValue(input: {
  sanghBranch?: string | null;
  fallbackSanghBranch?: string | null;
  tenantId?: string | null;
}): string | null {
  return (
    normalizeContextValue(input.sanghBranch)
    ?? normalizeContextValue(input.fallbackSanghBranch)
    ?? normalizeContextValue(input.tenantId)
  );
}

export function getApiRequestContext(): ApiRequestContext {
  return { ...activeContext };
}

export function setApiRequestContext(next: Partial<ApiRequestContext>): ApiRequestContext {
  activeContext = {
    tenantId: 'tenantId' in next
      ? normalizeContextValue(next.tenantId)
      : activeContext.tenantId,
    branchId: 'branchId' in next
      ? normalizeContextValue(next.branchId)
      : activeContext.branchId,
  };
  return getApiRequestContext();
}

export function clearApiRequestContext(): void {
  activeContext = {
    tenantId: null,
    branchId: null,
  };
}
