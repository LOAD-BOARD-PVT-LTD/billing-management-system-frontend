export const memberKeys = {
  all: ['members'] as const,
  lists: () => [...memberKeys.all, 'list'] as const,
  counts: (fiscalYear?: string) => [...memberKeys.all, 'counts', fiscalYear ?? 'current'] as const,
  projectedList: (params?: Record<string, unknown>) => [...memberKeys.all, 'projected-list', params ?? {}] as const,
  summary: (fiscalYear?: string) => [...memberKeys.all, 'summary', fiscalYear ?? 'current'] as const,
  category: (tab: string, fiscalYear?: string) => [...memberKeys.all, 'category', tab, fiscalYear ?? 'current'] as const,
};
