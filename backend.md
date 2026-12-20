# Backend API Gaps, Network Profiling & v1 Endpoint Specifications

**Generated:** 2026-12-20  
**Target Environment:** `http://localhost:3000` (Next.js 16.3.4 App Router SSR + React Query Hydration)  
**Test Account:** Admin (`shyamgrg95@gmail.com`) — Dataset: **29,307 receipts**, **9,004 members**, **12,275 arrears records**  
**Browser Verification:** Chrome 1440×900 desktop viewport, **0 console errors**, **0 React hydration warnings** across all 17 tested routes.

---

## 1. Executive Summary — Before vs After

### 1.1 SSR & Session Hydration Proof (Direct Authenticated HTTP `GET`)

Previously, authentication lived exclusively in `localStorage` (`document.cookie === ""`), causing every authenticated dashboard route to return a ~31 KB client-side loading spinner shell (`hasSpinner=true`, `hasTable=false`).

After implementing `HttpOnly; SameSite=Lax` cookie mirroring (`/api/auth/session` setting `bms_access_token`, `bms_sangh_branch`, `bms_tenant_id`, `bms_branch_id`), server-side prefetching (`lib/api/server-fetch.ts`), and React Query `HydrationBoundary` across all 23 `/dashboard/**` pages:

| Route | Before (Raw SSR HTML) | After (Authenticated Raw SSR HTML) | Proof |
|---|---|---|---|
| `/dashboard` | `200`, 30,995 B, `hasSpinner=true`, `hasTable=false` | `200`, **206,767 B**, `sidebar=true`, `table=true` (**11 `<tr>`**), `loadingScreen=false` | Renders greeting (`नमस्कार, shyamgrg95@gmail.com!`), KPI cards & recent rows in initial HTML |
| `/dashboard/receipts` | `200`, 31,550 B, `hasSpinner=true`, `hasTable=false` | `200`, **208,360 B**, `sidebar=true`, `h1="रसिदहरू"`, `table=true`, `loadingScreen=false` | Renders full receipts shell + dehydrated page-1 `bills/list` state |
| `/dashboard/members` | `200`, 31,648 B, `hasSpinner=true`, `hasTable=false` | `200`, **545,835 B**, `sidebar=true`, `h1="सदस्य व्यवस्थापन"`, `table=true` (**51 `<tr>`**), `loadingScreen=false` | All 50 page-1 member rows + counts SSR'd directly in HTML |
| `/dashboard/income-report` | `200`, ~31 KB, `hasSpinner=true`, `hasTable=false` | `200`, **139,274 B**, `sidebar=true`, `h1="आम्दानी रिपोर्ट"`, `table=true`, `loadingScreen=false` | Full report shell, header details & filter options SSR'd |
| `/dashboard/unpaid-list` | `200`, ~31 KB, `hasSpinner=true`, `hasTable=false` | `200`, **505,571 B**, `sidebar=true`, `h1="बक्यौता / म्याद सूची"`, `table=true` (**51 `<tr>`**), `loadingScreen=false` | All 50 page-1 arrears rows SSR'd directly in HTML |

### 1.2 `/dashboard/receipts` Live Interaction Benchmark (29,307 Total Receipts)

| User Action | Before (Baseline Live Capture) | After (Verified Live) | Reduction |
|---|---|---|---|
| **Initial page load** | **4** backend calls (12,484 B): `bootstrap`, redundant `read/UserResource/all`, **duplicate** `bills/list?pageSize=1&includeFilterOptions=true`, `bills/list?pageSize=50` | **2** backend calls (8,796 B): `bootstrap`, **1** `bills/list?page=1&pageSize=50&fiscalYear=2083/84` | **-50%** calls, **-29.5%** bytes |
| **Column sort click (`रसिद नम्बर`)** | **37+ sequential calls in 7s** (376,937 B & still looping toward **294 pages** of `pageSize=100` via `fetchAllBillsList`) | **1** call (5,364 B): `GET /bills/list?page=1&pageSize=50&fiscalYear=2083/84&sortBy=receiptNumber&sortDir=asc&includeFilterOptions=false` | **-99.7%** calls |
| **Non-matching search (`xyz99999`)** | **42+ sequential calls in 7s** (419,202 B & still looping toward **294 pages** via `projectedSearchNeedsFallback`) | **1** call (588 B): `GET /bills/list?page=1&pageSize=50&fiscalYear=2083/84&search=xyz99999&...` | **-99.7%** calls |
| **Matching search (`shyam`)** | 1 call (5,638 B) | **1** call (5,060 B, 50 rows) | Preserved |
| **Pagination (Page 2)** | 1 call | **1** call (5,194 B, `page=2`, 50 rows) | Preserved |

