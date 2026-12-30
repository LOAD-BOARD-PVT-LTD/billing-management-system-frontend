'use client';

import { CarFront, Info, Layers3, RotateCcw, ShieldCheck, Wrench } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { BranchRecord } from '@/features/administration/branches/types/branch.types';
import type {
  RolePermissionPolicyInput,
  UserPermissionOverrideInput,
} from '@/features/permissions/schemas/permission.schema';
import type {
  BranchAccessScope,
  PermissionCatalogResource,
  PermissionMap,
  RolePermissionPolicy,
  UserPermissionOverride,
} from '@/features/permissions/types/permission.types';
import { isAdminOrSuperAdminRole } from '@/features/permissions/utils/normalize-permissions';

export const INVOICE_REPAIR_READ_ACTIONS = ['READ'] as const;
export const INVOICE_REPAIR_UPDATE_ACTIONS = ['UPDATE', 'CORRECT', 'REPAIR_INVOICE'] as const;
export const INVOICE_REPAIR_VOID_ACTIONS = ['VOID', 'CANCEL'] as const;
export const INVOICE_REPAIR_DELETE_ACTIONS = ['DELETE'] as const;
export const VEHICLE_CHANGE_ACTION = 'CONFIRM_NUMBER_CHANGE' as const;
export const VEHICLE_CHANGE_AUDIT_ENTRY = 'VehicleResource:CONFIRM_NUMBER_CHANGE' as const;

export const INVOICE_REPAIR_AUDIT_ENTRIES = {
  update: ['BillResource:CORRECT', 'BillResource:REPAIR_INVOICE'],
  void: ['BillResource:VOID', 'BillResource:CANCEL'],
  delete: ['BillResource:DELETE'],
} as const;

