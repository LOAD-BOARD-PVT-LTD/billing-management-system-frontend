# Backend Fix Specification (`backend-fix.md`)

**Backend Repository:** `/home/anish-poudel/Desktop/billing/v1` (`HEAD d21450c` — local, untouched; NOT pulled)  
**Frontend Reference:** `/home/anish-poudel/Desktop/billing/billing-management-system-frontend` (`HEAD 476dde2` — freshly cloned from GitHub `LOAD-BOARD-PVT-LTD/billing-management-system-frontend`)  
**ClickUp Workspace:** Nistha Shrestha's Workspace (`1100320000029844`, Space `Internal Billing System`)  
**Total Tasks Audited:** **117** (`49 to do`, `2 in progress`, `20 done`, `46 complete`)  
**Backend Fixes Defined:** **29** consolidated minimal changes (`BE-01`–`BE-29`)  
**Frontend Counterpart:** [frontend-fix.md](file:///home/anish-poudel/Desktop/billing/frontend-fix.md)

> **Design Rules Applied:** Single concrete minimal change per defect (no options or alternatives). Intended functionality takes priority while preserving existing in-memory index optimizations (`VehicleReadIndex`, `ReportIndex`, ETag caching, and single-pass filters).

---

## Conflict Resolutions Applied (Confirmed Decisions)

| ID | Conflicting Tasks | Applied Decision |
|---|---|---|
| **C1** | [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) vs [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) vs [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) | Default `User`/`Operator` grants `BillResource: [CREATE, READ, PRINT, REPRINT]` and `ReportResource: [READ, EXPORT]`. On tenant-scoped **bill-read routes** (`/api/v1/bills/list`, `/api/v1/bills/by-vehicle`, `/api/v1/read/BillResource/*`, `/api/v1/read_all/BillResource`, `/api/v1/search/BillResource/*`, `/api/v1/streams/*/BillResource/*`, `/api/v1/bills/logs*` — **explicitly excluding `/api/integrations/lodbod/*`**), default `User` reads **ALL branches within the user's tenant scope** unless an Admin explicitly restricts `branchScope` via per-user override. Bill `CREATE`, Reports, and any permitted bill mutations remain locked to `OWN_BRANCH`; `z8qgvck4eq` blocks editing/cancelling other users'/Admin receipts; explicit `ALL_BRANCHES` view-only overrides strip edit/cancel/delete/SMS. |
| **C2** | [Reason Field Not Mandatory When Displacing a Vehicle (सवारी विस्थापित)](https://app.clickup.com/1100320000029844/t/z8qgvcnfnj) (Description vs Comment 1) | Displacement reason field is **optional** (NOT mandatory; backend defaults blank reason to `"प्रयोगकर्ताद्वारा विस्थापित"`) across both `/dashboard/members` and `/dashboard/vehicle-information`. |
| **C3** | [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) vs [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) | Keep `सबै मिति` date-preset dropdown (locking `देखि मिति`/`सम्म मिति` unless `आफैं छान्ने`) on billing tabs (`सदस्यता`, `कहिले बिल नतिरेको`, `तिरेको तर म्याद सकिएको`, `मासिक तिरेको`), and remove `सबै मिति` with directly editable `देखि मिति`/`सम्म मिति` on document tabs (`जाँचपास`, `रुट परमिट`, `ब्लुबुक`, `बीमा`). |
| **C4** | [Total Amount Misaligned in Rasid haru Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjm8f) (Description vs Comment 3) | Remove ONLY the duplicate misaligned `कुल रकम` summary footer bar in the frontend Excel export (`FE-16`), keeping the `कुल रकम` column and its column-aligned `जम्मा` total row. |
| **C5** | [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) vs [Missing filter in the Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcjnpy) | Keep Mahasangh Report `आम्दानी शीर्षक` dropdown restricted to `मासिक तिरेको नियम` / `सदस्यता नविकरण शुल्क` (preserving `z8qgvcjnpy`); fix only the broken branch ID expansion, UTC `paidAt` date shift, and pinned default `fiscalYear`. |
| **C6** | [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) vs [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) | Treat distinct TQMS `VehicleId`s as separate vehicles: a new vehicle reusing old plate A shows 0 old bills; renamed vehicle B keeps its full A+B chain; searching an un-reused old plate A still shows all 4 bills. |

> Note: [Fiscal Year changed in Bill](https://app.clickup.com/1100320000029844/t/z8qgvckbwq) (`complete`) was intentionally superseded by [देखि मिति and सम्म मिति Should Automatically Update When Changing Fiscal Year](https://app.clickup.com/1100320000029844/t/z8qgvcncqj) (`END_OF_MONTH`/`END_OF_FISCAL_YEAR` auto end-dates) and requires no rollback.

---

## Actionable Backend Fixes (`BE-01` – `BE-29`)

### `BE-01` — Stamp `vehicleUid`, initialize `confirmedProfile`, and sync bill updates on generic bill creation
- **Tasks Solved:** [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) (`to do`), [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) (`to do`), [Receipt Displays Updated Vehicle Number Instead of the Original Vehicle Number](https://app.clickup.com/1100320000029844/t/z8qgvcp1qb) (`to do`), [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) (`done`), [Vehicle Not Displayed in सवारी धनी विवरण Search](https://app.clickup.com/1100320000029844/t/z8qgvck38z) (`to do`)
- **Affected Routes:** `POST /api/v1/create/BillResource`, `POST /api/v1/bills/create`
- **Verified Root Cause:** The frontend creates bills via `POST /api/v1/create/BillResource` (`v1/src/actions.rs::write_http_payload`, lines `3294-3560`), which never calls `crate::vehicle_reconciliation::ensure_confirmed_vehicle_and_stamp_bill` (called only in `v1/src/billing_actions.rs::create_bill:5300`). As a result, UI-created bills lack `vehicleUid`, `VehicleResource` lacks `confirmedProfile`/`version` (disabling sync protection), and post-bill plate/owner changes are never recorded onto `VehicleResource`/`VehicleHistoryResource`. Additionally, `ensure_confirmed_vehicle_and_stamp_bill` (`v1/src/vehicle_reconciliation.rs:5579-5615, 5703`) syncs `VehicleNumber` but ignores updated `Owners`/`ownerName`/`phone` and writes directly via `cache.write` without calling `on_resource_mutated`.
- **Minimal Required Change:**
  1. In `v1/src/actions.rs::write_http_payload` (`lines 3520-3560`), invoke `crate::vehicle_reconciliation::ensure_confirmed_vehicle_and_stamp_bill` for non-general `ResourceName::BillResource` creates.
  2. In `v1/src/vehicle_reconciliation.rs::ensure_confirmed_vehicle_and_stamp_bill` (`lines 5579-5615, 5703`), sync non-empty bill `vehicle.owners` / `ownerName`+`phone` onto `VehicleResource.Owners` when changed, and notify the cache via `on_resource_mutated` instead of raw `cache.write`.
- **Optimization Note:** Uses the existing O(1) `VehicleReadIndex` lookup with zero extra database round-trips on the hot path.

---

### `BE-02` — Enforce `VehicleId` conflict guards on history/alias expansion (C6)
- **Tasks Solved:** [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) (`to do`), [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) (`to do`), [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) (`done`)
- **Affected Routes:** `GET /api/v1/bills/by-vehicle`, `GET /api/v1/bills/list`, `GET /api/v1/members/list`, `GET /api/v1/vehicles/list`
- **Verified Root Cause:**
  - `v1/src/views.rs::bills_by_vehicle_handler` (`lines 10305-10378`) calls `derived.vehicle_aliases.resolve(None, Some(num))` (discarding supplied `vehicle_ids`) and runs `hist_idx.expand_query(token)` on every plate string, merging a renamed vehicle A's history and `VehicleId` into a new vehicle B that reused plate A — bypassing the VID-mismatch guard at lines `10548-10559`.
  - `v1/crates/narayani-vehicle-history/src/lib.rs::VehicleSearchExpansion::matches_identifiers` (`lines 1273-1322`) falls through from `matched_vehicle_ids` (lines `1289-1297`) to `matched_norm_numbers` (lines `1299-1319`) without rejecting when both sides carry non-empty differing `VehicleId`s.
  - `v1/src/views.rs::bills_list_handler` (`lines 2637-2725`) merges distinct `VehicleId`s into the same expansion when an old plate has been reused by a newer active `VehicleResource`.
- **Minimal Required Change:**
  1. In `v1/src/views.rs::bills_by_vehicle_handler` (`lines 10305-10378`), when `vehicle_ids` is non-empty, expand aliases/history strictly via `vehicle_ids` / `vehicle_uids` and skip plate-only `vehicle_aliases.resolve(None, Some(num))` and plate-token `hist_idx.expand_query(num)`.
  2. In `v1/crates/narayani-vehicle-history/src/lib.rs::VehicleSearchExpansion::matches_identifiers` (`lines 1289-1300`), return `false` immediately whenever `!self.matched_vehicle_ids.is_empty()` and the candidate `vehicle_id` is non-empty and absent from `self.matched_vehicle_ids`.
  3. In `v1/src/views.rs::bills_list_handler` (`lines 2637-2725`), when a searched plate matches an active `VehicleResource` whose `VehicleId` differs from an older renamed vehicle's history node, do not merge both `VehicleId`s into one expansion; keep full rename-chain expansion when searching the renamed plate or an un-reused old plate.
- **Optimization Note:** Short-circuiting on `VehicleId` mismatch trims false-positive candidate scans during `bills_list` and `members_list`.

---

### `BE-03` — Cold-load `BillResource` and `VehicleHistoryResource` before TQMS sync protection checks
- **Tasks Solved:** [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) (`to do`), [Receipt Displays Updated Vehicle Number Instead of the Original Vehicle Number](https://app.clickup.com/1100320000029844/t/z8qgvcp1qb) (`to do`)
- **Affected Routes:** `GET /api/v1/tqms/vehicles/details/{plate}`
- **Verified Root Cause:** `v1/src/tqms_integration.rs::get_vehicle_details` (`lines 6444-6448`) calls `ensure_tqms_vehicles_in_cache_and_db` without loading `BillResource` first. Inside `ensure_tqms_vehicles_in_cache_and_db` (`lines 1615-1620, 1717-1740`), an empty `report_index` causes `is_protected` to evaluate to `false`, allowing lines `1782-1812` to overwrite a billed vehicle's `VehicleNumber`/profile in-place before reconciliation runs.
- **Minimal Required Change:** At the start of `v1/src/tqms_integration.rs::ensure_tqms_vehicles_in_cache_and_db` (`line 1605`), call `crate::views::ensure_cache_buckets_loaded(&s_data, &[ResourceName::BillResource, ResourceName::VehicleHistoryResource]).await` before evaluating `is_protected`.
- **Optimization Note:** `ensure_cache_buckets_loaded` is an O(1) atomic flag check once buckets are warm.

---

### `BE-04` — Align positional multi-owner role classification (`owners[0]=Sanchalak`, `owners[1]=Sawari Dhani`, `owners[2+]=Paper`)
- **Tasks Solved:** [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) (`to do`), [Inconsistent Vehicle Reconciliation Display for Vehicles with Three Owners](https://app.clickup.com/1100320000029844/t/z8qgvcnfd7) (`to do`), [In Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcn7gb) (`to do`), [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) (`to do`)
- **Affected Routes:** `POST /api/v1/vehicles/reconcile/evaluate`, `POST /api/v1/vehicles/reconcile/commit`, `GET /api/v1/members/list`, `GET /api/v1/vehicles/compliance/arrears`
- **Verified Root Cause:**
  - `v1/src/vehicle_reconciliation.rs::classify_owner_role_group` (`lines 818-824`) maps `index == 0 => "DHANI"` and `index >= 1 => "PAPER"` with empty `"SANCHALAK"`, conflicting with frontend `resolve-tqms-vehicle-owners.ts:34-67`.
  - `v1/src/vehicle_reconciliation.rs::commit_vehicle_reconciliation` (`lines 3520-3555`) overwrites top-level `ownerName` with `owners.first()` and deletes `sanchalakName`.
  - `v1/crates/narayani-storage/src/derived.rs::ProjectedVehicle::from_resource` (`lines 1703-1797`) stores `owners[0]` in `owner_name`, leaves `operator_name` empty, and drops `owners[1]`.
- **Minimal Required Change:**
  1. In `v1/src/vehicle_reconciliation.rs::classify_owner_role_group` (`lines 818-824`), when `total >= 2` and no explicit role flag is present, map `index == 0 => "SANCHALAK"`, `index == 1 => "DHANI"`, `index >= 2 => "PAPER"`.
  2. In `v1/src/vehicle_reconciliation.rs::commit_vehicle_reconciliation` (`lines 3520-3555`), write `sanchalakName = owners[0]` and `ownerName = owners[1]` (when `len >= 2`, else `owners[0]`).
  3. In `v1/crates/narayani-storage/src/derived.rs::ProjectedVehicle::from_resource` (`lines 1703-1797`), when `owners.len() > 1` with no explicit role flag, set `operator_name = owners[0].Name` and `owner_name = owners[1].Name`.
- **Optimization Note:** Zero extra allocations; aligns projected index fields in a single pass.

---

### `BE-05` — Fix multi-sthaniya branch copy creation and `/` branch splitting
- **Tasks Solved:** [Sabari Vetena when sthaniya is added](https://app.clickup.com/1100320000029844/t/z8qgvcn88d) (`to do`)
- **Affected Routes:** `POST /api/v1/tqms/vehicles/search`, `GET /api/v1/tqms/vehicles/details/{plate}`, `POST /api/v1/vehicles/reconcile/evaluate`, `POST /api/v1/create/BillResource`
- **Verified Root Cause:** In `v1/src/tqms_integration.rs::ensure_tqms_vehicles_in_cache_and_db` (`lines 1815-1848, 1903-2029`), when a vehicle gains a second sthaniya, `missing_branch_copies` enqueues a clone, but line `1903` calls `find_matching_vehicle_resource` without filtering by `sangh_branch` — matching the original branch row and hitting `continue;` at line `2029`. Meanwhile `apply_tqms_snapshot_only` (`line 1771`) does not append newly added `SanghBranch` values on protected rows, and `narayani_core::split_sangh_branches` (`v1/crates/narayani-core/src/tenant.rs:110`) splits only on `','` and `';'` (missing `'/'`).
- **Minimal Required Change:**
  1. In `v1/src/tqms_integration.rs::ensure_tqms_vehicles_in_cache_and_db` (`lines 1815-1848, 1903`), stamp the single target branch on each clone with `narayani_core::set_single_sangh_branch_on_vehicle_value(&mut clone_item, &br)` and match `known_db_vehicles` scoped to the candidate item's `sangh_branch` slug.
  2. In `apply_tqms_snapshot_only` (`line 1771`), append newly added `SanghBranch` values onto protected rows without modifying confirmed owner/plate fields.
  3. In `v1/crates/narayani-core/src/tenant.rs:110` (`split_sangh_branches`), include `'/'` as a separator alongside `','` and `';'`.
- **Optimization Note:** Eliminates false `IDENTITY_LINK_REQUIRED` candidate scans caused by missing branch copies.

---

### `BE-06` — Do not raise owner-identity reconciliation diffs when owner name and `ownerId` are unchanged
- **Tasks Solved:** [Unnecessary Owner Detail Change Popup Displayed When Owner Name and TQMS ID Remain Unchanged](https://app.clickup.com/1100320000029844/t/z8qgvcp1x3) (`to do`)
- **Affected Routes:** `POST /api/v1/vehicles/reconcile/evaluate`
- **Verified Root Cause:** In `v1/src/vehicle_reconciliation.rs::compare_profiles` (`lines 1169-1280`), `CanonicalOwnerTuple` compares `owner_id`, `email_norm`, `citizenship_norm`, `phone_norm`, `address_norm`, and `role_group`. Lines `1221-1279` set `requires_owner_decision = true` and emit `ownerIdentity` / `sanchalak` / `paperOwner` diffs even when only email, citizenship, phone, or a missing legacy `ownerId` changed while owner names and TQMS IDs match.
- **Minimal Required Change:** In `v1/src/vehicle_reconciliation.rs::compare_profiles` (`lines 1169-1280`), set `requires_owner_decision = true` and emit owner-identity diffs (`ownerName`, `sanchalak`, `paperOwner`, `ownerIdentity`) ONLY when an owner's normalized name changed OR both sides carry non-empty differing `ownerId`s. Route `sanchalak`/`paperOwner` phone-only changes to non-identity contact diffs and omit `ownerIdentity` for email, citizenship, or missing-legacy-`ownerId` differences.
- **Optimization Note:** Reduces unnecessary reconciliation commits on unchanged owner profiles.

---

### `BE-07` — Return `vehicleCategoryId`/`vehicleCategoryName` from reconciliation V2 DTOs and stop 300s browser caching on `VehicleTypes`
- **Tasks Solved:** [Vehicle Category Mapping Issue Occurs Sometimes](https://app.clickup.com/1100320000029844/t/z8qgvcn7fe) (`to do`), [Vehicle Category Mapping popup displayed](https://app.clickup.com/1100320000029844/t/z8qgvcn7nj) (`done`)
- **Affected Routes:** `POST /api/v1/vehicles/reconcile/evaluate`, `POST /api/v1/vehicles/reconcile/commit`, `GET /api/v1/read_all/VehicleTypes`
- **Verified Root Cause:** `build_billing_vehicle_dto` (`v1/src/vehicle_reconciliation.rs:2317-2366`) and `build_tqms_vehicle_dto` (`lines 2368-2395`) omit `vehicleCategoryId` and `vehicleCategoryName`, forcing fallback lookups against `GET /api/v1/read_all/VehicleTypes`. Meanwhile `read_all_vehicle_types` (`v1/src/tqms_integration.rs:4775, 4787, 4854`) returns `Cache-Control: private, max-age=300`, serving stale lists that omit newly synced TQMS vehicle types.
- **Minimal Required Change:**
  1. In `v1/src/vehicle_reconciliation.rs` (`lines 2317-2395`), populate `vehicleCategoryId` and `vehicleCategoryName` from `cache.derived().category_lookup` in both `build_billing_vehicle_dto` and `build_tqms_vehicle_dto`.
  2. In `v1/src/tqms_integration.rs::read_all_vehicle_types` (`lines 4775, 4787, 4854`), change `Cache-Control` from `private, max-age=300` to `private, no-cache` while retaining ETag `304 Not Modified` revalidation.
- **Optimization Note:** Uses the already-built O(1) `category_lookup` map and preserves bandwidth via ETag `304`.

---

### `BE-08` — Do not classify real TQMS vehicles with empty `all_sangh_branches` as placeholder rows
- **Tasks Solved:** [Vehicle data is not displaying in TQMS Sadasya Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcpd66) (`done`)
- **Affected Routes:** `GET /api/v1/vehicles/list`
- **Verified Root Cause:** `v1/crates/narayani-storage/src/derived.rs::ProjectedVehicle::from_resource` (`lines 1877-1884`) sets `branch_is_placeholder = true` (and `is_placeholder_other = true`) whenever `all_sangh_branches.is_empty()`, causing `vehicles_list_handler` (`v1/src/views.rs:8178-8188`) to drop real TQMS vehicles lacking a stamped `sangh_branch` field.
- **Minimal Required Change:** In `v1/crates/narayani-storage/src/derived.rs:1877-1884`, set `branch_is_placeholder = true` only when `!all_sangh_branches.is_empty()` and every entry is a placeholder (do not mark empty `all_sangh_branches` as placeholder when `has_real_tqms_vid` is true).
- **Optimization Note:** Eliminates false empty results that trigger the expensive client-side legacy fallback scan.

---

### `BE-09` — Fix backend receipt PDF label, Nepali payment method/date, regional offices, and stroke weight
- **Tasks Solved:** [In samanya billing](https://app.clickup.com/1100320000029844/t/z8qgvcqpfa) (`to do`), [Cash Receipt Header Display Issue](https://app.clickup.com/1100320000029844/t/z8qgvckarn) (`to do`)
- **Affected Routes:** `POST /api/v1/bills/create` (PDF generation), `POST /api/integrations/lodbod/v1/payments/vehicle-receipts` (PDF generation)
- **Verified Root Cause:**
  - `v1/crates/narayani-pdf-pubsub/src/narayani_pdf.rs:494-497` (plus HTML templates `v1/NarayaniReceiptTemplate.html:489` and `v1/crates/narayani-pdf-pubsub/templates/loadboard-sthaniya/NarayaniReceiptTemplate.html:489`) prints `ग्राहकको नाम:` instead of `सदस्यको नाम:` for `is_general_bill`.
  - `v1/crates/narayani-pdf-pubsub/src/receipt_data.rs:289-310` includes `content.note` even when `is_general_bill == true`, leaves payment methods untranslated in English, and omits `भुक्तानी प्रकार (...)`.
  - `v1/crates/narayani-pdf-pubsub/templates/loadboard-sthaniya/branch_template.json:19` still reads `चितवन, परासी, काठमाडौं, पोखरा`.
  - `receipt_data.rs:344` & `narayani_pdf.rs:1129` print `printed_date_en` (English) instead of Nepali BS date; `narayani_pdf.rs:19-21, 983-1055` uses lighter `0.7` stroke widths and muted ink.
- **Minimal Required Change:**
  1. Replace `ग्राहकको नाम:` with `सदस्यको नाम:` in `narayani_pdf.rs:494-497` and both backend `NarayaniReceiptTemplate.html:489` files.
  2. In `receipt_data.rs:289-310`, translate payment methods (`Cash`→`नगद`, `eSewa`→`इसेवा`, `Bank Transfer`→`बैंक ट्रान्सफर`, `Cheque`→`चेक`, `Online`→`अनलाइन`), format as `भुक्तानी प्रकार ({method_np})`, and omit `content.note` when `is_general_bill == true` (append Nepali note only on non-general bills).
  3. Update `branch_template.json:19` to `चितवन, बीरगंज, काठमाडौं, पथलैया`.
  4. Render `printed_date_np` (BS date in Devanagari digits) at `receipt_data.rs:344` & `narayani_pdf.rs:1129`; darken `INK_BODY`/`INK_MUTED` and increase remarks/divider stroke widths (`narayani_pdf.rs:19-21, 983-1055`) from `0.7` to `0.95`.
- **Optimization Note:** Pure string/style constants in PDF rendering; zero runtime overhead.

---

### `BE-10` — Enforce linked fee rules on generic `POST /api/v1/create/BillResource`
- **Tasks Solved:** [जोडिएको शुल्क नियम,तिरेको तर म्याद सकिएको,मासिक तिरेको नियम Not Implemented](https://app.clickup.com/1100320000029844/t/z8qgvck2z0) (`to do`)
- **Affected Routes:** `POST /api/v1/create/BillResource`
- **Verified Root Cause:** `crate::settings::evaluate_linked_fee_rules` (`v1/crates/narayani-settings/src/lib.rs:1383-1474`) is invoked in `POST /api/v1/bills/create` (`v1/src/billing_actions.rs:5158-5210`) but never in `POST /api/v1/create/BillResource` (`v1/src/actions.rs::write_http_payload`, around line `3415`), which is the endpoint the frontend actually calls.
- **Minimal Required Change:** In `v1/src/actions.rs::write_http_payload` (around line `3415`, right next to blacklist and overlap checks for non-general `BillResource`), invoke `crate::settings::evaluate_linked_fee_rules` against the tenant's `app_settings.billing.linked_fee_rules` and tenant bills when `enabled == true`, returning the same `LINKED_FEE_REQUIRED` / `LINKED_FEE_DUPLICATE` error responses as `POST /api/v1/bills/create`.
- **Optimization Note:** Short-circuits immediately when `linked_fee_rules.enabled == false`.

---

### `BE-11` — Always populate `periodEnd` on eSewa/Lodbod bill creation
- **Tasks Solved:** [Receipt Number Mismatch in eSewa Payments](https://app.clickup.com/1100320000029844/t/z8qgvcn80f) (`to do`)
- **Affected Routes:** `POST /api/integrations/lodbod/v1/payments/vehicle-receipts`
- **Verified Root Cause:** `v1/src/billing_actions.rs::resolve_period_end_for_selected_fees` (`lines 705-727`) only handles monthly `period_id`s matched against hardcoded fiscal year `"2083/84"`. It returns `None` for fiscal-year `periodId`s (`"2082/83"`), empty `fee.periods` (`ONE_TIME`/annual fees), or mismatched BS years, causing line `3839` to omit `periodEnd` completely from eSewa `BillResource` records.
- **Minimal Required Change:** In `v1/src/billing_actions.rs::resolve_period_end_for_selected_fees` (`lines 705-727`): (a) for monthly `period_id` (`YYYY-MM`), derive exact BS month-end AD date via `narayani_calendar` from the period's own BS year/month (removing hardcoded `"2083/84"`); (b) for fiscal-year `period_id` (`YYYY/YY`) or `END_OF_FISCAL_YEAR`/annual rules with empty `periods`, resolve that fiscal year's end date; (c) fall back to payment `billingDate` for same-day one-time fees.
- **Optimization Note:** O(1) calendar lookup during bill creation.

---

### `BE-12` — Check `frequency` before `period` in `item_is_periodic_validity_extending`
- **Tasks Solved:** [Unable to Generate Bills After Billing an Annual Fiscal Year-End Fee](https://app.clickup.com/1100320000029844/t/z8qgvcpd64) (`done`)
- **Affected Routes:** `POST /api/v1/create/BillResource`, `POST /api/v1/bills/create`
- **Verified Root Cause:** `v1/src/billing_actions.rs::item_is_periodic_validity_extending` (`lines 378-401`) reads `item.get("period").or_else(|| item.get("frequency"))`. Annual FY-end rules send `frequency: "ONE_TIME"`, `period: "FISCAL_YEAR"`, `validity: "END_OF_FISCAL_YEAR"`. Checking `period` first bypasses the `"ONE_TIME"` early `false` and treats annual fees as periodic validity-extending through the entire fiscal year — rejecting subsequent bills with HTTP `409 VALIDITY_PERIOD_OVERLAP`.
- **Minimal Required Change:** In `v1/src/billing_actions.rs::item_is_periodic_validity_extending` (`lines 378-401`), inspect `item.get("frequency")` first and return `false` immediately whenever `frequency` normalizes to `"ONE_TIME"` (or `validity == "END_OF_FISCAL_YEAR"` without `frequency == "PERIODIC"`).
- **Optimization Note:** Removes spurious overlap scans on one-time annual items.

---

### `BE-13` — Fix `GET /api/v1/bills/list` sorting, search matching, `periodEnd`, and missing `branchId`/`branchCode`
- **Tasks Solved:** [Fix Sorting and Filtering Issues in रसिदहरू Section](https://app.clickup.com/1100320000029844/t/z8qgvcqpd3) (`to do`), [Search filter in the रसिदहरू section](https://app.clickup.com/1100320000029844/t/z8qgvck3fw) (`to do`), [Total rasid number mismatch in rasidharu](https://app.clickup.com/1100320000029844/t/z8qgvck3h4) (`done`), [Header search is not working](https://app.clickup.com/1100320000029844/t/z8qgvckbng) (`done`)
- **Affected Routes:** `GET /api/v1/bills/list`
- **Verified Root Cause:**
  - `trailing_digits` (`v1/src/views.rs:216-223`) matches only ASCII digits, collapsing Devanagari-digit vehicle numbers to `0`.
  - `cmp_bills` (`v1/src/views.rs:2965-3061`) has no `"paymentDate"` arm (falling back to `paidAt` timestamp instead of `billing_date`) and flips empty strings to first position on `asc`.
  - `ProjectedReceipt::from_bill` (`v1/crates/narayani-storage/src/report_index.rs:682-705, 766-780`) fabricates `period_end` from `billing_date` when empty and omits secondary owners from `vehicle.Owners`.
  - `bills_list_handler` (`v1/src/views.rs:2891-2913`) does not match `r.receipt_id.to_string()`, separator-stripped `r.receipt_number`, or multi-word whitespace-tokenized AND queries.
  - `BillsListRowDto` (`v1/src/views.rs:2261-2292, 3158-3165`) omits `branchId` and `branchCode`.
- **Minimal Required Change:**
  1. Normalize Devanagari digits (`०..=९` → `'0'..='9'`) in `v1/src/views.rs::trailing_digits` (`lines 216-223`).
  2. In `v1/src/views.rs::cmp_bills` (`lines 2965-3061`), match `"paymentDate"` alongside `"billingDate"` on `a.billing_date` and keep empty/`None` values sorted last regardless of `sort_dir` for `vehicleNumber`, `finalDigits`, `memberNumber`, `validUntil`, `paymentDate`/`billingDate`, and `receiptNumber`.
  3. In `v1/crates/narayani-storage/src/report_index.rs:682-705, 766-780`, leave `period_end = None` / `period_end_str = ""` when `period_end_raw` is empty, and capture secondary owner names from `vehicle.Owners` on `ProjectedReceipt`.
  4. In `v1/src/views.rs:2891-2913`, match `r.receipt_id.to_string()`, separator-stripped `r.receipt_number`, and whitespace-tokenized AND matching across owner/operator/receipt fields.
  5. Add `branchId` and `branchCode` to `BillsListRowDto` (`v1/src/views.rs:2261-2292, 3158-3165`).
- **Optimization Note:** Precomputed inside `ProjectedReceipt` on index build; keeps query-time search single-pass.

---

### `BE-14` — Build receipt filter branch & user dropdowns from canonical active records only
- **Tasks Solved:** [All Sakha and प्रयोगकर्ता Names Not Displayed in Rasidharu section's Sakha(शाखा and प्रयोगकर्ता filter dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcjp28) (`to do`)
- **Affected Routes:** `GET /api/v1/bills/list`
- **Verified Root Cause:** `v1/src/views.rs::bills_list_handler` (`lines 2835-2849`) unconditionally appends raw historical `r.branch_name` strings (re-introducing deleted/renamed branches, e.g., 16 shown when 15 exist) and raw `r.created_by_name`/`r.created_by_username` emails on top of `cache.report_index.all_branches` and `cache.report_index.users`.
- **Minimal Required Change:** In `v1/src/views.rs:2835-2849`, populate `opt_branches` strictly from active tenant branches in `cache.report_index.all_branches` (falling back to `r.branch_name` only when `all_branches` is empty), and resolve receipt `created_by_id`/`created_by_username` to active user display names in `cache.report_index.users` instead of emitting raw emails alongside names.
- **Optimization Note:** Reduces filter-option set size and avoids duplicate string allocations per scan.

---

### `BE-15` — Default `User`/`Operator` to tenant-wide bill reads (excluding Lodbod integrations), own-branch writes/reports, and view-only `ALL_BRANCHES` overrides (C1)
- **Tasks Solved:** [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) (`to do`), [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) (`to do`), [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) (`to do`)
- **Affected Routes:** `GET /api/v1/bills/list`, `GET /api/v1/bills/by-vehicle`, `GET /api/v1/read/BillResource/*`, `GET /api/v1/read_all/BillResource`, `GET /api/v1/search/BillResource/*`, `GET /api/v1/streams/*/BillResource/*`, `GET /api/v1/bills/logs*`, `DELETE /api/v1/delete/BillResource/{id}`, `PUT /api/v1/update/BillResource/{id}`, `GET /api/v1/bootstrap` (**excludes `/api/integrations/lodbod/*`**)
- **Verified Root Cause:**
  - `default_branch_billing_policy` (`v1/crates/narayani-auth/src/policy.rs:1441-1505`) denies `BillResource:READ` and omits `ReportResource:[READ, EXPORT]`, hiding `रसीदहरू` completely for `User`.
  - `resolve_effective_bill_branch_filter` (`v1/src/permissions.rs:995-1055`) does not distinguish tenant-wide bill reads from own-branch bill creates/mutations/reports.
  - `resolve_effective_policy` (`v1/crates/narayani-auth/src/policy.rs:1581-1790`) does not strip `BillResource` write actions or `SettingResource:MANAGE_SMS` when a non-admin user has an explicit `ALL_BRANCHES` receipt override.
  - `v1/src/actions.rs::delete` (`lines 4734-4820`) omits `resolve_effective_bill_branch_filter` + `check_bill_creator_ownership` for `ResourceName::BillResource`, and `update_http_payload` (`line 1359`) checks `BillResource:UPDATE` instead of `VOID`/`CANCEL` when transitioning `status` to a cancelled state.
- **Minimal Required Change:**
  1. In `v1/crates/narayani-auth/src/policy.rs:1441-1505` (`default_branch_billing_policy`), move `action::READ` from `deny["BillResource"]` to `allow["BillResource"]` (`[CREATE, READ, PRINT, REPRINT]`) and add `allow.insert("ReportResource", svec(&[action::READ, action::EXPORT]))`, keeping `branch_scope = Some("OWN_BRANCH")` so bill `CREATE`, mutations, and reports stay branch-locked.
  2. In `v1/src/permissions.rs:995-1055`, add `resolve_effective_bill_read_branch_filter(req, cache)` returning `None` (all branches inside the user's tenant scope) for tenant-scoped bill-read routes (`/api/v1/bills/list`, `/api/v1/bills/by-vehicle`, `/api/v1/read/BillResource/*`, `/api/v1/read_all/BillResource`, `/api/v1/search/BillResource/*`, `/api/v1/streams/*/BillResource/*`, `/api/v1/bills/logs*` — **excluding `/api/integrations/lodbod/*`**) unless an explicit `UserPermissionOverride` restricts `branch_scope` to `OWN_BRANCH` or `SPECIFIC_BRANCHES`. Wire `bills_list_handler` (`v1/src/views.rs:2376-2475`) and the listed bill-read handlers to use `resolve_effective_bill_read_branch_filter`, while keeping `resolve_effective_bill_branch_filter` on bill `CREATE`, mutations, and reports.
  3. In `v1/crates/narayani-auth/src/policy.rs::resolve_effective_policy` (`lines 1581-1790`), when a non-admin user has an explicit `ALL_BRANCHES` override, strip `BillResource` write actions (`UPDATE`, `CORRECT`, `REPAIR_INVOICE`, `VOID`, `CANCEL`, `DELETE`) and `SettingResource:MANAGE_SMS` so all-branch receipt access is strictly view-only.
  4. In `v1/src/actions.rs::delete` (`lines 4734-4820`), enforce `resolve_effective_bill_branch_filter` + `check_bill_creator_ownership` for `ResourceName::BillResource`; in `update_http_payload` (`line 1359`), enforce `VOID`/`CANCEL` permission when `BillResource.status` transitions to a cancelled state.
- **Optimization Note:** Reuses the existing cached effective policy snapshot (`perm_ver` + `branch_scope` fingerprint). Also ensure any pre-existing live DB `PermissionResource` rows (e.g., `id: 24` documented in `v1/backend.md`) are updated to match this baseline.

---

### `BE-16` — Preserve server-assigned `receiptNumber` on `PUT /api/v1/update/BillResource/{id}`
- **Tasks Solved:** [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) (`to do`), [Header search is not working](https://app.clickup.com/1100320000029844/t/z8qgvckbng) (`done`)
- **Affected Routes:** `PUT /api/v1/update/BillResource/{id}`
- **Verified Root Cause:** `v1/src/actions.rs::update_http_payload` (`lines 1748-1864`) preserves `createdBy` (`preserve_bill_creator_on_update`) but does NOT preserve `inner_content.receiptNumber`. When the frontend immediately calls `attachReceiptPdfToBill` without `receiptNumber`, the server-assigned `{branchCode}.{seq}` (`0.1`) is wiped and falls back to `{branchCode}.{dbId}`.
- **Minimal Required Change:** In `v1/src/actions.rs::update_http_payload` (`lines 1850-1864`), preserve the existing stored `inner_content.receiptNumber` whenever the incoming `BillResource` update omits or blanks `receiptNumber`.
- **Optimization Note:** O(1) field copy on existing `BillResource` update.

---

### `BE-17` — Fix Mahasangh Report UTC date shift, FIFO tie-break, multi-branch ID expansion, and `अवधि महिना` span calculation (C5)
- **Tasks Solved:** [Incorrect Record Ordering in Mahasangh Report After Applying Date Filter](https://app.clickup.com/1100320000029844/t/z8qgvck4f3) (`to do`), [Receipt Sorting Issue in Reports](https://app.clickup.com/1100320000029844/t/z8qgvcnfqw) (`to do`), [Avoid Duplicate Vehicle bill in महासंघ रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcnvbq) (`to do`), [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) (`to do`)
- **Affected Routes:** `GET/POST /api/v1/reports/mahasang`, `POST /api/v1/reports/mahasang/export`
- **Verified Root Cause:**
  - `ProjectedReceipt::from_bill` (`v1/crates/narayani-storage/src/report_index.rs:781-790`) parses raw UTC `YYYY-MM-DD` from `paidAt` without converting to Asia/Kathmandu (`+05:45`), shifting 00:00–05:44 NPT bills to the prior day.
  - `mahasang.rs:1028-1033` ignores `earliest_rank.0` (sorting `None` before valid dates) and breaks same-day ties alphabetically by `receipt_number` instead of chronologically.
  - `mahasang.rs:475-483` matches `multi_branches_norm` against raw `r.branch_name_lower` / `r.branch_id` without expanding branch names/IDs through `index.branches_by_name_lower` / `index.branches_by_id`.
  - `mahasang.rs:797-814` clamps `period_end <= period_start` to `1` instead of `0`, checks only `"ONE_TIME"`/`"ONETIME"` (missing `"GENERAL"`), and blindly sums `period_months` across merged bills.
- **Minimal Required Change:**
  1. In `v1/crates/narayani-storage/src/report_index.rs:781-790`, convert ISO-8601 UTC `paidAt` timestamps to Asia/Kathmandu (`+05:45`) before extracting `NaiveDate` for `payment_date`.
  2. In `v1/crates/narayani-analytics/src/reports/mahasang.rs:1028-1033`, sort `asc` by `(a.earliest_rank.0, a.earliest_rank.1, a.row.created_at.as_str(), a.earliest_rank.2)`.
  3. In `v1/crates/narayani-analytics/src/reports/mahasang.rs:260-282, 475-483`, expand each token in `multi_branches_norm` via `index.branches_by_name_lower` / `index.branches_by_id`. (Do **NOT** remove the `monthly_paid` / `सदस्यता नविकरण` dropdown restriction in `filter_options.rs`, preserving `z8qgvcjnpy` per C5.)
  4. In `v1/crates/narayani-analytics/src/reports/mahasang.rs:797-814`, treat `GENERAL`/`ONE_TIME` bills and single-day spans (`period_end <= period_start` or `(period_end - period_start).num_days() <= 1`) as `0` months, and clamp multi-bill aggregated `period_months` to the distinct calendar-month span between `earliest_start` and latest `period_end` (`0` if `latest_end <= earliest_start`).
- **Optimization Note:** Reuses existing `index.branches_by_name_lower` / `branches_by_id` hash maps; zero extra scans.

---

### `BE-18` — Include inactive branches in historical report filter options
- **Tasks Solved:** [All Sakha and प्रयोगकर्ता Names Not Displayed](https://app.clickup.com/1100320000029844/t/z8qgvcjzb7) (`to do`)
- **Affected Routes:** `GET /api/v1/reports/filter-options`
- **Verified Root Cause:** `v1/crates/narayani-analytics/src/reports/filter_options.rs:163-165` skips `!b.is_active` branches, hiding inactive branches that exist in `शाखाहरू` (e.g., 13 returned instead of 15).
- **Minimal Required Change:** Remove the `if !b.is_active { continue; }` skip at `v1/crates/narayani-analytics/src/reports/filter_options.rs:163-165` so all tenant branches remain selectable for historical reports.
- **Optimization Note:** Pure condition removal; negligible payload increase (a few extra branch rows).

---

### `BE-19` — Return `CANCELLED` receipts with zeroed amounts in `शीर्षक अनुसार रिपोर्ट`
- **Tasks Solved:** [Make amount zero in शीर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcn7fz) (`to do`)
- **Affected Routes:** `GET /api/v1/reports/fee-head-wise`
- **Verified Root Cause:** `v1/crates/narayani-analytics/src/reports/fee_head_wise.rs:303-305` unconditionally drops cancelled receipts instead of returning them with `0` amounts, and `FeeHeadWiseRow` (`lines 46-71`) omits `status: String`.
- **Minimal Required Change:** In `v1/crates/narayani-analytics/src/reports/fee_head_wise.rs:46-71, 302-309, 397-463`, add `pub status: String` to `FeeHeadWiseRow`; skip only `r.is_ignored` or hard-excluded statuses (`VOID`, `DELETED`, `AMENDED`, `ROLLED_BACK`) at line `303`; and include `CANCELLED`/`CANCELED` receipts with `status: r.status.clone()`, empty `amounts`, `total_amount: 0.0`, and `0.0` contribution to `all_amounts`/`all_total`/`page_totals`.
- **Optimization Note:** Single-pass projection with zero extra lookups.

---

### `BE-20` — Fix `IncomeReport` search/billType filtering, `customer_phone`, unpaid totals, and `कैफियत` rule
- **Tasks Solved:** [Update Kaifiyat Column in PDF and Excel Reports](https://app.clickup.com/1100320000029844/t/z8qgvckh7k) (`to do`), [Amount mismatched in आम्दानी रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf78) (`done`), [Add Vehicle Last Digit Column to All Export Reports](https://app.clickup.com/1100320000029844/t/z8qgvcjxrn) (`in progress`)
- **Affected Routes:** `GET /api/v1/reports/income`, `GET /api/v1/reports/income/export`
- **Verified Root Cause:** `IncomeReportQuery` (`v1/crates/narayani-analytics/src/reports/income.rs:14-30`) ignores `billType` and `search`; `IncomeReportRow` (`lines 38-73`) and `AmdaniExportRow` (`lines 88-106`) omit `customer_phone` (and export omits `final_digits`); line `288-291` sets `receipt_total = round2(r.total_amount)` even when `!r.is_paid`; and `build_amdani_export_rows_with_latest_plates` (`line 459`) always outputs raw `r.note`, never prepending `branch_name` when `fee_head` is `मासिक दुर्घटना शुल्क`.
- **Minimal Required Change:** In `v1/crates/narayani-analytics/src/reports/income.rs:14-106, 124-190, 260-291, 459` and `export.rs:285-350`: add `bill_type: Option<String>` and `search: Option<String>` to `IncomeReportQuery` (filtering inside `filter_and_sort_income`), add `customer_phone: String` and `billing_type: String` to `IncomeReportRow` (and `customer_phone` + English-digit `final_digits` to `AmdaniExportRow`/`export_income`), set `receipt_total = round2(paid_val)`, and format `remarks` as `branch_name + note` ONLY when query `fee_head` matches `मासिक दुर्घटना शुल्क` (`note` only otherwise).
- **Optimization Note:** Eliminates the frontend's secondary `/api/v1/bills/list` phone-hydration waterfall (`FE-24`).

---

### `BE-21` — Add `final_digits`, Sirsak Anusar `कैफियत` branch name, and backend route-permit hydration on report exports
- **Tasks Solved:** [Add Vehicle Last Digit Column to All Export Reports](https://app.clickup.com/1100320000029844/t/z8qgvcjxrn) (`in progress`)
- **Affected Routes:** `POST /api/v1/reports/*/export`, `GET /api/v1/reports/vehicle-category`
- **Verified Root Cause:** Backend exports (`v1/crates/narayani-analytics/src/reports/export.rs:285-561`) omit English-digit `final_digits`; `export.rs:394-398` (Sirsak Anusar) outputs `note || branchName` (omitting `branchName` whenever `note` is non-empty), and `report_index.rs:621-624` leaves blank `branch_name` un-backfilled; `v1/crates/narayani-analytics/src/reports/vehicle_category.rs:297-298` reads `route`/`route_permit_expiry` only from bill snapshots (which never store `routePermitExpiry`) instead of `VehicleResource`.
- **Minimal Required Change:**
  1. Include English-digit `final_digits` (`अन्तिम अंक`) in all server report exports in `v1/crates/narayani-analytics/src/reports/export.rs:285-561`.
  2. Backfill empty `branch_name` from `branches_by_id` in `v1/crates/narayani-storage/src/report_index.rs:621-624`, and in `export.rs:394-398` (Sirsak Anusar only — keeping `BE-20` separate for Aamdani) always include `branch_name` in `कैफियत` (e.g., `"{branch_name} - {note}"` when both exist).
  3. In `v1/crates/narayani-analytics/src/reports/vehicle_category.rs:297-298`, hydrate missing `route` and `route_permit_expiry` from `VehicleResource` compliance (`Compliance.RoutePermit`) via `VehicleReadIndex`.
- **Optimization Note:** Eliminates the frontend's 50-plate capped `batch-compliance` workaround on `सवारी वर्गअनुसार रिपोर्ट`.

---

### `BE-22` — Prefer current `VehicleResource` owner details over stale receipt snapshots in `सदस्यता तथा कारोबार रिपोर्ट`
- **Tasks Solved:** [Issue in सदस्यता तथा कारोबार रिपोर्ट report](https://app.clickup.com/1100320000029844/t/z8qgvck4rm) (`in progress`)
- **Affected Routes:** `GET /api/v1/reports/member-transactions`, `GET /api/v1/reports/member-transactions/search`
- **Verified Root Cause:** In `v1/crates/narayani-analytics/src/reports/member_transactions.rs`, `search_member_transactions` (`lines 684-689, 769-770`) and `build_prebuilt_member_transactions` (`lines 1584-1589, 1669-1670`) prefer old receipt `r.customer_name` over `VehicleResource` `t.owner_name`, while `compute_member_transactions` (`lines 1344-1356, 1444-1466`) and `compute_member_transactions_prebuilt` (`lines 2117-2127, 2266-2285`) populate `latest_operator`/`latest_phone`/`latest_address` from the **earliest** ascending receipt, shadowing current `VehicleResource.Owners`.
- **Minimal Required Change:** In `v1/crates/narayani-analytics/src/reports/member_transactions.rs` at lines `684-689, 1444-1466, 1584-1589, 2266-2285`, always prefer current `VehicleResource` (`matched_vehicle_inner.Owners` / `VehicleAliasTarget`) for `owner_name`, `sanchalak_name`, `phone`, and `address`, falling back to the **latest** receipt (not earliest) only when `VehicleResource` lacks those fields.
- **Optimization Note:** Uses the already-loaded `matched_vehicle_inner` reference with zero extra lookups.

---

### `BE-23` — Fix `members/list` search, `दर्ता मिति`, blacklist history walk, `isBillingMember`, and `vehicles/list?membership=`
- **Tasks Solved:** [Not found in sadasya suchi](https://app.clickup.com/1100320000029844/t/z8qgvctb7v) (`to do`), [Blacklisted Section Columns Not Displaying Data](https://app.clickup.com/1100320000029844/t/z8qgvcq8ub) (`to do`), [Incorrect Vehicle Displayed in Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcnqy4) (`to do`)
- **Affected Routes:** `GET /api/v1/members/list`, `GET /api/v1/members/counts`, `GET /api/v1/vehicles/list`
- **Verified Root Cause:**
  - `members_list_handler` (`v1/src/views.rs:4659-4715`) skips `normalize_ascii_digits`, never passes `row.vehicle_number` into `search_expansion.matches_identifiers`, and skips `derived.vehicle_aliases` `previous_vehicle_numbers`.
  - `materialize_member_rows` (`v1/src/views.rs:7069-7098`) prefers `external_content.createdTime` (sync timestamp) ahead of `first_bill.billing_date_str` for `registration_date`, and at lines `7435-7468` inspects only `hi.get("head")` of `VehicleHistoryResource` instead of walking `next` for the blacklist event node.
  - `build_latest_receipt_by_vehicle` (`v1/src/views.rs:3786-3802`) omits `canonical_normalized_key`; `collect_non_member_and_deleted_blacklisted` (`line 3940`) omits history alias expansion; and `VehiclesListQuery` (`lines 7788-8390`) lacks a server-side `membership` filter, forcing the frontend to enrich only 500 members client-side.
- **Minimal Required Change:**
  1. In `v1/src/views.rs::members_list_handler` (`lines 4659-4715`), normalize `search_raw` with `narayani_core::normalize_ascii_digits`, pass `(!row.vehicle_number.is_empty()).then_some(row.vehicle_number.as_str())` into `search_expansion.matches_identifiers`, and check `derived.vehicle_aliases.resolve(Some(&row.vehicle_id), Some(&row.vehicle_number))` `previous_vehicle_numbers` against `search_plate`.
  2. In `v1/src/views.rs:7069-7098`, prioritize `first_bill.billing_date_str` (checking `periodStart`/`billingDate` in `FirstBillInfo` at `line 6615`) ahead of `vf.reg_date` / `external_content.createdTime`; at lines `7435-7468`, walk the `VehicleHistoryResource` `head -> next` linked list (bounded) to retrieve the latest `isBlacklisted == true` node when `blacklisted_reason`/`blacklisted_at`/`blacklisted_by` are missing.
  3. In `v1/src/views.rs:3786-3802, 3838, 3940, 7788-8390`, index `canonical_normalized_key` in `build_latest_receipt_by_vehicle`, expand history aliases in `collect_member_identity_sets`, add `isBillingMember: bool` to `MemberRowDto`, and add `membership: Option<String>` (`all | members | non_members`) to `VehiclesListQuery` / `vehicles_list_handler` filtering directly against `cache.report_index` + history aliases before pagination.
- **Optimization Note:** Moves `गैर-सदस्य` filtering server-side, eliminating 5 paginated client enrichment requests per page load.

---

### `BE-24` — Fix blacklist/displacement state transitions, `updatedAt` patch stamp, active status preservation, and single management tag clamp
- **Tasks Solved:** [When Moving Inactive Members to the Blacklist](https://app.clickup.com/1100320000029844/t/z8qgvcnfzj) (`to do`), [Missing "कालो सूचीबाट हटाउने कारण" Field](https://app.clickup.com/1100320000029844/t/z8qgvck3ax) (`to do`), [विस्थापित Count mismatched](https://app.clickup.com/1100320000029844/t/z8qgvcnr18) (`done`), [Incorrect Vehicle Status After Blacklisting and विस्थापित](https://app.clickup.com/1100320000029844/t/z8qgvcnu6p) (`done`), [Both Management Options Can Be Selected](https://app.clickup.com/1100320000029844/t/z8qgvckbtd) (`done`)
- **Affected Routes:** `PATCH /api/v1/vehicles/{id}/blacklist`, `PATCH /api/v1/vehicles/{id}/displacement`, `PATCH /api/v1/vehicles/{id}/tags`, `GET /api/v1/dashboard/overview`, `GET /api/v1/dashboard/statistics`, `GET /api/v1/members/list`, `GET /api/v1/members/counts`
- **Verified Root Cause:**
  - `apply_orthogonal_patch` (`v1/src/vehicle_reconciliation.rs:4690-4693`) bumps `version` without stamping `updatedAt`, letting older duplicate rows with an `updatedAt` outrank patched rows in `VehicleIndex`.
  - `pv_is_blacklisted` (`v1/crates/narayani-storage/src/derived.rs:1281-1311`) omits top-level `tags` containing `"blacklisted"`, and `dashboard_overview_handler` (`v1/src/views.rs:1714`) omits `buckets.non_member_blacklisted`.
  - `patch_vehicle_displacement` (`v1/src/vehicle_reconciliation.rs:4418-4443`) and `sync_operational_metadata_mirrors` (`lines 583-600`) never clear `status == "DISPLACED"` when `is_displaced == false`, locking legacy displaced vehicles permanently in displaced state.
  - `materialize_member_rows` (`v1/src/views.rs:7130-7131`) checks `is_active` without `display_vehicle_number` or history aliases, emitting `INACTIVE` for active displaced/blacklisted vehicles; `dashboard.rs:1585-1600` does not deduplicate `scoped_displaced_vehicles`.
  - `extract_operational_metadata` (`v1/src/vehicle_reconciliation.rs:391-396`) retains multiple `managementTags` on legacy/PUT payloads.
- **Minimal Required Change:**
  1. In `v1/src/vehicle_reconciliation.rs::apply_orthogonal_patch` (`lines 4690-4693`), stamp `am.insert("updatedAt".to_string(), Value::String(Utc::now().to_rfc3339()))`.
  2. Replace the body of `pv_is_blacklisted` (`v1/crates/narayani-storage/src/derived.rs:1281`) with a call to `narayani_core::is_vehicle_blacklisted(inner)`, and in `v1/src/views.rs:1714` set `blacklisted_members = buckets.blacklisted_count + buckets.non_member_blacklisted`.
  3. In `v1/src/vehicle_reconciliation.rs::patch_vehicle_displacement` (`lines 4418-4443`), match legacy `MemberResource` via `narayani_analytics::dashboard::is_member_displaced(ic)` and reset `"status"` from `"DISPLACED"` to `"ACTIVE"` alongside `isDisplaced: false`; in `sync_operational_metadata_mirrors` (`lines 583-600`), clear `"status": "DISPLACED"` on `VehicleResource` when `!is_displaced`.
  4. In `v1/src/views.rs:7130-7131`, evaluate `is_active` across `res`, `display_vehicle_number`, and `(all_hist_vids, all_hist_plates)`; in `v1/crates/narayani-analytics/src/dashboard.rs:1585-1600`, deduplicate `scoped_displaced_vehicles` by `(VehicleId, canonical plate)`.
  5. In `v1/src/vehicle_reconciliation.rs::extract_operational_metadata` (`lines 391-396`), clamp `mgmt_tags.truncate(1)` synced with `mgmt_tag`.
- **Optimization Note:** Reuses existing `narayani_core` and `dashboard` predicates with no duplicate logic.

---

### `BE-25` — Fix `GET /api/v1/vehicles/owners` missing billed vehicles, stale owners, and phone lookup gaps
- **Tasks Solved:** [Vehicle Not Displayed in सवारी धनी विवरण Search](https://app.clickup.com/1100320000029844/t/z8qgvck38z) (`to do`), [Vehicle Records Missing in सवारी धनी विवरण](https://app.clickup.com/1100320000029844/t/z8qgvckjg7) (`to do`)
- **Affected Routes:** `GET /api/v1/vehicles/owners`
- **Verified Root Cause:**
  - `VEHICLES_OWNERS_RESOURCES` (`v1/src/views.rs:8798-8801`) omits `ResourceName::BillResource` (skipping cold load and cache invalidation on new bills).
  - `vehicles_owners_handler` (`v1/src/views.rs:8909-8937`) does not deduplicate non-merged `VehicleResource` rows per `VehicleId` and skips `pv.is_placeholder_other` even when `has_valid_bill == true` and `owners_all_placeholder == false`.
  - `VehicleReadIndex::upsert_vehicle` (`v1/crates/narayani-storage/src/derived.rs:2483-2492`) omits `old.all_sangh_branches == pv.all_sangh_branches` from `keys_unchanged`, leaving stale branch index entries.
  - `ProjectedVehicle::from_resource` (`derived.rs:1726-1755`) extracts owner phones only from `["Phone", "phone"]` (missing `SmsPhone`/`Mobile`/`phoneNumber` and single-owner vehicle-level `phone`) without digit normalization.
- **Minimal Required Change:**
  1. Add `ResourceName::BillResource` to `VEHICLES_OWNERS_RESOURCES` (`v1/src/views.rs:8798-8801`).
  2. In `v1/src/views.rs:8909-8937`, deduplicate candidate `vri` indices by latest `parse_vehicle_cache_sort_key` per `VehicleId`, and retain `has_valid_bill` rows unless `pv.owners_all_placeholder`.
  3. In `v1/crates/narayani-storage/src/derived.rs:2483-2492`, append `&& old.all_sangh_branches == pv.all_sangh_branches` to `keys_unchanged`.
  4. In `derived.rs:1726-1755`, read `po_phone` from `["Phone", "phone", "SmsPhone", "smsPhone", "Mobile", "mobile", "phoneNumber"]` (falling back to vehicle-level `phone` when `Owners.len() == 1`), and normalize digits via `normalize_ascii_digits` for `phone_lower` and `owner_key` grouping.
- **Optimization Note:** Maintains ETag cache invalidation correctness on bill creates and reuses `parse_vehicle_cache_sort_key`.

---

### `BE-26` — Fix `GET /api/v1/vehicles/compliance/arrears` plate filter, membership receipts, date/phone filters, and nested TQMS document dates
- **Tasks Solved:** [In बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvckh3c) (`to do`), [In Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcn7gb) (`to do`), [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) (`to do`), [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) (`to do`), [Missing Myad miti in bluebook filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndkm) (`to do`)
- **Affected Routes:** `GET /api/v1/vehicles/compliance/arrears`
- **Verified Root Cause:**
  - `vehicles_compliance_arrears_handler` (`v1/src/views.rs:9391-9398, 9597-9603`) drops non-standard TQMS plates such as `State-1-H1-HH-3434`.
  - `build_latest_receipt_by_vehicle` (`views.rs:3720-3795`) includes `GENERAL` bills in `membership`, and serialization (`views.rs:9884-9898`) drops alias fallbacks 3–5 used during filtering (`lines 9658-9713`).
  - `VehicleComplianceArrearsQuery` (`views.rs:9170-9198`) lacks `date_from`, `date_to`, and `phone_filter` — silently discarding all three.
  - `normalize_doc_entry` (`v1/src/tqms_integration.rs:4885-4990`) ignores nested `Issued: { Bs, Ad }` and `Expires: { Bs, Ad }` objects, and `views.rs:9916-9922` sets `complianceHydrated: true` even when document expiry dates are empty.
- **Minimal Required Change:**
  1. In `v1/src/views.rs:9391-9398, 9597-9603`, check `!display_vehicle_number.trim().is_empty()` instead of dropping plates that fail `parse_vehicle_number_fast`.
  2. Restrict arrears `latest_receipt` lookup to `MEMBERSHIP` non-cancelled bills (`views.rs:3720-3795`) and store `Option<&LatestReceiptInfo>` directly on `ArrearsRowEntry` so serialization (`lines 9884-9898`) reuses the exact 5-step lookup.
  3. Add `date_from: Option<String>`, `date_to: Option<String>`, and `phone_filter: Option<String>` to `VehicleComplianceArrearsQuery` (`views.rs:9170-9198`) and apply them before pagination (`lines 9600-9835`): `phone_filter` against `!pv.phone.trim().is_empty()`; `date_from`/`date_to` (parsed via `parse_naive_date_converting_bs_to_ad`) against `entry.expiry_date` on document views and `latest_receipt.billing_date` on billing views.
  4. In `v1/src/tqms_integration.rs::normalize_doc_entry` (`lines 4885-4990`), extract nested `Issued.{Bs,Ad}` and `Expires.{Bs,Ad}` alongside flat keys; in `v1/src/views.rs:9916-9922`, set `complianceHydrated = true` only when `has_sufficient_document_compliance(&effective_comp, &view_lower)` is true.
- **Optimization Note:** Eliminates redundant 5-step receipt lookups during row serialization and avoids client-side post-pagination filtering.

---

### `BE-27` — Enforce strict 10-digit Nepal mobile phone validation (`^9\d{9}$`) in SMS, SMS-phone PATCH, and branch validation
- **Tasks Solved:** [Phone number validation update required](https://app.clickup.com/1100320000029844/t/z8qgvckb3m) (`to do`), [Missing फोन नम्बर Validation](https://app.clickup.com/1100320000029844/t/z8qgvcnfj4) (`to do`)
- **Affected Routes:** `POST /api/v1/sms/send`, `POST /api/v1/sms/send-raw`, `POST /api/v1/sms/preview`, `PATCH /api/v1/vehicles/{id}/sms-phone`, `POST /api/v1/create/BranchResource`, `PUT /api/v1/update/BranchResource/{id}`
- **Verified Root Cause:** `normalize_contacts_with_country_code` (`v1/crates/narayani-integrations/src/sms.rs:640-677`), `patch_vehicle_sms_phone` (`v1/src/vehicle_reconciliation.rs:4170-4185`), and `validate_branch_resource_payload` (`v1/crates/narayani-core/src/resource.rs:237-268`) accept arbitrary non-empty strings including 13-digit `9779827786640`, landlines, or repeated dummy digits.
- **Minimal Required Change:** Add a shared validation check requiring a 10-digit ASCII mobile number matching `^9\d{9}$` (rejecting all-identical digits and `977`-prefixed 13-digit inputs) in `normalize_contacts_with_country_code` (`sms.rs:640-677`), `patch_vehicle_sms_phone` (`vehicle_reconciliation.rs:4170-4185`), and for non-empty `phone` in `validate_branch_resource_payload` (`resource.rs:237-268`).
- **Optimization Note:** Zero heap allocation; single byte-scan validation before external SMS API calls.

---

### `BE-28` — Return explicit delivery failure (`501`) in `forgot_password` when neither SMS nor SMTP is available
- **Tasks Solved:** [Forgot Password Functionality Not Working on Login Page](https://app.clickup.com/1100320000029844/t/z8qgvcjyut) (`to do`)
- **Affected Routes:** `POST /api/v1/auth/forgot-password`
- **Verified Root Cause:** `v1/src/login.rs::forgot_password` (`lines 758-876`) has no email/SMTP delivery and discards SMS send failures (`let _ = SmsClient::new(cfg).send_raw(...)` at `line 856`), returning `200 OK { "success": true, "tokenRequired": true }` even when no user phone exists or SMS failed — stranding users on an impossible OTP step.
- **Minimal Required Change:** In `v1/src/login.rs::forgot_password` (`lines 758-876`), inspect the actual SMS (and configured SMTP email, if enabled) delivery result; when no delivery channel is configured/reachable or sending fails, return HTTP `501` (`DELIVERY_NOT_CONFIGURED`) so the frontend displays the admin-contact fallback instead of advancing to OTP verification.
- **Optimization Note:** Prevents unnecessary OTP token writes when delivery is unavailable.

---

### `BE-29` — Add tenant-scoped app-level uniqueness checks for `UserResource` email and `VehicleCategoryResource` name
- **Tasks Solved:** [Duplicate Email Allowed During User Creation](https://app.clickup.com/1100320000029844/t/z8qgvcn7tx) (`complete` — regressed), [Duplicate Vehicle Category Creation Issue](https://app.clickup.com/1100320000029844/t/z8qgvckbcq) (`complete` — regressed)
- **Affected Routes:** `POST /api/v1/create/UserResource`, `PUT /api/v1/update/UserResource/{id}`, `POST /api/v1/create/VehicleCategoryResource`, `PUT /api/v1/update/VehicleCategoryResource/{id}`
- **Verified Root Cause:** `v1/crates/narayani-storage/src/db.rs:588-595` wraps `idx_userresource_tenant_email_unique` creation in `EXCEPTION WHEN unique_violation THEN NULL` (silently skipped if historical duplicates exist), and `VehicleCategoryResource` has no uniqueness constraint or app-level check in `v1/src/actions.rs`.
- **Minimal Required Change:** In `v1/src/actions.rs` (`write_http_payload` and `update_http_payload`), check tenant-scoped in-memory cache and return HTTP `409 CONFLICT` on (a) duplicate trimmed case-insensitive `email` for `UserResource` and (b) duplicate trimmed case-insensitive category `name` for `VehicleCategoryResource` (excluding the record's own `id` on update).
- **Optimization Note:** O(N) over tiny master-data cache buckets (tens of rows); zero extra SQL queries.

---

## Complete 117-Task Backend Coverage Table

### Open — `to do` (49)

| # | ClickUp Task | Status | Backend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 1 | [Generated Bill Not Displayed in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcnr7t) | to do | Needs Backend Fix | `BE-01`, `BE-02` *(+ `FE-01`)* |
| 2 | [Updated Vehicle Details Not Displayed in सदस्य सूची After Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvcjx37) | to do | Needs Backend Fix | `BE-01`, `BE-02`, `BE-03`, `BE-04` |
| 3 | [Incorrect Record Ordering in Mahasangh Report After Applying Date Filter](https://app.clickup.com/1100320000029844/t/z8qgvck4f3) | to do | Needs Backend Fix | `BE-17` *(+ `FE-21`)* |
| 4 | [Phone number validation update required](https://app.clickup.com/1100320000029844/t/z8qgvckb3m) | to do | Needs Backend Fix | `BE-27` *(+ `FE-30`)* |
| 5 | [Total Amount Misaligned in Rasid haru Excel Export](https://app.clickup.com/1100320000029844/t/z8qgvcjm8f) | to do | Frontend-Only Fix | `FE-16` *(C4)* |
| 6 | [Receipt Sorting Issue in Reports](https://app.clickup.com/1100320000029844/t/z8qgvcnfqw) | to do | Needs Backend Fix | `BE-17` *(+ `FE-22`)* |
| 7 | [देखि मिति and सम्म मिति Should Automatically Update When Changing Fiscal Year](https://app.clickup.com/1100320000029844/t/z8qgvcncqj) | to do | Frontend-Only Fix (Minor) | `FE-09` |
| 8 | [Not found in sadasya suchi](https://app.clickup.com/1100320000029844/t/z8qgvctb7v) | to do | Needs Backend Fix | `BE-23` |
| 9 | [Blacklisted Section Columns Not Displaying Data](https://app.clickup.com/1100320000029844/t/z8qgvcq8ub) | to do | Needs Backend Fix | `BE-23` *(+ `FE-27`)* |
| 10 | [Add Receipt Number Sorting to शिर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcqf23) | to do | Frontend-Only Fix (Minor) | `FE-22` |
| 11 | [Fix Sorting and Filtering Issues in रसिदहरू Section](https://app.clickup.com/1100320000029844/t/z8qgvcqpd3) | to do | Needs Backend Fix | `BE-13` *(+ `FE-15`)* |
| 12 | [Incorrect Vehicle Displayed in Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcnqy4) | to do | Needs Backend Fix | `BE-23` *(+ `FE-27`)* |
| 13 | [In samanya billing](https://app.clickup.com/1100320000029844/t/z8qgvcqpfa) | to do | Needs Backend Fix | `BE-09` *(+ `FE-08`)* |
| 14 | [Remove filters from report section when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck49a) | to do | Needs Backend Fix | `BE-15` *(C1, + `FE-18`, `FE-23`)* |
| 15 | [Sabari Vetena when sthaniya is added](https://app.clickup.com/1100320000029844/t/z8qgvcn88d) | to do | Needs Backend Fix | `BE-05` *(+ `FE-02`)* |
| 16 | [Receipt Displays Updated Vehicle Number Instead of the Original Vehicle Number](https://app.clickup.com/1100320000029844/t/z8qgvcp1qb) | to do | Needs Backend Fix | `BE-01`, `BE-03` |
| 17 | [User Account Displays All Receipts and Receipt Number Does Not Reset](https://app.clickup.com/1100320000029844/t/z8qgvck43z) | to do | Needs Backend Fix | `BE-15`, `BE-16` *(C1, + `FE-11`, `FE-18`, `FE-19`)* |
| 18 | [All Sakha and प्रयोगकर्ता Names Not Displayed in Rasidharu section's Sakha(शाखा and प्रयोगकर्ता filter dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcjp28) | to do | Needs Backend Fix | `BE-14` *(+ `FE-17`)* |
| 19 | [Remove रसिद सुधार and रद्द icons for Other Users'/Admin Receipts](https://app.clickup.com/1100320000029844/t/z8qgvck4eq) | to do | Needs Backend Fix | `BE-15` *(+ `FE-18`)* |
| 20 | [In बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvckh3c) | to do | Needs Backend Fix | `BE-26` *(+ `FE-29`)* |
| 21 | [All Sakha and प्रयोगकर्ता Names Not Displayed](https://app.clickup.com/1100320000029844/t/z8qgvcjzb7) | to do | Needs Backend Fix | `BE-18` *(+ `FE-23`)* |
| 22 | [Missing फोन नम्बर Validation](https://app.clickup.com/1100320000029844/t/z8qgvcnfj4) | to do | Needs Backend Fix | `BE-27` *(+ `FE-30`)* |
| 23 | [Inactive Billing Entities Are Displayed in the Entity Dropdown](https://app.clickup.com/1100320000029844/t/z8qgvcnu3q) | to do | Frontend-Only Fix | `FE-30` |
| 24 | [Common rule title order mismatch](https://app.clickup.com/1100320000029844/t/z8qgvcpf5f) | to do | Already Fixed | None (`views.rs:10935`, `fee-head-order.ts:18-148`) |
| 25 | [In Bakyauta Myad](https://app.clickup.com/1100320000029844/t/z8qgvcn7gb) | to do | Needs Backend Fix | `BE-04`, `BE-26` *(+ `FE-29`)* |
| 26 | [Avoid Duplicate Vehicle bill in महासंघ रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcnvbq) | to do | Needs Backend Fix | `BE-17` *(+ `FE-21`)* |
| 27 | [Vehicle Not Displayed in सवारी धनी विवरण Search](https://app.clickup.com/1100320000029844/t/z8qgvck38z) | to do | Needs Backend Fix | `BE-01`, `BE-25` |
| 28 | [जोडिएको शुल्क नियम,तिरेको तर म्याद सकिएको,मासिक तिरेको नियम Not Implemented](https://app.clickup.com/1100320000029844/t/z8qgvck2z0) | to do | Needs Backend Fix | `BE-10` *(+ `FE-10`)* |
| 29 | [Admin cannot choose the Branch](https://app.clickup.com/1100320000029844/t/z8qgvcp6ae) | to do | Already Fixed | None (`policy.rs:1367`, `billing-branch-access.ts:3-15`) |
| 30 | [Inconsistent Vehicle Reconciliation Display for Vehicles with Three Owners](https://app.clickup.com/1100320000029844/t/z8qgvcnfd7) | to do | Needs Backend Fix | `BE-04` *(+ `FE-03`)* |
| 31 | [When Moving Inactive Members to the Blacklist](https://app.clickup.com/1100320000029844/t/z8qgvcnfzj) | to do | Needs Backend Fix | `BE-24` |
| 32 | [Vehicle Category Mapping Issue Occurs Sometimes](https://app.clickup.com/1100320000029844/t/z8qgvcn7fe) | to do | Needs Backend Fix | `BE-07` *(+ `FE-05`)* |
| 33 | [Unnecessary Owner Detail Change Popup Displayed When Owner Name and TQMS ID Remain Unchanged](https://app.clickup.com/1100320000029844/t/z8qgvcp1x3) | to do | Needs Backend Fix | `BE-06` *(+ `FE-04`)* |
| 34 | [Missing "कालो सूचीबाट हटाउने कारण" Field](https://app.clickup.com/1100320000029844/t/z8qgvck3ax) | to do | Needs Backend Fix | `BE-24` |
| 35 | [Missing filter in बक्यौता / म्याद सूची](https://app.clickup.com/1100320000029844/t/z8qgvcjz81) | to do | Needs Backend Fix | `BE-26` *(C3, + `FE-29`)* |
| 36 | [Missing Myad miti in जाँचपास filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndqz) | to do | Needs Backend Fix | `BE-04`, `BE-26` *(C3, + `FE-29`)* |
| 37 | [Missing Myad miti in bluebook filter of bakyauda myad](https://app.clickup.com/1100320000029844/t/z8qgvcndkm) | to do | Needs Backend Fix | `BE-26` *(+ `FE-29`)* |
| 38 | [Implement User Access](https://app.clickup.com/1100320000029844/t/z8qgvcn8c5) | to do | Frontend-Only Fix | `FE-20` *(+ operational DB perm check)* |
| 39 | [Receipt Number Mismatch in eSewa Payments](https://app.clickup.com/1100320000029844/t/z8qgvcn80f) | to do | Needs Backend Fix | `BE-11` *(+ `FE-11`)* |
| 40 | [शुल्क शीर्षक Not Displayed in रसिद सुधार](https://app.clickup.com/1100320000029844/t/z8qgvcn7nk) | to do | Already Fixed | None (`billing_actions.rs:6467`, `ReceiptRepairView.tsx:89`) |
| 41 | [Filter's doesn't work in Mahasangh Report](https://app.clickup.com/1100320000029844/t/z8qgvcn7k2) | to do | Needs Backend Fix | `BE-17` *(C5, + `FE-21`)* |
| 42 | [Make amount zero in शीर्षक अनुसार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcn7fz) | to do | Needs Backend Fix | `BE-19` |
| 43 | [बक्यौता / म्याद सूची section vehicle type](https://app.clickup.com/1100320000029844/t/z8qgvckv0u) | to do | Already Fixed | None (`views.rs:9191`, `VehicleComplianceFilters.tsx:119`) |
| 44 | [Vehicle Records Missing in सवारी धनी विवरण](https://app.clickup.com/1100320000029844/t/z8qgvckjg7) | to do | Needs Backend Fix | `BE-25` *(+ `FE-27`)* |
| 45 | [Update Kaifiyat Column in PDF and Excel Reports](https://app.clickup.com/1100320000029844/t/z8qgvckh7k) | to do | Needs Backend Fix | `BE-20` *(+ `FE-24`)* |
| 46 | [Cash Receipt Header Display Issue](https://app.clickup.com/1100320000029844/t/z8qgvckarn) | to do | Needs Backend Fix | `BE-09` *(+ `FE-12`)* |
| 47 | [परिवर्तनको समीक्षा Not Displayed When Editing a Receipt](https://app.clickup.com/1100320000029844/t/z8qgvckbh2) | to do | Already Fixed | None (`ReceiptRepairView.tsx:461-569`) |
| 48 | [Search filter in the रसिदहरू section](https://app.clickup.com/1100320000029844/t/z8qgvck3fw) | to do | Needs Backend Fix | `BE-13` *(+ `FE-11`, `FE-15`)* |
| 49 | [Forgot Password Functionality Not Working on Login Page](https://app.clickup.com/1100320000029844/t/z8qgvcjyut) | to do | Needs Backend Fix | `BE-28` *(+ `FE-31`)* |

### Open — `in progress` (2)

| # | ClickUp Task | Status | Backend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 50 | [Add Vehicle Last Digit Column to All Export Reports](https://app.clickup.com/1100320000029844/t/z8qgvcjxrn) | in progress | Needs Backend Fix | `BE-20`, `BE-21` *(+ `FE-25`)* |
| 51 | [Issue in सदस्यता तथा कारोबार रिपोर्ट report](https://app.clickup.com/1100320000029844/t/z8qgvck4rm) | in progress | Needs Backend Fix | `BE-22` *(+ `FE-26`)* |

### Verification — `done` (20)

| # | ClickUp Task | Status | Backend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 52 | [Both Management Options Can Be Selected](https://app.clickup.com/1100320000029844/t/z8qgvckbtd) | done | Needs Backend Fix | `BE-24` *(+ `FE-28`)* |
| 53 | [Updated Vehicle Number Not Displayed in Vehicle Dropdown for Billing](https://app.clickup.com/1100320000029844/t/z8qgvcpdec) | done | Frontend-Only Fix | `FE-06` |
| 54 | [Vehicle Category Mapping popup displayed](https://app.clickup.com/1100320000029844/t/z8qgvcn7nj) | done | Needs Backend Fix | `BE-07` |
| 55 | [विस्थापित Count mismatched](https://app.clickup.com/1100320000029844/t/z8qgvcnr18) | done | Needs Backend Fix | `BE-24` *(+ `FE-28`)* |
| 56 | [Multiple Click](https://app.clickup.com/1100320000029844/t/z8qgvcjp9u) | done | Already Fixed | None (`FeeHeadDialog.tsx:37-86`, `billingRulesApi.ts:316`) |
| 57 | [Header search is not working](https://app.clickup.com/1100320000029844/t/z8qgvckbng) | done | Needs Backend Fix | `BE-13`, `BE-16` *(+ `FE-20`)* |
| 58 | [Total Rasid not displayed when vehicle is edited](https://app.clickup.com/1100320000029844/t/z8qgvcq8h1) | done | Needs Backend Fix | `BE-01`, `BE-02` *(C6, + `FE-01`)* |
| 59 | [Amount mismatched in आम्दानी रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf78) | done | Needs Backend Fix | `BE-20` *(+ `FE-24`)* |
| 60 | [Total rasid number mismatch in rasidharu](https://app.clickup.com/1100320000029844/t/z8qgvck3h4) | done | Needs Backend Fix | `BE-13` *(+ `FE-15`)* |
| 61 | [Vehicle data is not displaying in TQMS Sadasya Suchi](https://app.clickup.com/1100320000029844/t/z8qgvcpd66) | done | Needs Backend Fix | `BE-08` *(+ `FE-07`)* |
| 62 | [Assigned Tags Disappear After Page Refresh in Members Section](https://app.clickup.com/1100320000029844/t/z8qgvcn8cw) | done | Frontend-Only Fix | `FE-28` |
| 63 | [Reason Field Not Mandatory When Displacing a Vehicle (सवारी विस्थापित)](https://app.clickup.com/1100320000029844/t/z8qgvcnfnj) | done | Frontend-Only Fix | `FE-28` *(C2)* |
| 64 | [Incorrect Vehicle Status After Blacklisting and विस्थापित](https://app.clickup.com/1100320000029844/t/z8qgvcnu6p) | done | Needs Backend Fix | `BE-24` *(+ `FE-28`)* |
| 65 | [remove 0 -- when clicking the amount field](https://app.clickup.com/1100320000029844/t/z8qgvckbk7) | done | Frontend-Only Fix | `FE-13` |
| 66 | [VAT, Non-VAT information in Billing Entity UI](https://app.clickup.com/1100320000029844/t/z8qgvckbpv) | done | Already Fixed | None (`BillingEntitiesTable.tsx:13-82`) |
| 67 | [शीर्षक अनुसार रिपोर्ट export](https://app.clickup.com/1100320000029844/t/z8qgvckawx) | done | Frontend-Only Fix | `FE-32` |
| 68 | [फेरि लोड गर्नुहोस् button is not working in Prayogkartaharu section](https://app.clickup.com/1100320000029844/t/z8qgvcjy15) | done | Frontend-Only Fix | `FE-32` |
| 69 | [Add a button in ब्लुबुक अवधि in sabari bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcqeww) | done | Already Fixed | None (`VehicleSummary.tsx:120-125`) |
| 70 | [Add the sudhar vayo tag in edited receipt](https://app.clickup.com/1100320000029844/t/z8qgvcr9ay) | done | Already Fixed | None (`billing_actions.rs:6602-6726`, `ReceiptActions.tsx:161`) |
| 71 | [Unable to Generate Bills After Billing an Annual Fiscal Year-End Fee](https://app.clickup.com/1100320000029844/t/z8qgvcpd64) | done | Needs Backend Fix | `BE-12` *(+ `FE-14`)* |

### Closed — `complete` (46)

| # | ClickUp Task | Status | Backend Verdict | Fix ID(s) |
|---|---|---|---|---|
| 72 | [Issue in सदस्यता तथा कारोबार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvcjf77) | complete | Already Fixed | None |
| 73 | [Incorrect Vehicle Selection Behavior in सदस्यता तथा कारोबार रिपोर्ट](https://app.clickup.com/1100320000029844/t/z8qgvckav4) | complete | Already Fixed | None |
| 74 | [भुक्तानी मिति Should Not Be Editable During Bill Generation](https://app.clickup.com/1100320000029844/t/z8qgvckjp3) | complete | Already Fixed | None |
| 75 | [Mapping popup display for little time in background](https://app.clickup.com/1100320000029844/t/z8qgvck4nx) | complete | Already Fixed | None |
| 76 | [Mismatched billing entity in sabari prakar niyam](https://app.clickup.com/1100320000029844/t/z8qgvcn7w6) | complete | Frontend-Only Fix | `FE-33` |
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
| 92 | [Vehicle Search is Repeated When Navigating Between Tabs](https://app.clickup.com/1100320000029844/t/z8qgvcncnq) | complete | Frontend-Only Fix | `FE-33` |
| 93 | [Duplicate Email Allowed During User Creation](https://app.clickup.com/1100320000029844/t/z8qgvcn7tx) | complete | Needs Backend Fix | `BE-29` *(+ `FE-33`)* |
| 94 | [Columnsस्तम्भ](https://app.clickup.com/1100320000029844/t/z8qgvck4mx) | complete | Frontend-Only Fix | `FE-33` |
| 95 | [Can generate bill for another branch when logged in as user](https://app.clickup.com/1100320000029844/t/z8qgvck4bm) | complete | Already Fixed | None *(preserved by C1)* |
| 96 | [Display Only the 5 Receipts in Sadasyata Bibaran](https://app.clickup.com/1100320000029844/t/z8qgvcncpn) | complete | Already Fixed | None |
| 97 | [Delete button is not working inसामान्य बिलिङ](https://app.clickup.com/1100320000029844/t/z8qgvcn7ru) | complete | Frontend-Only Fix | `FE-33` |
| 98 | [ब्लुबुक अवधि (बाट/सम्म) Date Missing and Incorrect Date Format in Generated Bill](https://app.clickup.com/1100320000029844/t/z8qgvcjnw6) | complete | Already Fixed | None |
| 99 | [Cancelled rasid is being displayed in billing new](https://app.clickup.com/1100320000029844/t/z8qgvcn8a1) | complete | Already Fixed | None |
| 100 | [Create same common rule](https://app.clickup.com/1100320000029844/t/z8qgvcjzc6) | complete | Already Fixed | None |
| 101 | [Unable to Upload JPG, JPEG, and PDF any Files When Adding a New Rule](https://app.clickup.com/1100320000029844/t/z8qgvckgr0) | complete | Already Fixed | None |
| 102 | [Blacklisted Vehicle Can Generate a Bill After Being Deleted and Recreated in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjxjk) | complete | Already Fixed | None |
| 103 | [Incorrect Popup Displayed When Editing प्रयोगकर्ता](https://app.clickup.com/1100320000029844/t/z8qgvcjyke) | complete | Already Fixed | None |
| 104 | [Prevent Duplicate Entity Names creation](https://app.clickup.com/1100320000029844/t/z8qgvcjytz) | complete | Already Fixed | None |
| 105 | [when trying to edit प्रयोगकर्ता](https://app.clickup.com/1100320000029844/t/z8qgvcjy04) | complete | Already Fixed | None |
| 106 | [धनिको विवरण परिवर्तन Popup Appears Repeatedly](https://app.clickup.com/1100320000029844/t/z8qgvcjnya) | complete | Already Fixed | None |
| 107 | [In rasid haru](https://app.clickup.com/1100320000029844/t/z8qgvckbtc) | complete | Frontend-Only Fix | `FE-33` |
| 108 | [Added Fee Heading Disappears After Page Refresh](https://app.clickup.com/1100320000029844/t/z8qgvcnf75) | complete | Frontend-Only Fix | `FE-33` |
| 109 | [Popup shouldn't be displayed When Changing Vehicle Sthaniya in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjf3r) | complete | Already Fixed | None |
| 110 | [Add Owner Button Not Working](https://app.clickup.com/1100320000029844/t/z8qgvcjxun) | complete | Already Fixed | None |
| 111 | [Popup Appears When Generating the First Receipt After Editing Vehicle Information in TQMS](https://app.clickup.com/1100320000029844/t/z8qgvcjpnd) | complete | Already Fixed | None |
| 112 | [Unable to Print Rasid from Rasidharu Section](https://app.clickup.com/1100320000029844/t/z8qgvcjnz8) | complete | Already Fixed | None |
| 113 | [Cannot preview receipt](https://app.clickup.com/1100320000029844/t/z8qgvcjm9k) | complete | Already Fixed | None |
| 114 | [Fiscal Year changed in Bill](https://app.clickup.com/1100320000029844/t/z8qgvckbwq) | complete | Already Fixed (Superseded by `z8qgvcncqj`) | None |
| 115 | [Admin Information Displayed in User Account After Switching Accounts in the Same Browser](https://app.clickup.com/1100320000029844/t/z8qgvcp212) | complete | Already Fixed | None |
| 116 | [Duplicate Vehicle Category Creation Issue](https://app.clickup.com/1100320000029844/t/z8qgvckbcq) | complete | Needs Backend Fix | `BE-29` *(+ `FE-33`)* |
| 117 | [In Reports when logged in as User](https://app.clickup.com/1100320000029844/t/z8qgvck45d) | complete | Already Fixed | None |