### 1.3 Complete 17-Route Backend Network Profile (Before vs After)

*Note: Counts below reflect `/backend-api/*` calls on hard page load (excluding local Next.js `POST /api/auth/session` cookie sync).*

| Route | Before Calls (Bytes) | After Calls (Bytes) | `read/*/all` Eliminated | Remaining Generic Calls on Mount |
|---|---:|---:|---|---|
| `/dashboard` | 2 (6,704 B) | **2** (6,704 B) | — | None |
| `/dashboard/receipts` | 4 (12,484 B) | **2** (8,796 B) | `read/UserResource/all`, duplicate `bills/list` | None |
| `/dashboard/members` | 3 (8,902 B) | **3** (8,888 B) | — | None |
| `/dashboard/unpaid-list` | 4 (12,667 B) | **3** (10,511 B) | `read/UserResource/all` | `read_all/VehicleTypes` *(fallback: arrears response had empty `vehicleTypes`)* |
| `/dashboard/vehicle-blacklist` | 2 (5,249 B) | **2** (5,249 B) | — | None *(loops `members/list?tab=all_blacklisted` when >50 rows)* |
| `/dashboard/billing-new` | 5 (20,427 B) | **2** (11,344 B) | `read/UserResource/all`, `read/VehicleCategoryResource/all`, `members/list?tab=all_blacklisted` | None |
| `/dashboard/income-report` | 4 (7,343 B) | **3** (5,173 B) | `read/UserResource/all` | None |
| `/dashboard/income-report/title-wise` | 3 (6,660 B) | **2** (4,504 B) | `read/UserResource/all` | None *(still uses `pageSize=500` loop when >500 rows)* |
| `/dashboard/mahasang-report` | 5 (12,358 B) | **4** (10,216 B) | `read/UserResource/all` | `read/VehicleCategoryResource/all` *(fallback: filter-options had empty `vehicleTypes`)* |
| `/dashboard/income-report/vehicle-specific` | 5 (12,377 B) | **4** (10,206 B) | `read/UserResource/all` | `read/VehicleCategoryResource/all` *(category→type mapping)* |
| `/dashboard/member-transaction-report` | 2 (5,512 B) | **1** (3,370 B) | `read/UserResource/all` *(plus `MemberResource/all` & blacklist loop on vehicle select)* | None |
| `/dashboard/billing-rules` | 3 (17,609 B) | **3** (17,663 B) | — | `read/BillingRuleResource/all`, `read/VehicleCategoryResource/all` |
| `/dashboard/billing-entities` | 1 (3,370 B) | **1** (3,370 B) | — | None (hydrated from `/bootstrap`) |
| `/dashboard/branches` | 1 (3,370 B) | **1** (3,370 B) | — | None (hydrated from `/bootstrap`) |
| `/dashboard/vehicle-types` | 2 (8,418 B) | **2** (8,418 B) | — | `read/VehicleCategoryResource/all` |
| `/dashboard/users` | 5 (7,840+ B*) | **5** (26,900 B) | — | `read/UserResource/all`, `search/AuditTrailResource/action/LOGIN/200` *(slow >12s, 19.1 KB)* |
| `/dashboard/settings` | 2 (5,512 B) | **1** (3,370 B) | `read/UserResource/all` *(plus Settings tab `streams/read/VehicleResource`)* | None |
| **TOTAL (17 Routes)** | **53 calls (153.4 KB+)** | **41 calls (143.9 KB)** | **`read/UserResource/all`: 10 → 1 (-90%)**<br>**All `read/*/all` + `read_all/*`: 17 → 7 (-59%)** | **Only 4 distinct justified generic endpoints remain** |

*\*In baseline capture, `search/AuditTrailResource/action/LOGIN/200` on `/dashboard/users` was still hanging after 12 seconds (`0 B` received within timeout); in Phase B it completed at 19,053 B after slow latency, and SSR intentionally excluded it so page render never stalls.*

---

## 2. Justification for EVERY Remaining `read/<Resource>/all`, `read_all/*`, `streams/read/*`, `search/*/*` & Export Loop

Every remaining generic call below was audited against `/api/v1/bootstrap` and existing v1 endpoints. None of these can be removed from the frontend until the corresponding backend replacement exists.