export const DEFAULT_USER_PERMISSION_CATALOG: PermissionCatalogResource[] = [
  {
    resource: 'BillResource',
    actions: ['CREATE', 'READ', 'UPDATE', 'CORRECT', 'REPAIR_INVOICE', 'VOID', 'CANCEL', 'DELETE', 'PRINT', 'REPRINT', 'ROLLBACK'],
  },
  { resource: 'MemberResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  {
    resource: 'VehicleResource',
    actions: ['CREATE', 'READ', 'UPDATE', 'DELETE', 'CONFIRM_NUMBER_CHANGE', 'RECONCILE', 'BLACKLIST', 'UNBLACKLIST', 'SYNC'],
  },
  { resource: 'ReportResource', actions: ['READ', 'EXPORT'] },
  { resource: 'BillingRuleResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'BillingEntityResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'BranchResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'UserResource', actions: ['CREATE', 'READ', 'UPDATE', 'DELETE'] },
  { resource: 'SettingResource', actions: ['READ', 'UPDATE', 'MANAGE', 'MANAGE_FISCAL_YEAR', 'MANAGE_SMS'] },
  { resource: 'PermissionResource', actions: ['CREATE', 'READ', 'UPDATE', 'ASSIGN', 'REPAIR_ACCESS_CONTROL', 'MANAGE'] },
  { resource: 'AuditTrailResource', actions: ['READ'] },
];

export const EXTRA_PERMISSION_MODULES: ReadonlyArray<{
  id: string;
  title: string;
  description: string;
  items: ReadonlyArray<{
    key: string;
    resource: string;
    action: string;
    label: string;
  }>;
}> = [
  {
    id: 'reports',
    title: 'रिपोर्ट पहुँच',
    description: 'आम्दानी, महासंघ र सदस्यता कारोबार रिपोर्ट हेर्ने तथा निर्यात गर्ने अधिकार',
    items: [
      { key: 'ReportResource:READ', resource: 'ReportResource', action: 'READ', label: 'रिपोर्ट हेर्ने' },
      { key: 'ReportResource:EXPORT', resource: 'ReportResource', action: 'EXPORT', label: 'Excel / PDF निर्यात' },
    ],
  },
  {
    id: 'members',
    title: 'सदस्य व्यवस्थापन',
    description: 'सदस्य दर्ता, विवरण सुधार र कालोसूची व्यवस्थापन अधिकार',
    items: [
      { key: 'MemberResource:CREATE', resource: 'MemberResource', action: 'CREATE', label: 'नयाँ सदस्य थप्ने' },
      { key: 'MemberResource:UPDATE', resource: 'MemberResource', action: 'UPDATE', label: 'सदस्य विवरण सुधार' },
      { key: 'MemberResource:BLACKLIST', resource: 'MemberResource', action: 'BLACKLIST', label: 'कालोसूची व्यवस्थापन' },
    ],
  },
  {
    id: 'vehicles',
    title: 'सवारी व्यवस्थापन',
    description: 'सवारी दर्ता, विवरण सुधार र विस्थापित व्यवस्थापन अधिकार',
    items: [
      { key: 'VehicleResource:CREATE', resource: 'VehicleResource', action: 'CREATE', label: 'नयाँ सवारी थप्ने' },
      { key: 'VehicleResource:UPDATE', resource: 'VehicleResource', action: 'UPDATE', label: 'सवारी विवरण सुधार' },
      { key: 'VehicleResource:DISPLACE', resource: 'VehicleResource', action: 'DISPLACE', label: 'विस्थापित व्यवस्थापन' },
      { key: 'VehicleResource:RECONCILE', resource: 'VehicleResource', action: 'RECONCILE', label: 'सवारी विवरण मिलान (Reconcile)' },
    ],
  },
  {
    id: 'billingRules',
    title: 'बिलिङ नियम',
    description: 'बिलिङ नियम र शुल्क शीर्षक हेर्ने तथा परिमार्जन गर्ने अधिकार',
    items: [
      { key: 'BillingRuleResource:READ', resource: 'BillingRuleResource', action: 'READ', label: 'नियम हेर्ने' },
      { key: 'BillingRuleResource:UPDATE', resource: 'BillingRuleResource', action: 'UPDATE', label: 'नियम सुधार' },
    ],
  },
  {
    id: 'sms',
    title: 'SMS तथा सूचना',
    description: 'रसिद भुक्तानी प्राप्त SMS सन्देश पठाउने तथा व्यवस्थापन गर्ने अधिकार',
    items: [
      { key: 'SettingResource:MANAGE_SMS', resource: 'SettingResource', action: 'MANAGE_SMS', label: 'SMS पठाउने (Manage SMS)' },
    ],
  },
];

export type InvoiceRepairScope = 'branch' | 'organization';

export type UserAccessPermissionsDraft = {
  dirty: boolean;
  policyId?: string;
  status: 'ACTIVE' | 'INACTIVE';
  invoiceRepair: {
    read: boolean;
    update: boolean;
    void: boolean;
    delete: boolean;
    scope: InvoiceRepairScope;
    branchId: string;
    preservedMultiBranchIds: string[];
  };
  vehicleChange: {
    confirmNumberChange: boolean;
  };
  extraActions?: Record<string, boolean>;
};

function clonePermissionMap(map: PermissionMap | undefined): PermissionMap {
  if (!map) return {};
  return Object.fromEntries(
    Object.entries(map).map(([resource, actions]) => [resource, [...actions]]),
  );
}

function findResourceActionsCaseInsensitive(map: PermissionMap, resource: string): string[] {
  const target = resource.trim().toLowerCase();
  for (const [key, actions] of Object.entries(map)) {
    if (key.trim().toLowerCase() === target) {
      return actions;
    }
  }
  return [];
}

function hasActionMatch(actions: ReadonlyArray<string>, targetAction: string): boolean {
  const normalizedTarget = targetAction.trim().toUpperCase();
  return actions.some((candidate) => {
    const normalized = candidate.trim().toUpperCase();
    return normalized === '*' || normalized === normalizedTarget;
  });
}

function matchesResourceActionMap(map: PermissionMap, resource: string, action: string): boolean {
  if (hasActionMatch(findResourceActionsCaseInsensitive(map, '*'), action)) {
    return true;
  }
  return hasActionMatch(findResourceActionsCaseInsensitive(map, resource), action);
}

function isPolicyActionAllowed(
  policy: RolePermissionPolicy | null,
  resource: string,
  candidateActions: readonly string[],
): boolean {
  if (!policy) return false;
  return candidateActions.some((action) => (
    !matchesResourceActionMap(policy.deny, resource, action)
    && matchesResourceActionMap(policy.allow, resource, action)
  ));
}

function resolveCanonicalResourceKey(map: PermissionMap, resource: string): string {
  const target = resource.trim().toLowerCase();
  const existingKey = Object.keys(map).find((key) => key.trim().toLowerCase() === target);
  return existingKey ?? resource;
}

function updateMapActions(
  map: PermissionMap,
  resource: string,
  actionsToMutate: readonly string[],
  mode: 'add' | 'remove',
): PermissionMap {
  const key = resolveCanonicalResourceKey(map, resource);
  const current = [...(map[key] ?? [])];
  const mutatedSet = new Set(actionsToMutate.map((action) => action.trim().toUpperCase()));
  const nextActions = mode === 'add'
    ? Array.from(new Set([...current, ...actionsToMutate]))
    : current.filter((item) => !mutatedSet.has(item.trim().toUpperCase()));

  const nextMap = { ...map };
  if (nextActions.length === 0) {
    delete nextMap[key];
  } else {
    nextMap[key] = nextActions;
  }
  return nextMap;
}

function updateAuditEntries(
  entries: readonly string[],
  targets: readonly string[],
  mode: 'add' | 'remove',
): string[] {
  const targetSet = new Set(targets.map((item) => item.trim().toLowerCase()));
  if (mode === 'add') {
    const existingSet = new Set(entries.map((item) => item.trim().toLowerCase()));
    const merged = [...entries];
    for (const target of targets) {
      if (!existingSet.has(target.trim().toLowerCase())) {
        merged.push(target);
      }
    }
    return merged;
  }
  return entries.filter((entry) => !targetSet.has(entry.trim().toLowerCase()));
}

function serializeBranchId(branchId: string): string | number {
  const trimmed = branchId.trim();
  return /^\d+$/u.test(trimmed) ? Number(trimmed) : trimmed;
}

export function findRolePermissionPolicy(
  policies: readonly RolePermissionPolicy[],
  role: string,
  tenantId?: string,
): RolePermissionPolicy | null {
  const normalizedRole = role.trim().toLowerCase();
  if (!normalizedRole) return null;
  const normalizedTenant = tenantId?.trim().toLowerCase();
  if (normalizedTenant) {
    const exactTenantMatch = policies.find((policy) => (
      policy.role.trim().toLowerCase() === normalizedRole
      && policy.tenantId.trim().toLowerCase() === normalizedTenant
    ));
    if (exactTenantMatch) return exactTenantMatch;
  }
  return policies.find((policy) => policy.role.trim().toLowerCase() === normalizedRole) ?? null;
}

export function extractUserAccessPermissionsDraft(
  existingPolicy: RolePermissionPolicy | null,
  fallbackBranchId: string,
): UserAccessPermissionsDraft {
  const trimmedFallbackBranch = fallbackBranchId.trim();
  const read = isPolicyActionAllowed(existingPolicy, 'BillResource', INVOICE_REPAIR_READ_ACTIONS);
  const update = read && isPolicyActionAllowed(existingPolicy, 'BillResource', INVOICE_REPAIR_UPDATE_ACTIONS);
  const voidAllowed = read && isPolicyActionAllowed(existingPolicy, 'BillResource', INVOICE_REPAIR_VOID_ACTIONS);
  const deleteAllowed = read && isPolicyActionAllowed(existingPolicy, 'BillResource', INVOICE_REPAIR_DELETE_ACTIONS);
  const confirmNumberChange = isPolicyActionAllowed(existingPolicy, 'VehicleResource', [VEHICLE_CHANGE_ACTION]);
  const extraActions: Record<string, boolean> = {};
  for (const mod of EXTRA_PERMISSION_MODULES) {
    for (const item of mod.items) {
      extraActions[item.key] = isPolicyActionAllowed(existingPolicy, item.resource, [item.action]);
    }
  }

  let scope: InvoiceRepairScope = 'branch';
  let branchId = trimmedFallbackBranch;
  let preservedMultiBranchIds: string[] = [];

  if (existingPolicy) {
    const branchIds = existingPolicy.branchIds.map((id) => id.trim()).filter(Boolean);
    const isAdminPolicy = existingPolicy.role.trim().toLowerCase() === 'admin';
    const isExplicitOrgScope = existingPolicy.branchScope === 'ALL_BRANCHES' || branchIds.includes('*');
    const isLegacyAdminOrgScope = existingPolicy.branchScope === undefined && branchIds.length === 0 && isAdminPolicy;

    if (isExplicitOrgScope || isLegacyAdminOrgScope) {
      scope = 'organization';
      branchId = existingPolicy.assignedBranchId || trimmedFallbackBranch;
    } else if (branchIds.length === 1) {
      scope = 'branch';
      branchId = branchIds[0] ?? (existingPolicy.assignedBranchId || trimmedFallbackBranch);
    } else if (branchIds.length > 1) {
      scope = 'branch';
      branchId = branchIds[0] || trimmedFallbackBranch;
      preservedMultiBranchIds = [...branchIds];
    } else {
      scope = 'branch';
      branchId = existingPolicy.assignedBranchId || trimmedFallbackBranch;
    }
  }

  return {
    dirty: false,
    policyId: existingPolicy?.id,
    status: existingPolicy?.status ?? 'ACTIVE',
    invoiceRepair: {
      read,
      update,
      void: voidAllowed,
      delete: deleteAllowed,
      scope,
      branchId,
      preservedMultiBranchIds,
    },
    vehicleChange: {
      confirmNumberChange,
    },
    extraActions,
  };
}

export function buildPolicyInputFromAccessDraft(
  existingPolicy: RolePermissionPolicy | null,
  draft: UserAccessPermissionsDraft,
  context: {
    tenantId: string;
    role: string;
    fallbackBranchId: string;
  },
): Required<RolePermissionPolicyInput> {
  let allow = clonePermissionMap(existingPolicy?.allow);
  let deny = clonePermissionMap(existingPolicy?.deny);
  let requireAudit = existingPolicy ? [...existingPolicy.requireAudit] : [];

  const isOrgScopeNonAdminViewOnly = !isAdminOrSuperAdminRole(context.role)
    && draft.invoiceRepair.scope === 'organization';
  const effectiveRead = draft.invoiceRepair.read;
  const effectiveUpdate = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.update;
  const effectiveVoid = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.void;
  const effectiveDelete = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.delete;

  if (effectiveRead) {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_READ_ACTIONS, 'add');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_READ_ACTIONS, 'remove');
  } else {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_READ_ACTIONS, 'remove');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_READ_ACTIONS, 'add');
  }

  if (effectiveUpdate) {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_UPDATE_ACTIONS, 'add');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_UPDATE_ACTIONS, 'remove');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.update, 'add');
  } else {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_UPDATE_ACTIONS, 'remove');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.update, 'remove');
  }

  if (effectiveVoid) {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_VOID_ACTIONS, 'add');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_VOID_ACTIONS, 'remove');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.void, 'add');
  } else {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_VOID_ACTIONS, 'remove');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.void, 'remove');
  }

  if (effectiveDelete) {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_DELETE_ACTIONS, 'add');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_DELETE_ACTIONS, 'remove');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.delete, 'add');
  } else {
    allow = updateMapActions(allow, 'BillResource', INVOICE_REPAIR_DELETE_ACTIONS, 'remove');
    deny = updateMapActions(deny, 'BillResource', INVOICE_REPAIR_DELETE_ACTIONS, 'add');
    requireAudit = updateAuditEntries(requireAudit, INVOICE_REPAIR_AUDIT_ENTRIES.delete, 'remove');
  }

  if (draft.vehicleChange.confirmNumberChange) {
    allow = updateMapActions(allow, 'VehicleResource', [VEHICLE_CHANGE_ACTION], 'add');
    deny = updateMapActions(deny, 'VehicleResource', [VEHICLE_CHANGE_ACTION], 'remove');
    requireAudit = updateAuditEntries(requireAudit, [VEHICLE_CHANGE_AUDIT_ENTRY], 'add');
  } else {
    allow = updateMapActions(allow, 'VehicleResource', [VEHICLE_CHANGE_ACTION], 'remove');
    requireAudit = updateAuditEntries(requireAudit, [VEHICLE_CHANGE_AUDIT_ENTRY], 'remove');
  }

  if (draft.extraActions || isOrgScopeNonAdminViewOnly) {
    for (const mod of EXTRA_PERMISSION_MODULES) {
      for (const item of mod.items) {
        const forceDisabled = isOrgScopeNonAdminViewOnly && item.key === 'SettingResource:MANAGE_SMS';
        if (!(item.key in (draft.extraActions ?? {})) && !forceDisabled) continue;
        const desired = forceDisabled ? false : Boolean(draft.extraActions?.[item.key]);
        if (desired) {
          allow = updateMapActions(allow, item.resource, [item.action], 'add');
          deny = updateMapActions(deny, item.resource, [item.action], 'remove');
        } else {
          allow = updateMapActions(allow, item.resource, [item.action], 'remove');
          if (forceDisabled && isPolicyActionAllowed(existingPolicy, item.resource, [item.action])) {
            deny = updateMapActions(deny, item.resource, [item.action], 'add');
          }
        }
      }
    }
  }

  let branchIds: Array<string | number> = [];
  if (draft.invoiceRepair.scope === 'branch') {
    if (draft.invoiceRepair.preservedMultiBranchIds.length > 1) {
      branchIds = draft.invoiceRepair.preservedMultiBranchIds.map(serializeBranchId);
    } else {
      const resolvedBranchId = draft.invoiceRepair.branchId.trim() || context.fallbackBranchId.trim();
      branchIds = resolvedBranchId ? [serializeBranchId(resolvedBranchId)] : [];
    }
  }

  return {
    schemaVersion: '1.0',
    tenantId: context.tenantId.trim() || 'default',
    role: context.role.trim(),
    status: 'ACTIVE',
    branchIds,
    allow,
    deny,
    requireAudit,
  };
}

