import { z } from 'zod';

const idValueSchema = z.union([z.string(), z.number()]);

export const permissionMapSchema = z.record(z.string(), z.array(z.string()));

export const branchAccessScopeSchema = z.enum(['INHERIT', 'OWN_BRANCH', 'SPECIFIC_BRANCHES', 'ALL_BRANCHES']);
export const permissionScopeTypeSchema = z.enum(['ROLE', 'USER_OVERRIDE', 'EFFECTIVE']);

export const rolePermissionPolicySchema = z.object({
  id: idValueSchema.optional(),
  schemaVersion: z.string().trim().min(1).optional().default('1.0'),
  tenantId: z.string().trim().min(1).optional().default('default'),
  role: z.string().trim().min(1),
  userId: idValueSchema.nullable().optional(),
  scopeType: permissionScopeTypeSchema.optional(),
  assignedBranchId: idValueSchema.nullable().optional(),
  branchScope: branchAccessScopeSchema.optional(),
  hasUserOverride: z.boolean().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE']).optional().default('ACTIVE'),
  branchIds: z.array(idValueSchema).optional().default([]),
  allow: permissionMapSchema.optional().default({}),
  deny: permissionMapSchema.optional().default({}),
  requireAudit: z.array(z.string()).optional().default([]),
  updatedAt: z.string().optional(),
}).passthrough();

export const rolePermissionPolicyInputSchema = z.object({
  schemaVersion: z.string().trim().min(1).default('1.0'),
  tenantId: z.string().trim().min(1, 'Tenant ID आवश्यक छ।'),
  role: z.string().trim().min(1, 'Role नाम आवश्यक छ।'),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  branchIds: z.array(idValueSchema).default([]),
  allow: permissionMapSchema.default({}),
  deny: permissionMapSchema.default({}),
  requireAudit: z.array(z.string()).default([]),
});

export type RolePermissionPolicyInput = z.input<typeof rolePermissionPolicyInputSchema>;

export const userPermissionOverrideInputSchema = z.object({
  schemaVersion: z.string().trim().min(1).default('1.0'),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
  branchScope: branchAccessScopeSchema.default('OWN_BRANCH'),
  branchIds: z.array(idValueSchema).default([]),
  allow: permissionMapSchema.default({}),
  deny: permissionMapSchema.default({}),
  requireAudit: z.array(z.string()).default([]),
});

export type UserPermissionOverrideInput = z.input<typeof userPermissionOverrideInputSchema>;

export const legacyAccessEntrySchema = z.union([
  z.string(),
  z.object({
    resource: z.string().trim().min(1),
    action: z.string().trim().min(1).optional(),
    actions: z.array(z.string()).optional(),
  }).passthrough(),
]);

export const legacyAccessResponseSchema = z.object({
  user_id: idValueSchema.optional(),
  userId: idValueSchema.optional(),
  role: z.string().trim().optional(),
  status: z.string().trim().optional(),
  branchIds: z.array(idValueSchema).optional(),
  allowed: z.array(legacyAccessEntrySchema).default([]),
}).passthrough();

export const permissionCheckRequestSchema = z.object({
  resource: z.string().trim().min(1),
  action: z.string().trim().min(1),
  branchId: idValueSchema.optional(),
});

export const permissionCheckResponseSchema = z.object({
  allowed: z.boolean(),
  reason: z.string().optional(),
  requireAudit: z.boolean().optional(),
}).passthrough();

export const seedDefaultPoliciesRequestSchema = z.object({
  tenantId: z.string().trim().min(1, 'Tenant ID आवश्यक छ।'),
  cashierBranchIds: z.array(idValueSchema).default([]),
});

export type SeedDefaultPoliciesInput = z.input<typeof seedDefaultPoliciesRequestSchema>;