| # | Legacy / Generic Endpoint | Active Frontend Caller(s) & Route(s) | Exact Justification Today | Concrete v1 Backend Replacement |
|---|---|---|---|---|
| 1 | `GET /read/UserResource/all` | `features/administration/users/services/users.service.ts:14` (`/dashboard/users`, `/platform/platform-users`, `/platform/dashboard`) | Eliminated from all 9 non-admin routes. Still required on `/dashboard/users` because no paginated v1 user listing endpoint exists. | **`GET /api/v1/users/list`** with server pagination, filtering, sorting, and embedded `lastLoginAt`. |
| 2 | `GET /search/AuditTrailResource/action/LOGIN/200` | `features/administration/users/api/user-login-logs.api.ts:276` (`/dashboard/users`) | Used to enrich `UsersTable` with last-login timestamps and populate the Login Logs tab. **Observed hanging >12s and returning 19 KB raw audit payloads** in live testing. | Embed **`lastLoginAt`** directly on `GET /api/v1/users/list` + add indexed **`GET /api/v1/audit?action=LOGIN&page=&pageSize=`**. |
| 3 | `GET /read/VehicleCategoryResource/all` | `features/vehicle/type/api/vehicle-type.api.ts:18` (`/dashboard/vehicle-types`, `/dashboard/billing-rules`, `/dashboard/income-report/vehicle-specific`, `/dashboard/mahasang-report` fallback, `/dashboard/settings` sub-modals, global search) | Category → TQMS `vehicleTypes[]` mapping is **missing** from `/api/v1/bootstrap` and `/api/v1/reports/filter-options` (live `/reports/filter-options` returned empty `vehicleTypes`, triggering fallback on `mahasang-report`). | Embed **`vehicleCategories: [{ id, category, vehicleTypes }]`** in `/api/v1/bootstrap` and `/api/v1/reports/filter-options` + add **`GET /api/v1/vehicle-categories/list`**. |
| 4 | `GET /read_all/VehicleTypes` | `features/vehicle/type/api/tqms-vehicle-type.api.ts:109` (`/dashboard/unpaid-list` fallback, `TqmsVehicleTypeSelector` modal, onboarding) | On `/dashboard/unpaid-list`, live `GET /api/v1/vehicles/compliance/arrears` returned an empty `vehicleTypes[]` array, forcing the frontend to fall back to `read_all/VehicleTypes`. Also needed for unmapped TQMS vehicle type selection. | Populate **`vehicleTypes: string[]`** in `GET /api/v1/vehicles/compliance/arrears` and `GET /api/v1/reports/filter-options`; add **`GET /api/v1/vehicles/types`** (or embed in `/bootstrap`). |
| 5 | `GET /read/BillingRuleResource/all` | `features/billing-rules/api/billingRuleResource.ts:438` (`/dashboard/billing-rules`, `/dashboard/billing-rules/[ruleId]/edit`) | `/api/v1/billing-rules/active` only returns active rules for one fiscal year; the admin CRUD screen must list active + inactive rules across all fiscal years. | **`GET /api/v1/billing-rules/list?fiscalYear=&scope=&status=&search=&page=&pageSize=`**. |
| 6 | `GET /read/BranchResource/all` | `features/administration/branches/api/branches.api.ts:31` (fallback only; **0 calls fired live** across all 17 routes!) | Guarded behind `bootstrap.hasCompleteBranchDetails`. Only fires if `/bootstrap` omits full branch metadata (`address`, `phone`, `billingEntityIds`, `allowManualReceiptAmountOverride`). | Guarantee complete `branches[]` schema in `/api/v1/bootstrap` + add **`GET /api/v1/branches/list`**. |
| 7 | `GET /read/BillingEntityResource/all` | `features/administration/billing-entities/api/billing-entities.api.ts:31` (0 calls live), `app/receipts/[receiptId]/pdf/route.ts:294` | Read path is already served by `/bootstrap`. PDF route falls back only when a legacy bill lacks `billingEntityId`. | Always return `billingEntities[]` in `/api/v1/bootstrap` and include resolved `billingEntity` / branding object on **`GET /api/v1/bills/:id`**. |
| 8 | `GET /read/SettingResource/all` | `features/settings/api/grouped-settings.api.ts:485` (save/write path only), `features/platform/api/platform-tenants.api.ts:443,582` (SuperAdmin onboarding) | Read path is already hydrated from `bootstrap.settingsResolved` (**0 calls on mount**). Mutations need the underlying `SettingResource` document ID; onboarding checks global `sanghCode` uniqueness. | Return `resourceId` inside `bootstrap.settingsResolved`, add **`PATCH /api/v1/settings/grouped`**, and add **`GET /api/v1/platform/tenants/check-code?sanghCode=`**. |
| 9 | `GET /read/VehicleResource/all` & `streams/read/VehicleResource/...` | `features/vehicle/api/vehicle-resource.api.ts:301`, `vehicle-resource-stream.api.ts:12,23` (**ACTIVE** on `/dashboard/unpaid-list` `paidExpired` & `monthlyPaid` tabs; otherwise gated to legacy fallback) | `GET /api/v1/vehicles/compliance/arrears` does **not** yet support `view=paidExpired` or `view=monthlyPaid`, forcing full client-side streaming of all vehicles + bills when a user switches to those tabs. | Add **`view=paidExpired`** and **`view=monthlyPaid`** to **`GET /api/v1/vehicles/compliance/arrears`** + add **`GET /api/v1/vehicles/lookup?vehicleId=&vehicleNumber=`** for single-record mutation reads. |
| 10 | `GET /read/BillResource/all`, `streams/read/BillResource/...`, `search/BillResource/.../all` | `features/billing/api/bill-resource.api.ts:748,767,796,880,886,927,959` (**ACTIVE** on `/dashboard/unpaid-list` `paidExpired` & `monthlyPaid` tabs; otherwise gated to legacy fallback) | Same blocker as #9: required only to compute `paidExpired` / `monthlyPaid` compliance tabs client-side. | Resolved by adding **`view=paidExpired`** & **`view=monthlyPaid`** to **`GET /api/v1/vehicles/compliance/arrears`**. |
| 11 | `GET /read/MemberResource/all` | `features/members/api/member-resource.api.ts:123` (legacy fallback only; eliminated from `MemberTransactionReportPage`) | Only reachable if `NEXT_PUBLIC_USE_PROJECTED_MEMBERS_API` is disabled. | Already superseded by `/api/v1/members/list` and `/api/v1/members/counts`. |
| 12 | `fetchBlacklistedMembers` loop (`members/list?tab=all_blacklisted`, up to 50 pages) | `features/vehicle/blacklist/api/vehicle-blacklist.api.ts:158` (`/dashboard/vehicle-blacklist`) | Eliminated from `/dashboard/billing-new` mount and `/dashboard/member-transaction-report`. On `/dashboard/vehicle-blacklist`, still loops pages so client search/branch/sort work across all blacklisted rows (capped at 2,500 rows). | Add server `search`, `branch`, `sortBy`, `sortDir` to **`GET /api/v1/members/list?tab=all_blacklisted`** (or dedicated **`GET /api/v1/vehicles/blacklist`**). |
| 13 | `fetchAllBillsList` & `fetchAllServerReportRows` (manual Export only) | `ReceiptList.tsx:634`, `IncomeReportPage.tsx:510`, `MahasangReportPage.tsx:438` | Never runs on mount/sort/search anymore. Still runs when user explicitly clicks **Export Excel/PDF** because client generates the workbook in-browser. | Server streaming export endpoints: **`GET /api/v1/bills/export`**, **`GET /api/v1/reports/*/export`**, **`GET /api/v1/vehicles/export`**. |