export function buildUserOverrideInputFromAccessDraft(
  baselinePolicy: RolePermissionPolicy | null,
  existingOverride: UserPermissionOverride | null,
  draft: UserAccessPermissionsDraft,
  context: {
    assignedBranchId: string;
    role?: string;
  },
): Required<UserPermissionOverrideInput> {
  let allow = clonePermissionMap(existingOverride?.allow);
  let deny = clonePermissionMap(existingOverride?.deny);
  let requireAudit = existingOverride ? [...existingOverride.requireAudit] : [];
  const resolvedRole = context.role ?? existingOverride?.role ?? baselinePolicy?.role;
  const isOrgScopeNonAdminViewOnly = !isAdminOrSuperAdminRole(resolvedRole)
    && draft.invoiceRepair.scope === 'organization';

  const applyControlledActionGroup = (
    resource: string,
    actions: readonly string[],
    desiredEnabled: boolean,
    auditEntries: readonly string[] = [],
  ) => {
    const baselineAllowed = isPolicyActionAllowed(baselinePolicy, resource, actions);
    if (desiredEnabled) {
      allow = updateMapActions(allow, resource, actions, 'add');
      deny = updateMapActions(deny, resource, actions, 'remove');
      if (auditEntries.length > 0) {
        requireAudit = updateAuditEntries(requireAudit, auditEntries, 'add');
      }
      return;
    }
    allow = updateMapActions(allow, resource, actions, 'remove');
    if (baselineAllowed) {
      deny = updateMapActions(deny, resource, actions, 'add');
    } else {
      deny = updateMapActions(deny, resource, actions, 'remove');
    }
    if (auditEntries.length > 0) {
      requireAudit = updateAuditEntries(requireAudit, auditEntries, 'remove');
    }
  };

  const effectiveRead = draft.invoiceRepair.read;
  const effectiveUpdate = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.update;
  const effectiveVoid = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.void;
  const effectiveDelete = effectiveRead && !isOrgScopeNonAdminViewOnly && draft.invoiceRepair.delete;

  applyControlledActionGroup('BillResource', INVOICE_REPAIR_READ_ACTIONS, effectiveRead);
  applyControlledActionGroup(
    'BillResource',
    INVOICE_REPAIR_UPDATE_ACTIONS,
    effectiveUpdate,
    INVOICE_REPAIR_AUDIT_ENTRIES.update,
  );
  applyControlledActionGroup(
    'BillResource',
    INVOICE_REPAIR_VOID_ACTIONS,
    effectiveVoid,
    INVOICE_REPAIR_AUDIT_ENTRIES.void,
  );
  applyControlledActionGroup(
    'BillResource',
    INVOICE_REPAIR_DELETE_ACTIONS,
    effectiveDelete,
    INVOICE_REPAIR_AUDIT_ENTRIES.delete,
  );
  applyControlledActionGroup(
    'VehicleResource',
    [VEHICLE_CHANGE_ACTION],
    draft.vehicleChange.confirmNumberChange,
    [VEHICLE_CHANGE_AUDIT_ENTRY],
  );

  if (draft.extraActions || isOrgScopeNonAdminViewOnly) {
    for (const mod of EXTRA_PERMISSION_MODULES) {
      for (const item of mod.items) {
        const forceDisabled = isOrgScopeNonAdminViewOnly && item.key === 'SettingResource:MANAGE_SMS';
        if (!(item.key in (draft.extraActions ?? {})) && !forceDisabled) continue;
        const desired = forceDisabled ? false : Boolean(draft.extraActions?.[item.key]);
        const baselineAllowed = isPolicyActionAllowed(baselinePolicy, item.resource, [item.action]);
        if (desired && !baselineAllowed) {
          allow = updateMapActions(allow, item.resource, [item.action], 'add');
          deny = updateMapActions(deny, item.resource, [item.action], 'remove');
        } else if (!desired && baselineAllowed) {
          allow = updateMapActions(allow, item.resource, [item.action], 'remove');
          deny = updateMapActions(deny, item.resource, [item.action], 'add');
        } else {
          allow = updateMapActions(allow, item.resource, [item.action], 'remove');
          deny = updateMapActions(deny, item.resource, [item.action], 'remove');
        }
      }
    }
  }

  const assignedBranch = context.assignedBranchId.trim();
  const resolvedBranch = draft.invoiceRepair.branchId.trim() || assignedBranch;
  let branchScope: BranchAccessScope = 'OWN_BRANCH';
  let branchIds: Array<string | number> = assignedBranch ? [serializeBranchId(assignedBranch)] : [];

  if (effectiveRead) {
    if (draft.invoiceRepair.scope === 'organization') {
      branchScope = 'ALL_BRANCHES';
      branchIds = ['*'];
    } else if (draft.invoiceRepair.preservedMultiBranchIds.length > 1) {
      branchScope = 'SPECIFIC_BRANCHES';
      branchIds = draft.invoiceRepair.preservedMultiBranchIds.map(serializeBranchId);
    } else if (resolvedBranch && assignedBranch && resolvedBranch !== assignedBranch) {
      branchScope = 'SPECIFIC_BRANCHES';
      branchIds = [serializeBranchId(resolvedBranch)];
    } else {
      branchScope = 'OWN_BRANCH';
      branchIds = resolvedBranch ? [serializeBranchId(resolvedBranch)] : [];
    }
  }

  return {
    schemaVersion: '1.0',
    status: 'ACTIVE',
    branchScope,
    branchIds,
    allow,
    deny,
    requireAudit,
  };
}

