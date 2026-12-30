# Frontend Fix Specification 

**Frontend Repository:** `/home/anish-poudel/Desktop/billing/billing-management-system-frontend` (`HEAD 476dde2` — freshly cloned from GitHub `LOAD-BOARD-PVT-LTD/billing-management-system-frontend`, `main`)  
**Backend Reference:** `/home/anish-poudel/Desktop/billing/v1` (`HEAD d21450c` — local, untouched; NOT pulled)  
**ClickUp Workspace:** Nistha Shrestha's Workspace (`1100320000029844`, Space `Internal Billing System`)  
**Total Tasks Audited:** **117** (`49 to do`, `2 in progress`, `20 done`, `46 complete`)  
**Frontend Fixes Defined:** **33** consolidated minimal changes (`FE-01`–`FE-33`)  
**Backend Counterpart:** [backend-fix.md](file:///home/anish-poudel/Desktop/billing/backend-fix.md)

> **Design Rules Applied:** Single concrete minimal change per defect (no options or alternatives). Intended functionality takes priority while preserving performance (removing duplicate refetches, restoring SSR hydration, and avoiding full-dataset client fallbacks).

---

## Conflict Resolutions Applied (Confirmed Decisions)

| ID | Conflicting Tasks | Applied Decision |
|---|---|---|
| **C1** | [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) vs [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) vs [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) | Default `User`/`Operator` grants `BillResource: [CREATE, READ, PRINT, REPRINT]` and `ReportResource: [READ, EXPORT]`. On tenant-scoped **bill-read routes** (`/api/v1/bills/list`, `/api/v1/bills/by-vehicle`, `/api/v1/read/BillResource/*`, `/api/v1/read_all/BillResource`, `/api/v1/search/BillResource/*`, `/api/v1/streams/*/BillResource/*`, `/api/v1/bills/logs*` — **explicitly excluding `/api/integrations/lodbod/*`**), default `User` reads **ALL branches within the user's tenant scope** unless an Admin explicitly restricts `branchScope` via per-user override. Bill `CREATE`, Reports, and any permitted bill mutations remain locked to `OWN_BRANCH`; `z8qgvck4eq` blocks editing/cancelling other users'/Admin receipts; explicit `ALL_BRANCHES` view-only overrides strip edit/cancel/delete/SMS. |
| **C2** | [Reason Field Not Mandatory When Displacing a Vehicle (सवारी विस्थापित)](https://app.clickup.com/1100320000029844/t/z8qgvcnfnj) (Description vs Comment 1) | Displacement reason field is **optional** (NOT mandatory; defaults to `'प्रयोगकर्ताद्वारा विस्थापित'` when blank) across both `/dashboard/members` and `/dashboard/vehicle-information`. |
| **C3** | [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) vs [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) | Keep `सबै मिति` date-preset dropdown (locking `देखि मिति`/`सम्म मिति` unless `आफैं छान्ने`) on billing tabs (`सदस्यता`, `कहिले बिल नतिरेको`, `तिरेको तर म्याद सकिएको`, `मासिक तिरेको`), and remove `सबै मिति` with directly editable `देखि मिति`/`सम्म मिति` on document tabs (`जाँचपास`, `रुट परमिट`, `ब्लुबुक`, `बीमा`). |
| **C4** | [Total Amount Misaligned in Rasid haru Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjm8f) (Description vs Comment 3) | Remove ONLY the duplicate misaligned `कुल रकम` summary footer bar (`features/receipts/utils/receipt-export.ts:223`), keeping the `कुल रकम` column and its column-aligned `जम्मा` total row. |
| **C5** | [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) vs [Missing filter in the Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcjnpy) | Keep Mahasangh Report `आम्दानी शीर्षक` dropdown restricted to `मासिक तिरेको नियम` / `सदस्यता नविकरण शुल्क` (preserving `z8qgvcjnpy`); fix only the broken branch ID expansion, UTC `paidAt` date shift, and pinned default `fiscalYear`. |
| **C6** | [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) vs [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) | Treat distinct TQMS `VehicleId`s as separate vehicles: a new vehicle reusing old plate A shows 0 old bills; renamed vehicle B keeps its full A+B chain; searching an un-reused old plate A still shows all 4 bills. |

> Note: [Fiscal Year changed in Bill](https://app.clickup.com/1100320000029844/t/z8qgvckbwq) (`complete`) was intentionally superseded by [देखि मिति and सम्म मिति Should Automatically Update When Changing Fiscal Year](https://app.clickup.com/1100320000029844/t/z8qgvcncqj) (`END_OF_MONTH`/`END_OF_FISCAL_YEAR` auto end-dates) and requires no rollback.

---

## Actionable Frontend Fixes (`FE-01` – `FE-33`)

### `FE-01` — Reject mismatched `VehicleId` during plate-based matching and union indexing (C6)
- **Tasks Solved:** [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) (`to do`), [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) (`done`)
- **Affected Routes:** `/dashboard/billing-new`, `/dashboard/receipts`
- **Verified Root Cause:**
  - `features/billing/components/membership/MembershipHistory.tsx:62-79` (`directlyMatchesVehicle`) and `features/reconciliation/utils/reconciliation-history.ts:35-44, 57-66` (`getRelatedMembershipBills`, `hasVehicleBillingHistory`) fall through to plate matching when `normalizedTargetId` and `normalizedBillVehicleId` are both non-empty and disagree.
  - `features/receipts/utils/receipt-search.ts:416-423` (`buildLinkedVehiclePlateIndex`) unions receipts by bare `plate:${currentPlate}` / `plate:${linked}`, merging distinct vehicles that reused the same plate.
- **Minimal Required Change:**
  1. Add `if (normalizedTargetId && normalizedBillVehicleId && normalizedTargetId !== normalizedBillVehicleId) return false;` before plate fallback in `MembershipHistory.tsx:68` and `reconciliation-history.ts:40, 62` (paired with `BE-01`, `BE-02`).
  2. In `features/receipts/utils/receipt-search.ts:416-423`, key plate union buckets by `plate:${vid || 'no-vid'}:${plate}` when a receipt carries a non-empty `vehicleId` (preserving `uid:${uid}` / `vehicleId` union across same-vehicle renames).
- **Optimization Note:** Eliminates cross-vehicle receipt expansion in O(1) map lookup.

---

### `FE-02` — Pass `activeSanghBranch` into billing summary validation and align `bootstrapBranchId` fallback
- **Tasks Solved:** [Sabari Vetena when sthaniya is added](https://app.clickup.com/1100320000029844/t/z8qgvcn88d) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/utils/compute-workspace-billing-summary.ts:252-272` calls `getBillValidationMessages(...)` without `activeSanghBranch` (while `BillingWorkspace.tsx:644-662` passes it on submit), leaving Save enabled when sthaniya validation will fail. `features/billing/hooks/useCreateBill.ts:61` checks raw `user?.branchId` instead of `BillingWorkspace.tsx:237`'s `bootstrapBranchId` fallback.
- **Minimal Required Change:** Pass `activeSanghBranch` from `BillingWorkspace.tsx:1135` into `computeWorkspaceBillingSummary` (`compute-workspace-billing-summary.ts:252`) and align `useCreateBill.ts:61` to use the `bootstrapBranchId` fallback.
- **Optimization Note:** No additional requests; prevents failed bill-submit round-trips.

---

### `FE-03` — Wait for `existingBills` to load before opening `VehicleOwnerSelectDialog`
- **Tasks Solved:** [Inconsistent Vehicle Reconciliation Display for Vehicles with Three Owners](https://app.clickup.com/1100320000029844/t/z8qgvcnfd7) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/components/create-bill/BillingWorkspace.tsx:449` calls `triggerOwnerSafeguardIfNeeded(vehicle)` synchronously on vehicle select while `existingBills` is still `[]` (loading hasn't finished), so `resolveConfirmedOwnerIndex(vehicle, [])` returns `null` and always pops up `<VehicleOwnerSelectDialog mode="initial" />`. `resolveConfirmedOwnerIndex` (`line 352`) also uses `receipts.find(...)` without sorting newest-first.
- **Minimal Required Change:** In `BillingWorkspace.tsx:365-404, 449`, do not open `ownerSelectDialog` while `isLoadingExistingBills` is `true`; run `triggerOwnerSafeguardIfNeeded` in the effect once `existingBills` finishes loading, sorting receipts newest-first before resolving and silently applying the last-billed owner index when matched.
- **Optimization Note:** Removes spurious modal mount/unmount flicker during bill creation.

---

### `FE-04` — Require actual name or non-empty `ownerId` divergence in `isOwnerIdentityReconciliationDiff`
- **Tasks Solved:** [Unnecessary Owner Detail Change Popup Displayed When Owner Name and TQMS ID Remain Unchanged](https://app.clickup.com/1100320000029844/t/z8qgvcp1x3) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/reconciliation/utils/reconciliation-helpers.ts:609-668` (`isOwnerIdentityReconciliationDiff`) returns `true` unconditionally at lines `614-623` for `sanchalak`, `ownerIdentity`, and `paperOwner` keys (and at `629-634` when `!billingVehicle || !tqmsVehicle`), even when `billingValue === tqmsValue` or only email/citizenship/missing legacy `ownerId` changed.
- **Minimal Required Change:** In `features/reconciliation/utils/reconciliation-helpers.ts:609-668`, for `ownerIdentity`, `sanchalak`, and `paperOwner` when `billingVehicle` and `tqmsVehicle` are supplied (or via `owners` array / `diff.billingValue` vs `diff.tqmsValue`), require actual normalized owner name divergence or non-empty differing `ownerId`s before returning `true` (returning `false` when names match and `ownerId` is missing on either side or equal, paired with `BE-06`).
- **Optimization Note:** Prevents unnecessary owner-decision dialog prompts on non-identity edits.

---

### `FE-05` — Fall back `resolvedVehicleTypeId` to `vehicle.vehicleType.trim()` when TQMS ID is absent
- **Tasks Solved:** [Vehicle Category Mapping Issue Occurs Sometimes](https://app.clickup.com/1100320000029844/t/z8qgvcn7fe) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/hooks/useVehicleCategoryMapping.ts:71` leaves `resolvedVehicleTypeId` empty when `vehicleTypeId` and `tqmsType?.id` are missing (due to stale `VehicleTypes` cache or unsynced tenant), blocking the user in `state = 'error'` with `TQMS ID भेटिएन`.
- **Minimal Required Change:** In `features/billing/hooks/useVehicleCategoryMapping.ts:71`, fall back `resolvedVehicleTypeId` to `vehicle.vehicleType.trim()` (when non-empty and not `'सवारी प्रकार उपलब्ध छैन'`), paired with `BE-07` (`vehicleCategoryId` / `vehicleCategoryName` on reconcile DTOs and `Cache-Control: private, no-cache` on `GET /api/v1/read_all/VehicleTypes`).
- **Optimization Note:** Unblocks mapping immediately without forcing a manual TQMS type sync.

---

### `FE-06` — Synthesize billing dropdown matches from `caches` when searching an old renamed plate
- **Tasks Solved:** [Updated Vehicle Number Not Displayed in Vehicle Dropdown for Billing](https://app.clickup.com/1100320000029844/t/z8qgvcpdec) (`done`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/schemas/tqms-vehicle-search.schema.ts:390-455` (`parseTqmsVehicleSearchMatches`) iterates only `parsedTqmsEntries`. When searching an old renamed plate, live TQMS returns `[]` while backend returns the vehicle inside `cache_results` (with `tqmsSnapshot.VehicleNumber` set to the new plate), causing the dropdown to display nothing.
- **Minimal Required Change:** In `features/billing/schemas/tqms-vehicle-search.schema.ts:390-455`, when `parsedTqmsEntries` is empty and `caches` is non-empty, synthesize dropdown matches from `caches` preferring `cache.tqmsSnapshot.VehicleNumber` and exposing `cache.vehicle.vehicleNumber` as `previousVehicleNumber`.
- **Optimization Note:** Uses the already-returned search payload with zero extra API calls.

---

### `FE-07` — Align SSR prefetch query key in `TqmsMemberRegistryPage` and tenant branch fallback
- **Tasks Solved:** [Vehicle data is not displaying in TQMS Sadasya Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcpd66) (`done`)
- **Affected Routes:** `/dashboard/tqms-member-registry`
- **Verified Root Cause:** `features/vehicle/tqms/components/TqmsMemberRegistryPage.tsx:107-122, 135` omits `status: 'ACTIVE'` and uses query key `[...vehicleResourceKeys.all, 'tqms-member-registry-projected', projectedParams]`, missing the SSR cache populated by `prefetchServerTqmsMemberRegistry` (`lib/api/server-fetch.ts:1145-1174`, `vehicleResourceKeys.projectedList(params)`), and calls `setForceLegacyFallback(true)` synchronously inside `useEffect`. Legacy fallback (`useTqmsMemberRegistry.ts:14-33`) filters by `SettingResource` branch instead of `TenantContext.sanghBranch`.
- **Minimal Required Change:** Update `TqmsMemberRegistryPage.tsx:107-122, 135` to set `status: 'ACTIVE'` in `projectedParams`, use `vehicleResourceKeys.projectedList(projectedParams)` matching `lib/api/server-fetch.ts:1145-1174`, and derive `shouldRunLegacy` directly from `isProjectedEmpty || projectedQuery.isError` without calling `setForceLegacyFallback(true)` in `useEffect` (paired with `BE-08`). In `useTqmsMemberRegistry.ts:14-33`, read `useOptionalTenantContext()?.sanghBranch?.trim()` first (`enabled: enabled && !tenantBranch` on `useTqmsSanghBranchFilter`).
- **Optimization Note:** Restores instant SSR hydration on initial page load.

---

### `FE-08` — Rename Samanya billing note field to `टिप्पणी` and suppress it on printed general bills
- **Tasks Solved:** [In samanya billing](https://app.clickup.com/1100320000029844/t/z8qgvcqpfa) (`to do`)
- **Affected Routes:** `/dashboard/billing-new` (Samanya tab), Receipt PDF preview/print
- **Verified Root Cause:** `features/billing/components/create-bill/GeneralBillingWorkspace.tsx:391-395` labels the note input `कैफियत` instead of `टिप्पणी`, and `features/receipts/services/receipt-pdf-generator.ts:765` prints `bill.content.note` in the `कैफियत:` row of generated Samanya receipts.
- **Minimal Required Change:** Rename label/placeholder to `टिप्पणी` / `टिप्पणी (ऐच्छिक)` in `GeneralBillingWorkspace.tsx:391-395`, and pass `isGeneralBill ? '' : bill.content.note` to `formatReceiptCombinedRemarks(...)` at `receipt-pdf-generator.ts:765` (paired with `BE-09`).
- **Optimization Note:** Keeps `note` stored on the bill resource while hiding it from general receipt PDFs.

---

### `FE-09` — Reset stale item/month selections when switching fiscal years in `BillingWorkspace`
- **Tasks Solved:** [देखि मिति and सम्म मिति Should Automatically Update When Changing Fiscal Year](https://app.clickup.com/1100320000029844/t/z8qgvcncqj) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/components/create-bill/BillingWorkspace.tsx:1243` passes `onFiscalYearChange={setSelectedFiscalYear}` directly without clearing `selectedItemIds`, `suppressedLinkedItemIds`, `itemOverrides`, or `billingMonths`, allowing stale prior-FY selections to bleed across fiscal years.
- **Minimal Required Change:** Replace `onFiscalYearChange={setSelectedFiscalYear}` at `BillingWorkspace.tsx:1243` with a handler that updates `selectedFiscalYear` and resets `selectedItemIds`, `suppressedLinkedItemIds`, `itemOverrides`, and `billingMonths` (to `1`).
- **Optimization Note:** Prevents invalid mixed-FY checkout calculations.

---

### `FE-10` — Use server-projected compliance endpoint for `paidExpired` and `monthlyPaid` views
- **Tasks Solved:** [जोडिएको शुल्क नियम,तिरेको तर म्याद सकिएको,मासिक तिरेको नियम Not Implemented](https://app.clickup.com/1100320000029844/t/z8qgvck2z0) (`to do`)
- **Affected Routes:** `/dashboard/arrears` (`बक्यौता / म्याद सूची`)
- **Verified Root Cause:** `features/vehicle/compliance/components/VehicleCompliancePage.tsx:296, 305-310, 334-338` gates the projected backend API with `!isRuleDrivenView` across `useVehicleComplianceProjectedList` `enabled` (`line 296`), `useProjected` (`line 305`), `shouldRunLegacy` (`lines 306-310`), and `isLoadingList` (`lines 334-338`), forcing full client-side fetches of all vehicles and all bills even though backend `GET /api/v1/vehicles/compliance/arrears` (`BE-26`) already evaluates `paidExpired` and `monthlyPaid` (paired with `BE-10` on `POST /api/v1/create/BillResource`).
- **Minimal Required Change:** Remove `!isRuleDrivenView` from `projectedQuery` `enabled` (`line 296`), `useProjected` (`line 305`), `shouldRunLegacy` (`lines 306-310`), and `isLoadingList` (`lines 334-338`) in `VehicleCompliancePage.tsx` (still honoring `listRuleDisabled` when rule settings are disabled).
- **Optimization Note:** Eliminates massive client-side vehicle/bill downloads and uses the canonical backend rule evaluator.

---

### `FE-11` — Preserve server-assigned `receiptNumber` across bill creation, PDF attachment, and receipt parsing
- **Tasks Solved:** [Receipt Number Mismatch in eSewa Payments](https://app.clickup.com/1100320000029844/t/z8qgvcn80f) (`to do`), [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) (`to do`), [Search filter in the रसिदहरू section](https://app.clickup.com/1100320000029844/t/z8qgvck3fw) (`to do`)
- **Affected Routes:** `/dashboard/billing-new`, `/dashboard/receipts`, `/dashboard/member-transaction-report`
- **Verified Root Cause:**
  - `features/billing/api/bill-resource.api.ts:154-159` overwrites `response.inner_content?.receiptNumber ?? response.receiptNumber` with `formatBranchReceiptNumber(content.branch.BranchCode, id)`, and `attachReceiptPdfToBill` (`lines 184-194`) omits `receiptNumber` on its follow-up `PUT`.
  - `features/receipts/api/bill-resource.api.ts:421-436` (`parseBillResource`, lines `432-434`) prefers `formatBranchReceiptNumber(BranchCode, id)` over `explicitReceiptNumber` whenever `BranchCode` is truthy, causing eSewa (`ONL-000xxx`) and counter bills (`0.1`) to mismatch `GET /api/v1/bills/list`.
- **Minimal Required Change:**
  1. Prefer `response.inner_content?.receiptNumber ?? response.receiptNumber` before falling back to `formatBranchReceiptNumber(content.branch.BranchCode, id)` in `features/billing/api/bill-resource.api.ts:154-159`, and include `...(bill.receiptNumber ? { receiptNumber: bill.receiptNumber } : {})` inside `attachReceiptPdfToBill` (`lines 184-194`, paired with `BE-16`).
  2. Invert lines `432-434` in `features/receipts/api/bill-resource.api.ts:421-436` to prefer `explicitReceiptNumber` first: `const receiptNumber = explicitReceiptNumber || (normalizedContent.branch.BranchCode ? formatBranchReceiptNumber(normalizedContent.branch.BranchCode, id) : id);` (paired with `BE-11`, `BE-15`, `BE-16`).
- **Optimization Note:** Guarantees consistent receipt numbers across UI tables, search, PDFs, and reports.

---

### `FE-12` — Format payment method as `भुक्तानी प्रकार (नगद)` on frontend PDF receipts
- **Tasks Solved:** [Cash Receipt Header Display Issue](https://app.clickup.com/1100320000029844/t/z8qgvckarn) (`to do`)
- **Affected Routes:** Receipt PDF preview/print
- **Verified Root Cause:** `features/receipts/services/receipt-pdf-generator.ts:236-246` (`formatReceiptCombinedRemarks`, called at `receipt-pdf-generator.ts:765` using `formatReceiptPaymentMethod` from `features/receipts/services/receipt-formatters.ts`) outputs `कैफियत: नगद` without the explicit `भुक्तानी प्रकार (नगद)` prefix.
- **Minimal Required Change:** Format the payment method segment inside `formatReceiptCombinedRemarks` (`features/receipts/services/receipt-pdf-generator.ts:236-246`) as `भुक्तानी प्रकार (${paymentLabel})` (e.g., `भुक्तानी प्रकार (नगद)`), paired with `BE-09`.
- **Optimization Note:** Pure formatter update; zero runtime cost.

---

### `FE-13` — Clear `0` on focus in remaining amount inputs
- **Tasks Solved:** [remove 0 -- when clicking the amount field](https://app.clickup.com/1100320000029844/t/z8qgvckbk7) (`done`)
- **Affected Routes:** `/dashboard/billing-rules`, `/dashboard/receipts` (repair view)
- **Verified Root Cause:** Billing creation rows already clear `0` on focus, but 3 inputs still omit `onFocus` zero-clear handling: `features/billing-rules/components/BillingRuleForm.tsx:756, 839`, `features/billing-rules/components/VehicleTypeRuleMatrix.tsx:661`, and `features/receipts/components/ReceiptRepairView.tsx:373`.
- **Minimal Required Change:** Reuse `getFocusedAmountDraft` (`features/billing/utils/amount-input.ts`) on `onFocus` (with `onBlur` normalizing empty back to `'0'`) in those 3 components.
- **Optimization Note:** Reuses existing helper without duplicating logic.

---

### `FE-14` — Scope `findValidityPeriodOverlaps` per shared `feeHeadId`
- **Tasks Solved:** [Unable to Generate Bills After Billing an Annual Fiscal Year-End Fee](https://app.clickup.com/1100320000029844/t/z8qgvcpd64) (`done`)
- **Affected Routes:** `/dashboard/billing-new`
- **Verified Root Cause:** `features/billing/utils/bill-validation.ts:132-200` (`findValidityPeriodOverlaps`) does not scope overlap checks by `feeHeadId`, so an existing periodic or legacy annual FY-end bill blocks unrelated fee headings for the same vehicle.
- **Minimal Required Change:** Scope `findValidityPeriodOverlaps` in `features/billing/utils/bill-validation.ts:132-200` by shared `feeHeadId` (matching backend `shares_fee_head` semantics).
- **Optimization Note:** Avoids false client-side checkout blocks across unrelated fee heads.

---

### `FE-15` — Fix Receipts list status normalization, Devanagari FY prefix stripping, server sort preservation, and export pagination
- **Tasks Solved:** [Fix Sorting and Filtering Issues in रसिदहरू Section](https://app.clickup.com/1100320000029844/t/z8qgvcqpd3) (`to do`), [Search filter in the रसिदहरू section](https://app.clickup.com/1100320000029844/t/z8qgvck3fw) (`to do`), [Total rasid number mismatch in rasidharu](https://app.clickup.com/1100320000029844/t/z8qgvck3h4) (`done`)
- **Affected Routes:** `/dashboard/receipts`
- **Verified Root Cause:**
  - `normalizeStatus` (`features/receipts/api/bills-list.api.ts:134-139`, `features/receipts/api/bill-resource.api.ts:138-143`) maps `VOID | DELETED | AMENDED | ROLLED_BACK` to `'PAID'`.
  - `normalizeReceiptApiSearchQuery` (`features/receipts/utils/receipt-search.ts:53`) uses `(?=[A-Za-z0-9])`, breaking Devanagari branch-code prefixes.
  - `ReceiptList.tsx:407-410` re-sorts server pages client-side (breaking global cross-page order), and `lines 686-733` run an Excel-only `shouldRunProjectedSearchFallback` re-fetch + redundant `canViewReceiptByScope` drop (causing UI vs Excel count mismatches).
  - `fetchAllBillsList` (`features/receipts/api/bills-list.api.ts:403-409`) stops early when parsed `pageData.rows.length < pageData.pageSize` (and `BillsListPage` exposes `total`, `page`, `pageSize` without relying on `totalPages`).
- **Minimal Required Change:**
  1. Map `VOID | DELETED | AMENDED | ROLLED_BACK` to `'CANCELLED'` in `bills-list.api.ts:134-139` and `bill-resource.api.ts:138-143`.
  2. Change lookahead to `(?=\S)` in `features/receipts/utils/receipt-search.ts:53`.
  3. In `ReceiptList.tsx:385, 407-410, 686-733`, bypass client-side `sortReceiptRecords` when `useProjectedList` is true, remove the Excel-only `shouldRunProjectedSearchFallback` re-fetch and redundant `canViewReceiptByScope` drop on server-enforced projected pages, and apply the same `status` filter consistently in UI and Excel export.
  4. In `fetchAllBillsList` (`bills-list.api.ts:403-409`), compute `totalPages = Math.ceil(pageData.total / Math.max(1, pageData.pageSize))` (preferring optional `pageData.totalPages` when present) and terminate when `collected.length >= pageData.total || page >= totalPages || added === 0` (removing the premature `pageData.rows.length < pageData.pageSize` check).
- **Optimization Note:** Eliminates redundant unfiltered re-fetches during Excel export.

---

### `FE-16` — Remove duplicate misaligned `कुल रकम` summary footer bar in Receipts Excel export (C4)
- **Tasks Solved:** [Total Amount Misaligned in Rasid haru Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjm8f) (`to do`)
- **Affected Routes:** `/dashboard/receipts` (Excel Export)
- **Verified Root Cause:** `features/receipts/utils/receipt-export.ts:216-226` appends `{ label: 'कुल रकम', value: \`रु ${formatCurrency(total)}\` }` inside `summaryFooter`, rendering a 50%/50% misaligned box below the already-aligned `जम्मा` `totalsRow` (`lines 196-214`).
- **Minimal Required Change:** Remove `{ label: 'कुल रकम', value: \`रु ${formatCurrency(total)}\` }` at `features/receipts/utils/receipt-export.ts:223`, keeping the `कुल रकम` column, its aligned `जम्मा` `totalsRow`, and the `जम्मा रसिद: N वटा` footer count.
- **Optimization Note:** Minor reduction in exported Excel rows.

---

### `FE-17` — Keep Receipt filter branch dropdown strictly on active system branches and canonical user names
- **Tasks Solved:** [All Sakha and प्रयोगकर्ता Names Not Displayed in Rasidharu section's Sakha(शाखा and प्रयोगकर्ता filter dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcjp28) (`to do`)
- **Affected Routes:** `/dashboard/receipts`
- **Verified Root Cause:** `features/receipts/utils/receipt-filter-options.ts:75-81` appends raw `serverFilterOptions?.branches` and receipt `branchName` strings onto `activeSystemBranches`, and lines `132-135` suppress a user's display name whenever `serverUsers` contains their email.
- **Minimal Required Change:** In `features/receipts/utils/receipt-filter-options.ts:75-81`, use `activeSystemBranches` exclusively when `systemBranches.length > 0` (falling back to `serverFilterOptions?.branches` / `records` only when `systemBranches.length === 0`); remove the `if (serverUsers.length > 0 && emailInServerUsers && !displayInServerUsers) continue;` block at lines `132-135` so canonical user display names are always emitted.
- **Optimization Note:** Removes duplicate historical string merging in filter construction.

---

### `FE-18` — Enable tenant-wide receipt reading for default `User`/`Operator`, hide write actions on others' receipts, and lock `ALL_BRANCHES` overrides to view-only (C1)
- **Tasks Solved:** [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) (`to do`), [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) (`to do`), [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) (`to do`)
- **Affected Routes:** `/dashboard/receipts`, `/dashboard/users` (Permission panel), Sidebar navigation
- **Verified Root Cause:**
  - `DEFAULT_USER_ALLOW` (`features/permissions/utils/normalize-permissions.ts:48`) omits `'READ'` from `BillResource`, hiding `/dashboard/receipts` in the sidebar.
  - `features/receipts/utils/receipt-permissions.ts:104-122, 138-167, 173, 254-319` checks `isStandardUserRole(role)` (only `'user'`, letting `'Operator'`/`'Cashier'` see `रसिद सुधार` and `रद्द` icons on other users'/Admin receipts), treats default `User` (`branchScope === 'OWN_BRANCH'` with `hasUserOverride !== true`) as branch-locked in `resolveLockedReceiptBranchName`/`hasReceiptScopeAccess` (causing `ReceiptList.tsx:156-159, 385` to pass `branch: activeBranchFilter` to `/api/v1/bills/list`), and allows write actions (`UPDATE`/`VOID`/`DELETE`) + `MANAGE_SMS` when a non-admin user has `branchScope === 'ALL_BRANCHES'`.
  - `UserPermissionConfigPanel.tsx:313-529, 803-1014, 1032, 1054-1105` checks `isStandardUserRole(selectedRole)` (`line 1032`) and allows selecting write checkboxes + `MANAGE_SMS` alongside `पूरै संस्था` (`ALL_BRANCHES`) for non-admin roles.
- **Minimal Required Change:**
  1. Add `'READ'` to `DEFAULT_USER_ALLOW.BillResource` in `features/permissions/utils/normalize-permissions.ts:48`.
  2. In `features/receipts/utils/receipt-permissions.ts:104-122, 138-167, 173, 254-319`: replace `isStandardUserRole(role)` with `!isAdminOrSuperAdminRole(role)`; update `resolveLockedReceiptBranchName` and `hasReceiptScopeAccess` so default `User`/`Operator` (`hasUserOverride !== true`) is tenant-wide for **bill reads** (locking only when `hasUserOverride === true` narrows `branchScope` to `OWN_BRANCH`/`SPECIFIC_BRANCHES`); keep `canMutateReceiptInBranch` and `resolveReceiptActionPermissions` locked to own branch + creator ownership (`!isAdminOrSuperAdminRole(role)`) and strictly disable edit, cancel, delete, and SMS whenever a non-admin user has `branchScope === 'ALL_BRANCHES'` OR on any receipt outside their own branch / created by another user or Admin.
  3. In `features/administration/users/components/UserPermissionConfigPanel.tsx:313-529, 803-1014, 1032, 1054-1105`, replace `isStandardUserRole(selectedRole)` at `line 1032` with `!isAdminOrSuperAdminRole(selectedRole)`, and disable/clear `BillResource` write checkboxes (`update`, `void`, `delete`) and `SettingResource:MANAGE_SMS` whenever `invoiceRepair.scope === 'organization'` (`पूरै संस्था` / `ALL_BRANCHES`) is selected for a non-admin user (enforcing clearing in `buildUserOverrideInputFromAccessDraft` / `buildPolicyInputFromAccessDraft`).
- **Optimization Note:** Relies on backend-enforced `BillResource` scope (`BE-15`, excluding `/api/integrations/lodbod/*`) without redundant client-side branch fetches.

---

### `FE-19` — Add `VehicleResource:RECONCILE` permission toggle and gate `UPDATE_TQMS` option
- **Tasks Solved:** [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) (`to do`, Comment 1.3)
- **Affected Routes:** `/dashboard/users`, `/dashboard/billing-new`
- **Verified Root Cause:** Backend enforces `VehicleResource:RECONCILE` (`BE-15`), but `DEFAULT_USER_PERMISSION_CATALOG` (`UserPermissionConfigPanel.tsx:40`) omits `'RECONCILE'` from `VehicleResource.actions`, `UserPermissionConfigPanel.tsx:68-78` has no toggle for it, `BillingWorkspace.tsx:1005-1019` does not pass `canReconcile` (`reconciliationData.v2?.permissions.canReconcile` / `useCan('VehicleResource', 'RECONCILE')`), and `VehicleReconciliationView.tsx:50-175` / `ReconciliationDecisionOptions.tsx:41-95` never check `canReconcile` before allowing `UPDATE_TQMS` selection or `ownerChangeType`-only submission.
- **Minimal Required Change:** Add `'RECONCILE'` to `DEFAULT_USER_PERMISSION_CATALOG` (`UserPermissionConfigPanel.tsx:40`) and add a `VehicleResource:RECONCILE` checkbox/toggle in `UserPermissionConfigPanel.tsx` (`68-78` / `EXTRA_PERMISSION_MODULES`); pass `canReconcile={reconciliationData.v2?.permissions.canReconcile ?? canReconcileVehicle}` from `BillingWorkspace.tsx:1005-1019` into `VehicleReconciliationView.tsx:50-175` & `ReconciliationDecisionOptions.tsx:41-95`; when `!canReconcile`, disable `UPDATE_TQMS` (while keeping `KEEP_BILLING` enabled and showing a clear permission notice) and guard `handleSelectOption`, `handleSubmit`, and `ownerChangeType`-only `UPDATE_TQMS` submission.
- **Optimization Note:** Uses the existing `permissions` object from `bootstrap` / `reconcile/evaluate`.

---

### `FE-20` — Fix Header Search same-route navigation, reset, admin-group gating, and sidebar loading flash
- **Tasks Solved:** [Header search is not working](https://app.clickup.com/1100320000029844/t/z8qgvckbng) (`done`), [Implement User Access](https://app.clickup.com/1100320000029844/t/z8qgvcn8c5) (`to do`)
- **Affected Routes:** Global Header Search (`Ctrl+K`), Sidebar Navigation, `/dashboard/receipts`, `/dashboard/members`
- **Verified Root Cause:**
  - `hooks/use-url-query-state.ts:51-60` listens only to mount and `popstate`, ignoring Next.js same-route `router.push` query updates from `GlobalSearch` (while `lines 31-35` intentionally avoid `useSearchParams()` to prevent Next.js 16 `<Suspense>` prerender failures during `next build`).
  - `components/common/GlobalSearch.tsx:140-152, 229-236` fails to reset `debouncedSearch` to `''` when `trimmedSearch.length < MIN_QUERY_LENGTH` and bypasses `closeAndReset()` on `Ctrl+K` toggle.
  - `lib/search/global-search.service.ts:635-652` calls broken `searchResourceFast(..., { field: 'id' })` against `inner_content`.
  - `GlobalSearch.tsx:387-436` and `global-search.service.ts:748-765` fetch/render admin-only `billingRules`, `branches`, and `vehicleTypes` for standard `User` accounts.
  - `SidebarNav.tsx:433-455` reads `const { canAny } = usePermissions();` without `isLoading` and applies `fallbackUserNav` while `isLoading === true`, briefly flashing restricted links.
- **Minimal Required Change:**
  1. In `hooks/use-url-query-state.ts:51-60`, do **NOT** use `useSearchParams()`; synchronize via `usePathname()` + `window.location.search` + `popstate` + a custom `'url-query-change'` window event (dispatched in `setQueryValues` and on same-route `GlobalSearch` `router.push` / patched `history.pushState`/`replaceState`).
  2. In `GlobalSearch.tsx:140-152, 229-236, 387-436`, clear `debouncedSearch` to `''` when `trimmedSearch.length < MIN_QUERY_LENGTH`, call `closeAndReset()` when toggling `Ctrl+K` closed, dispatch `'url-query-change'` (or rely on the history listener) on navigation, and gate `billingRules`, `branches`, and `vehicleTypes` rendering on `canAccessRoute(..., permissions)`.
  3. In `lib/search/global-search.service.ts:635-652, 748-765`, remove `searchResourceFast(..., { field: 'id' })` (relying on `fetchBillsList` enhanced by `BE-13`/`BE-16`), and gate `billingRules`, `branches`, and `vehicleTypes` queries on `canAccessPage?.(...) ?? true`.
  4. In `components/common/layout/SidebarNav.tsx:433-455`, destructure `isLoading: permissionsLoading` from `usePermissions()` and suppress `fallbackUserNav` while `permissionsLoading` is `true`.
- **Optimization Note:** Stops firing 3 unauthorized admin search requests per keystroke for non-admin users.

---

### `FE-21` — Relax default `fiscalYear` when applying cross-FY date filters and clamp legacy Mahasangh `periodMonths` (C5)
- **Tasks Solved:** [Incorrect Record Ordering in Mahasangh Report After Applying Date Filter](https://app.clickup.com/1100320000029844/t/z8qgvck4f3) (`to do`), [Avoid Duplicate Vehicle bill in महासंघ रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcnvbq) (`to do`), [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) (`to do`)
- **Affected Routes:** `/dashboard/mahasang-report` (and shared `income-report-filters.ts`)
- **Verified Root Cause:** `features/reports/utils/income-report-filters.ts:61, 116-127` keeps the default current `fiscalYear` pinned when users select a `dateFrom`/`dateTo` range, hiding matching bills from earlier fiscal years. Legacy merge helpers (`features/reports/utils/summary-reports.ts:259, 285`, `MahasangReportPage.tsx:95`) blindly sum `periodMonths` even for 1-day/`GENERAL` spans.
- **Minimal Required Change:**
  1. In `features/reports/utils/income-report-filters.ts:116-127`, when `dateFrom` or `dateTo` is set to a valid date whose `getNepaliFiscalYear(...)` differs from the active `fiscalYear` (or when `fiscalYear` was unset/default in URL params), set `next.set('fiscalYear', 'all')`.
  2. Mirror `BE-17`'s `0`-month handling for `GENERAL`/`ONE_TIME` bills and single-day spans (`periodEnd <= periodStart` or `(periodEnd - periodStart) <= 1 day`), and clamp merged vehicle `periodMonths` to the distinct calendar-month span between `earliestStart` and `latestEnd` (`0` if `latestEnd <= earliestStart` or `<= 1 day`) in `features/reports/utils/summary-reports.ts:259, 285` and `MahasangReportPage.tsx:95`. (Keep `आम्दानी शीर्षक` dropdown restricted per C5.)
- **Optimization Note:** Avoids confusing empty result sets on valid date-range queries.

---

### `FE-22` — Fix FIFO default sort on `शीर्षक अनुसार रिपोर्ट`, global manual receipt sort, and `dateBasis` sort on `आम्दानी रिपोर्ट`
- **Tasks Solved:** [Receipt Sorting Issue in Reports](https://app.clickup.com/1100320000029844/t/z8qgvcnfqw) (`to do`), [Add Receipt Number Sorting to शिर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcqf23) (`to do`)
- **Affected Routes:** `/dashboard/fee-head-wise-report`, `/dashboard/income-report`
- **Verified Root Cause:** `FeeHeadWiseReportPage.tsx:181, 358-362, 601, 664` hardcodes `'desc'` regardless of `hasDateFilter` and passes `false` to `groupFeeHeadReportRowsByDate`; `sortFeeHeadReportRows` (`features/reports/utils/fee-head-report-sort.ts:69-82`) always sorts primarily by `billingDate` instead of global receipt number when manually sorted; and `IncomeReportPage.tsx:239-244, 264` always sends `sortBy: 'paymentDate'` even when `dateBasis === 'billingDate'`.
- **Minimal Required Change:**
  1. In `FeeHeadWiseReportPage.tsx:181, 358-362, 601, 664`, track `{ direction, manualReceiptSort }` initialized from `hasDateFilter ? 'asc' : 'desc'`, sync on `hasDateFilter` transitions via `resolveIncomeReportSortOnDateFilterChange`, set `manualReceiptSort = true` on explicit `रसिद नं.` sort, pass `{ manualReceiptSort }` into `sortFeeHeadReportRows` (`fee-head-report-sort.ts:69-82`) so manual receipt sorting orders globally by `compareFeeHeadReceiptNumbers`, and call `groupFeeHeadReportRowsByDate(pageRows, true)` (paired with `BE-17`).
  2. In `IncomeReportPage.tsx:239-244, 264`, default `sortState.column` (and reset when `!sortState.manualOverride`) to `filters.dateBasis` (`'billingDate' | 'paymentDate'`).
- **Optimization Note:** Pure client state/comparator fix; zero extra API calls.

---

### `FE-23` — Restore Admin report branch/user filters and show all system branches/users in dropdowns
- **Tasks Solved:** [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) (`to do`), [All Sakha and प्रयोगकर्ता Names Not Displayed](https://app.clickup.com/1100320000029844/t/z8qgvcjzb7) (`to do`)
- **Affected Routes:** `/dashboard/income-report`, `/dashboard/fee-head-wise-report`, `/dashboard/vehicle-category-report`
- **Verified Root Cause:** Report pages hide or hardcode branch/user filters even for Admins (`IncomeReportPage.tsx:190, 200, 263-270, 741` hardcodes `user: 'all'` / `showUserFilter={false}` and omits `user` in `serverQueryParams`; `FeeHeadWiseReportPage.tsx:175-193, 558-563` passes `branches={[]}`, `users={[]}`, `showBranchFilter={false}`, `showUserFilter={false}`; `VehicleCategoryReportPage.tsx:331-343, 708` hides the branch filter; `income-report-filters.ts:63, 81-84, 144` & `use-income-report-filters.ts:43` strip `user` URL params). Additionally, `report-branch-scope.ts:94` checks `isStandardUserRole(user?.role)` and `report-filter-options.ts:138` checks `normalizeKey(authUser.role) !== 'admin'` instead of `!isAdminOrSuperAdminRole(...)`; `report-filter-options.ts:116` strips `INACTIVE` branches, line `210` skips `serverUsers` whenever `isBranchScoped`, and `reports-v1.api.ts:238-250` / `useServerReports.ts:18` / `lib/query/query-keys.ts:144-152` never forward `branch` to `/api/v1/reports/filter-options`.
- **Minimal Required Change:**
  1. Restore `user` URL param reading, updating, filtering check, and initial retention in `income-report-filters.ts:63, 81-84, 144` & `use-income-report-filters.ts:43`.
  2. Forward `branch?: string` in `fetchReportFilterOptions` (`features/reports/api/reports-v1.api.ts:238-250`), `useReportFilterOptions` (`features/reports/hooks/useServerReports.ts:18`), and `reportsKeys.filterOptions` (`lib/query/query-keys.ts:144-152`).
  3. Update `features/reports/utils/report-branch-scope.ts:94` and `report-filter-options.ts:138` to use `!isAdminOrSuperAdminRole(...)`; remove `if (!isBranchScoped)` at `report-filter-options.ts:210` so `serverUsers` always merge; remove `status !== 'INACTIVE'` filter at `report-filter-options.ts:116` (paired with `BE-18`).
  4. In `IncomeReportPage.tsx` & `FeeHeadWiseReportPage.tsx`, gate branch/user filters strictly on `!branchScope.isAssignedBranchUser && showBranchFilter` / `showUserFilter`, supply populated `branches`/`users` options (`useReportFilterOptions` / `useUsers`), and forward `branch`/`user` to `serverQueryParams`. In `VehicleCategoryReportPage.tsx:331-343, 708` (which has no `user` filter), restore only the **branch** filter (`useBranches`, `buildReportBranchOptions`, `branches={branches}`, `showBranchFilter={!branchScope.isAssignedBranchUser && showBranchFilter}`, and forward `branch` to `serverQueryParams` & `useReportFilterOptions`).
- **Optimization Note:** Reuses backend-scoped `/api/v1/reports/filter-options` instead of loading full `UserResource` lists.

---

### `FE-24` — Fix Aamdani `कैफियत` branch leakage, export `tableSearch` parity, unpaid amounts, and direct `customerPhone`
- **Tasks Solved:** [Update Kaifiyat Column in PDF and Excel Reports](https://app.clickup.com/1100320000029844/t/z8qgvckh7k) (`to do`), [Amount mismatched in आम्दानी रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf78) (`done`)
- **Affected Routes:** `/dashboard/income-report`
- **Verified Root Cause:**
  - `features/reports/templates/amdani-report.template.ts:75-76` checks `itemTitles` in addition to `params.billingTitle`, leaking `शाखाको नाम` into general `आम्दानी रिपोर्ट` rows whenever a bill contains `मासिक दुर्घटना शुल्क`.
  - `amdani-report.template.ts:112-135` uses raw `receipt.totalAmount` without checking `receipt.status === 'PAID'` in legacy mode.
  - `IncomeReportPage.tsx:277, 310-319, 635-667` passes `itemTitles` into `applyAmdaniRemark`, omits the `tableSearch` (`matchReportRow`) filter inside `createExportContext()` (in both server `normalizedAllRows` and legacy `sortedRows` paths), and gates `billsPhoneQuery` / export phone hydration on `!row.customerPhone` (firing `/api/v1/bills/list` even when `BE-20` returns `customer_phone: ""` on `GENERAL` or phone-less vehicles).
- **Minimal Required Change:**
  1. In `features/reports/templates/amdani-report.template.ts:75-76`, gate `isSpecialTitle` strictly on `isMasikDurghatanaFeeTitle(params.billingTitle)` (remove `itemTitles` check), and at lines `112-135` compute `const paidAmount = receipt.status === 'PAID' ? receipt.totalAmount : 0;` for `membershipAmount`, `otherAmount`, and `totalAmount`.
  2. In `IncomeReportPage.tsx:277, 310-319, 635-667`, omit `itemTitles` in `applyAmdaniRemark`, apply `matchReportRow(..., tableSearch)` inside `createExportContext()` for both server (`normalizedAllRows`) and legacy (`searchedRows` instead of `sortedRows`) paths, and gate `billsPhoneQuery` / `fetchAllBillsList` phone hydration on key absence (`!hasServerPhoneField` checking `'customer_phone' in rec || 'customerPhone' in rec`) rather than `!row.customerPhone` (paired with `BE-20`).
- **Optimization Note:** Eliminates the secondary `billsPhoneQuery` waterfall once `BE-20` is deployed.

---

### `FE-25` — Add English-digit `अन्तिम अंक` to remaining 5 exports, center Mahasangh header, align FeeHead legend numbers/branch `कैफियत`, and read `vehicleDocuments`
- **Tasks Solved:** [Add Vehicle Last Digit Column to All Export Reports](https://app.clickup.com/1100320000029844/t/z8qgvcjxrn) (`in progress`)
- **Affected Routes:** `/dashboard/members`, `/dashboard/vehicle-blacklist`, `/dashboard/arrears`, `/dashboard/tqms-member-registry`, `/dashboard/vehicle-information`, `/dashboard/mahasang-report`, `/dashboard/fee-head-wise-report`, `/dashboard/vehicle-category-report`
- **Verified Root Cause:** 5 frontend vehicle-detail exports omit `अन्तिम अंक`; `buildStandardHeader` (`report-templates.ts:24-35`) omits `metaAlign: 'center'` (left-aligning Mahasangh Excel header); `FeeHeadWiseReportPage.tsx:621` & `report-templates.ts:99-108` number only visible columns `1..K` instead of matching the bottom legend's `1..N`, and `formatFeeHeadWiseRemark` (`lines 71-75`) drops `branchName` when `note` is non-empty; `tqms-vehicle-details.api.ts:126` ignores `data.vehicleDocuments` / `data.VehicleDocuments`.
- **Minimal Required Change:**
  1. Add English-digit `अन्तिम अंक` (`resolveVehicleFinalDigits(r.vehicleNumber)`) right after `vehicleNumber` in `features/members/utils/export-members.ts:27`, `features/vehicle/blacklist/utils/vehicle-blacklist-export.ts:20`, `features/vehicle/compliance/components/VehicleCompliancePage.tsx:169`, `features/vehicle/tqms/components/TqmsMemberRegistryPage.tsx:66`, and `features/vehicle/information/components/VehicleInformationPage.tsx:88`.
  2. Set `metaAlign: 'center'` in `buildStandardHeader` (`features/reports/templates/report-templates.ts:24-35`).
  3. Number fee-head table headers using `configuredFeeHeads.findIndex(...) + 1` in `FeeHeadWiseReportPage.tsx:621` and `allFeeHeads.findIndex(...) + 1` in `report-templates.ts:99-108` (matching bottom legend `1..N`), and format `formatFeeHeadWiseRemark` (`report-templates.ts:71-75`) as `[branchName, note].filter(Boolean).join(' - ')` (with deduplication when `note === branchName`, paired with `BE-21`).
  4. Read `data.Documents ?? data.documents ?? data.vehicleDocuments ?? data.VehicleDocuments` in `features/vehicle/tqms/api/tqms-vehicle-details.api.ts:126`. (Note: `VehicleCategoryReportPage.tsx:507-527` automatically skips `routePermitBatchQuery` once `BE-21` hydrates `route` & `route_permit_expiry`.)
- **Optimization Note:** Pure template/mapping updates; zero extra requests.

---

### `FE-26` — Fix stale owner dropdown & refresh in `MemberTransactionReportPage` and URL search wipe in `ReceiptList`
- **Tasks Solved:** [Issue in सदस्यता तथा कारोबार रिपोर्ट report](https://app.clickup.com/1100320000029844/t/z8qgvck4rm) (`in progress`)
- **Affected Routes:** `/dashboard/member-transaction-report`, `/dashboard/receipts`, `/dashboard/arrears`
- **Verified Root Cause:**
  - `MemberTransactionReportPage.tsx:167-230` preserves stale backend receipt `ownerName`/`phone`/`address`/`vehicleType`/`branchName` over `VehicleResource` in the search dropdown, and `handleRefresh` (`lines 314-322`) never calls `useTqmsVehicleDetails().reload()` (`line 350`).
  - `ReceiptList.tsx:165-176` initializes `syncedUrlSearchRef = useRef(queryState.search)`, so on mount from `billing-new` -> `रसीदहरू` (`?search=<plate>&fiscalYear=all`), `filters.search` stays `""` and lines `186-200` wipe the URL search param.
  - `ArrearsActionModals.tsx:342` links to bare `/dashboard/member-transaction-report` without `?vehicle=...`.
- **Minimal Required Change:**
  1. In `MemberTransactionReportPage.tsx:167-230, 314-350`, let `vehicleResult` override stale `ownerName`/`phone`/`address`/`vehicleType`/`branchName` from `serverResult` (paired with `BE-22`), and capture `reload: tqmsVehicleReload` from `useTqmsVehicleDetails` (`line 350`) to invoke inside `handleRefresh` (`lines 314-322`).
  2. Change `syncedUrlSearchRef = useRef(queryState.search)` to `useRef('')` in `features/receipts/components/ReceiptList.tsx:167`.
  3. Pass `buildVehicleMemberReportHref(row.vehicleNumber, row.vehicleId)` in `features/vehicle/compliance/components/ArrearsActionModals.tsx:342`.
- **Optimization Note:** Prevents users from having to re-search vehicles after cross-page navigation.

---

### `FE-27` — Fix blacklist actor/BS-date guard, server-side `गैर-सदस्य` filtering, and multi-owner legacy fallback
- **Tasks Solved:** [Blacklisted Section Columns Not Displaying Data](https://app.clickup.com/1100320000029844/t/z8qgvcq8ub) (`to do`), [Incorrect Vehicle Displayed in Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcnqy4) (`to do`), [Vehicle Records Missing in सवारी धनी विवरण](https://app.clickup.com/1100320000029844/t/z8qgvckjg7) (`to do`)
- **Affected Routes:** `/dashboard/vehicle-blacklist`, `/dashboard/vehicle-information`, `/dashboard/tqms-owner-directory`
- **Verified Root Cause:**
  - `features/vehicle/blacklist/api/vehicle-blacklist.api.ts:133` falls back `blacklistedBy` to `row.billIssuer`; `shared/document-generation/utils/format-date.ts:16-24` runs `convertADtoBS` on BS years `>= 2050`.
  - `features/vehicle/information/api/vehicle-information.api.ts:104-133` caps member lookup at 500 records and filters `NON_MEMBER` client-side over 1 page.
  - `features/members/api/member-vehicle.api.ts:175-189` reads only PascalCase `content?.Owners` and `TqmsOwnerDirectoryPage.tsx:33-65` indexes only `mainOwner`.
- **Minimal Required Change:**
  1. Remove `?? row.billIssuer` at `vehicle-blacklist.api.ts:133`, and short-circuit `year >= 2050` in `formatDocumentNepaliDate` (`shared/document-generation/utils/format-date.ts:16-24`) without calling `convertADtoBS`.
  2. Add `membership?: 'all' | 'members' | 'non_members'` to `ProjectedTqmsMemberRegistryParams` (`features/vehicle/tqms/api/tqms-member-registry.api.ts:10-16`), and in `vehicle-information.api.ts:104-133` pass `membership: 'non_members'` (from `BE-23`) when `filter === 'non-members'` (skipping client-side 500-member cap and using `vehiclesPage?.total`).
  3. In `member-vehicle.api.ts:175-189` and `TqmsOwnerDirectoryPage.tsx:33-65`, read `content?.Owners ?? content?.owners ?? resource?.Owners ?? resource?.owners` and expose a normalized `owners` array on `MemberVehicleDetails` so `TqmsOwnerDirectoryPage.tsx:33-65` indexes all owners in the legacy fallback (paired with `BE-25`).
- **Optimization Note:** Eliminates 5 client-side member-enrichment fetches per `गैर-सदस्य` page load.

---

### `FE-28` — Switch `updateVehicleTags` to `PATCH`, send `""` to clear management tag, align displaced/active status, and make displacement reason optional (C2)
- **Tasks Solved:** [Assigned Tags Disappear After Page Refresh in Members Section](https://app.clickup.com/1100320000029844/t/z8qgvcn8cw) (`done`), [Both Management Options Can Be Selected](https://app.clickup.com/1100320000029844/t/z8qgvckbtd) (`done`), [विस्थापित Count mismatched](https://app.clickup.com/1100320000029844/t/z8qgvcnr18) (`done`), [Incorrect Vehicle Status After Blacklisting and विस्थापित](https://app.clickup.com/1100320000029844/t/z8qgvcnu6p) (`done`), [Reason Field Not Mandatory When Displacing a Vehicle (सवारी विस्थापित)](https://app.clickup.com/1100320000029844/t/z8qgvcnfnj) (`done`)
- **Affected Routes:** `/dashboard/members`, `/dashboard/vehicle-information`, `/dashboard/billing-new`
- **Verified Root Cause:**
  - `updateVehicleTags` (`features/billing/api/vehicle-resource.api.ts:600-644`) sends `PUT /update/VehicleResource/{id}` carrying stale `operationalMetadata`, causing backend to revert tags on refresh.
  - `updateVehicleManagementTags` (`line 709`) sends `{ managementTag: null }`, which backend ignores instead of clearing.
  - `MembersPage.tsx:369` filters out `row.isDisplaced` client-side on `tab === 'inactive'`, breaking count parity; `member-calculations.ts:127-130` strips blacklisted/displaced IDs from `activeIds`.
  - `VehicleInformationPage.tsx:186, 565-617` enforces a mandatory reason textarea for displacement, contradicting `MembersPage.tsx:529-547` and C2.
- **Minimal Required Change:**
  1. Switch `updateVehicleTags` (`vehicle-resource.api.ts:600-644`) to `PATCH /api/v1/vehicles/{id}/tags` (`endpoints.vehicles.patchTags`) with `{ managementTag: normalizedManagement[0] ?? '', customTags: sanitizedCustom }` when `vehicleResourceId` is present (falling back to `PUT` only when `vehicleResourceId` is absent or `isPatchUnsupportedError`), and send `''` instead of `null` at `line 709` (paired with `BE-24`).
  2. Remove `&& !row.isDisplaced` at `MembersPage.tsx:369` and set `activeIds = new Set(currentPaidIds)` in `member-calculations.ts:127-130` (without stripping `blacklistedIds`/`displacedIds`).
  3. Make displacement (`सवारी विस्थापित`) reason **optional** (remove `required` validation, default blank to `'प्रयोगकर्ताद्वारा विस्थापित'`) in `VehicleInformationPage.tsx:186, 565-617` (keeping `blacklist` and `unblacklist` reasons required), aligning with `/dashboard/members` per C2.
- **Optimization Note:** Replaces full `PUT` vehicle read-modify-write with a tiny `PATCH /tags` request.

---

### `FE-29` — Fix Bakyauta compliance modal hydration, `vehicleDocuments`, inverted `complianceStatus` flag, and document-view `सबै मिति` rule (C3)
- **Tasks Solved:** [In बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvckh3c) (`to do`), [In Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcn7gb) (`to do`), [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) (`to do`), [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) (`to do`), [Missing Myad miti in bluebook filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndkm) (`to do`)
- **Affected Routes:** `/dashboard/arrears` (`बक्यौता / म्याद सूची`)
- **Verified Root Cause:**
  - `ArrearsActionModals.tsx:131-145` reads only exact PascalCase keys and hides the compliance section when `row.vehicle` is missing or loading; `tqms-vehicle-details.schema.ts:18-26, 61, 86-106` & `tqms-vehicle-compliance.ts:212-265` miss `Data.Documents`/`Data.Items`/`Data.VehicleDocuments`, `DocumentType`, and flat expiry aliases.
  - `vehicles-projected.api.ts:386`, `arrears-table-helpers.ts:74`, and `tqms-vehicle-details.api.ts:126` ignore `vehicleDocuments` / `VehicleDocuments`.
  - `VehicleCompliancePage.tsx:289, 467-494, 582-596, 858-875` has inverted `!isDocumentView` when sending `complianceStatus`, retains stale `datePreset`/`dateFrom`/`dateTo`/`statusFilter` across `handleViewChange` billing<->document transitions, re-filters already-paginated server `useProjected` rows in `displayPageRows`, and duplicates `संचालक` as `धनीको नाम`.
  - `VehicleComplianceFilters.tsx:85, 144-173` guards `updateDate` (`line 85`) with `if (!isCustomDatePreset) return;` and still renders `सबै मिति` and locks `देखि`/`सम्म मिति` on document views (violating C3).
- **Minimal Required Change:**
  1. In `ArrearsActionModals.tsx:131-145`, compute live compliance via `tqmsDetailsToVehicleCompliance(tqmsQuery.details)` merged with `row.vehicle?.compliance` and always render `कागजात म्याद विवरण` (with a loading skeleton while `tqmsQuery.isLoading`); expand `tqms-vehicle-details.schema.ts:18-26, 61, 86-106` and `tqms-vehicle-compliance.ts:212-265` for `Data.Documents`/`Data.Items`/`Data.VehicleDocuments`, `DocumentType`, and flat expiry aliases.
  2. Read `vehicleDocuments`/`VehicleDocuments` alongside `documents`/`Documents` in `vehicles-projected.api.ts:386`, `arrears-table-helpers.ts:74`, and `tqms-vehicle-details.api.ts:126`.
  3. In `VehicleCompliancePage.tsx`: change `!isDocumentView` to `isDocumentView` at `line 289` (and ensure `VehicleComplianceQueryParams` forwards `dateFrom`, `dateTo`, `phoneFilter` matching `BE-26`); normalize incompatible `datePreset`/`dateFrom`/`dateTo`/`statusFilter` in `handleViewChange` (`lines 582-596`); preserve server-paginated `useProjected` rows in `displayPageRows` (`lines 467-494`) when `BE-26` already filtered them (`complianceHydrated` or server filter active); and remove the duplicate `धनीको नाम:` fallback at lines `858-875` (paired with `BE-04`).
  4. In `VehicleComplianceFilters.tsx:85, 144-173`, update `updateDate` (`line 85`) to `if (!isDocumentView && !isCustomDatePreset) return;`, render `DATE_PRESETS` (`सबै मिति`) ONLY when `!isDocumentView`, and set `isDisabled={!isDocumentView && !isCustomDatePreset}` on `देखि मिति` / `सम्म मिति` (per C3).
- **Optimization Note:** Eliminates silent empty-filter queries on document tabs.

---

### `FE-30` — Fix phone paste truncation, SMS recipient validation, Branch required entity, and inactive entity leak
- **Tasks Solved:** [Phone number validation update required](https://app.clickup.com/1100320000029844/t/z8qgvckb3m) (`to do`), [Missing फोन नम्बर Validation](https://app.clickup.com/1100320000029844/t/z8qgvcnfj4) (`to do`), [Inactive Billing Entities Are Displayed in the Entity Dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcnu3q) (`to do`)
- **Affected Routes:** `/dashboard/branches`, `/dashboard/arrears`, `/dashboard/receipts`, `/dashboard/billing-entities`
- **Verified Root Cause:**
  - `sanitizePhoneNumberInput` (`lib/validation/phone.ts:27-42`) slices `9779827786640` down to `9779827786` (and `BranchForm.tsx:133` sets `maxLength={PHONE_NUMBER_MAX_LENGTH}`), which falsely passes `/^9\d{9}$/`. `ArrearsSmsDialog` (`ArrearsActionModals.tsx:465`) and `sendPaidReceiptSms` (`receipt-sms.api.ts:130`) skip `isValidPhoneNumber`.
  - `BranchForm.tsx:151-173, 198` & `branch.schema.ts:271-299` do not require `billingEntityIds.length > 0` (triggering backend HTTP 400 on unique new branch save), leak `INACTIVE` entities in the selector, and disable the Save button on `phoneInlineError` (making edits look unresponsive).
- **Minimal Required Change:**
  1. Remove `.slice(0, PHONE_NUMBER_MAX_LENGTH)` in `lib/validation/phone.ts:27-42` and `maxLength={PHONE_NUMBER_MAX_LENGTH}` in `BranchForm.tsx:133` so pasted `977...` numbers fail `validatePhoneNumber` visibly; enforce `isValidPhoneNumber` in `ArrearsActionModals.tsx:465` and `features/receipts/api/receipt-sms.api.ts:130` (paired with `BE-27`).
  2. In `features/administration/branches/schemas/branch.schema.ts:271-299`, `BranchForm.tsx:151-173, 195-202`, and `BranchDialog.tsx`, require at least one active billing entity (`billingEntityIds.length > 0` when active entities exist, pre-selecting the default active entity for new branches), filter `entities` to `entity.status === 'ACTIVE' || form.billingEntityIds.includes(entity.id)`, and keep the submit button enabled on `phoneInlineError` so clicking Save focuses and scrolls to the inline error.
- **Optimization Note:** Stops failed SMS calls and 400 branch-save round-trips client-side.

---

### `FE-31` — Add optional `phone` field to User form and sync `initialEmail` in `ForgotPasswordDialog`
- **Tasks Solved:** [Forgot Password Functionality Not Working on Login Page](https://app.clickup.com/1100320000029844/t/z8qgvcjyut) (`to do`)
- **Affected Routes:** `/login`, `/dashboard/users`
- **Verified Root Cause:** `user.types.ts`, `user.schema.ts`, and `UserForm.tsx` have no `phone` field (so users never have an SMS-reachable phone for `forgot_password`), and `ForgotPasswordDialog.tsx:128-140` does not sync `initialEmail` when controlled `open` flips `false -> true`.
- **Minimal Required Change:** Add an optional `phone` field (validated via `validatePhoneNumber(..., { required: false })` when non-empty) across `features/administration/users/types/user.types.ts` (`UserFields`/`UserUpdateFields`), `user.schema.ts` (`userFormSchema`, `userUpdateSchema`, `userContentSchema`, `parseUser`, `toUserRequest`, `toUserUpdateRequest`), and `UserForm.tsx`, and add a `useEffect` in `features/auth/components/ForgotPasswordDialog.tsx:128-140` resetting step/outcome and syncing `email` from `initialEmail` when `open` becomes `true` (paired with `BE-28`, where HTTP `501 DELIVERY_NOT_CONFIGURED` maps to `kind: 'unsupported'`).
- **Optimization Note:** Enables SMS password recovery once `BE-28` is deployed.

---

### `FE-32` — Fix admin refresh `staleTime: 15_000` skip bug, double-fetches, login-log error swallowing, and export disable check
- **Tasks Solved:** [शीर्षक अनुसार रिपोर्ट export](https://app.clickup.com/1100320000029844/t/z8qgvckawx) (`done`), [फेरि लोड गर्नुहोस् button is not working in Prayogkartaharu section](https://app.clickup.com/1100320000029844/t/z8qgvcjy15) (`done`)
- **Affected Routes:** `/dashboard/billing-entities`, `/dashboard/branches`, `/dashboard/users`, `/dashboard/vehicle-types`, `/dashboard/fee-head-wise-report`
- **Verified Root Cause:** `useBillingEntities.ts:81-98` and `useBranches.ts:81-101` invalidate `bootstrap` (which writes fresh `updatedAt: Date.now()` via `seedBootstrapCaches`), then call `fetchQuery` without `staleTime: 0` — causing React Query to skip the actual network fetch! All 4 hooks also issue double GETs (`invalidateQueries` + `refetch()`), `UsersPage.tsx:258-260` swallows `loginLogsResult.error`, and `FeeHeadWiseReportPage.tsx:577` checks `allRows.length === 0` instead of `searchedRows.length === 0`.
- **Minimal Required Change:**
  1. In `useBillingEntities.ts:81-98` and `useBranches.ts:81-101`, remove pre-fetch `invalidateQueries` and call `queryClient.fetchQuery({ queryKey, queryFn, staleTime: 0 })` (returning its error) in parallel with a single `refetchBootstrap()`.
  2. In `useUsers.ts:44-47` and `VehicleTypeList.tsx:44-48`, call `refetch()`/`reload()` once without invalidating active list keys.
  3. In `UsersPage.tsx:258-260`, inspect all settled `refreshTasks` results (including `loginLogsResult?.error`) before showing the success toast.
  4. Change `allRows.length === 0` to `searchedRows.length === 0` at `FeeHeadWiseReportPage.tsx:577`.
- **Optimization Note:** Cuts refresh network requests in half across all 4 admin pages.

---

### `FE-33` — Fix the 8 regressed `complete` ClickUp tasks
- **Tasks Solved:**
  1. [Mismatched billing entity in sabari prakar niyam](https://app.clickup.com/1100320000029844/t/z8qgvcn7w6) (`complete`)
  2. [Vehicle Search is Repeated When Navigating Between Tabs](https://app.clickup.com/1100320000029844/t/z8qgvcncnq) (`complete`)
  3. [Duplicate Email Allowed During User Creation](https://app.clickup.com/1100320000029844/t/z8qgvcn7tx) (`complete`)
  4. [Columnsस्तम्भ](https://app.clickup.com/1100320000029844/t/z8qgvck4mx) (`complete`)
  5. [Delete button is not working inसामान्य बिलिङ](https://app.clickup.com/1100320000029844/t/z8qgvcn7ru) (`complete`)
  6. [In rasid haru](https://app.clickup.com/1100320000029844/t/z8qgvckbtc) (`complete`)
  7. [Added Fee Heading Disappears After Page Refresh](https://app.clickup.com/1100320000029844/t/z8qgvcnf75) (`complete`)
  8. [Duplicate Vehicle Category Creation Issue](https://app.clickup.com/1100320000029844/t/z8qgvckbcq) (`complete`)
- **Affected Routes:** `/dashboard/billing-rules`, `/dashboard/billing-new`, `/dashboard/users`, `/dashboard/members`, `/dashboard/receipts`, `/dashboard/vehicle-types`
- **Minimal Required Changes (One Per Regressed Task):**
  1. **`z8qgvcn7w6`:** In `features/billing-rules/components/BillingRulesDataTable.tsx:103, 107, 154-160`, omit unresolved raw IDs (`billingEntityMap.get(id)` filtered with no `?? id` fallback; `vehicleCategoryMap.get(...)` omits raw numeric ID fallback) and pass group `billingEntityIds` through `BillingRulesTable.tsx` / `BillingRulesPage.tsx` / `BillingRulesDialogs.tsx` to `BillingRuleDetailsDialog.tsx:48-54` (which also omits raw `rule?.feeHeadId` / `rule?.vehicleCategoryId` IDs).
  2. **`z8qgvcncnq`:** In `components/ui/SearchableCombobox/SearchableCombobox.tsx:96`, skip `onOpenChange(true)` on focus when `selectedKey` is already set; add `staleTime: 60_000` in `features/billing/hooks/useTqmsVehicleSearch.ts:24-34`; keep `<BillingWorkspace />` mounted via CSS `hidden` toggle when switching Membership/General Billing tabs in `app/(dashboard)/dashboard/billing-new/BillingNewClient.tsx:49-51`.
  3. **`z8qgvcn7tx`:** Add live case-insensitive duplicate-email check against `existingUsers` (excluding `user?.id`) in `features/administration/users/components/UserForm.tsx` and `UsersPage.tsx` before calling create/update, and surface backend `409 CONFLICT` (`BE-29`) cleanly in `users.service.ts`.
  4. **`z8qgvck4mx`:** In `features/members/utils/member-table-columns.ts:1-12` and `MembersTable.tsx:222-231, 302-308`, add toggleable `email` (`इमेल`), `branchName` (`शाखा`), and `actions` (`कार्य`) columns, remove embedded `शाखा:` from `address` cell, add `email` & `branchName` cells, and respect `visibleColumns` for `actions`.
  5. **`z8qgvcn7ru`:** In `features/billing/components/create-bill/GeneralBillingWorkspace.tsx:95-100, 369`, reset the single remaining charge row on Delete instead of disabling the button (`charges.length === 1`), and restrict `availableEntities` strictly to `branchMatchedEntities` whenever the selected branch maps at least one billing entity (`selectedBranch?.billingEntityIds.length`). (Keep bill-level `टिप्पणी` per `FE-08` / `z8qgvcqpfa`.)
  6. **`z8qgvckbtc`:** Remove the `रुट: {receipt.bill.content.vehicle.route}` subline from the `सवारी साधन नम्बर` cell in `features/receipts/components/ReceiptTable.tsx:78-82`.
  7. **`z8qgvcnf75`:** In `features/billing-rules/components/configuration/FeeHeadManager.tsx:64-67`, filter `orderedFeeHeads` using `resolveFiscalYearIdentity(feeHead.fiscalYear) === resolveFiscalYearIdentity(activeFiscalYear)` (matching `FeeHeadDialog.tsx:52-58`).
  8. **`z8qgvckbcq`:** Add a synchronous `isSubmittingRef` lock in `features/vehicle/type/components/VehicleTypeForm.tsx:66-92` to prevent double-click duplicate `VehicleCategoryResource` creation, and surface backend `409 CONFLICT` (`BE-29`) cleanly in `vehicle-type.api.ts`.
- **Optimization Note:** `staleTime: 60_000` on `useTqmsVehicleSearch` and keeping `<BillingWorkspace />` mounted prevent redundant TQMS search traffic.

---

## Complete 117-Task Frontend Coverage Table

### Open — `to do` (49)

| # | ClickUp Task | Status | Frontend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 1 | [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) | to do | Needs Frontend Fix | `FE-01` *(C6, + `BE-01`, `BE-02`)* |
| 2 | [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) | to do | Backend-Only Fix | `BE-01`, `BE-02`, `BE-03`, `BE-04` |
| 3 | [Incorrect Record Ordering in Mahasangh Report After Applying Date Filter](https://app.clickup.com/1100320000029844/t/z8qgvck4f3) | to do | Needs Frontend Fix | `FE-21` *(+ `BE-17`)* |
| 4 | [Phone number validation update required](https://app.clickup.com/1100320000029844/t/z8qgvckb3m) | to do | Needs Frontend Fix | `FE-30` *(+ `BE-27`)* |
| 5 | [Total Amount Misaligned in Rasid haru Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjm8f) | to do | Needs Frontend Fix | `FE-16` *(C4)* |
| 6 | [Receipt Sorting Issue in Reports](https://app.clickup.com/1100320000029844/t/z8qgvcnfqw) | to do | Needs Frontend Fix | `FE-22` *(+ `BE-17`)* |
| 7 | [देखि मिति and सम्म मिति Should Automatically Update When Changing Fiscal Year](https://app.clickup.com/1100320000029844/t/z8qgvcncqj) | to do | Needs Frontend Fix (Minor) | `FE-09` |
| 8 | [Not found in sadasya suchi](https://app.clickup.com/1100320000029844/t/z8qgvctb7v) | to do | Backend-Only Fix | `BE-23` |
| 9 | [Blacklisted Section Columns Not Displaying Data](https://app.clickup.com/1100320000029844/t/z8qgvcq8ub) | to do | Needs Frontend Fix | `FE-27` *(+ `BE-23`)* |
| 10 | [Add Receipt Number Sorting to शिर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcqf23) | to do | Needs Frontend Fix (Minor) | `FE-22` |
| 11 | [Fix Sorting and Filtering Issues in रसिदहरू Section](https://app.clickup.com/1100320000029844/t/z8qgvcqpd3) | to do | Needs Frontend Fix | `FE-15` *(+ `BE-13`)* |
| 12 | [Incorrect Vehicle Displayed in Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcnqy4) | to do | Needs Frontend Fix | `FE-27` *(+ `BE-23`)* |
| 13 | [In samanya billing](https://app.clickup.com/1100320000029844/t/z8qgvcqpfa) | to do | Needs Frontend Fix | `FE-08` *(+ `BE-09`)* |
| 14 | [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) | to do | Needs Frontend Fix | `FE-18`, `FE-23` *(C1, + `BE-15`)* |
| 15 | [Sabari Vetena when sthaniya is added](https://app.clickup.com/1100320000029844/t/z8qgvcn88d) | to do | Needs Frontend Fix | `FE-02` *(+ `BE-05`)* |
| 16 | [Receipt Displays Updated Vehicle Number Instead of the Original Vehicle Number](https://app.clickup.com/1100320000029844/t/z8qgvcp1qb) | to do | Backend-Only Fix | `BE-01`, `BE-03` |
| 17 | [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) | to do | Needs Frontend Fix | `FE-11`, `FE-18`, `FE-19` *(C1, + `BE-15`, `BE-16`)* |
| 18 | [All Sakha and प्रयोगकर्ता Names Not Displayed in Rasidharu section's Sakha(शाखा and प्रयोगकर्ता filter dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcjp28) | to do | Needs Frontend Fix | `FE-17` *(+ `BE-14`)* |
| 19 | [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) | to do | Needs Frontend Fix | `FE-18` *(+ `BE-15`)* |
| 20 | [In बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvckh3c) | to do | Needs Frontend Fix | `FE-29` *(+ `BE-26`)* |
| 21 | [All Sakha and प्रयोगकर्ता Names Not Displayed](https://app.clickup.com/1100320000029844/t/z8qgvcjzb7) | to do | Needs Frontend Fix | `FE-23` *(+ `BE-18`)* |
| 22 | [Missing फोन नम्बर Validation](https://app.clickup.com/1100320000029844/t/z8qgvcnfj4) | to do | Needs Frontend Fix | `FE-30` *(+ `BE-27`)* |
| 23 | [Inactive Billing Entities Are Displayed in the Entity Dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcnu3q) | to do | Needs Frontend Fix | `FE-30` |
| 24 | [Common rule title order mismatch](https://app.clickup.com/1100320000029844/t/z8qgvcpf5f) | to do | Already Fixed | None (`fee-head-order.ts:18-148`, `views.rs:10935`) |
| 25 | [In Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcn7gb) | to do | Needs Frontend Fix | `FE-29` *(+ `BE-04`, `BE-26`)* |
| 26 | [Avoid Duplicate Vehicle bill in महासंघ रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcnvbq) | to do | Needs Frontend Fix | `FE-21` *(+ `BE-17`)* |
| 27 | [Vehicle Not Displayed in सवारी धनी विवरण Search](https://app.clickup.com/1100320000029844/t/z8qgvck38z) | to do | Backend-Only Fix | `BE-01`, `BE-25` |
| 28 | [जोडिएको शुल्क नियम,तिरेको तर म्याद सकिएको,मासिक तिरेको नियम Not Implemented](https://app.clickup.com/1100320000029844/t/z8qgvck2z0) | to do | Needs Frontend Fix | `FE-10` *(+ `BE-10`)* |
| 29 | [Admin cannot choose the Branch](https://app.clickup.com/1100320000029844/t/z8qgvcp6ae) | to do | Already Fixed | None (`billing-branch-access.ts:3-15`, `policy.rs:1367`) |
| 30 | [Inconsistent Vehicle Reconciliation Display for Vehicles with Three Owners](https://app.clickup.com/1100320000029844/t/z8qgvcnfd7) | to do | Needs Frontend Fix | `FE-03` *(+ `BE-04`)* |
| 31 | [When Moving Inactive Members to the Blacklist](https://app.clickup.com/1100320000029844/t/z8qgvcnfzj) | to do | Backend-Only Fix | `BE-24` |
| 32 | [Vehicle Category Mapping Issue Occurs Sometimes](https://app.clickup.com/1100320000029844/t/z8qgvcn7fe) | to do | Needs Frontend Fix | `FE-05` *(+ `BE-07`)* |
| 33 | [Unnecessary Owner Detail Change Popup Displayed When Owner Name and TQMS ID Remain Unchanged](https://app.clickup.com/1100320000029844/t/z8qgvcp1x3) | to do | Needs Frontend Fix | `FE-04` *(+ `BE-06`)* |
| 34 | [Missing "कालो सूचीबाट हटाउने कारण" Field](https://app.clickup.com/1100320000029844/t/z8qgvck3ax) | to do | Backend-Only Fix | `BE-24` |
| 35 | [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) | to do | Needs Frontend Fix | `FE-29` *(C3, + `BE-26`)* |
| 36 | [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) | to do | Needs Frontend Fix | `FE-29` *(C3, + `BE-04`, `BE-26`)* |
| 37 | [Missing Myad miti in bluebook filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndkm) | to do | Needs Frontend Fix | `FE-29` *(+ `BE-26`)* |
| 38 | [Implement User Access](https://app.clickup.com/1100320000029844/t/z8qgvcn8c5) | to do | Needs Frontend Fix | `FE-20` |
| 39 | [Receipt Number Mismatch in eSewa Payments](https://app.clickup.com/1100320000029844/t/z8qgvcn80f) | to do | Needs Frontend Fix | `FE-11` *(+ `BE-11`)* |
| 40 | [शुल्क शीर्षक Not Displayed in रसिद सुधार](https://app.clickup.com/1100320000029844/t/z8qgvcn7nk) | to do | Already Fixed | None (`ReceiptRepairView.tsx:89`, `use-bills-list.ts:62`) |
| 41 | [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) | to do | Needs Frontend Fix | `FE-21` *(C5, + `BE-17`)* |
| 42 | [Make amount zero in शीर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcn7fz) | to do | Backend-Only Fix | `BE-19` |
| 43 | [बक्यौता / म्याद सूची section vehicle type](https://app.clickup.com/1100320000029844/t/z8qgvckv0u) | to do | Already Fixed | None (`VehicleComplianceFilters.tsx:119-128`) |
| 44 | [Vehicle Records Missing in सवारी धनी विवरण](https://app.clickup.com/1100320000029844/t/z8qgvckjg7) | to do | Needs Frontend Fix | `FE-27` *(+ `BE-25`)* |
| 45 | [Update Kaifiyat Column in PDF and Excel Reports](https://app.clickup.com/1100320000029844/t/z8qgvckh7k) | to do | Needs Frontend Fix | `FE-24` *(+ `BE-20`)* |
| 46 | [Cash Receipt Header Display Issue](https://app.clickup.com/1100320000029844/t/z8qgvckarn) | to do | Needs Frontend Fix | `FE-12` *(+ `BE-09`)* |
| 47 | [परिवर्तनको समीक्षा Not Displayed When Editing a Receipt](https://app.clickup.com/1100320000029844/t/z8qgvckbh2) | to do | Already Fixed | None (`ReceiptRepairView.tsx:461-569`) |
| 48 | [Search filter in the रसिदहरू section](https://app.clickup.com/1100320000029844/t/z8qgvck3fw) | to do | Needs Frontend Fix | `FE-11`, `FE-15` *(+ `BE-13`)* |
| 49 | [Forgot Password Functionality Not Working on Login Page](https://app.clickup.com/1100320000029844/t/z8qgvcjyut) | to do | Needs Frontend Fix | `FE-31` *(+ `BE-28`)* |

### Open — `in progress` (2)

| # | ClickUp Task | Status | Frontend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 50 | [Add Vehicle Last Digit Column to All Export Reports](https://app.clickup.com/1100320000029844/t/z8qgvcjxrn) | in progress | Needs Frontend Fix | `FE-25` *(+ `BE-20`, `BE-21`)* |
| 51 | [Issue in सदस्यता तथा कारोबार रिपोर्ट report](https://app.clickup.com/1100320000029844/t/z8qgvck4rm) | in progress | Needs Frontend Fix | `FE-26` *(+ `BE-22`)* |

### Verification — `done` (20)

| # | ClickUp Task | Status | Frontend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 52 | [Both Management Options Can Be Selected](https://app.clickup.com/1100320000029844/t/z8qgvckbtd) | done | Needs Frontend Fix | `FE-28` *(+ `BE-24`)* |
| 53 | [Updated Vehicle Number Not Displayed in Vehicle Dropdown for Billing](https://app.clickup.com/1100320000029844/t/z8qgvcpdec) | done | Needs Frontend Fix | `FE-06` |
| 54 | [Vehicle Category Mapping popup displayed](https://app.clickup.com/1100320000029844/t/z8qgvcn7nj) | done | Backend-Only Fix | `BE-07` |
| 55 | [विस्थापित Count mismatched](https://app.clickup.com/1100320000029844/t/z8qgvcnr18) | done | Needs Frontend Fix | `FE-28` *(+ `BE-24`)* |
| 56 | [Multiple Click](https://app.clickup.com/1100320000029844/t/z8qgvcjp9u) | done | Already Fixed | None (`FeeHeadDialog.tsx:37-86`, `billingRulesApi.ts:316`) |
| 57 | [Header search is not working](https://app.clickup.com/1100320000029844/t/z8qgvckbng) | done | Needs Frontend Fix | `FE-20` *(+ `BE-13`, `BE-16`)* |
| 58 | [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) | done | Needs Frontend Fix | `FE-01` *(C6, + `BE-01`, `BE-02`)* |
| 59 | [Amount mismatched in आम्दानी रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf78) | done | Needs Frontend Fix | `FE-24` *(+ `BE-20`)* |
| 60 | [Total rasid number mismatch in rasidharu](https://app.clickup.com/1100320000029844/t/z8qgvck3h4) | done | Needs Frontend Fix | `FE-15` *(+ `BE-13`)* |
| 61 | [Vehicle data is not displaying in TQMS Sadasya Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcpd66) | done | Needs Frontend Fix | `FE-07` *(+ `BE-08`)* |
| 62 | [Assigned Tags Disappear After Page Refresh in Members Section](https://app.clickup.com/1100320000029844/t/z8qgvcn8cw) | done | Needs Frontend Fix | `FE-28` |
| 63 | [Reason Field Not Mandatory When Displacing a Vehicle (सवारी विस्थापित)](https://app.clickup.com/1100320000029844/t/z8qgvcnfnj) | done | Needs Frontend Fix | `FE-28` *(C2)* |
| 64 | [Incorrect Vehicle Status After Blacklisting and विस्थापित](https://app.clickup.com/1100320000029844/t/z8qgvcnu6p) | done | Needs Frontend Fix | `FE-28` *(+ `BE-24`)* |
| 65 | [remove 0 -- when clicking the amount field](https://app.clickup.com/1100320000029844/t/z8qgvckbk7) | done | Needs Frontend Fix | `FE-13` |
| 66 | [VAT, Non-VAT information in Billing Entity UI](https://app.clickup.com/1100320000029844/t/z8qgvckbpv) | done | Already Fixed | None (`BillingEntitiesTable.tsx:13-82`) |
| 67 | [शीर्षक अनुसार रिपोर्ट export](https://app.clickup.com/1100320000029844/t/z8qgvckawx) | done | Needs Frontend Fix | `FE-32` |
| 68 | [फेरि लोड गर्नुहोस् button is not working in Prayogkartaharu section](https://app.clickup.com/1100320000029844/t/z8qgvcjy15) | done | Needs Frontend Fix | `FE-32` |
| 69 | [Add a button in ब्लुबुक अवधि in sabari bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcqeww) | done | Already Fixed | None (`VehicleSummary.tsx:120-125`) |
| 70 | [Add the sudhar vayo tag in edited receipt](https://app.clickup.com/1100320000029844/t/z8qgvcr9ay) | done | Already Fixed | None (`ReceiptActions.tsx:161-172`, `billing_actions.rs:6602-6726`) |
| 71 | [Unable to Generate Bills After Billing an Annual Fiscal Year-End Fee](https://app.clickup.com/1100320000029844/t/z8qgvcpd64) | done | Needs Frontend Fix | `FE-14` *(+ `BE-12`)* |

### Closed — `complete` (46)

| # | ClickUp Task | Status | Frontend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 72 | [Issue in सदस्यता तथा कारोबार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf77) | complete | Already Fixed | None |
| 73 | [Incorrect Vehicle Selection Behavior in सदस्यता तथा कारोबार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvckav4) | complete | Already Fixed | None |
| 74 | [भुक्तानी मिति Should Not Be Editable During Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvckjp3) | complete | Already Fixed | None |
| 75 | [Mapping popup display for little time in background](https://app.clickup.com/1100320000029844/t/z8qgvck4nx) | complete | Already Fixed | None |
| 76 | [Mismatched billing entity in sabari prakar niyam](https://app.clickup.com/1100320000029844/t/z8qgvcn7w6) | complete | Needs Frontend Fix | `FE-33` |
| 77 | [Unable to Add सवारी प्रकार Under an Existing बिलिङ सवारी श्रेणीको नाम](https://app.clickup.com/1100320000029844/t/z8qgvcnfg4) | complete | Already Fixed | None |
| 78 | [Cannot update बिलिङ सवारी श्रेणीको नाम](https://app.clickup.com/1100320000029844/t/z8qgvcnfee) | complete | Already Fixed | None |
| 79 | [Duplicate Sakha Code Validation Not Implemented](https://app.clickup.com/1100320000029844/t/z8qgvcnfjj) | complete | Already Fixed | None |
| 80 | [Remove Policy Type and Policy Number from Bima Filter in Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcnd0x) | complete | Already Fixed | None |
| 81 | [Missing filter in the Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcjnpy) | complete | Already Fixed | None *(preserved by C5)* |
| 82 | [Fix PDF Export Format in Sadasyata Tatha Karobar Report](https://app.clickup.com/1100320000029844/t/z8qgvcnd4v) | complete | Already Fixed | None |
| 83 | [सदस्यता तथा कारोबार रिपोर्ट issue](https://app.clickup.com/1100320000029844/t/z8qgvcn7va) | complete | Already Fixed | None |
| 84 | [Billing Niyams not implemented](https://app.clickup.com/1100320000029844/t/z8qgvcnfa1) | complete | Already Fixed | None |
| 85 | [Income Report (आम्दानी रिपोर्ट) PDF Layout Not Optimized for Practical Use](https://app.clickup.com/1100320000029844/t/z8qgvcn7qt) | complete | Already Fixed | None |
| 86 | [Total Amount Misaligned in आम्दानी रिपोर्ट Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjf7b) | complete | Already Fixed | None |
| 87 | [Receipt Layout Breaks When Member Name Is Too Long](https://app.clickup.com/1100320000029844/t/z8qgvcn7qq) | complete | Already Fixed | None |
| 88 | [Incorrect Owner Details Displayed on Bill](https://app.clickup.com/1100320000029844/t/z8qgvcjnn7) | complete | Already Fixed | None |
| 89 | [Phone number differ from live billing](https://app.clickup.com/1100320000029844/t/z8qgvcjm7j) | complete | Already Fixed | None |
| 90 | [Old vehicle is being displayed in sadasya suchi](https://app.clickup.com/1100320000029844/t/z8qgvcn8e1) | complete | Already Fixed | None |
| 91 | [आम्दानी रिपोर्ट Date Filter Not Working Correctly](https://app.clickup.com/1100320000029844/t/z8qgvck4cu) | complete | Already Fixed | None |
| 92 | [Vehicle Search is Repeated When Navigating Between Tabs](https://app.clickup.com/1100320000029844/t/z8qgvcncnq) | complete | Needs Frontend Fix | `FE-33` |
| 93 | [Duplicate Email Allowed During User Creation](https://app.clickup.com/1100320000029844/t/z8qgvcn7tx) | complete | Needs Frontend Fix | `FE-33` *(+ `BE-29`)* |
| 94 | [Columnsस्तम्भ](https://app.clickup.com/1100320000029844/t/z8qgvck4mx) | complete | Needs Frontend Fix | `FE-33` |
| 95 | [Can generate bill for another branch when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck4bm) | complete | Already Fixed | None *(preserved by C1)* |
| 96 | [Display Only the 5 Receipts in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcncpn) | complete | Already Fixed | None |
| 97 | [Delete button is not working inसामान्य बिलिङ](https://app.clickup.com/1100320000029844/t/z8qgvcn7ru) | complete | Needs Frontend Fix | `FE-33` |
| 98 | [ब्लुबुक अवधि (बाट/सम्म) Date Missing and Incorrect Date Format in Generated Bill](https://app.clickup.com/1100320000029844/t/z8qgvcjnw6) | complete | Already Fixed | None |
| 99 | [Cancelled rasid is being displayed in billing new](https://app.clickup.com/1100320000029844/t/z8qgvcn8a1) | complete | Already Fixed | None |
| 100 | [Create same common rule](https://app.clickup.com/1100320000029844/t/z8qgvcjzc6) | complete | Already Fixed | None |
| 101 | [Unable to Upload JPG, JPEG, and PDF any Files When Adding a New Rule](https://app.clickup.com/1100320000029844/t/z8qgvckgr0) | complete | Already Fixed | None |
| 102 | [Blacklisted Vehicle Can Generate a Bill After Being Deleted and Recreated in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjxjk) | complete | Already Fixed | None |
| 103 | [Incorrect Popup Displayed When Editing प्रयोगकर्ता](https://app.clickup.com/1100320000029844/t/z8qgvcjyke) | complete | Already Fixed | None |
| 104 | [Prevent Duplicate Entity Names creation](https://app.clickup.com/1100320000029844/t/z8qgvcjytz) | complete | Already Fixed | None |
| 105 | [when trying to edit प्रयोगकर्ता](https://app.clickup.com/1100320000029844/t/z8qgvcjy04) | complete | Already Fixed | None |
| 106 | [धनिको विवरण परिवर्तन Popup Appears Repeatedly](https://app.clickup.com/1100320000029844/t/z8qgvcjnya) | complete | Already Fixed | None |
| 107 | [In rasid haru](https://app.clickup.com/1100320000029844/t/z8qgvckbtc) | complete | Needs Frontend Fix | `FE-33` |
| 108 | [Added Fee Heading Disappears After Page Refresh](https://app.clickup.com/1100320000029844/t/z8qgvcnf75) | complete | Needs Frontend Fix | `FE-33` |
| 109 | [Popup shouldn't be displayed When Changing Vehicle Sthaniya in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjf3r) | complete | Already Fixed | None |
| 110 | [Add Owner Button Not Working](https://app.clickup.com/1100320000029844/t/z8qgvcjxun) | complete | Already Fixed | None |
| 111 | [Popup Appears When Generating the First Receipt After Editing Vehicle Information in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjpnd) | complete | Already Fixed | None |
| 112 | [Unable to Print Rasid from Rasidharu Section](https://app.clickup.com/1100320000029844/t/z8qgvcjnz8) | complete | Already Fixed | None |
| 113 | [Cannot preview receipt](https://app.clickup.com/1100320000029844/t/z8qgvcjm9k) | complete | Already Fixed | None |
| 114 | [Fiscal Year changed in Bill](https://app.clickup.com/1100320000029844/t/z8qgvckbwq) | complete | Already Fixed (Superseded by `z8qgvcncqj`) | None |
| 115 | [Admin Information Displayed in User Account After Switching Accounts in the Same Browser](https://app.clickup.com/1100320000029844/t/z8qgvcp212) | complete | Already Fixed | None |
| 116 | [Duplicate Vehicle Category Creation Issue](https://app.clickup.com/1100320000029844/t/z8qgvckbcq) | complete | Needs Frontend Fix | `FE-33` *(+ `BE-29`)* |
| 117 | [In Reports when logged in as User](https://app.clickup.com/1100320000029844/t/z8qgvck45d) | complete | Already Fixed | None |