---

## 3. Frontend Filtering / Sorting Over Incomplete Paginated Datasets (CRITICAL Backend Gaps)

To avoid multi-hundred-page client fetch loops (`294+` calls on 29,307 receipts), the frontend **must** rely on single-page server pagination. Every gap below currently forces either degraded cross-page search/sort behavior or `pageSize=500` × 100-page report fetches.

### 3.1 `/dashboard/receipts` (`GET /api/v1/bills/list`) — **CRITICAL (P0)**
Now that `ReceiptList.tsx` strictly queries single pages (`pageSize=50`) and forwards `sortBy` & `sortDir`:
1. **Server-side sorting across all 11 sortable columns:** Must support `sortBy` in `receiptNumber | memberNumber | vehicleNumber | finalDigits | customerName | billType | fiscalYear | paymentDate | validUntil | paymentMethod | status | totalAmount` and `sortDir` in `asc | desc`.
   - **Rule:** Cancelled receipts (`status === 'CANCELLED'`) must sort as `totalAmount = 0` when sorting by `totalAmount`.
   - **Rule:** `receiptNumber` should sort numerically by prefix/sequence (e.g. `1.1`, `1.2`, ..., `1.10`, not naive lexicographical string sort where `1.10` precedes `1.2`).
2. **Full multi-field & multi-token `search`:** Currently the frontend previously needed `projectedSearchNeedsFallback` because server `search` missed secondary fields. Server `search` MUST match case-insensitively across:
   - `receiptNumber`, `billId`, `memberNumber`
   - `vehicleNumber` (raw, normalized without hyphens/spaces, and trailing `finalDigits`)
   - `customerName` / `ownerName`, secondary `owners[]` names, `operatorName`
   - `customerPhone` / `phone`
   - `branchName`, `userName` / `createdBy`, `status`, `paymentMethod`
   - Multi-token whitespace queries (e.g., `"ram 2100"` matching owner `"Ram ..."` + vehicle ending in `2100`).
