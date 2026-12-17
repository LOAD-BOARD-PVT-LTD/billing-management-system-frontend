# Frontend Vehicle Reconciliation & Fast Workflow Specification (`reconcillation_frontend.md`)

> [!IMPORTANT]
> **Zero Breaking Changes Guarantee:** All Phase 0 optimizations work immediately against the live `billingtestapi.lodbod.com` API without requiring any backend deployment. Phase 1 activates the single-round-trip V2 reconciliation endpoints behind `bootstrap.capabilities?.vehicleReconciliationV2` (with automatic fallback to Phase 0 if an environment returns `404`/`501`).

**Backend Counterpart:** [reconcillation_backend.md](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/reconcillation_backend.md)  
**Target UX & Latency Goal:** Cut post-TQMS-search transition time from **`~2–5+ seconds` (7–10 HTTP calls + full-table scan)** down to **`< 250–400 ms` (1 HTTP call in V2; 1–2 parallel calls in Phase 0)** with zero dropdown flicker and zero blocking cache storms.

---

## 1. Exact Root-Cause Latency & Architecture Audit (Verified in Code)

When a cashier searches and clicks a vehicle on `/dashboard/billing-new`, the frontend currently executes a deep sequential waterfall compounded by global zero-TTL React Query defaults:

| Step | Location | What Happens Today | Why It Slows Down Workflow / Breaks Invariants |
|---|---|---|---|
| **0** | [query-client.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/lib/query/query-client.ts#L12-L20) | Global `staleTime: 0`, `gcTime: 0` (`typeof window !== 'undefined'`), `refetchOnMount: 'always'` | Any unmounted query key is immediately garbage-collected (`0 ms` retention), forcing duplicate refetches across handoffs (`BillingHeader` → `BillingWorkspace`). |
| **1** | [useTqmsVehicleSearch.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleSearch.ts#L27-L29) | Clears `matches` to `[]` whenever `isDebouncing \|\| searchQuery.isFetching` | Dropdown flashes empty on every keystroke refinement instead of keeping previous matches visible. |
| **2** | [BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L162-L193) | Unconditionally calls `await searchTqmsVehicleMatches(vehicle.vehicleNumber)` **again** on dropdown click | Even though `searchMatch` was just fetched milliseconds earlier in `useTqmsVehicleSearch`, it pays an entire extra upstream TQMS round-trip (`+400–1200 ms`) sequentially before loading anything else. |
| **3** | [BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L204) | `await loadReceipts(...)` runs sequentially **before** `reconcileLookup` | Blocks `VehicleResource` inspection until `GET /bills/by-vehicle` completes; also passes `alternateTarget` key, preventing cache reuse in `useVehicleReceipts(selectedVehicle)`. |
| **4** | [vehicle-resource.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/api/vehicle-resource.api.ts#L280-L312) | `findVehicleResource` falls back to **`fetchAllResourceRows(endpoints.resources.vehicle)`** (`L299`) | Whenever `cacheRecord` is missing (e.g., new vehicle or uncached search match), the frontend searches by `VehicleId` → searches by `VehicleNumber` → **streams the ENTIRE `VehicleResource` table** just to find out the row doesn't exist! |
| **5** | [reconciliation-helpers.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-helpers.ts#L841-L1035) | Sequential fallback `loadFallbackReceipts`, live `readVehicleResource` (`L873` / `L1029`), + **hidden `PUT` writes (`L914`, `L987`)** during read lookup | Clicking a vehicle performs synchronous `PUT /update/VehicleResource/{id}` (auto-heal from `sessionStorage` or first-bill sync) before UI can render, and requires `VehicleResource:UPDATE` just to view a vehicle. |
| **6** | [useVehicleReconciliation.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/hooks/useVehicleReconciliation.ts#L59-L61) & [BillingWorkspace.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingWorkspace.tsx#L698) | `await invalidateVehicleReconciliationCaches(queryClient)` ([reconciliation-cache.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-cache.ts#L5-L15)) | Synchronously blocks UI transition while invalidating `billingKeys.all`, `memberKeys.all`, `vehicleResourceKeys.all`, and `vehicleHistoryKeys.all`! |
| **7** | [BillingWorkspace.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingWorkspace.tsx#L107-L129) & [BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L124) | Post-mount `useVehicleReceipts`, `useTqmsVehicleDetails` (`vehicle_details` + `vehicle_documents`), `readVehicleManagementTags` | Because of `gcTime: 0` & key differences, `useVehicleReceipts` fires a **duplicate** `GET /bills/by-vehicle` right after `setSelectedVehicle`, plus `readVehicleTags` if cached metadata lacks tags. |
| **8** | [reconciliation-decision.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-decision.ts#L392-L434) | Non-atomic 2-write commit (`PUT /update/VehicleResource/{id}` + `POST /vehicles/history/record`) + memory-only `checkpointsRef` + `sessionStorage` 5-min snapshots | Split-brain hazard on partial failure; `reconciledSnapshots` lost across browsers/tabs/5 min; `{ ...liveInner, ...inputInner }` at `L361-L363` overwrites concurrent SMS/tag/blacklist updates. |

---

## 2. Two-Phase Implementation Blueprint (Zero Breaking Changes)

### Phase 0: Immediate Frontend Optimizations (Works Today on Current Backend)

Can be shipped **immediately** in the Next.js codebase without waiting for backend V2 APIs, while remaining 100% compatible with current `billingtestapi.lodbod.com` contracts:

1. **Stop Re-Calling `POST /tqms/search` When Selecting From Dropdown ([BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L162-L193))**
   - When `handleSelect(vehicle, searchMatch)` receives a valid `searchMatch` (selected directly from the combobox within the last `30s`), **use `searchMatch` directly** instead of making a second `searchTqmsVehicleMatches(vehicle.vehicleNumber)` network call.
   - Retain `searchTqmsVehicleMatches` **only** when the user manually clicks the Search icon / presses Enter without a preloaded `searchMatch`, or if the preloaded match is older than `30s`.
   - **Savings:** Eliminates 1 full upstream TQMS round-trip (`-400` to `-1200 ms`) on every single selection.

2. **Prevent Full-Table `fetchAllResourceRows` Scan During Billing Lookup ([vehicle-resource.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/api/vehicle-resource.api.ts#L297-L311))**
   - Add an option `allowFullScan?: boolean` (default `true` for admin repair tools, **`false`** during interactive billing lookup in `reconcileVehicleLookup`).
   - Rationale: In `reconcileVehicleLookup`, we have already queried `tqms/search` (which returns `cache_results`), plus `search/VehicleResource/VehicleId/{id}/20` and `search/VehicleResource/VehicleNumber/{num}/20`. If all three return empty, downloading the entire tenant's `VehicleResource` stream (`fetchAllResourceRows` at `L299`) adds seconds of latency only to discover the vehicle is new.
   - **Savings:** Eliminates multi-second full-tenant stream scans on new or uncached vehicles.

3. **Run `loadReceipts` and `VehicleResource` Lookup in Parallel + Seed React Query Cache ([BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx#L204-L213) & [use-receipts.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/hooks/use-receipts.ts#L85-L137))**
   - Start `loadReceipts(...)` and `reconcileVehicleLookup(...)` concurrently or pass a lazy/parallelized receipts promise into `reconcileVehicleLookup` so `GET /bills/by-vehicle` and `GET /read/VehicleResource/{id}` (when `cacheRecord` differs) execute in **`Promise.all`** rather than back-to-back.
   - In `useVehicleReceipts`:
     - Configure per-query `staleTime: 30_000` and `gcTime: 5 * 60_000` (overriding the global `gcTime: 0` ONLY on vehicle-scoped lookup queries where explicit invalidation already handles mutations).
     - After `ensureRecordsForVehicle` resolves, call `queryClient.setQueryData(receiptsKeys.byVehicle(targetNumber, targetId), mergedReceipts)` so mounting `<BillingWorkspace />` with `selectedVehicle` reads warm cache in **`0 ms`** instead of firing a duplicate `GET /bills/by-vehicle`!

4. **Make Cache Invalidations Non-Blocking & Narrowly Scoped ([reconciliation-cache.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-cache.ts), [useVehicleReconciliation.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/hooks/useVehicleReconciliation.ts#L59-L61), [BillingWorkspace.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingWorkspace.tsx#L698))**
   - Do **not** `await invalidateVehicleReconciliationCaches(queryClient)` before calling `setSelectedVehicle(updatedVehicle)` / `setReconciliationData(null)`!
   - Update React state & `queryClient.setQueryData` **synchronously**, show the billing workspace immediately (`0 ms` UI transition), and fire targeted background invalidations (`refetchType: 'active'`) without awaiting them.
   - Stop invalidating `billingKeys.all` globally when only a single vehicle's `VehicleResource` changed — `billingKeys.all` forces unnecessary refetches of unrelated cached queries. Invalidate only `['billing', 'tqms-vehicle-search']`, `vehicleResourceKeys.all`, and `vehicleHistoryKeys.all` asynchronously (`void`, non-blocking).

5. **Keep Dropdown Results Smooth While Typing ([useTqmsVehicleSearch.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleSearch.ts#L22-L36))**
   - Add `placeholderData: keepPreviousData`, `staleTime: 20_000`, `gcTime: 120_000` on `useTqmsVehicleSearch`, and remove `!searchQuery.isFetching` blanking at `L27` (show subtle spinner in input while keeping current matches interactive).
   - Reduce `DEBOUNCE_MS` from `250` to `180` for crisp interactive responsiveness.

---

### Phase 1: Single-Round-Trip V2 Reconciliation Flow (Once Backend Deploys `reconcillation_backend.md` Phase 2)

Activated cleanly when `bootstrap?.capabilities?.vehicleReconciliationV2 === true` (with automatic fallback to Phase 0 if `evaluate`/`commit` returns `404` or `501` — zero risk of breakage during mixed deployments):

```mermaid
sequenceDiagram
    participant U as Operator
    participant BH as BillingHeader / Workspace
    participant API as Backend (billingtestapi.lodbod.com)

    U->>BH: Types vehicle number
    BH->>API: POST /api/v1/tqms/search (only 1 search call)
    API-->>BH: tqms_results + cache hints
    U->>BH: Clicks vehicle match
    BH->>API: POST /api/v1/vehicles/reconcile/evaluate (with tqmsSnapshot)
    API-->>BH: status, vehicleUid, version, diffs[], billingVehicle, receipts[], tags, smsPhone, blacklist, similarCandidates[], routePermit?
    alt status === NEW_VEHICLE or MATCHED
        BH->>BH: Seed receipts/tags/smsPhone/details cache (0 extra HTTP calls)
        BH-->>U: Interactive BillingCheckoutPanel (< 250ms total!)
    else status === RECONCILIATION_REQUIRED
        BH-->>U: VehicleReconciliationView (with server diffs & version)
        U->>BH: Confirms UPDATE_TQMS or KEEP_BILLING
        BH->>API: POST /api/v1/vehicles/reconcile/commit (expectedVersion + Idempotency-Key)
        API-->>BH: 200 OK (atomic VehicleResource + History + Audit + new version)
        BH-->>U: Instant transition to BillingCheckoutPanel
    else status === IDENTITY_LINK_REQUIRED
        BH-->>U: SamePhysicalVehicleDialog
        U->>BH: Same or Different vehicle
        BH->>API: POST /api/v1/vehicles/identity/link or /mark-distinct
    end
```

#### Core V2 Behavioral Shifts in Frontend
1. **1-Call Evaluation (`POST /api/v1/vehicles/reconcile/evaluate`):**
   - Pass `{ vehicleNumber, tqmsVehicleId, tqmsSnapshot: resolvedMatch.tqmsVehicle.resourceContent, tqmsSnapshotFetchedAt, includeReceipts: true, includeSimilarCandidates: true, includeRouteDetails: true }`.
   - From the single response, immediately hydrate:
     - `receipts` → `queryClient.setQueryData(receiptsKeys.byVehicle(...), response.receipts)`
     - `managementTags` & `smsPhone` → passed directly on `BillingVehicle`, eliminating the extra `readVehicleManagementTags` call in `BillingHeader.tsx:124` on mount!
     - `routePermit` (when present) → pre-seeds `tqmsVehicleDetails` cache!
     - `blacklist` & `similarCandidates` → eliminates client-side `matchesBlacklistRecord` fallback ambiguity and drives `SamePhysicalVehicleDialog` for *both* blacklisted and non-blacklisted physical matches.
2. **1-Call Atomic Commit (`POST /api/v1/vehicles/reconcile/commit`):**
   - Generate one `idempotencyKey = crypto.randomUUID()` per form submission (reused automatically if user retries the exact same submission after a transient network error).
   - Send `expectedVersion` from `evaluate`.
   - **On `409 CONFLICT`:** Show non-destructive banner ("अर्को प्रयोगकर्ताले यो सवारी विवरण अद्यावधिक गर्नुभएको छ — नवीनतम विवरण लोड गरियो"), automatically replace `reconciliationData` with `error.latestEvaluation` from the server response, and let the operator re-confirm with zero data loss!
   - **On `403 FORBIDDEN`:** Surface server `missingPermissions` cleanly in Nepali (matching `VehicleReconciliationView` existing RBAC UX).
3. **1-Call Identity Linking & Persisted Distinct Check (`SamePhysicalVehicleDialog`):**
   - Replace two-step `linkPhysicalVehicleIdentity` (`PUT` + `POST history`) with `POST /api/v1/vehicles/identity/link`.
   - Clicking "छुट्टै सवारी हो (Different Vehicle)" calls `POST /api/v1/vehicles/identity/mark-distinct` so the decision persists in DB for all operators across refreshes.
4. **Targeted `PATCH` Calls for Header Quick Actions:**
   - Update `useUpdateBillingVehiclePhone`, `useUpdateBillingVehicleManagementTags`, displacement, and blacklist actions to call `PATCH /api/v1/vehicles/{id}/sms-phone`, `/tags`, `/displacement`, `/blacklist` when V2 is enabled (falling back to legacy `PUT` otherwise), passing `expectedVersion` to prevent lost updates.
5. **Safe Removal of Legacy Hacks (Post-V2 Rollout Stabilization):**
   - Retire `sessionStorage` rollback snapshots (`RECONCILED_SNAPSHOT_STORAGE_KEY`, `reconciledSnapshotsByCacheId`, `getReconciledOwnersRollbackSnapshot`, `mergeReconciledOwnersOntoResource`).
   - Retire hidden lookup-time `PUT` mutations (`prepareFirstBillCacheSyncPayload` in `reconcileVehicleLookup`).
   - Retire client-side `VUID-` synthesis (`resolveStableVehicleUid`), synthetic `buildBillingVehicleFromLatestBill`, client `checkpointsRef` split-brain tracking, and dead `CREATE_NEW_MEMBER` payload branch.

---

## 3. Exact File-by-File Implementation Plan

### New Files (V2 Modular Layer)
1. [features/reconciliation/schemas/reconciliation-v2.schema.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/schemas/reconciliation-v2.schema.ts)
   - Zod schemas for `EvaluateReconciliationResponse`, `CommitReconciliationRequest`/`Response`, `Conflict409Payload`, `SimilarCandidate`.
2. [features/reconciliation/api/reconciliation-v2.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/api/reconciliation-v2.api.ts)
   - Typed wrappers for `evaluateVehicleReconciliation`, `commitVehicleReconciliation` (with `Idempotency-Key`), plus `404`/`501` capability detection helper (`isV2UnsupportedError`).
3. [features/vehicle/identity/api/vehicle-identity.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/vehicle/identity/api/vehicle-identity.api.ts)
   - Typed wrappers for `linkVehicleIdentityV2` and `markVehicleDistinctV2` (with automatic fallback to legacy `linkPhysicalVehicleIdentity` on `404`/`501`).

### Modified Files (Phase 0 + Phase 1)
| File | Phase 0 Changes (Immediate) | Phase 1 Changes (V2 Enabled) |
|---|---|---|
| [endpoints.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/lib/api/endpoints.ts) | — | Add `vehicles.reconcileEvaluate`, `vehicles.reconcileCommit`, `vehicles.identityLink`, `vehicles.identityMarkDistinct`, and `vehicles.patchSmsPhone` / `patchTags` / `patchDisplacement` / `patchBlacklist` / `patchAttachments`. |
| [bootstrap.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/bootstrap/api/bootstrap.api.ts) | — | Parse optional `capabilities.vehicleReconciliationV2?: boolean` cleanly (defaults `false` when omitted). |
| [useTqmsVehicleSearch.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/hooks/useTqmsVehicleSearch.ts) | Add `placeholderData: keepPreviousData`, `staleTime: 20_000`, `gcTime: 120_000`, `DEBOUNCE_MS = 180`; stop wiping `matches` while fetching; attach `fetchedAt` timestamp to search result. | Consume additive `reconciliationHint` / `vehicleUid` if returned in `cache_results`. |
| [BillingHeader.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingHeader.tsx) | Skip duplicate `searchTqmsVehicleMatches` when fresh `searchMatch` was selected; parallelize `loadReceipts` + `reconcileLookup`; pre-hydrate `managementTags` from selected resource when already present. | When V2 active: skip separate `loadReceipts` + `reconcileLookup` and issue **single** `evaluateVehicleReconciliation(...)` call, seeding React Query caches from the unified response. |
| [vehicle-resource.api.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/api/vehicle-resource.api.ts) | Add `allowFullScan` option (pass `false` from billing reconciliation lookup so new/uncached vehicles never trigger `fetchAllResourceRows` at `L299`). | Prefer `PATCH /vehicles/{id}/*` for SMS phone, tags, displacement, blacklist, attachments when V2 enabled (fallback to legacy `PUT` on `404`/`501`). |
| [use-receipts.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/receipts/hooks/use-receipts.ts) | Set `staleTime: 30_000`, `gcTime: 300_000` on `useVehicleReceipts`; write fetched result into `receiptsKeys.byVehicle(targetNumber, targetId)` so mounting `<BillingWorkspace />` doesn't re-fetch. | Hydrate directly from `evaluate` response `receipts[]` when present (`0 ms`). |
| [useVehicleReconciliation.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/hooks/useVehicleReconciliation.ts) | Remove `await` blocking cache invalidation inside `reconcileLookup` (`L59-L61`). | Route `reconcileLookup` → `evaluateVehicleReconciliation` and `applyDecision` → `commitVehicleReconciliation` (preserving `version` + `tqmsFingerprint` + `idempotencyKey`) behind capability check with automatic Phase 0 fallback. |
| [reconciliation-cache.ts](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/utils/reconciliation-cache.ts) | Narrow invalidations (`tqms-vehicle-search`, `vehicleResourceKeys.all`, `vehicleHistoryKeys.all` with `refetchType: 'active'`); never block UI await on full invalidation storm. | Keep targeted `setQueryData` / scoped invalidation. |
| [BillingWorkspace.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/billing/components/create-bill/BillingWorkspace.tsx) | Non-blocking cache invalidation in `handleReconciliationConfirm` (`L698`); seed `receipts` & vehicle details smoothly; pass `vehicleUid` when available on `createBill`. | Track `expectedVersion`, `tqmsFingerprint`, `vehicleUid` in `reconciliationData`; wire `SamePhysicalVehicleDialog` to `linkVehicleIdentityV2` / `markVehicleDistinctV2`; skip `restoreVehicleResourceIfMissing` for V2 `NEW_VEHICLE` (backend creates `VehicleResource` atomically in `bills/create`). |
| [VehicleReconciliationView.tsx](file:///c:/Users/Asus/Desktop/Dipin%20Mainali/Billing-Frontend/frontend/features/reconciliation/components/VehicleReconciliationView.tsx) | — | Add clean `409 Conflict` refresh banner ("डेटा अद्यावधिक भयो — कृपया नयाँ फरक जाँच गरी पुनः पुष्टि गर्नुहोस्") and keyboard `Enter` focus flow on actions. |

---

## 4. Latency & Network Request Budget Comparison

| User Scenario | Current Behavior | Phase 0 (Frontend-Only, Live Today) | Phase 1 (Full V2 Backend + Frontend) |
|---|---|---|---|
| **Returning Vehicle (Matched, No Diff)** | **6–9 HTTP calls** (`tqms/search` ×2 + `bills/by-vehicle` ×2 + `search/VehicleResource` + optional `read/all` + `tqms/vehicle_details` + `vehicle_documents`) · `~1.8–4.5s` | **3–4 calls** (`tqms/search` ×1 + parallel `bills/by-vehicle` & cache/resource check + background `vehicle_details`) · `~0.5–1.1s` | **1 call on click** (`POST /vehicles/reconcile/evaluate` using search `tqmsSnapshot`) · **`~120–250 ms`** |
| **Brand-New / Uncached Vehicle** | **6–8 HTTP calls** + **full-table `streams/read/VehicleResource`** (`read/all`) + lookup `PUT` · `~2.5–6.0s+` | **2–3 parallel calls** (`bills/by-vehicle` + indexed `VehicleId`/`VehicleNumber` check, **NO** `fetchAllResourceRows` scan) · `~0.4–0.9s` | **1 call** (`evaluate` returns `NEW_VEHICLE`, zero DB write on lookup, atomic profile creation in `bills/create`) · **`~100–220 ms`** |
| **Returning Vehicle With Diff (Open Modal)** | **5–8 sequential calls** + possible silent `sessionStorage` `PUT` · `~1.5–3.5s` | **2–3 parallel calls** · `~0.5–1.0s` | **1 call** (`evaluate` returns server-computed `diffs`, `version`, `receipts`, permissions) · **`~120–250 ms`** |
| **Confirm Reconciliation (`UPDATE_TQMS` / `KEEP_BILLING`)** | **3 sequential writes/reads** (`read` + `PUT` + `POST history`) + **blocking** `await invalidateVehicleReconciliationCaches` (`~1.5–3.0s` freeze) | **2–3 calls** + **0 ms UI transition** (non-blocking scoped invalidation) · `~0.4–0.8s` | **1 atomic call** (`POST /vehicles/reconcile/commit` + instant workspace transition) · **`~120–250 ms`** |
| **SMS Phone / Management Tag Update** | `GET readVehicleResource` (with fallback full scan) + full-doc `PUT` + global `billingKeys.all` refetch | Single-vehicle update + scoped invalidation | **1 atomic `PATCH` call** (`/sms-phone` or `/tags`, never races with reconciliation) · **`~80–150 ms`** |

---

## 5. UX Micro-Optimizations for Instant Billing Feel

1. **Zero-Blank Combobox Refinement:** Using `keepPreviousData` in `useTqmsVehicleSearch` stops the dropdown from disappearing and popping back while the cashier types the trailing digits of a plate.
2. **Inline Transition Instead of Full-Screen Stall:** Show an inline spinner directly on the selected row / header bar during the `~150–300 ms` evaluation rather than resetting or flashing the workspace layout.
3. **Optional Hover / Keyboard-Highlight Prefetch (`evaluate` Warmup):** Only after V2 `evaluate` (strictly **read-only**, zero side effects!) is live, hovering or arrow-key highlighting a single vehicle in the dropdown for `> 150 ms` can optionally prefetch `evaluate` into React Query cache so clicking Enter/mouse feels **`< 50 ms` instantaneous**. *(Never enable prefetch in Phase 0 because legacy lookup performs writes!)*
4. **Preventing Double-Submits Cleanly:** Keep `isApplyingRef` guard plus stable `idempotencyKey` per reconciliation attempt (resetting only when `diffs`, `tqmsFingerprint`, or decision payload changes).

---

## 6. Verification & Regression Test Matrix (Before Merging Each Phase)

### Automated Unit & Integration Tests (`vitest`)
1. **Phase 0:**
   - `BillingHeader` uses preloaded `searchMatch` when fresh (`< 30s`) without calling `searchTqmsVehicleMatches` a second time, and still calls it when user manually submits search text via the Search button.
   - `reconcileVehicleLookup` sets `allowFullScan: false` and never invokes `fetchAllResourceRows` when `search/VehicleResource` returns 0 matches.
   - `useVehicleReceipts` serves warm cache after `ensureRecordsForVehicle` without triggering an immediate duplicate `GET /bills/by-vehicle`.
   - `applyDecision` + `handleReconciliationConfirm` transitions to Billing Workspace immediately without waiting on global refetches.
2. **Phase 1 (V2 + Fallback):**
   - When `bootstrap.capabilities.vehicleReconciliationV2 === false` OR V2 endpoint returns `404`/`501`, frontend falls back transparently to Phase 0 with zero user-facing errors.
   - When V2 `commit` returns `409 Conflict` with `latestEvaluation`, UI stays on `VehicleReconciliationView`, shows conflict notice, and updates `diffs` + `expectedVersion` cleanly.
   - When V2 `commit` returns `403 Forbidden`, displays Nepali permission error without mutating local `selectedVehicle`.

### Live Browser End-to-End Scenarios (Chrome DevTools Verification)
1. **Speed & Request Count Check:** Search an existing vehicle and a brand-new vehicle on `/dashboard/billing-new`; inspect Network tab to verify **no duplicate `tqms/search`**, **no `streams/read/VehicleResource` full-table download**, and single-call hydration in V2.
2. **`KEEP_BILLING` Non-Loop Check (V2):** Confirm `पुरानो बिलिङ कायम`, re-search the exact same vehicle again, and confirm it opens Billing Checkout directly without re-prompting until TQMS data actually changes.
3. **Multi-Sangh Isolation:** Vehicle with differing `SanghBranch` values in TQMS vs billing opens straight into checkout with zero false reconciliation dialog.
4. **Multi-Owner & Name Correction vs. Transfer:** Vehicle with `> 1` owner triggers `OwnerChangeDecision` cleanly, persists `NAME_CORRECTION` vs `OWNERSHIP_TRANSFER`, and then opens `VehicleOwnerSelectDialog` if multiple धनी exist.
5. **Plate Change Permission Gate:** Standard user without `VehicleResource:CONFIRM_NUMBER_CHANGE` sees clear block in UI AND receives `403` if attempted; Admin confirms plate change cleanly and historical bills remain visible in `सदस्यता विवरण`.
6. **Concurrent Tag/SMS Edit + Reconcile:** Edit SMS phone or `स्वयम्/संघ` tag via `PATCH`, confirm reconciliation `409` refresh handles version bump cleanly without losing SMS phone or tags.
