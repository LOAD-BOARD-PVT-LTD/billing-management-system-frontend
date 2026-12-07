# Frontend Network Debloat & API Optimization Recommendations

> [!IMPORTANT]
> **Source Code Is the Ultimate Source of Truth:** Always inspect the actual frontend (and backend) source files before implementing any change described below. If there is any conflict between these recommendations, `debloat.md`, `narayani_billing_v1.postman_collection.json`, and the live TypeScript/React codebase, **treat the source code as authoritative** and verify runtime contracts and existing tests before merging.

**Related Audit Baseline:** [debloat.md](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/debloat.md)  
**Backend Counterpart:** [backend-recommendations.md](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/backend-recommendations.md)  
**Scope:** React Query cache orchestration, provider waterfalls, route-level subscriptions, Next.js `/backend-api` proxy behavior, and coordinated schema/UI updates across `/dashboard/*`.

---

## 1. Preserved Intentional Behaviors

Per product/owner confirmation on the questions in [debloat.md §7](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/debloat.md), do **not** alter or remove the following intentional behaviors unless explicitly reversed later:

| Decision # | Screen / Endpoint | Current Behavior | Status | Source Evidence & Notes |
|---:|---|---|---|---|
| **#3** | `/dashboard/receipts` (`GET /read/BillResource/{id}` on row hover) | Prefetches bill detail when hovering a receipt row (`341.4 ms`) | **KEEP AS-IS (Intentional UX Optimization)** | Confirmed `0 ms` cache hit when opening `रसिद सुधार` on hovered rows (`ONL-000913`). Keep [ReceiptList.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/components/ReceiptList.tsx) + [use-bills-list.ts:35-47](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/hooks/use-bills-list.ts#L35-L47) hover prefetch enabled; pair with backend `ETag` (`BE-P1-3`). |
| **#5.3** | `/dashboard/billing-new` (`GET /tqms/vehicle_documents/{plate}`) | Fetched immediately on vehicle selection (`492.9 ms`) | **KEEP AS-IS (Intentional)** | Keep [useTqmsVehicleDetails.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleDetails.ts) calling `getTqmsVehicleDetails()` ([tqms-vehicle-details.api.ts:27-51](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/tqms/api/tqms-vehicle-details.api.ts#L27-L51)) eagerly upon vehicle selection. |
| **#6.1** | `/dashboard/billing-new` (`POST /tqms/search` `MIN_QUERY_LENGTH = 1`) | Allows 1-character queries (e.g. `"G"`, `"GA"`) | **KEEP `MIN_QUERY_LENGTH = 1` (Intentional)** | Do **not** raise `MIN_QUERY_LENGTH` in [useTqmsVehicleSearch.ts:9](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleSearch.ts#L9). Address payload bloat server-side via `BE-P0-2` & compression (`FE-P1-3`), and only add client `staleTime` caching (`FE-P1-4`). |

---

## 2. Phase A — Immediate Frontend-Only Optimizations (No Backend Dependency)

These changes can be implemented immediately while backend work proceeds in parallel.