3. **Server-enforced branch & user scope:** `ReceiptList.tsx` currently applies `canViewReceiptByScope` client-side on the returned page, which can shrink a 50-row page to fewer rows and skew `total`. The backend must enforce branch/user visibility before `LIMIT/OFFSET` and `COUNT(*)`.

### 3.2 `/dashboard/members` (`GET /api/v1/members/list`) — **HIGH (P1)**
1. **Strict `tab=active` server filtering:** `MembersPage.tsx:346` still client-filters `isActiveMemberRecord(row)` over the returned 50-row page, which can shrink visible rows on a page.
2. **Preserve underlying `billingStatus` on blacklisted rows:** When a blacklisted vehicle returns `billingStatus: 'BLACKLISTED'` instead of its underlying `ACTIVE`/`INACTIVE` status plus `isBlacklisted: true`, `MembersPage.tsx:137-146` (`activeMembersLookupQuery`) fires a massive unpaginated lookup (`pageSize = Math.max(activeCount, 100)` — up to 9,004 rows!). Returning `isBlacklisted: boolean` separately from `billingStatus: 'ACTIVE' | 'INACTIVE'` eliminates this query completely.
3. **Server-side sorting:** Add `sortBy` (`memberNumber | ownerName | vehicleNumber | vehicleType | status | validUntil`) and `sortDir` (`asc | desc`) to `/api/v1/members/list`.

### 3.3 `/dashboard/unpaid-list` (`GET /api/v1/vehicles/compliance/arrears`) — **CRITICAL (P0)**
1. **Document-view status filter bug:** `VehicleCompliancePage.tsx` does not send `complianceStatus` (`valid | expired | missing`) for document views (`view=insurance | bluebook | checkPass | routePermit`) because the backend endpoint currently only handles `complianceStatus` on membership view. Support `complianceStatus` across ALL views.
2. **True cross-page sorting:** Ensure `sortBy` (`vehicleNumber | ownerName | lastBillNumber | lastPaymentDate | validUntil | overdueDays`) and `sortOrder` (`asc | desc`) sort the full dataset before pagination (currently frontend also re-sorts only the single returned page).
3. **Return populated `vehicleTypes[]` filter list:** Live capture confirmed `read_all/VehicleTypes` (1.9 KB) still fired on mount because `arrears` returned empty `vehicleTypes`. Returning distinct `vehicleTypes: string[]` eliminates `read_all/VehicleTypes` on mount.
4. **Support `view=paidExpired` and `view=monthlyPaid`:** Currently switching to either tab falls back to full `streams/read/BillResource` + `streams/read/VehicleResource` dumps.

### 3.4 `/dashboard/income-report` (`GET /api/v1/reports/income`) — **CRITICAL (P0)**
1. **Server-side `sortBy` & `sortDir`:** `IncomeReportPage.tsx` skips client sorting in server mode and does not send sort params — column header sorting is non-functional in server mode until backend accepts `sortBy` & `sortDir`.
2. **Full server-side `search`:** Currently `IncomeReportPage.tsx:341` runs client-side `matchReportRow` over **only the single 50-row page** and overwrites `totalRowsCount = searchedRows.length`, hiding matches on pages 2+ and breaking pagination!
3. **Return `customerPhone` on every row:** Because `/reports/income` omits `customerPhone`, `IncomeReportPage.tsx:272` fires an extra `GET /api/v1/bills/list?page=1&pageSize=500` (`billsPhoneQuery`), which silently misses phone numbers beyond row 500!
4. **Server-enforced branch scope:** Enforce allowed branch scope server-side before pagination.

### 3.5 `/dashboard/income-report/title-wise`, `/vehicle-specific` & `/dashboard/mahasang-report` — **CRITICAL (P0)**
All three report hooks in `features/reports/hooks/useServerReports.ts` call `fetchAllPaginatedServerReport` (`pageSize=500`, looping up to 100 pages = 50,000 rows on mount!) because the UI needs full-dataset totals, column headers, and client search/category filtering:
- **`GET /api/v1/reports/fee-head-wise` (`title-wise`):** Add server `search`, `sortBy`, `sortDir`, `page`/`pageSize` (default 50), plus server-computed `columns[]`, `summary.feeHeadTotals`, and `summary.grandTotal`.
- **`GET /api/v1/reports/vehicle-category` (`vehicle-specific`):** Add server `category`, `vehicleType`, `search`, `sortBy`, `sortDir`, `page`/`pageSize`, plus server-computed `summary` totals and `categories[]` / `vehicleTypes[]` options.
- **`POST /api/v1/reports/mahasang`:** Add server `search`, `sortBy`, `sortDir`, `page`/`pageSize`, plus server-computed `summary` totals. Also populate `vehicleTypes[]` & `vehicleCategories[]` in **`GET /api/v1/reports/filter-options`** (currently empty on live backend, forcing `read/VehicleCategoryResource/all` fallback on `/dashboard/mahasang-report`).