function ToggleSwitch({
  id,
  checked,
  disabled,
  ariaLabel,
  onCheckedChange,
}: {
  id: string;
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onCheckedChange: (nextChecked: boolean) => void;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:cursor-not-allowed disabled:opacity-50 ${
        checked ? 'bg-primary' : 'bg-muted-foreground/30'
      }`}
    >
      <span
        className={`pointer-events-none block size-5 rounded-full bg-background shadow-sm transition-transform ${
          checked ? 'translate-x-5' : 'translate-x-0'
        }`}
      />
    </button>
  );
}

type RepairActionKey = 'read' | 'update' | 'void' | 'delete';

const REPAIR_ACTION_META: Array<{
  key: RepairActionKey;
  shortLabel: string;
  label: string;
  riskBadge?: { text: string; tone: 'warning' | 'danger' };
}> = [
  {
    key: 'read',
    shortLabel: 'हेर्ने',
    label: 'हेर्ने (Read)',
  },
  {
    key: 'update',
    shortLabel: 'सुधार',
    label: 'सुधार (Update)',
  },
  {
    key: 'void',
    shortLabel: 'रद्द',
    label: 'रद्द (Void)',
    riskBadge: { text: 'संवेदनशील', tone: 'warning' },
  },
  {
    key: 'delete',
    shortLabel: 'हटाउने',
    label: 'हटाउने (Delete)',
    riskBadge: { text: 'उच्च जोखिम', tone: 'danger' },
  },
];

function getRepairActionDescription(
  key: RepairActionKey,
  scope: InvoiceRepairScope,
  branchLabel: string,
): string {
  switch (key) {
    case 'read':
      return scope === 'organization'
        ? 'सबै शाखाको रसिद हेर्न सक्छ।'
        : `${branchLabel} शाखाको रसिद हेर्न सक्छ।`;
    case 'update':
      return `${branchLabel} शाखाको रसिदको मिति र शुल्क रकम सुधार गर्न सक्छ।`;
    case 'void':
      return `${branchLabel} शाखाको भुक्तानी भएको रसिद मात्र रद्द गर्न सक्छ।`;
    case 'delete':
      return `${branchLabel} शाखाको अनुमति भएको सुधार रेकर्ड मात्र हटाउन सक्छ।`;
  }
}

export interface UserPermissionConfigPanelProps {
  tenantId: string;
  selectedRole: string;
  selectedRoleLabel?: string;
  fallbackBranchId: string;
  branches: readonly BranchRecord[];
  existingPolicy: RolePermissionPolicy | null;
  targetUser?: { id?: string; name?: string; email?: string };
  hasUserOverride?: boolean;
  isResettingPermissions?: boolean;
  onResetToRoleDefault?: () => void;
  isLoadingPermissions?: boolean;
  permissionsError?: string | null;
  canManagePermissions?: boolean;
  draft: UserAccessPermissionsDraft;
  onChangeDraft: (next: UserAccessPermissionsDraft) => void;
}

export function UserPermissionConfigPanel({
  selectedRole,
  selectedRoleLabel,
  fallbackBranchId,
  branches,
  existingPolicy,
  targetUser,
  hasUserOverride,
  isResettingPermissions = false,
  onResetToRoleDefault,
  isLoadingPermissions = false,
  permissionsError = null,
  canManagePermissions = true,
  draft,
  onChangeDraft,
}: UserPermissionConfigPanelProps) {
  const { invoiceRepair, vehicleChange } = draft;
  const resolvedBranchId = invoiceRepair.branchId || fallbackBranchId;
  const selectedBranch = branches.find((branch) => String(branch.id) === resolvedBranchId);
  const actionBranchLabel = selectedBranch?.name ?? 'तोकिएको';
  const isOrgScopeNonAdminViewOnly = !isAdminOrSuperAdminRole(selectedRole)
    && invoiceRepair.scope === 'organization';

  const updateInvoiceRepair = (patch: Partial<UserAccessPermissionsDraft['invoiceRepair']>) => {
    const nextScope = patch.scope ?? draft.invoiceRepair.scope;
    const forceViewOnly = !isAdminOrSuperAdminRole(selectedRole) && nextScope === 'organization';
    onChangeDraft({
      ...draft,
      dirty: true,
      invoiceRepair: {
        ...draft.invoiceRepair,
        ...patch,
        ...(forceViewOnly ? { update: false, void: false, delete: false } : {}),
      },
      ...(forceViewOnly
        ? {
            extraActions: {
              ...(draft.extraActions ?? {}),
              'SettingResource:MANAGE_SMS': false,
            },
          }
        : {}),
    });
  };

  const handleMasterRepairToggle = (enabled: boolean) => {
    if (enabled) {
      updateInvoiceRepair({
        read: true,
        branchId: resolvedBranchId,
      });
      return;
    }
    updateInvoiceRepair({
      read: false,
      update: false,
      void: false,
      delete: false,
    });
  };

  const handleRepairActionToggle = (key: RepairActionKey, checked: boolean) => {
    if (key === 'read') {
      handleMasterRepairToggle(checked);
      return;
    }
    if (isOrgScopeNonAdminViewOnly) {
      return;
    }
    updateInvoiceRepair({
      read: true,
      [key]: checked,
    });
  };

  const handleVehicleChangeToggle = (enabled: boolean) => {
    onChangeDraft({
      ...draft,
      dirty: true,
      vehicleChange: {
        confirmNumberChange: enabled,
      },
    });
  };

  const handleExtraActionToggle = (key: string, checked: boolean) => {
    if (isOrgScopeNonAdminViewOnly && key === 'SettingResource:MANAGE_SMS') {
      return;
    }
    onChangeDraft({
      ...draft,
      dirty: true,
      extraActions: {
        ...(draft.extraActions ?? {}),
        [key]: checked,
      },
    });
  };

  const isPerUserMode = hasUserOverride !== undefined || Boolean(targetUser?.id);

  const enabledRepairLabels = REPAIR_ACTION_META
    .filter((option) => (
      option.key !== 'read' && isOrgScopeNonAdminViewOnly ? false : invoiceRepair[option.key]
    ))
    .map((option) => option.shortLabel);

  const policyStatusLabel = !existingPolicy
    ? 'नयाँ नीति'
    : existingPolicy.status === 'ACTIVE'
      ? 'सक्रिय नीति'
      : 'निष्क्रिय नीति';

  const repairRiskBadge = !invoiceRepair.read
    ? { text: 'बन्द', className: 'border border-border text-muted-foreground' }
    : !isOrgScopeNonAdminViewOnly && invoiceRepair.delete
      ? { text: 'उच्च जोखिम पहुँच', className: 'bg-destructive/15 text-destructive' }
      : !isOrgScopeNonAdminViewOnly && invoiceRepair.void
        ? { text: 'रद्द पहुँच', className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300' }
        : { text: 'सामान्य पहुँच', className: 'bg-secondary text-secondary-foreground' };

  const auditRequiredForRepair = !isOrgScopeNonAdminViewOnly
    && (invoiceRepair.update || invoiceRepair.void || invoiceRepair.delete);
  const scopeSummaryLabel = invoiceRepair.scope === 'organization'
    ? 'पूरै संस्था'
    : invoiceRepair.preservedMultiBranchIds.length > 1
      ? `${invoiceRepair.preservedMultiBranchIds.length} वटा शाखा`
      : selectedBranch?.name ?? 'यो शाखा';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/80 bg-muted/30 px-4 py-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">
              पहुँच नियन्त्रण
            </h2>
          </div>
          <p className="text-xs text-muted-foreground">
            {isPerUserMode
              ? 'यो प्रयोगकर्ताको व्यक्तिगत पहुँच अनुमति यहाँबाट व्यवस्थित गर्नुहोस् (परिवर्तन यही प्रयोगकर्तामा मात्र लागू हुन्छ)।'
              : 'चयन गरिएको भूमिकाको रसिद सुधार र सवारी नम्बर परिवर्तन अधिकार यहाँबाट व्यवस्थित गर्नुहोस्।'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" className="bg-background text-[11px]">
            {selectedRoleLabel || selectedRole || 'प्रयोगकर्ता'}
          </Badge>
          {selectedBranch ? (
            <Badge variant="outline" className="bg-background text-[11px]">
              {selectedBranch.name}
            </Badge>
          ) : null}
          {isPerUserMode ? (
            <Badge variant={hasUserOverride ? 'default' : 'outline'} className="text-[11px]">
              {hasUserOverride ? 'व्यक्तिगत अनुमति' : 'भूमिकाको डिफल्ट'}
            </Badge>
          ) : null}
          <Badge variant={existingPolicy ? 'secondary' : 'outline'} className="text-[11px]">
            {policyStatusLabel}
          </Badge>
          {hasUserOverride && canManagePermissions && onResetToRoleDefault ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isResettingPermissions || isLoadingPermissions}
              onClick={onResetToRoleDefault}
              className="h-7 gap-1 px-2 text-[11px]"
            >
              <RotateCcw className="size-3" aria-hidden="true" />
              भूमिकाको डिफल्टमा फर्काउनुहोस्
            </Button>
          ) : null}
        </div>
      </div>

      {isLoadingPermissions ? (
        <p className="rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          अनुमति विवरण लोड हुँदैछ...
        </p>
      ) : null}

      {permissionsError ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {permissionsError}
        </p>
      ) : null}

      {!canManagePermissions ? (
        <p className="flex items-center gap-2 rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
          <Info className="size-4 shrink-0" aria-hidden="true" />
          यो अधिकार परिवर्तन गर्ने अनुमति तपाईंलाई छैन।
        </p>
      ) : null}

      {/* Card 1: रसिद सुधार पहुँच */}
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Wrench className="size-4" aria-hidden="true" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-foreground">रसिद सुधार पहुँच</h3>
                <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium ${repairRiskBadge.className}`}>
                  {repairRiskBadge.text}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted-foreground">
                यो प्रयोगकर्तालाई रसिद सुधार कामका लागि दायरा र अनुमति दिनुहोस्।
              </p>
            </div>
          </div>
          <ToggleSwitch
            id="access-invoice-repair-switch"
            checked={invoiceRepair.read}
            disabled={!canManagePermissions}
            ariaLabel="रसिद सुधार पहुँच चालु वा बन्द गर्नुहोस्"
            onCheckedChange={handleMasterRepairToggle}
          />
        </div>

        {!invoiceRepair.read ? (
          <p className="mt-3 rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            रसिद सुधार पहुँच बन्द छ — अनुमति दिन माथिको स्विच खोल्नुहोस्।
          </p>
        ) : (
          <div className="mt-4 space-y-4 border-t border-border/70 pt-4">
            <p className="text-[11px] text-muted-foreground">
              हेर्ने (Read) बन्द भए सबै संवेदनशील कार्य पनि स्वतः बन्द हुन्छन्।
            </p>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {REPAIR_ACTION_META.map((option) => {
                const isActionDisabled = !canManagePermissions || (option.key !== 'read' && isOrgScopeNonAdminViewOnly);
                const checked = option.key !== 'read' && isOrgScopeNonAdminViewOnly ? false : invoiceRepair[option.key];
                const inputId = `access-repair-${option.key}`;
                return (
                  <label
                    key={option.key}
                    htmlFor={inputId}
                    className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 transition-colors ${
                      checked
                        ? 'border-primary/40 bg-primary/5'
                        : 'border-border/80 bg-background hover:bg-muted/30'
                    } ${isActionDisabled ? 'cursor-not-allowed opacity-60' : ''}`}
                  >
                    <Checkbox
                      id={inputId}
                      checked={checked}
                      disabled={isActionDisabled}
                      onCheckedChange={(value) => handleRepairActionToggle(option.key, value === true)}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-semibold text-foreground">{option.label}</span>
                        {option.riskBadge ? (
                          <span
                            className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                              option.riskBadge.tone === 'danger'
                                ? 'bg-destructive/15 text-destructive'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {option.riskBadge.text}
                          </span>
                        ) : null}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {getRepairActionDescription(option.key, invoiceRepair.scope, actionBranchLabel)}
                      </p>
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-col gap-3 rounded-lg bg-muted/30 p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <Label className="text-xs font-medium text-foreground">रसिद हेर्ने दायरा</Label>
                <p className="text-[11px] text-muted-foreground">
                  रसिद सुधार अनुमति कुन स्तरमा लागू हुन्छ छान्नुहोस्।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                  <button
                    type="button"
                    disabled={!canManagePermissions}
                    onClick={() => updateInvoiceRepair({
                      scope: 'branch',
                      branchId: resolvedBranchId,
                    })}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      invoiceRepair.scope === 'branch'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    यो शाखा
                  </button>
                  <button
                    type="button"
                    disabled={!canManagePermissions}
                    onClick={() => updateInvoiceRepair({
                      scope: 'organization',
                      preservedMultiBranchIds: [],
                    })}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      invoiceRepair.scope === 'organization'
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    पूरै संस्था
                  </button>
                </div>

                {invoiceRepair.scope === 'branch' && branches.length > 0 ? (
                  <div className="flex items-center gap-2">
                    <Label htmlFor="access-repair-action-branch" className="sr-only">
                      कार्य लागू हुने शाखा
                    </Label>
                    <Select
                      value={resolvedBranchId}
                      disabled={!canManagePermissions}
                      onValueChange={(value) => updateInvoiceRepair({
                        branchId: value,
                        preservedMultiBranchIds: [],
                      })}
                    >
                      <SelectTrigger
                        id="access-repair-action-branch"
                        aria-label="कार्य लागू हुने शाखा"
                        className="h-8 w-48 bg-background text-xs"
                      >
                        <SelectValue placeholder="कार्य लागू हुने शाखा" />
                      </SelectTrigger>
                      <SelectContent>
                        {branches.map((branch) => (
                          <SelectItem key={String(branch.id)} value={String(branch.id)}>
                            {branch.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}
              </div>
            </div>

            {isOrgScopeNonAdminViewOnly ? (
              <p className="rounded-lg border border-amber-300/70 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
                पूरै संस्था दायरा छान्दा यो भूमिकामा रसिद हेर्ने पहुँच मात्र उपलब्ध हुन्छ (सुधार, रद्द, हटाउने र SMS अधिकार स्वतः बन्द हुन्छन्)।
              </p>
            ) : null}

            {invoiceRepair.scope === 'branch' && invoiceRepair.preservedMultiBranchIds.length > 1 ? (
              <p className="text-[11px] text-muted-foreground">
                नोट: हाल यस भूमिकामा {invoiceRepair.preservedMultiBranchIds.length} वटा शाखाको दायरा सुरक्षित छ (नयाँ शाखा वा पूरै संस्था नछानेसम्म यथावत् रहनेछ)।
              </p>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                दायरा: <strong className="font-medium text-foreground">{scopeSummaryLabel}</strong> · छानिएका अनुमति: {enabledRepairLabels.join(', ')}
              </span>
              {auditRequiredForRepair ? (
                <span className="rounded bg-primary/10 px-2 py-0.5 font-medium text-primary">
                  अडिट लग अनिवार्य
                </span>
              ) : null}
            </div>
          </div>
        )}
      </div>

      {/* Card 2: सवारी नम्बर परिवर्तन पुष्टि */}
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <CarFront className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">सवारी नम्बर परिवर्तन पुष्टि</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  पुरानो र नयाँ नम्बरको बिलिङ इतिहास एउटै गाडीमा सुरक्षित राख्न यो अधिकार दिनुहोस्।
                </p>
              </div>
              <Badge variant={vehicleChange.confirmNumberChange ? 'secondary' : 'outline'} className="text-[10px]">
                {vehicleChange.confirmNumberChange ? 'चालु' : 'बन्द'}
              </Badge>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-border/80 bg-muted/20 px-3 py-2.5">
              <Label htmlFor="access-vehicle-change-switch" className="cursor-pointer text-xs font-medium text-foreground">
                सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार दिनुहोस्
              </Label>
              <ToggleSwitch
                id="access-vehicle-change-switch"
                checked={vehicleChange.confirmNumberChange}
                disabled={!canManagePermissions}
                ariaLabel="सवारी नम्बर परिवर्तन पुष्टि गर्ने अधिकार दिनुहोस्"
                onCheckedChange={handleVehicleChangeToggle}
              />
            </div>

            <p className="text-[11px] text-muted-foreground">
              {vehicleChange.confirmNumberChange
                ? 'यो प्रयोगकर्ताले सवारी नम्बर परिवर्तन पुष्टि गर्न पाउनेछ।'
                : 'यो अधिकार यस प्रयोगकर्ताका लागि बन्द रहनेछ।'}
            </p>
          </div>
        </div>
      </div>

      {/* Card 3: अतिरिक्त मोड्युल पहुँच */}
      <div className="rounded-xl border border-border/80 bg-card p-4 shadow-xs sm:p-5">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Layers3 className="size-4" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-foreground">अतिरिक्त मोड्युल पहुँच</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                यस प्रयोगकर्ताका लागि रिपोर्ट, सदस्य, सवारी र बिलिङ नियमसम्बन्धी थप अधिकार दिनुहोस् वा सीमित गर्नुहोस्।
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {EXTRA_PERMISSION_MODULES
                .filter((mod) => isAdminOrSuperAdminRole(selectedRole) || mod.id !== 'billingRules')
                .map((mod) => (
                <div key={mod.id} className="space-y-2 rounded-lg border border-border/80 bg-muted/15 p-3">
                  <div>
                    <p className="text-xs font-semibold text-foreground">{mod.title}</p>
                    <p className="text-[11px] text-muted-foreground">{mod.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {mod.items.map((item) => {
                      const isSmsBlockedByOrgScope = isOrgScopeNonAdminViewOnly && item.key === 'SettingResource:MANAGE_SMS';
                      const checked = isSmsBlockedByOrgScope ? false : Boolean(draft.extraActions?.[item.key]);
                      const isItemDisabled = !canManagePermissions || isSmsBlockedByOrgScope;
                      const inputId = `access-extra-${item.key.replace(/[^a-zA-Z0-9_-]/gu, '-')}`;
                      return (
                        <label
                          key={item.key}
                          htmlFor={inputId}
                          className={`inline-flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
                            checked
                              ? 'border-primary/40 bg-primary/5 font-medium text-foreground'
                              : 'border-border/80 bg-background text-muted-foreground hover:bg-muted/30'
                          } ${isItemDisabled ? 'cursor-not-allowed opacity-60' : ''}`}
                        >
                          <Checkbox
                            id={inputId}
                            checked={checked}
                            disabled={isItemDisabled}
                            onCheckedChange={(value) => handleExtraActionToggle(item.key, value === true)}
                          />
                          <span>{item.label}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
