# Frontend Per-User Permission & Receipt Scoping Recommendations (`frontend.md`)

> [!IMPORTANT]
> **Verified Against Current Workspace Source Code:** All file paths, symbols, and behaviors below were directly verified in the repository and via live DevTools inspection on `http://localhost:3000`. Do not break existing billing, receipt repair, ownership checks, or Admin/SuperAdmin flows when implementing these changes.

**Backend Counterpart:** [backend.md](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/backend.md)  
**Scope:** Fixing default receipt visibility (`रसीदहरू`) and cross-branch leakage for branch `User` accounts, removing role-wide overwrites from the `/dashboard/users` Access tab, and wiring full **Per-User Permission Management + Bootstrap Consumption**.

---

## 1. Exact Frontend Root Causes (Verified in Code)

Live inspection and code review identified **5 concrete frontend issues**:

1. **Hardcoded `DEFAULT_USER_ALLOW` Forcibly Injects `BillResource:READ` for Every Standard `User`:**
   - [normalize-permissions.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/utils/normalize-permissions.ts#L38-L52): `DEFAULT_USER_ALLOW` includes `BillResource: ['CREATE', 'READ', 'PRINT', 'REPRINT']`.
   - [normalize-permissions.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/utils/normalize-permissions.ts#L258-L260) and [L286-L288](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/utils/normalize-permissions.ts#L286-L288) call `mergeAllowWithDefaultUser(...)` even when a v1.0 policy is returned by the backend — injecting `BillResource:READ` unless explicitly denied in `deny`.

2. **Empty `branchIds: []` Is Treated as Wildcard "All Branches" (Ignoring `user.branchId`):**
   - [receipt-permissions.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/utils/receipt-permissions.ts#L109) & [L143](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/utils/receipt-permissions.ts#L143): `permissions.branchIds.length === 0` makes `hasReceiptScopeAccess` return `true` for all receipts and `resolveLockedReceiptBranchName` return `undefined`.
   - [permission-helpers.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/utils/permission-helpers.ts#L51) & [L68](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/utils/permission-helpers.ts#L68), plus [useBranchAccess.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/hooks/useBranchAccess.ts#L16) and [useFilterVisibility.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/permissions/hooks/useFilterVisibility.ts#L27-L40), all treat `branchIds.length === 0` as full org-wide access.
   - Because [ReceiptList.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/components/ReceiptList.tsx#L207-L226) passes `branch: activeBranchFilter` (where `activeBranchFilter` is `undefined` when `lockedBranchName` is `undefined` and `filters.branch === 'all'`), `GET /backend-api/bills/list` is called with **no `branch` filter**, displaying receipts from every branch!
   - Furthermore, [bootstrap.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/bootstrap/api/bootstrap.api.ts#L147-L188) parses `bootstrap.user` (which contains `branchId: "2"`, etc.), **after** normalizing `bootstrap.permissions` and never passes `bootstrapUser.branchId` into `normalizePermissionsResponse` (and decoded JWT has no `branchId`).

3. **`/dashboard/users` Edits Tenant-Wide Role Policies Instead of Per-User Permissions:**
   - [UsersPage.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/users/components/UsersPage.tsx#L275-L288) saves permissions via `updatePolicy` / `createPolicy` on `(tenantId, role)` (`PUT /backend-api/permissions/{id}`), affecting every user sharing that role.
   - [UserForm.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/users/components/UserForm.tsx#L153-L193) and [UserPermissionConfigPanel.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/users/components/UserPermissionConfigPanel.tsx#L184-L316) treat `branchIds: []` as `scope = 'organization'` (`पूरै संस्था`), so enabling receipt repair for any policy lacking `branchIds` defaults to org-wide access.
   - Additionally, `roleOptions` in [UserForm.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/users/components/UserForm.tsx#L140-L146) only lists `Admin` and `User` (`Operator` accounts also exist in the DB).

4. **Global Search Queries & Displays Receipts Regardless of `BillResource:READ`:**
   - [global-search.service.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/lib/search/global-search.service.ts#L726-L744) calls `searchBackendReceiptsTargeted(...)` unconditionally and [GlobalSearch.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/components/common/GlobalSearch.tsx#L292-L335) renders `results.receipts` even if the signed-in user lacks `BillResource:READ`.

5. **Bootstrap Cache Revalidation:**
   - [bootstrap-context.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/bootstrap-context.tsx#L93-L103) sets `refetchOnWindowFocus: false` without a `staleTime` / revalidation trigger after Admin changes permissions on another tab or session.

---

## 2. Executive Summary & Priority Matrix

| ID | Priority | File(s) | Change Summary |
|---|---|---|---|
| **FE-PERM-P0-1** | P0 | `features/permissions/utils/normalize-permissions.ts`<br>`features/bootstrap/api/bootstrap.api.ts`<br>`contexts/bootstrap-context.tsx` | Remove `BillResource:READ` from `DEFAULT_USER_ALLOW`; stop force-merging `READ` over authoritative v1.0 policies; resolve `OWN_BRANCH` / `user.branchId` into effective `branchIds` instead of treating `[]` as all branches |
| **FE-PERM-P0-2** | P0 | `features/receipts/utils/receipt-permissions.ts`<br>`features/permissions/utils/permission-helpers.ts`<br>`features/permissions/hooks/useFilterVisibility.ts`<br>`features/receipts/components/ReceiptList.tsx` | Fix empty `branchIds` handling for non-admin users; lock `ReceiptList` strictly to user's assigned/allowed branch unless `branchScope === 'ALL_BRANCHES'` / `branchIds.includes('*')`; hide `BranchResource` filter when branch-locked |
| **FE-PERM-P0-3** | P0 | `lib/search/global-search.service.ts`<br>`components/common/GlobalSearch.tsx` | Gate receipt search requests & receipt search results behind `can('BillResource', 'READ')` and branch scope |
| **FE-PERM-P0-4** | P0 | `lib/api/endpoints.ts`<br>`features/permissions/types/permission.types.ts`<br>`features/permissions/schemas/permission.schema.ts`<br>`features/permissions/api/permission-resource.api.ts`<br>`features/permissions/hooks/usePermissionResources.ts`<br>`lib/query/query-keys.ts` | Add per-user permission contracts (`GET/PUT/DELETE permissions/users/{userId}`), `branchScope`, `scopeType`, `hasUserOverride`, and React Query hooks/invalidations |
| **FE-PERM-P0-5** | P0 | `features/administration/users/components/UsersPage.tsx`<br>`UserForm.tsx`<br>`UserPermissionConfigPanel.tsx` | Switch `/dashboard/users` Access tab to edit **per-user overrides** (with clear Role Default vs Custom Override status, "Reset to Role Default", default `OFF` for receipt read, default `यो शाखा` when enabled, and expandable extra per-user resource permissions) |
| **FE-PERM-P1-1** | P1 | `contexts/bootstrap-context.tsx`<br>`features/administration/users/services/users.service.ts` | Enable safe `bootstrap` revalidation (`staleTime` / focus refetch for active sessions), return created `UserRecord` with `id` from `createUser`, and maintain Phase-1 fallback if backend returns `404` on `/permissions/users/{userId}` |

---

## 3. Detailed File-by-File Implementation Blueprint

### FE-PERM-P0-1: Types, Schemas, Endpoints & API Client (Per-User Contract)

1. **`lib/api/endpoints.ts`**
   - Under `endpoints.permissions`, add:
     ```ts
     byUser: (userId: ResourceId) => `permissions/users/${encodeURIComponent(String(userId))}`,
     ```

2. **`lib/query/query-keys.ts`**
   - Under `permissionsKeys`, add:
     ```ts
     byUser: (userId?: string | number) => (
       [...permissionsKeys.all, 'user', userId ? String(userId) : 'none'] as const
     ),
     ```

3. **`features/permissions/types/permission.types.ts`**
   - Add `BranchAccessScope = 'INHERIT' | 'OWN_BRANCH' | 'SPECIFIC_BRANCHES' | 'ALL_BRANCHES';`
   - Extend `RolePermissionPolicy` and `NormalizedPermissions` with optional backward-compatible fields:
     - `userId?: string | null;`
     - `scopeType?: 'ROLE' | 'USER_OVERRIDE' | 'EFFECTIVE';`
     - `assignedBranchId?: string | null;`
     - `branchScope?: BranchAccessScope;`
     - `hasUserOverride?: boolean;`
   - Add `UserPermissionResolution`:
     ```ts
     export interface UserPermissionResolution {
       tenantId: string;
       userId: string;
       role: string;
       assignedBranchId: string | null;
       hasUserOverride: boolean;
       rolePolicy: RolePermissionPolicy | null;
       userOverride: RolePermissionPolicy | null;
       effectivePolicy: RolePermissionPolicy | null;
     }
     ```

4. **`features/permissions/schemas/permission.schema.ts`**
   - Update `rolePermissionPolicySchema` to allow optional `userId`, `scopeType`, `assignedBranchId`, `branchScope`, `hasUserOverride`.
   - Add `userPermissionOverrideInputSchema` & `userPermissionResolutionSchema` for `PUT/GET /api/v1/permissions/users/{userId}` (accepting `branchScope: z.enum(['INHERIT', 'OWN_BRANCH', 'SPECIFIC_BRANCHES', 'ALL_BRANCHES']).optional().default('OWN_BRANCH')`).

5. **`features/permissions/api/permission-resource.api.ts` & `features/permissions/hooks/usePermissionResources.ts`**
   - Add:
     - `getUserPermissions(userId: ResourceId): Promise<UserPermissionResolution | null>` (returns `null` gracefully on `404` / `405` / `501` for staged backend rollout).
     - `upsertUserPermissions(userId: ResourceId, input: UserPermissionOverrideInput): Promise<UserPermissionResolution>` (`PUT endpoints.permissions.byUser(userId)`).
     - `resetUserPermissions(userId: ResourceId): Promise<UserPermissionResolution | null>` (`DELETE endpoints.permissions.byUser(userId)`).
   - Add hooks:
     - `useUserPermissionPolicy(userId: ResourceId | undefined, enabled = true)`
     - Mutations `upsertUserPermissions` & `resetUserPermissions` inside `usePermissionResources` that invalidate `permissionsKeys.all` AND `bootstrapKeys.all`.

---

### FE-PERM-P0-2: Default-Deny Receipt Read & Strict Branch Resolution

1. **`features/permissions/utils/normalize-permissions.ts`**
   - **Fix `DEFAULT_USER_ALLOW` (lines 38–43):**
     Remove `'READ'` from `BillResource` so a standard `User` keeps billing workspace capability without receipt ledger access by default:
     ```ts
     export const DEFAULT_USER_ALLOW: PermissionMap = Object.freeze({
       BillResource: ['CREATE', 'PRINT', 'REPRINT'],
       MemberResource: ['READ'],
       VehicleResource: ['READ'],
       ReportResource: ['READ', 'EXPORT'],
     });
     ```
   - **Do NOT force-merge `DEFAULT_USER_ALLOW` over authoritative v1.0 backend policies:**
     In `normalizePermissionsResponse`:
     - When `source === 'v1'` (`'allow' in record || 'deny' in record`), use `policy.allow` as returned by the backend (never overwrite an Admin's intentional omission of `BillResource:READ`). Only keep `DEFAULT_USER_ALLOW` (without `BillResource:READ`) as fallback when no v1.0 policy exists (`createDefaultUserPermissions`) or when `BillResource:CREATE` must be guaranteed if missing.
   - **Accept `assignedBranchId` from user/bootstrap & resolve `branchScope`:**
     Update parameter type `user?: Pick<User, 'tenantId' | 'role' | 'branchId' | 'branchIds'> | null`:
     - Extract `assignedBranchId` from `record.assignedBranchId ?? user?.branchId`.
     - Extract `branchScope`:
       - If payload provides explicit `branchScope`, honor it.
       - Otherwise, if `isSuperAdminRole(resolvedRole)` or `resolvedRole.toLowerCase() === 'admin'`, default `branchScope` when `branchIds` is empty to `'ALL_BRANCHES'`.
       - Otherwise (for standard non-admin roles like `User`, `Operator`, `Cashier`): if `branchIds` includes `'*'`, set `branchScope = 'ALL_BRANCHES'`; if `branchIds.length > 0`, set `branchScope = branchIds.length === 1 && branchIds[0] === assignedBranchId ? 'OWN_BRANCH' : 'SPECIFIC_BRANCHES'`; **if `branchIds.length === 0`, set `branchScope = 'OWN_BRANCH'` and populate `branchIds = assignedBranchId ? [assignedBranchId] : []`!**
     - Result: A branch `User` will **never** receive `branchIds: []` interpreted as org-wide wildcard unless the backend explicitly returns `branchScope: 'ALL_BRANCHES'` or `branchIds: ['*']`.

2. **`features/bootstrap/api/bootstrap.api.ts`**
   - Inside `normalizeBootstrapPayload` (lines 147–189), parse `bootstrapUser = asRecord(parseJsonIfString(data.user))` **before** calling `normalizePermissionsResponse(rawPermissions, ...)` and merge `branchId: readText(bootstrapUser, ['branchId', 'branch_id']) || user?.branchId` into the user context passed to `normalizePermissionsResponse`!
   - Why this matters: Live inspection proved the JWT omits `branchId`, whereas `bootstrap.user.branchId` has it (`"2"`, `"3"`, `"4"`, etc.).

---

### FE-PERM-P0-3: Enforce Scope in Helpers, ReceiptList, Filter Visibility & GlobalSearch

1. **`features/permissions/utils/permission-helpers.ts`**
   - Add helper `isOrgWideBranchScope(permissions)`:
     ```ts
     export function isOrgWideBranchScope(permissions: NormalizedPermissions | null | undefined): boolean {
       if (!permissions || !permissions.loaded || permissions.status !== 'ACTIVE') return false;
       if (permissions.branchScope === 'ALL_BRANCHES' || permissions.branchIds.includes('*')) return true;
       if (permissions.branchScope === 'OWN_BRANCH' || permissions.branchScope === 'SPECIFIC_BRANCHES') return false;
       // Legacy fallback ONLY for Admin/SuperAdmin when branchScope is absent and branchIds is empty
       const role = permissions.role?.trim().toLowerCase() ?? '';
       return (role === 'admin' || role === 'superadmin') && permissions.branchIds.length === 0;
     }
     ```
   - Update `hasBranchAccess` and `filterAllowedBranches` (lines 44–78) to check `isOrgWideBranchScope(permissions)` instead of `permissions.branchIds.length === 0 || permissions.branchIds.includes('*')`. If not org-wide and `permissions.branchIds.length === 0`, fail closed (return `false` / `[]` instead of granting all branches!).

2. **`features/receipts/utils/receipt-permissions.ts`**
   - Update `hasReceiptScopeAccess` (lines 101–117) and `resolveLockedReceiptBranchName` (lines 136–156) to use `isOrgWideBranchScope(permissions)` instead of `permissions.branchIds.length === 0`.
   - When `!isOrgWideBranchScope(permissions)` and effective branch IDs resolve to a single branch (either `permissions.branchIds[0]` or fallback `user.branchId`), `resolveLockedReceiptBranchName` **must** return that branch's canonical name so `ReceiptList` pins `?branch=<name>` (or if neither `permissions.branchIds` nor `user.branchId` exists for a non-admin, return a sentinel / block unfiltered query rather than leaking all branches).

3. **`features/permissions/hooks/useFilterVisibility.ts`**
   - Update `resolveFilterVisibility` (lines 16–46):
     ```ts
     const hasMultiBranchScope =
       isOrgWideBranchScope(permissions)
       || permissions.branchIds.filter((id) => id !== '*').length > 1;
     ```
   - Remove the bug where `canReadBranches` alone shows the branch filter dropdown for single-branch `User` accounts (`ReceiptFilters` should not offer cross-branch selection when `hasMultiBranchScope === false`).

4. **`features/receipts/components/ReceiptList.tsx`**
   - Pass `user?.branchId ?? bootstrap?.user?.branchId` fallback when resolving `lockedBranchName` for non-admin users.
   - Ensure `useBillsList` (`lines 221-234`) and `useBillsFilterOptions` (`lines 195-198`) stay `enabled: isProjectedApiEnabled && canReadReceipts && !permissionsLoading` (do NOT fire before permissions finish loading, and do NOT fire if `canReadReceipts === false`).
   - Also check fallback `useReceipts` inside `ReceiptList.tsx`: ensure client-side filtering via `canViewReceiptByScope` never passes unscoped rows when `permissionsLoading` or `!canReadReceipts`.

5. **`components/common/layout/navigation/sidebar-config.ts` & `features/permissions/utils/route-permissions.ts`**
   - Confirm both already gate `/dashboard/receipts` strictly on `[{ resource: 'BillResource', action: 'READ' }]`:
     - When `BillResource:READ` is OFF for a branch `User`, the `रसीदहरू` sidebar link automatically disappears and visiting `/dashboard/receipts` renders `ForbiddenState`.
   - Verify non-breaking continuity for all other branch user pages:
     - `/dashboard/billing-new` requires `BillResource:CREATE` -> stays accessible!
     - `MembershipHistory` inside `/dashboard/billing-new` calls `GET /backend-api/bills/by-vehicle` (powered by `VehicleResource:READ` + `BillResource:CREATE`) -> stays working!
     - `/dashboard/unpaid-list` requires `BillResource:READ` OR `VehicleResource:READ` -> stays accessible via `VehicleResource:READ`! (Verify `unpaid-list` components do not crash if `canReadReceipts` is false.)

6. **`components/common/GlobalSearch.tsx` & `lib/search/global-search.service.ts`**
   - Pass permission flags (`canReadReceipts: can('BillResource', 'READ')`, `allowedBranchTokens`, etc.) into `executeGlobalSearch`.
   - Skip `searchBackendReceiptsTargeted` when `!canReadReceipts`, and filter any receipt results by branch scope (plus check `canAny` on `searchQuickNavigationPages` so `/dashboard/receipts` does not appear in Ctrl+K quick navigation when denied).

---

### FE-PERM-P0-4: True Per-User Permission UI in `/dashboard/users`

1. **`features/administration/users/services/users.service.ts` & `useUsers.ts`**
   - Ensure `createUser(fields)` returns the created `UserRecord` (extracting its `id` from the backend response — or looking up by email if backend returns `{ id }` / envelope) so creating a new user with custom Access tab toggles can immediately call `PUT /backend-api/permissions/users/{newUserId}`!

2. **`features/administration/users/components/UsersPage.tsx`**
   - When editing an existing user (`editingUser`), query `useUserPermissionPolicy(editingUser.id)` (`GET /backend-api/permissions/users/{userId}`), in addition to role baseline policies (`useRolePermissionPolicy`).
   - Update `persistPermissionUpdate` (lines 275–288):
     - If `targetUserId` is present and the backend supports `/permissions/users/{userId}`: call `upsertUserPermissions(targetUserId, overrideInput)`.
     - **Never** silently overwrite the shared `RolePermissionPolicy` when editing an individual user's Access tab!
   - Support an explicit **"भूमिकाको डिफल्टमा फर्काउनुहोस्" (Reset to Role Default)** action calling `resetUserPermissions(editingUser.id)`.

3. **`features/administration/users/components/UserForm.tsx` & `UserPermissionConfigPanel.tsx`**
   - **Clear UI Labeling (Nepali):**
     - Replace the shared-role notice (*"यो नीति यही संस्थाका समान भूमिकाका प्रयोगकर्तामा लागू हुन्छ"*) with per-user messaging when configuring a user:
       - Heading/Subtext: *"यो प्रयोगकर्ताको व्यक्तिगत पहुँच अनुमति — परिवर्तन यो प्रयोगकर्तामा मात्र लागू हुन्छ।"*
       - Status badge showing either **`भूमिकाको डिफल्ट`** (inheriting from `User` role) or **`व्यक्तिगत अनुमति (Custom)`** (has user override), plus a **Reset to Role Default** button when overridden.
   - **Safe Defaults & Intuitive Receipt Toggle:**
     - **Default for `User` / `Operator`:** `रसिद पहुँच` (`BillResource:READ`) is **OFF** by default unless explicitly granted by Admin.
     - **Separate `रसिद हेर्ने (View Receipts / रसीदहरू)` from Repair/Void/Delete:**
       - Master switch grants **`BillResource:READ`** (unlocking `/dashboard/receipts` sidebar + list).
       - **CRITICAL DEFAULT CHANGE:** In `extractUserAccessPermissionsDraft` (`lines 195-212`) and `handleMasterRepairToggle` (`lines 446-459`), when Admin turns Receipt access **ON** for a non-admin branch user, default scope to **`यो शाखा` (`scope: 'branch'`) pinned to the user's assigned branch (`form.branchId`)** — **NOT** `पूरै संस्था` (`organization`)! Only select `पूरै संस्था` (`ALL_BRANCHES`) when the Admin explicitly clicks that button.
       - Keep **सुधार (Update)**, **रद्द (Void)**, **हटाउने (Delete)** sub-checkboxes **unchecked by default** when enabling `READ` so Admin grants read-only branch access first and explicitly opts into sensitive actions.
   - **Support Adding Additional Per-User Permissions ("permission need to be added"):**
     - Add a clean **"अतिरिक्त मोड्युल पहुँच (Additional Permissions)"** section inside `UserPermissionConfigPanel.tsx` backed by `permissionCatalog` (filtered cleanly with readable Nepali labels) or curated toggles for common per-user grants/restrictions, such as:
       - `ReportResource` (`READ`, `EXPORT` — आम्दानी / महासंघ / सदस्यता रिपोर्ट)
       - `MemberResource` (`CREATE`, `UPDATE`, `BLACKLIST`, `DISPLACE`)
       - `VehicleResource` (`CREATE`, `UPDATE`, `CONFIRM_NUMBER_CHANGE`)
       - `BillingRuleResource` (`READ` / `UPDATE`)
     - Serialize any selected additional grants into `override.allow` and any explicitly unchecked baseline actions into `override.deny` when saving `PUT /api/v1/permissions/users/{userId}`.
   - **Include `Role.Operator` in `UserForm.tsx`** if existing users use `Operator` (currently `UserForm.tsx:140-146` only lists `Admin` and `User`, causing silent role display issues on existing `Operator` rows).

---

## 4. Phased Rollout Strategy (Zero Breaking Changes)

| Phase | Dependency | What Ships | Safe Guarantee |
|---|---|---|---|
| **Phase 1 (Immediate Frontend Hardening — Backward Compatible)** | Works immediately after tightening `PermissionResource id: 24` (`role: "User"`) | 1. Remove `BillResource:READ` from `DEFAULT_USER_ALLOW`.<br>2. Pass `bootstrap.user.branchId` into `normalizePermissionsResponse` and stop treating `branchIds: []` as all branches for non-admin roles.<br>3. Gate `GlobalSearch` receipt lookup on `BillResource:READ`.<br>4. Default `UserPermissionConfigPanel` scope to `यो शाखा`. | Branch users immediately stop seeing `रसीदहरू` or other branches' receipts, while Admin & `/dashboard/billing-new` keep working 100%. |
| **Phase 2 (Full Per-User Authorization — Co-deployed with Backend)** | Requires backend [backend.md](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/backend.md) endpoints (`GET/PUT/DELETE /permissions/users/{userId}` + `/bootstrap` effective resolution + `/bills/list` enforcement) | 1. Switch `UsersPage` + `UserPermissionConfigPanel` to `useUserPermissionPolicy(userId)` + `upsertUserPermissions` + `resetUserPermissions`.<br>2. Enable additional per-user resource permission toggles + `ALL_BRANCHES` vs `OWN_BRANCH` explicit `branchScope`.<br>3. Add graceful fallback: if `GET /permissions/users/{userId}` returns `404`, show informational banner without crashing. | Admin can grant User A branch-only (or org-wide) receipt access and custom permissions without affecting User B. |

---

## 5. Verification Plan (Automated Tests & Live Browser E2E)

### 5.1 Unit & Architecture Tests to Update / Add
- Update [streaming-and-user-permissions.test.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/tests/architecture/streaming-and-user-permissions.test.ts) (note lines `275-347` currently test the old role-only `UserForm` contract — update cleanly alongside the implementation):
  1. `normalizePermissionsResponse` does **not** inject `BillResource:READ` into `User` when omitted from v1.0 policy (`DEFAULT_USER_ALLOW` only preserves `CREATE`, `PRINT`, `REPRINT`).
  2. `normalizeBootstrapPayload` propagates `bootstrap.user.branchId` so non-admin `User` with `branchIds: []` and no `ALL_BRANCHES` resolves to `branchIds: [branchId]`, `branchScope: 'OWN_BRANCH'`.
  3. `hasReceiptScopeAccess`, `resolveLockedReceiptBranchName`, `hasBranchAccess`, and `resolveFilterVisibility` enforce branch isolation for non-admin users and NEVER leak all branches when `branchIds` is empty without `ALL_BRANCHES`.
  4. `UserPermissionConfigPanel` defaults receipt scope to `'branch'` (`यो शाखा`), supports `'organization'` (`पूरै संस्था`), tracks per-user overrides + additional permissions, and builds the expected payload.
  5. `ReceiptList` creator-only ownership rules (`isReceiptCreatedByUser`) continue passing alongside per-user permissions.
- Run full suite: `npx tsc --noEmit`, `npm run lint`, and `npm test`.

### 5.2 Live Browser E2E Verification (`http://localhost:3000`)
1. **Default Branch User Login (No Override):**
   - Log in as branch `User` (e.g., `test@gmail.com` in `चितवन`).
   - Verify `/backend-api/bootstrap` `permissions.allow.BillResource` excludes `READ`, sidebar hides `रसीदहरू`, direct navigation to `/dashboard/receipts` shows `ForbiddenState`, Ctrl+K Global Search does **not** call or display receipts, and `/dashboard/billing-new` (including vehicle search + `bills/by-vehicle` history + bill creation) works normally.
2. **Admin Grants Per-User Branch Receipt Access to User A Only:**
   - Log in as Admin, open `/dashboard/users` -> Edit `User A` (`चितवन`) -> `पहुँच` tab -> toggle `रसिद पहुँच` ON with `यो शाखा` (`चितवन`) -> Save.
   - Verify `PUT /backend-api/permissions/users/{userA}` fires (not global `/permissions/{tenantId}/User`).
   - Verify **User B** (another `User` in `Pathlaiya`) still CANNOT see `रसीदहरू`.
   - Log in as **User A**: verify `/backend-api/bootstrap` now has `BillResource:READ` + `branchIds: ["3"]`, `रसीदहरू` appears in sidebar, branch dropdown is hidden/locked, and `GET /backend-api/bills/list` includes `branch=चितवन` returning ONLY `चितवन` receipts (and creator-only rules still block editing/cancelling receipts created by others unless granted).
3. **Admin Escalates User A to `पूरै संस्था` & Extra Permission, Then Resets:**
   - Switch User A to `पूरै संस्था` + enable `सवारी नम्बर परिवर्तन पुष्टि` (or an extra module permission) -> Save -> verify User A sees all branches in `रसीदहरू`.
   - Click **Reset to Role Default** -> verify User A loses `रसीदहरू` access immediately upon next bootstrap load.