### 3.6 `/dashboard/member-transaction-report` — **HIGH (P1)**
`MemberTransactionReportPage.tsx` currently uses `GET /api/v1/bills/by-vehicle` (silently truncated at `limit=50`!) instead of `GET /api/v1/reports/member-transactions/:vehicleNumber` because the member profile header + blacklist status + search pagination aren't unified.
- Enhance **`GET /api/v1/reports/member-transactions/:vehicleNumber`** to support `page`, `pageSize`, `fiscalYear`, `search`, `sortBy`, `sortDir`, and return embedded `member` (profile, owners, operator, vehicleType, active/validUntil) + `blacklist` (`isBlacklisted`, `reason`, `blacklistedAt`) + `summary` (`totalPaid`, `totalCancelled`, `receiptCount`).

### 3.7 `/dashboard/vehicle-blacklist` (`GET /api/v1/members/list?tab=all_blacklisted`) — **MEDIUM (P2)**
Currently loops up to `MAX_BLACKLIST_PAGES=50` (2,500 rows) to search/filter/sort client-side. Add server `search`, `branch`, `sortBy`, `sortDir` so the page renders a single server-paginated page (`pageSize=50`).

### 3.8 `/dashboard/users` — **CRITICAL Latency Fix (P0)**
Live profiling revealed `GET /backend-api/search/AuditTrailResource/action/LOGIN/200` took **>12 seconds** (timing out in baseline and returning 19 KB in Phase B).
- Add **`GET /api/v1/users/list`** returning paginated users with pre-joined/indexed **`lastLoginAt`** & **`lastLoginIp`**, plus **`GET /api/v1/audit?action=LOGIN&page=1&pageSize=50`** for the Login Logs tab.

### 3.9 `/dashboard/tqms-member-registry` & `/dashboard/tqms-owner-directory` — **MEDIUM (P2)**
Both routes already use proper single-page server pagination (`/api/v1/vehicles/list` and `/api/v1/vehicles/owners`), **except** CSV/PDF export currently exports only the active 50-row page. Add streaming export endpoints (`/api/v1/vehicles/export`, `/api/v1/vehicles/owners/export`).

### 3.10 `/api/v1/bootstrap` & SSR Auth Session Completeness — **HIGH (P1)**
1. **Embed `vehicleCategories` in `/api/v1/bootstrap`:** Eliminates `read/VehicleCategoryResource/all` (5 KB) from `vehicle-specific`, `mahasang-report`, `billing-rules`, `vehicle-types`, and settings modals.
2. **Guarantee complete `branches[]` & `billingEntities[]` in `/api/v1/bootstrap`:** Live `/bootstrap` already prevented `BranchResource/all` and `BillingEntityResource/all` on all 17 routes; formalize this contract so optional fields (`address`, `phone`, `billingEntityIds`, `allowManualReceiptAmountOverride`, `logoUrl`) are always present.
3. **Include `settingsResolved.resourceId`:** Removes the write-path `read/SettingResource/all` call when saving settings.
4. **Native Backend `HttpOnly` Cookie Support (Optional P2):** Today Next.js mirrors the JWT into `HttpOnly` cookies via `POST /api/auth/session` (note: currently fires twice on hard reload due to `AuthProvider` + `TenantSessionCookieSync` — minor frontend deduplication opportunity). If the backend `/auth/login` sets a `Secure; HttpOnly; SameSite=Lax` cookie directly (with refresh token rotation), client `localStorage` token storage can be phased out for stronger XSS defense.

---

## 4. Prioritized Backend API Contracts (Ready for Implementation)

### Priority P0 — Immediate (Eliminates Broken Cross-Page Sort/Search, `pageSize=500` Loops, & >12s Hang)