### FE-P0-1: Stop `unpaid-list` `बीमा` 20-Call Stale-Row Race *(Decision #8 — Immediate Win)*
- **Measured Cost:** `20` completely wasted TQMS requests (`10` finished `200`, `10` hit backend `200` before `AbortError`) fired `3.8 ms` after switching `मासिक तिरेको` (`monthlyPaid`) → `बीमा` (`insurance`).
- **Source Root Cause:**
  1. [useVehiclesProjected.ts:52-65](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/hooks/useVehiclesProjected.ts#L52-L65) enables `placeholderData: keepPreviousData`.
  2. [VehicleCompliancePage.tsx:283-300,387-391](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/components/VehicleCompliancePage.tsx#L283-L300) gates `usePageTqmsCompliance` with `enabled: isDocumentView && !isLoadingList && !listRuleDisabled`, where `isLoadingList` checks `!projectedQuery.data` — which stays **truthy** (holding stale `monthlyPaid` rows!) during transitions between views.
- **Exact Code Changes:**
  1. In `useVehicleComplianceProjectedList` / `VehicleCompliancePage.tsx`: compute `const isShowingStaleViewData = projectedQuery.isPlaceholderData;` (and optionally tag each `VehicleComplianceProjectedPage` response in `normalizeVehicleCompliancePayload` with `view: params?.view` so `projectedQuery.data.view === viewType` is verified explicitly).
  2. Pass `enabled: isDocumentView && !isLoadingList && !listRuleDisabled && !projectedQuery.isPlaceholderData` into `usePageTqmsCompliance(...)` at [VehicleCompliancePage.tsx:387-391](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/components/VehicleCompliancePage.tsx#L387-L391).
- **Expected Impact:** Instantly removes **20 redundant network requests** and **~6.5 seconds** when switching to `बीमा` (`53` → `33` calls) even before backend projection `BE-P0-1` lands.

---

### FE-P0-2: Fix Bootstrap Synchronous Seeding Race & Stabilize `x-branch-id`
- **Measured Cost:** `2,238.7 ms` 3-wave waterfall on `/dashboard` cold load (`2,847.4 ms` / 5 waves on `/billing-new`); triggers duplicate Wave 2 `access/branches` + `permissions/me` and Wave 1 `BranchResource/all`, plus `x-branch-id` drifting `omitted` → `10` → `11`.
- **Source Root Cause:**
  1. [bootstrap-context.tsx:45-85](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/bootstrap-context.tsx#L45-L85): `BootstrapProvider` populates React Query keys (`permissionsKeys.me`, `accessKeys.selectableBranches()`, `administrationKeys.branches()`, `settingsKeys.resolved()`, `settingsKeys.fiscalYearSelector()`) inside **`useEffect`**, which executes *after* React commits the render where `bootstrapLoading` becomes `false` — letting `PermissionsProvider` ([permissions-context.tsx:62](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/permissions-context.tsx#L62)) and `TenantProvider` ([tenant-context.tsx:213-216](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/tenant-context.tsx#L213-L216)) fire Wave 2 HTTP requests first!
  2. [tenant-organization-sync.tsx:26-32](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/provider/tenant-organization-sync.tsx#L26-L32): `TenantOrganizationSync.branchesQuery` checks `enabled: isAuthenticated` instead of waiting for `!bootstrapLoading`.
  3. [tenant-context.tsx:331-345](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/tenant-context.tsx#L331-L345): `activeBranchId` resolves `allowedBranches[0]?.id` when `user.branchId` (`"1"`) isn't found among the 12 active branches (`"2".."14"`) and `sessionStorage` is empty; once `BranchResource/all` later loads/reorders duplicate `"Loadboard sthaniya"` rows (`10, 11, 12, 13`), `activeBranchId` shifts `10` → `11`.
- **Exact Code Changes:**
  1. In [bootstrap-context.tsx:45-55](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/bootstrap-context.tsx#L45-L55), move all `queryClient.setQueryData(...)` calls **inside `queryFn`** synchronously before returning `payload` (keep `useEffect` only as an idempotent fallback if `query.data` hydrates from SSR/persistence, and give seeded keys `updatedAt: Date.now()` with matching `staleTime`). Also consider **holding off** seeding `administrationKeys.branches()` from partial `bootstrap.branches` until Backend `BE-P1-1` adds `address`, `phone`, `contactPerson`, `billingEntityIds`, `allowManualReceiptAmountOverride` — *or* store full vs summary branches separately (`administrationKeys.branchesSummary()` for `TenantProvider`, keeping full `administrationKeys.branches()` for billing/admin forms so `allowManualReceiptAmountOverride` is never silently `false`!).
  2. In [tenant-organization-sync.tsx:26-32](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/provider/tenant-organization-sync.tsx#L26-L32), gate `branchesQuery` on `enabled: isAuthenticated && !bootstrapLoading` (and read `bootstrap.branches` first if available). Gate `entitiesQuery` similarly if `BE-P1-1` adds `billingEntities` to `bootstrap`.
  3. In [tenant-context.tsx:331-345](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/contexts/tenant-context.tsx#L331-L345), sort `allowedBranches` deterministically by numeric `id` ascending and persist the resolved default `activeBranchId` into `sessionStorage` once selected so a later background refetch cannot flip `10` → `11`. Also invoke `setApiRequestContext` synchronously or during `TenantProvider` state settlement when `bootstrap.access` arrives so Wave 3 isn't delayed.

---

### FE-P0-3: Bridge `bootstrap.settingsResolved` to Eliminate 6× `SettingResource/all` *(Decision #7)*
- **Measured Cost:** `GET /backend-api/read/SettingResource/all` fired **6 times** (`315.5–1,277.7 ms` each) across `dashboard`, `billing-new` (mount + General tab), `members`, `unpaid-list`, and `tqms-member-registry`.
- **Live API Proof (`bootstrap.settingsResolved` vs `GroupedSettingsContent`):**
  Comparing live `GET /backend-api/bootstrap` output against [grouped-settings.api.ts:43-57](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/settings/api/grouped-settings.api.ts#L43-L57) confirms `bootstrap.settingsResolved` already contains every operational setting section needed by read-only & billing workflows:

| `GroupedSettingsContent` Field | Live `bootstrap.settingsResolved` Path | Verified Live Sample Value | Read-Only Consumers |
|---|---|---|---|
| `SanghBranch` | `integrations.tqms.SanghBranch` | `"Loadboard sthaniya"` | `useTqmsSanghBranchFilter`, `useVehicleBlacklist`, `useTqmsMemberRegistry` |
| `fiscalYear.selector` | `fiscalYear.selector` | `{ yearsBack: 4, yearsForward: 1, archivedYears: [] }` | `useFiscalYearSelectorSettings`, `DashboardHome` |
| `fiscalYear.billingAccess` | `fiscalYear.billingAccess` | `{ nextYear: { status: "CLOSED", ... }, previousYear: { status: "CLOSED", ... } }` | `BillingWorkspace`, `ReceiptList` *(note: check `fiscalYears` array — `activeFiscalYears: []` in `settingsResolved`, while `bootstrap.fiscalYears` has `{ current, selectable, archived }`)* |
| `arrears` | `billing.arrears` | `{ monthlyPaid: { enabled: true, fiscalYear: "2083/84", billingRuleId: "146" }, paidExpired: { enabled: true, billingRuleId: "117" } }` | `useArrearsRuleSettings` (`VehicleCompliancePage`) |
| `linkedFeeRules` | `billing.linkedFeeRules` | `{ enabled: true, rules: [3 items] }` | `useLinkedFeeRules` (`BillingWorkspace`) |
| `vat` | `billing.vat` | `{ rate: 13.32, enabled: true, billingEntityIds: ["1", "2"] }` | `useVatSettings` (`BillingWorkspace`, `GeneralBillingWorkspace`) |
| `insuranceEligibility` | `insurance.eligibility` | `{ enabled: false, ruleIds: [], minPaidRules: 1 }` | `useInsuranceEligibility` |
| `receiptCancelWindow` | `receipts.cancellation` | `{ hours: 24, enabled: false }` | `useReceiptCancelWindow` (`ReceiptList`) |
| `displacedTagging` | `vehicleManagement.displacedTagging` | `{ enabled: true }` | `useDisplacedTaggingSetting` (`MembersPage`) |
| `mahasangReport` | `reports.mahasang` | `{ defaultGroupId: "", defaultVehicleTypes: [], vehicleTypeGroups: [] }` | `useMahasangReportSettings` |
| `smsSettings` | `notifications.sms` | Templates + senderId + **⚠️ `apiKey: "[REDACTED]"`** | SMS templates dropdown (read-only); **Settings editor MUST still fetch `SettingResource/all`!** |

> [!CAUTION]
> **Critical Write-Safety Guard:** `bootstrap.settingsResolved.notifications.sms.apiKey` is server-redacted (`"[REDACTED]"`), and `bootstrap.settingsResolved` omits the `SettingResource` database `resourceId` and `rawRecords`. Therefore:
> 1. **Operational/read-only hooks** (`useVatSettings`, `useLinkedFeeRules`, `useArrearsRuleSettings`, `useDisplacedTaggingSetting`, `useReceiptCancelWindow`, `useTqmsSanghBranchFilter`, `useInsuranceEligibility`, `useMahasangReportSettings`, `useFiscalYearSelectorSettings`) should read from `bootstrap.settingsResolved` via a dedicated **read-only selector hook** (`useResolvedSettingsSelect()`) and fall back to `useGroupedSettingsQuery` only when `bootstrap.settingsResolved` is `null`.
> 2. **Settings / Platform write forms** (which mutate `SettingResource` via `saveGroupedSettingsPatch`) and `useFiscalYearManagement` (when creating/toggling FY access or reading full FY status objects stored in `SettingResource` that `bootstrap.fiscalYears` omits) MUST continue fetching `settingsKeys.grouped()` (`SettingResource/all`), while `useInvalidateSettingsCache` invalidates **both** `settingsKeys.grouped()` and `bootstrapKeys.all` after saves.
> 3. **Raise `useGroupedSettingsQuery` `staleTime`** ([useGroupedSettings.ts:22](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/settings/hooks/useGroupedSettings.ts#L22)) from `2 * 60 * 1000` to `30 * 60 * 1000` (30 min), and check why `DashboardHome.tsx:67-71`, `ReceiptList.tsx:108`, and `MembersPage.tsx` call `useFiscalYearManagement()`: where only `{ selectableYears, currentFiscalYear }` is needed, read `bootstrap.fiscalYears` directly.

- **Two Bonus Unconditional Hook Fixes Found Under Decision #7:**
  1. [useTqmsMemberRegistry.ts:11](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/tqms/hooks/useTqmsMemberRegistry.ts#L11): Pass `{ enabled }` to `useTqmsSanghBranchFilter()` (or read `sanghBranch` from `useTenantContext()`) so disabled `useTqmsMemberRegistry(false)` stops triggering the **6th `SettingResource/all` fetch** on `/dashboard/tqms-member-registry`!
  2. [MembersPage.tsx:165](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/members/components/MembersPage.tsx#L165): Pass `{ enabled: shouldRunLegacy }` to `useVehicleTypes()` (matching `useTqmsVehicleTypes(shouldRunLegacy)` on L166) so hard-reloading `/dashboard/members` stops fetching `read/VehicleCategoryResource/all` (`334.6 ms`) when projected `/members/list` succeeds.

---

### FE-P1-1: Eliminate Blacklist N+1 `VehicleId/{id}/20` Refetch *(Decision #4)*
- **Measured Cost:** `744.1 ms` on `/dashboard/billing-new` (`S2`) and `120.1 ms` on `/dashboard/vehicle-blacklist` (`S2`), plus an extra sequential cold-load wave (`W4 → W5` on `billing-new`).
- **Confirmed by User (#4):** No un-merged historical duplicate `VehicleResource` rows exist.
- **Exact Code Changes:**
  1. In [vehicle-blacklist.api.ts:190-202](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/blacklist/api/vehicle-blacklist.api.ts#L190-L202), remove the sequential `getCurrentBlacklistStates()` call (`L159-188`) inside `fetchVehicleBlacklist()` and filter directly using the `VehicleResource` rows returned by `searchBlacklistedVehicles()` (note: verify `mapResourceToStatusRecord` respects `record.isBlacklisted` strictly).
  2. In [useVehicleBlacklist.ts:17-24](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/blacklist/hooks/useVehicleBlacklist.ts#L17-L24), read `sanghBranch` from `useTenantContext()` instead of blocking on `useTqmsSanghBranchFilter()`, and raise `staleTime` from `30 * 1000` to `5 * 60 * 1000` (all 4 blacklist mutations at `L27-46` already invalidate `vehicleBlacklistKeys`).

---

### FE-P1-2: Remove Eager `sms/templates` on `/dashboard/receipts` Mount *(Decision #2)*
- **Measured Cost:** `354.6 ms` (`1,994 B`) eager call on every `/dashboard/receipts` mount + `312.5 ms` duplicate call in `unpaid-list` SMS modal.
- **Confirmed by User (#2):** Remove eager mount fetch and keep lazy fetch on Send SMS click.
- **Exact Code Changes:**
  1. In [ReceiptList.tsx:111-116](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/components/ReceiptList.tsx#L111-L116), delete the eager `smsTemplatesQuery = useQuery(...)` on mount.
  2. Keep the lazy `queryClient.fetchQuery({ queryKey: smsKeys.templates(), ... })` inside `sendReceiptSms` at [ReceiptList.tsx:269-280](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/components/ReceiptList.tsx#L269-L280), seeding first from `bootstrap?.settingsResolved?.notifications?.sms?.templates` if active templates exist (falling back to `fetchSmsTemplatesV1` with `staleTime: 15 * 60 * 1000`).
  3. Update [ArrearsActionModals.tsx:460](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/components/ArrearsActionModals.tsx#L460) `staleTime` from `2 * 60 * 1000` to `15 * 60 * 1000` so both SMS flows share a consistent 15-minute cache.

---

### FE-P1-3: Fix Compression Passthrough & `Vary` Headers in `/backend-api/[...path]/route.ts`
- **Measured Cost:** `100%` uncompressed HTTP responses (`301,298 B` raw for `"GA"`, `56,145 B` raw for rules).
- **Source Root Cause:** [route.ts:86-113](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/app/backend-api/%5B...path%5D/route.ts#L86-L113): `FORWARDED_REQUEST_HEADERS` omits `accept-encoding`, and `responseHeaders()` omits `content-encoding` and `content-length`.
- **Exact Code Changes:**
  1. Forward `accept-encoding` in `FORWARDED_REQUEST_HEADERS` (`L104-113`) for non-streaming requests (or let Node `http`/`https` negotiate gzip/br when `isStreamingResponse` is false) **and** copy `content-encoding` and `content-length` in `responseHeaders()` (`L88`) when streaming raw upstream bytes through untouched. *(Verify Node/Next `Response` body handling in `route.ts:160-200` does not double-decompress while keeping `Content-Encoding` header — only set `content-encoding` if returning raw encoded chunks, or re-compress uncompressed JSON responses `>= 1024 B` with `zlib.gzipSync`/`brotliCompressSync` according to `accept-encoding` when upstream omits it!)*
  2. Ensure `Vary: Accept-Encoding` does not leak internal App Router headers on `/backend-api/*` if custom caching proxies sit in front.

---

### FE-P1-4: Optimize `useTqmsVehicleSearch` Caching (Keeping `MIN_QUERY_LENGTH = 1`) & Remove `GeneralBillingWorkspace` Legacy Stream
1. **Preserve `MIN_QUERY_LENGTH = 1` *(Decision #6.1)*:** In [useTqmsVehicleSearch.ts:8-27](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleSearch.ts#L8-L27), keep `MIN_QUERY_LENGTH = 1`, consider slight debounce tuning (`100 ms` → `180–220 ms` only if rapid typing bursts warrant it — keep `AbortSignal` active), and **change `staleTime: 0` (L25) to `staleTime: 60 * 1000`** so deleting/re-editing `"GA"` → `"G"` → `"GA"` or selecting an entry never re-sends identical `POST /tqms/search` payloads within a minute.
2. **Fix `GeneralBillingWorkspace` Customer Autocomplete Landmine:** In [GeneralBillingWorkspace.tsx:47-49](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/GeneralBillingWorkspace.tsx#L47-L49), replace `useReceipts({ enabled: isCustomerSearchOpen || customerSearch.trim().length > 0 })` (which streams ALL `BillResource` records!) with a debounced projected call to `fetchBillsList({ search: customerSearch, page: 1, pageSize: 15 })` ([bills-list.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/api/bills-list.api.ts)).

---

### FE-P1-5: Extend `staleTime` Across Master & Lookup Hooks
All of the following low-churn hooks already execute explicit `queryClient.invalidateQueries(...)` on create/update mutations, so raising `staleTime` eliminates repeated `315–1,278 ms` `304` RTTs across route transitions with zero stale-write risk on local mutations:
- `useGroupedSettingsQuery` ([useGroupedSettings.ts:22](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/settings/hooks/useGroupedSettings.ts#L22)): `2m` → `30m`
- `useBranches` ([useBranches.ts:17](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/branches/hooks/useBranches.ts#L17)): `5m` → `30m` *(Keep `useBranches()` on billing forms until Backend `BE-P1-1` adds `allowManualReceiptAmountOverride` and contact fields to `bootstrap.branches`!)*
- `useBillingEntities` ([useBillingEntities.ts:16](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/billing-entities/hooks/useBillingEntities.ts#L16)): `5m` → `30m`
- `useUsers` ([useUsers.ts:16](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/administration/users/hooks/useUsers.ts#L16)): `5m` → `30m` *(And stop calling `useUsers()` unconditionally on [ReceiptList.tsx:110](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/components/ReceiptList.tsx#L110) and [VehicleCompliancePage.tsx:241](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/components/VehicleCompliancePage.tsx#L241) when `bills/list` returns `filterOptions.users` / projected data suffices!)*
- `useBillingRules` ([useBillingRules.ts:18](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing-rules/hooks/useBillingRules.ts#L18)): `5m` → `30m`
- `useVehicleTypes` ([useVehicleTypes.ts:21](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/type/hooks/useVehicleTypes.ts#L21)) & `useTqmsVehicleTypes` ([useTqmsVehicleTypes.ts:16](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/mappings/tqms-vehicle-type/hooks/useTqmsVehicleTypes.ts#L16)): `5m` → `60m` (invalidated explicitly on category edit and TQMS sync).

---

### FE-P1-6: Remove Dead Hover/Click Prefetch on `/dashboard/tqms-member-registry` *(Decision #1 — Approved)*
- **Measured Cost:** `314.7 ms / 644 B` on row hover + `317.1 ms / 636 B` on row click (`GET /backend-api/read/VehicleResource/{id}`).
- **Confirmed by User (#1):** Approved for removal because the page has no row detail consumer.
- **Exact Code Changes:**
  1. In [TqmsMemberRegistryPage.tsx:14,122,317](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/tqms/components/TqmsMemberRegistryPage.tsx#L14), remove the `usePrefetchVehicleDetail` import (`L14`), hook invocation (`L122`), and `onRowMouseEnter={(vehicle) => prefetchVehicleDetail(vehicle.id)}` prop (`L317`).
  2. Before deleting `usePrefetchVehicleDetail` itself ([useVehiclesProjected.ts:67-83](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/hooks/useVehiclesProjected.ts#L67-L83)) or `fetchVehicleResourceById` ([vehicles-projected.api.ts:506-511](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/api/vehicles-projected.api.ts#L506-L511)), verify no other components or tests import them (`debloat.md` code search showed `TqmsMemberRegistryPage.tsx` as the only caller).
- **Expected Impact:** **0** calls (`-315 ms / -640 B`) on every hovered or clicked row in `TQMS सदस्य सूची`.

---

## 3. Phase B — Frontend Changes Coordinated With Backend Recommendations

### FE-B1: Switch `fetchReceiptsByVehicle()` to New `GET /api/v1/bills/by-vehicle` *(Decision #5.1 / `BE-P0-3`)*
- **Current Behavior:** [bill-resource.api.ts:713-768](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/api/bill-resource.api.ts#L713-L768) runs `Promise.all` firing simultaneous `search/BillResource/vehicleNumber/.../50` and `search/BillResource/id/.../50`.
- **Frontend Changes:**
  1. Add `byVehicle` endpoint helper under `endpoints.bills` in [lib/api/endpoints.ts:151-161](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/lib/api/endpoints.ts#L151-L161):
     `byVehicle: (params: QueryParamsRecord) => \`bills/by-vehicle${buildQueryString(params)}\``
  2. Update `fetchReceiptsByVehicle()` ([bill-resource.api.ts:713-768](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/api/bill-resource.api.ts#L713-L768)) to call `endpoints.bills.byVehicle({ vehicleNumber, vehicleId, altVehicleNumbers, altVehicleIds, limit: 50 })` first.
  3. On `404` / `405` / `501` (`isApiError(error)`), gracefully fall back to the legacy dual search so frontend deployment works both before and after `BE-P0-3` rolls out.

---

### FE-B2: Eliminate `GET /read/VehicleResource/{id}` (`265 ms`) for Management Tags *(Decision #5.2 / `BE-P0-2`)*
- **Live Verification Evidence Collected So Far:**
  - Live `POST /tqms/search` for `"Ga Pra-12-12-GHA-1225"` returned `Data.cache_results[0].metadata` directly (`decodedBytes: 978`), showing backend `cache_results` projects `metadata`.
  - Live `GET /read/VehicleResource/7426` (`GA-12-GA-12`) and `search/VehicleResource/isBlacklisted/true/all` (`id: 7433`) showed `external_content` contained only `{"createdTime": "..."}` (no tags stored there), and [reconciliation-helpers.ts:450-476](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-helpers.ts#L450-L476) already populates `billingVehicle.resourceContent = cleanVehicleInnerContent(match.cacheRecord)`.
  - **Verification Scope:** No additional live `read/VehicleResource/all` browser sweep is planned; the runtime code will rely on the `BE-P0-2` guarantee (always project merged `metadata` in `cache_results[]`) combined with the safe `FE-B2` client fallback below when `resourceContent.metadata` is absent.
- **Exact Code Changes:**
  1. In [vehicle-resource.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/api/vehicle-resource.api.ts) (`readVehicleManagementTags` at `L581-588`), inspect `vehicle.resourceContent` first: if `vehicle.vehicleResourceId` / `vehicle.cacheId` is set AND `vehicle.resourceContent` came from a `VehicleResource` / `cache_results` snapshot (e.g. mark or verify `hasCacheMetadata` / `source === 'cache'` on `BillingVehicle.resourceContent` or check `isRecord(vehicle.resourceContent?.metadata)`), extract `managementTags` locally using `extractEditableVehicleTags` with **zero HTTP requests**!
  2. Keep `readVehicleTags(...)` HTTP fallback only when `vehicle.resourceContent` has no `cache_id`/`metadata` block (or on `MembersPage.tsx:394` row tag popover where full list doesn't include full `metadata`), and ensure `handleManagementTagChange` in [BillingHeader.tsx:144-162](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L144-L162) still reads fresh `readVehicleResource` on write if needed to avoid stale optimistic overwrites.

---

### FE-B3: Support `tqms/search` `cache_results`-Only Vehicles With Valid Bills *(Decision #6.2 / `BE-P0-2`)*
- **Current Behavior:** [tqms-vehicle-search.schema.ts:231-233](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/schemas/tqms-vehicle-search.schema.ts#L231-L233) immediately returns `[]` whenever `tqmsVehicles.length === 0`, discarding all `cache_results` even if the vehicle has valid billing history!
- **Coordinated Frontend Changes (Requires `BE-P0-2` contract):**
  1. **Schema & Parser (`tqms-vehicle-search.schema.ts`):**
     - Extend `tqmsVehicleSchema` (`L14-23`) and `TqmsVehicleSearchMatch` (`L27-32`) with:
       - `isInTqms: boolean` (`tqms_results` entries `true`, cache-only `false`)
       - `hasValidBill: boolean` (`has_valid_bill === true` and non-empty `valid_bill_resource_id`)
       - `validBillResourceId: string | null`
       - `validBillCount: number`
     - In `parseTqmsVehicleSearchMatches` (`L205-267`):
       - Build all `tqmsMatches` from `collections.tqmsRows` as today.
       - For any `collections.cacheRows` entry that is **NOT** paired to a `tqms_results` row: include it **ONLY IF** `cacheEntry.isInBilling && cacheEntry.hasValidBill && Boolean(cacheEntry.validBillResourceId)`! (Any cache-only entry without a valid bill stays dropped, and with `BE-P0-2` won't even be sent over the wire.)
       - Attach those valid-bill cache-only matches as `TqmsVehicleSearchMatch` with `tqmsVehicle: cache.vehicle` (or distinct `cacheVehicle` + flag `isInTqms: false`).
  2. **Search Combobox & Selection (`BillingHeader.tsx`):**
     - Visually distinguish cache-only valid-bill hits in the dropdown item subtitle so operators know live TQMS returned no match: e.g., `"TQMS मा भेटिएन · मान्य बिल अभिलेख उपलब्ध"` (instead of pretending it came from live TQMS).
     - In `handleSelect` (`L164-236`): when `!resolvedMatch.isInTqms && resolvedMatch.hasValidBill`, bypass any error expecting live `tqms_results` and proceed directly to `loadReceipts(...)` + `onSelectVehicle(...)` with an informational warning banner/toast noting the record was loaded from verified billing cache (`valid_bill_resource_id`) because it was not found in TQMS. When `matches` is empty, keep showing `"TQMS मा फेला परेन"`.
  3. **Reconciliation Safety (`reconciliation-helpers.ts:424-596`):**
     - Pass `isInTqms` / `hasValidBill` through `reconcileVehicleLookup()` so cache-only valid-bill vehicles do **not** run a bogus TQMS-vs-cache diff modal (since TQMS returned nothing to diff against) and instead return `MATCHED` with `billingVehicle` & `billingResource` built from `cacheRecord` — plus verify client-side from `options?.receipts` if `BE-P0-2` flags aren't present yet.

---

### FE-B4: Seamless Consumption of Projected `unpaid-list` Document Compliance *(Decision #8 / `BE-P0-1`)*
- Once `BE-P0-1` adds `compliance` (`{ insurance, bluebook, checkPass, routePermit }`) and `complianceStatus` onto `GET /api/v1/vehicles/compliance/arrears`:
  1. [vehicles-projected.api.ts:357-444](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/api/vehicles-projected.api.ts#L357-L444) **already parses** `row.compliance` / `row.documents`! Verify field aliases match (`ExpiryBs`/`expiryBs`, `Company`/`company`, `Route`/`route`, `StartBs`/`startBs`, `complianceStatus`).
  2. Add support for a `complianceHydrated?: boolean` (or `documentChecked?: boolean`) flag on normalized `ArrearsListRow`: in `hasSufficientDocumentCompliance()` ([arrears-table-helpers.ts:226-241](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/utils/arrears-table-helpers.ts#L226-L241)), return `true` when the backend marks the row as already checked (`complianceHydrated: true`), preventing `usePageTqmsCompliance` from fanning out `2×N` TQMS calls for vehicles that legitimately have no insurance/bluebook/routePermit document in TQMS!
  3. On `statusFilter` (`valid` / `expired` / `unknown`) in document views ([VehicleCompliancePage.tsx:271](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/compliance/components/VehicleCompliancePage.tsx#L271)), forward `complianceStatus` query param to the backend once `BE-P0-1` populates it server-side so status filtering applies across all 3,220 vehicles, not only the current 25 rows.

---

### FE-B5: Post-Bootstrap Cleanup (`BE-P1-1` & `BE-P2-2`)
1. Once `BE-P1-1` adds `address`, `phone`, `contactPerson`, `billingEntityIds`, and `allowManualReceiptAmountOverride` to `bootstrap.branches[]`, safely re-enable `bootstrap.branches` seeding for `administrationKeys.branches()` in `BootstrapProvider` (removing Stage-3 `BranchResource/all` in [VehicleBilling.tsx:83](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/VehicleBilling.tsx#L83) and `VehicleCompliancePage.tsx:240`).
2. Once `BE-P2-2` supports `?includeFilterOptions=false` on `GET /api/v1/bills/list`, pass `includeFilterOptions: page === 1 && !search && ...` on subsequent pagination/search calls in `ReceiptList`.

---

## 4. Implementation Ordering & Verification Checklist

1. **Wave 1 (Immediate PR — Frontend-Only Phase A):**
   - Implement `FE-P0-1`, `FE-P0-2`, `FE-P0-3` (with SMS redaction guard), `FE-P1-1`, `FE-P1-2`, `FE-P1-3`, `FE-P1-4`, `FE-P1-5`, `FE-P1-6`.
   - Update existing unit tests in `tests/` (bootstrap seeding, blacklist without N+1 follow-up, arrears placeholder guard, SMS lazy fetch on receipts, Settings write safety with redacted bootstrap SMS keys) and run `npm test` + `npm run build`.
2. **Wave 2 (Coordinated PR — After Backend `BE-P0-*` Deployment):**
   - Implement `FE-B1` (`bills/by-vehicle`), `FE-B2` (`cache_results` tag extraction), `FE-B3` (`is_in_tqms === false && has_valid_bill`), `FE-B4` (`complianceHydrated` + server status filtering), and `FE-B5`.
3. **Production Network Verification (`next build && next start` + Chrome DevTools):**
   - Confirm `/dashboard` cold load drops from **3 waves / `2,238.7 ms`** to **1–2 waves / `<900 ms`**.
   - Confirm `SettingResource/all` drops from **6× → 0** on operational SPA routes.
   - Confirm `unpaid-list` → `बीमा` drops from **53 calls / `11,936.3 ms`** → **1 call / `<500 ms`**.
   - Confirm `billing-new` vehicle search `"GA"` is **`<15 KB` gzipped**, 1-char search still works, unbilled cache-only plates report "not found on TQMS", and vehicle selection drops from **8 calls / `3,533.9 ms`** → **3–4 calls / `<1.2 s`** (retaining intentional `tqms/vehicle_details` + `tqms/vehicle_documents`).