#### P0.1 Enhance `GET /api/v1/bills/list`
**Query Params:**
```text
page=1&pageSize=50&fiscalYear=2083/84
&search=<string>              # multi-token across receiptNumber, billId, memberNumber, vehicleNumber, finalDigits, ownerName, owners[], operatorName, phone, branchName, userName, status
&branch=<string>              # enforced against caller's allowed branch scope
&user=<string>
&status=PAID|CANCELLED|...
&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD
&sortBy=receiptNumber|memberNumber|vehicleNumber|finalDigits|customerName|billType|fiscalYear|paymentDate|validUntil|paymentMethod|status|totalAmount
&sortDir=asc|desc
&includeFilterOptions=true|false
```
**Response (`200 OK`):**
```json
{
  "items": [
    {
      "id": "string",
      "receiptNumber": "1.11976",
      "billId": "string",
      "memberNumber": "3064",
      "vehicleNumber": "NA-8-KHA-2100",
      "finalDigits": "2100",
      "customerName": "string",
      "ownerName": "string",
      "owners": ["string"],
      "operatorName": "string",
      "customerPhone": "string",
      "billType": "MEMBERSHIP",
      "fiscalYear": "2083/84",
      "paymentDate": "2026-12-20",
      "validUntil": "2027-07-16",
      "paymentMethod": "CASH",
      "status": "PAID",
      "totalAmount": 5000,
      "branchName": "Chitwan",
      "userName": "string"
    }
  ],
  "pagination": { "page": 1, "pageSize": 50, "total": 29307, "totalPages": 587 },
  "filterOptions": {
    "branches": ["string"],
    "users": ["string"],
    "statuses": ["PAID", "CANCELLED"],
    "fiscalYears": ["2083/84", "2082/83"]
  }
}
```

#### P0.2 Enhance `GET /api/v1/vehicles/compliance/arrears`
**Query Params:**
```text
view=membership|insurance|bluebook|checkPass|routePermit|paidExpired|monthlyPaid
&complianceStatus=all|valid|expired|missing|overdue|paid
&branch=<string>&vehicleType=<string>&overdueAge=<string>&phoneFilter=all|withPhone|withoutPhone
&dateFrom=YYYY-MM-DD&dateTo=YYYY-MM-DD&search=<string>
&sortBy=vehicleNumber|ownerName|lastBillNumber|lastPaymentDate|validUntil|overdueDays
&sortOrder=asc|desc&page=1&pageSize=50
```
**Response (`200 OK`):** Add guaranteed non-empty `vehicleTypes: string[]` and `branches: string[]` alongside existing `rows`, `total`, `summary`.

#### P0.3 Enhance `GET /api/v1/reports/income`, `fee-head-wise`, `vehicle-category`, & `POST /api/v1/reports/mahasang`
**Common Query/Body Additions:**
- `page` (default `1`), `pageSize` (default `50`, max `200` — retire `pageSize=500` client loops)
- `search` (full-dataset search across vehicle, owner, operator, phone, receipt, remarks)
- `sortBy` & `sortDir` (`asc | desc`)
- `category` & `vehicleType` (on `vehicle-category` & `mahasang`)
- **Required Response Additions:**
  - `items[]` with **`customerPhone`** populated on every `/reports/income` row (kills `billsPhoneQuery`)
  - `pagination: { page, pageSize, total, totalPages }`
  - `summary`: `{ totalAmount, rowCount, feeHeadTotals?: Record<string, number>, grandTotal?: number }`
  - `columns?: string[]` (ordered visible fee heads for `fee-head-wise`)

#### P0.4 Enhance `GET /api/v1/reports/filter-options`
**Response (`200 OK`):** Must return non-empty `vehicleTypes: string[]` AND `vehicleCategories: [{ id, category, vehicleTypes: string[] }]` alongside `branches`, `fiscalYears`, `feeHeads`, `billTypes`.

#### P0.5 New `GET /api/v1/users/list` + `GET /api/v1/audit`
**`GET /api/v1/users/list?page=1&pageSize=50&search=&role=&status=&branch=&sortBy=&sortDir=`**
```json
{
  "items": [
    {
      "id": "string",
      "name": "string",
      "email": "string",
      "role": "ADMIN",
      "status": "ACTIVE",
      "branchId": "string",
      "branchName": "string",
      "lastLoginAt": "2026-12-20T06:39:12Z",
      "createdAt": "2025-01-10T00:00:00Z"
    }
  ],
  "pagination": { "page": 1, "pageSize": 50, "total": 16, "totalPages": 1 }
}
```
**`GET /api/v1/audit?action=LOGIN&userId=&dateFrom=&dateTo=&page=1&pageSize=50`** — Indexed query replacing `search/AuditTrailResource/action/LOGIN/200` (>12s latency).

---

### Priority P1 — High (Eliminates Remaining `read/*/all` & Truncation Bugs)

#### P1.1 Enhance `GET /api/v1/bootstrap`
Add/guarantee:
```json
{
  "user": { "id": "...", "name": "...", "email": "...", "role": "...", "branchId": "...", "branchName": "..." },
  "branches": [{ "id": "...", "name": "...", "address": "...", "phone": "...", "billingEntityIds": ["..."], "allowManualReceiptAmountOverride": false }],
  "billingEntities": [{ "id": "...", "name": "...", "logoUrl": "...", "panNumber": "..." }],
  "vehicleCategories": [{ "id": "...", "category": "Truck / Tipper", "vehicleTypes": ["Truck 10 wheeler", "..."] }],
  "tqmsVehicleTypes": ["Truck 10 wheeler", "Sumo 4 wheeler", "..."],
  "settingsResolved": { "resourceId": "...", "grouped": {} }
}
```

#### P1.2 Enhance `GET /api/v1/members/list`
- Enforce `tab=active` strictly server-side (matching `isActiveMemberRecord`).
- Separate `isBlacklisted: boolean` from underlying `billingStatus: 'ACTIVE' | 'INACTIVE'` (eliminates unpaginated `activeMembersLookupQuery`).
- Support `sortBy`, `sortDir`, `branch`, and `search` across ALL tabs including `tab=all_blacklisted`.

#### P1.3 Enhance `GET /api/v1/reports/member-transactions/:vehicleNumber`
**Query Params:** `page=1&pageSize=50&fiscalYear=&search=&sortBy=&sortDir=`  
**Response (`200 OK`):**
```json
{
  "member": {
    "memberNumber": "string",
    "vehicleNumber": "string",
    "vehicleType": "string",
    "ownerName": "string",
    "owners": ["string"],
    "operatorName": "string",
    "phone": "string",
    "billingStatus": "ACTIVE",
    "validUntil": "2027-07-16"
  },
  "blacklist": { "isBlacklisted": false, "reason": null, "blacklistedAt": null },
  "summary": { "totalPaid": 15000, "totalCancelled": 0, "receiptCount": 3 },
  "items": [],
  "pagination": { "page": 1, "pageSize": 50, "total": 3, "totalPages": 1 }
}
```

#### P1.4 New `GET /api/v1/billing-rules/list` & `GET /api/v1/vehicle-categories/list`
- `GET /api/v1/billing-rules/list?fiscalYear=&scope=&status=all|active|inactive&search=&page=1&pageSize=50` (replaces `read/BillingRuleResource/all` on `/dashboard/billing-rules`).
- `GET /api/v1/vehicle-categories/list?search=&page=1&pageSize=50` (replaces `read/VehicleCategoryResource/all` on `/dashboard/vehicle-types`).

---

### Priority P2 — Medium (Server Streaming Exports & Mutation Cleanup)

#### P2.1 Server Streaming Export Endpoints
Eliminates `fetchAllBillsList` / `fetchAllServerReportRows` client export loops and fixes single-page export truncation on TQMS tables:
- `GET /api/v1/bills/export?format=xlsx|csv&fiscalYear=&search=&branch=&user=&status=&dateFrom=&dateTo=&sortBy=&sortDir=`
- `GET /api/v1/reports/income/export?format=xlsx|csv&...`
- `GET /api/v1/reports/fee-head-wise/export?format=xlsx|csv&...`
- `GET /api/v1/reports/vehicle-category/export?format=xlsx|csv&...`
- `POST /api/v1/reports/mahasang/export`
- `GET /api/v1/vehicles/export?format=csv|xlsx&status=&search=`
- `GET /api/v1/vehicles/owners/export?format=csv|xlsx&search=`

#### P2.2 Mutation & Lookup Hygiene Endpoints
- `GET /api/v1/vehicles/lookup?vehicleId=&vehicleNumber=` (replaces `read/VehicleResource/all` fallback on vehicle edits).
- `PATCH /api/v1/settings/grouped` (eliminates write-path `read/SettingResource/all`).
- `GET /api/v1/platform/tenants/check-code?sanghCode=` (eliminates `read/SettingResource/all` during SuperAdmin onboarding).
- Include resolved `billingEntity` object on `GET /api/v1/bills/:id` (eliminates `read/BillingEntityResource/all` fallback in `/receipts/[receiptId]/pdf`).
- Dedicated `GET /api/v1/vehicles/blacklist?page=1&pageSize=50&search=&branch=&sortBy=&sortDir=` (or full filter/sort support on `members/list?tab=all_blacklisted`).
