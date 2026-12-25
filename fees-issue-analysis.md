# VSR_HMS Fees & Fine Module — Production Issue Investigation Report

**Date:** 2026-12-25  
**Scope:** Investigation-only analysis of `VSR_HMS` Frontend + Backend (no code or database records modified).  
**Database Verification Scope:** Local PostgreSQL (`VSR-HMS-local` on `localhost:5432`) via read-only Prisma queries. Direct production database credentials are not present in this workspace (`backend/.env` targets local DB), so production-specific student rows are noted as requiring read-only production verification where indicated.

---

## Executive Summary

| Scenario | Current System Outcome | Classification |
| --- | --- | --- |
| **1A.** Monthly `RENT` or `EB_BILL` transaction is deleted/trashed **before** any fine is generated | No fine is generated for that deleted month (`FineCronService` and `previewFine` only read `deletedAt: null` `FeeTransaction` rows). | **Expected System Behaviour** |
| **1B.** Monthly `RENT` or `EB_BILL` transaction is deleted/trashed **after** `FineCronService` already created a `PENDING` `FINE` row | The `PENDING` `FINE` row is **not** automatically removed when the parent `RENT`/`EB_BILL` is deleted/trashed. Furthermore, `FineCronService` has an **early return (`if (expectedByType.size === 0) return;`)** and an overly broad `orphanFineIds` check (`!nonFineTransactions.some(...)` across *all* months), so **stale/orphaned fines survive indefinitely** if the student has any other `RENT`/`EB_BILL` row or zero expected fines. | **Confirmed Bug** |
| **2A.** Student pays `RENT` / `EB_BILL` **after** the due date (or admin pays Rent/EB alone without selecting Fine) | `RENT` / `EB_BILL` becomes `COMPLETED` (shows `₹0` in Unpaid), while the late fine accrued up to `paidDate` remains `PENDING` and payable. | **Expected System Behaviour** |
| **2B.** Admin sets `RENT` / `EB_BILL` to `₹0` via Excel import (`setCategoryTotal`) or deletes/trashes individual rows | `setCategoryTotal` deletes the `PENDING` `RENT`/`EB_BILL` row when reduced to `0`, leaving any existing `PENDING` `FINE` row untouched. Also, if a `FINE` row's description does not start with `"Late fine accumulation"`, `FineCronService` ignores it completely. | **Confirmed Bug** |
| **2C.** Student has `COMPLETED` `RENT` / `EB_BILL` with `billingMonth` or `dueDate` and `paidDate` > `dueDate` | `FineCronService` (`lines 180–194`) and `previewFine` (`lines 990–1008`) intentionally include `COMPLETED` invoices that carry `billingMonth` or `dueDate` so late-paid fees still accrue fine up to `paidDate`. However, if a `COMPLETED` `RENT`/`EB_BILL` has `paidDate === null` and `createdAt` > `dueDate`, `resolveFineThrough` falls back to `createdAt`, which can **erroneously generate a fine** for a fee marked paid without `paidDate`. | **Confirmed Bug (Edge Case)** |

---

## Issue 1: Fine Calculation After Manual Rent / EB Fee Removal

### 1.1 How Rent, EB, and Fines Are Created & Linked

1. **Monthly Rent Creation (`backend/src/students/monthly-fee-cron.service.ts`)**
   - `MonthlyFeeCronService.handleMonthlyFees()` (`lines 11–202`) runs on the 1st of every month (`EVERY_1ST_DAY_OF_MONTH_AT_MIDNIGHT`).
   - It creates `FeeTransaction` rows with `transactionType: 'RENT'`, `status: 'PENDING'`, `billingMonth` (`YYYY-MM`), and `dueDate` (derived from `College.dueDate` day via `getFineDueDay()`).
   - It skips creation if `rentPaidUntil` covers `billingMonth`, if `advanceRentBalance` covers `rentAmount`, or if a non-deleted `RENT` row (`deletedAt: null`) already exists for `billingMonth`.
2. **EB Bill Creation (`backend/src/eb-bills/eb-bills.service.ts`)**
   - `EbBillsService` (`lines 124–132`, `203–239`) creates `FeeTransaction` rows with `transactionType: 'EB_BILL'`, `status: 'PENDING'`, and `dueDate` / `billingMonth`.
   - When an EB bill is deleted (`lines 263–290`), it blocks deletion if any student already paid (`COMPLETED`), otherwise runs `feeTransaction.deleteMany` for `transactionType: 'EB_BILL'` only (it does **not** delete linked `FINE` rows).
3. **Database Relationship (`backend/prisma/schema.prisma`, `lines 167–203`)**
   - `FeeTransaction` has **no foreign key** linking a `FINE` row to its parent `RENT` or `EB_BILL` row.
   - Instead, `FINE` rows are loosely associated by:
     - `studentId`
     - `transactionType = 'FINE'`
     - `billingMonth` (`YYYY-MM`)
     - `description` regex tag: `/late fine accumulation\s*-\s*(rent|mess|eb)\b/i` (`LATE_FINE_TAG_RE` in `backend/src/fees/fine-calculator.ts`, `line 4`).

### 1.2 Does Fine Calculation Depend on the Original Rent / EB Transaction?

- **Yes, for generating new fines:**
  - `FineCronService.handleDailyFines()` (`backend/src/students/fine-cron.service.ts`, `lines 64–70`) loads:
    ```ts
    transactions: {
      where: { status: { in: ['PENDING', 'COMPLETED'] }, deletedAt: null },
    }
    ```
  - `FeesService.previewFine()` (`backend/src/fees/fees.service.ts`, `lines 826`) loads the exact same filtered set (`deletedAt: null`).
  - Neither service reads `Student.rent`, `Room.rent`, or `MonthlyFee` config to invent fines. Both filter `feeRows` using `config.matches(type)` (`type === 'RENT'` or `type === 'EB_BILL'`).
  - **Therefore:** If a month's `RENT` or `EB_BILL` transaction is deleted or soft-deleted (`deletedAt != null`) **before** any fine is generated, **no fine can be generated** for that month.

- **No, for cleaning up already-created `PENDING` fines (Confirmed Bug):**
  - If a `PENDING` `FINE` row was **already created** by `FineCronService` before the admin removed the `RENT` / `EB_BILL` row, the fine remains in `FeeTransaction` with `status = 'PENDING'` and `deletedAt = null`.
  - When `FineCronService.applyStudentFines()` runs next:
    1. **Bug A — `orphanFineIds` is month-blind (`fine-cron.service.ts`, lines 142–155):**
       It only checks `!nonFineTransactions.some((fee) => config.matches(type))`. If a student has *any* other `RENT` transaction (e.g., a paid `RENT` from October or November), `orphanFineIds` considers the student to "have Rent" and **does not delete** the December `RENT` fine even though December's `RENT` was deleted.
    2. **Bug B — Early return skips stale fine cleanup (`fine-cron.service.ts`, lines 225, 274, 370–378):**
       If `expectedByType.size === 0` (for example, the student's only unpaid `RENT` was deleted, and all other months were paid on time), `applyStudentFines()` executes:
       ```ts
       if (expectedByType.size === 0) return; // line 225
       ```
       This **returns before reaching the cleanup loop** (`for (const [key, entries] of expectedByType.entries())` at `line 274` and `staleIds` deletion at `lines 370–378`).
    3. **Bug C — Per-type cleanup only runs for keys still in `expectedByType` (`fine-cron.service.ts`, line 274):**
       If a student still has an overdue `RENT` (so `expectedByType` has `'rent'`) but their only overdue `EB_BILL` was deleted (so `expectedByType` does **not** have `'eb'`), the loop never runs for `'eb'`, so `staleIds` for `EB` fine are never deleted.

### 1.3 What Happens on Manual Deletion / Removal Paths?

1. **Trash / Soft Delete (`FeesService.moveToTrash`, `fees.service.ts` lines 405–428; `Fees.tsx` lines 180–214):**
   - `Fees.tsx` groups all current-cycle `PENDING` rows of a student into a single row (`pendingGroup.feesList`). Clicking "Move to Trash" sends all `ids` in `feesList` to `POST /fees/trash`.
   - If the `RENT` row was deleted individually via `DELETE /fees/:id` or via backend/SQL/DB script, or if `FINE` was in a different billing month / not in `feesList`, the `FINE` row is **not** trashed.
   - `moveToTrash()` only updates `deletedAt` on the exact `ids` passed; it does **not** cascade to associated `FINE` rows.
2. **Excel Import Adjustment (`FeesService.setCategoryTotal`, `fees.service.ts` lines 2075–2135):**
   - When an admin exports Fees, sets `Rent = 0` or `EB = 0`, and re-imports, `setCategoryTotal()` deletes the `PENDING` `RENT` or `EB_BILL` rows (`line 2126`). It does **not** touch `FINE` rows unless the `Fine` column was also explicitly set to `0`.
3. **EB Bill Deletion (`EbBillsService.remove`, `eb-bills.service.ts` lines 281–290):**
   - Deletes `PENDING` `EB_BILL` rows for that room/month, but does **not** delete any `PENDING` `EB` `FINE` rows already generated for those students.

---

## Issue 2: Fine Still Showing as Payable After Rent / EB Are Paid or Removed

### 2.1 Root Causes

1. **Separate `FINE` Transactions & Partial Payment Selection (Expected Behaviour)**
   - Rent (`RENT`), EB (`EB_BILL`), and Fines (`FINE`) are stored as **separate `FeeTransaction` rows**.
   - In `CollectPaymentModal.tsx`, admins can check/uncheck individual fee items (e.g., pay `RENT` and `EB_BILL` alone while leaving `FINE` unchecked).
   - `FeesService.update()` (`fees.service.ts`, lines 660–795) only updates the specific `FeeTransaction.id` submitted. Paying `RENT` or `EB_BILL` does **not** automatically clear or waive `FINE`.
2. **Payment-Aware Late Fine Accrual (Expected Behaviour)**
   - Both `FineCronService` (`lines 160–194`) and `FeesService.previewFine()` (`lines 856–871`, `990–1008`) use `resolveFineThrough()` (`backend/src/common/fine-due-date.ts`, lines 198–240).
   - If a student paid `RENT` or `EB_BILL` **after** the due date, the `RENT`/`EB_BILL` row becomes `COMPLETED` (showing `₹0` in Unpaid), while the fine accrued from `dueDate + 1` up to `paidDate` remains `PENDING` until paid or waived via `FineWaiver`.
3. **Stale `FINE` Rows Left Behind After Parent `RENT` / `EB_BILL` Removal (Confirmed Bug)**
   - As detailed in **Issue 1.2 (Bugs A, B, C)**, if a parent `RENT`/`EB_BILL` row is deleted/trashed after a `PENDING` `FINE` was created, `FineCronService` fails to clean up the orphaned/stale `PENDING` `FINE` row.
4. **Frontend `Fees.tsx` Billing-Cycle Grouping (`frontend/src/pages/Fees.tsx`, lines 639–715)**
   - For `PREPAID` colleges (`lines 654–662`):
     - `rent` is included in Unpaid only when `feeMonth === currentMonthStr`.
     - `eb` and `fine` are included for **both** `previousMonthStr` and `currentMonthStr`.
     - Result: Even when current-month Rent is paid (`₹0` Unpaid) or covered by `rentPaidUntil`, a `PENDING` `FINE` from `previousMonthStr` still appears in the Unpaid row with `Rent = ₹0, EB = ₹0, Fine > 0`.
   - `Fees.tsx` does **not** verify whether a `PENDING` `FINE` still has a corresponding `RENT`/`EB_BILL` parent—it sums every `PENDING` `FINE` in the cycle window (`group.fine += Number(f.amount) || 0`, `line 715`).
5. **Completed Fee Without `paidDate` Edge Case (`backend/src/common/fine-due-date.ts`, line 204)**
   - `resolveFineThrough()` computes:
     ```ts
     return startOfDay(fee.paidDate ?? fee.createdAt) ?? new Date(0);
     ```
   - If a `COMPLETED` `RENT`/`EB_BILL` row has `billingMonth` or `dueDate` set, `paidDate: null`, and `createdAt` is *after* `dueDate` (e.g., settled manually without setting `paidDate`), `resolveFineThrough` treats `createdAt` as the payment date and can generate a false fine.
6. **Non-Standard Legacy Fine Descriptions (`FineCronService` / `FeesService`)**
   - `isLateFine` (`fine-cron.service.ts`, line 17) only matches `/late fine accumulation/i`. Any `PENDING` `FINE` row with a different description (e.g. `"Late Fine - Rent"`) is never cleaned up or recalculated by `FineCronService`, yet is summed into `Fine` on `Fees.tsx`.

### 2.2 Read-Only Database Evidence (Local DB `VSR-HMS-local`)

A read-only query against `FeeTransaction` (`deletedAt IS NULL, status = 'PENDING', transactionType = 'FINE'`) found **6 active pending fine rows**:
- **Student `HST-2026-008` (`status: Vacated`):** Had **4 active `PENDING` `FINE` rows** for `2026-12`:
  - Two legacy-format rows (`"Late Fine - Rent"` ₹500, `"Late Fine - EB"` ₹200) that `FineCronService` never cleans up because they don't match `/late fine accumulation/i`.
  - Two cron-generated rows (`"Late fine accumulation - Rent (Dec 2026)"` ₹400, `"Late fine accumulation - EB (Dec 2026)"` ₹160).
  - *Note:* `FineCronService` also skips `status: 'Vacated'` students (`fine-cron.service.ts`, line 62), so vacated students' pending fines are never cleaned up by cron.
- **Students `HST-2026-041` and `36` (`status: In`):** Active `PENDING` Rent fines matching `2026-12` `PENDING` Rent rows, alongside older `deletedAt != null` rows from `SYSTEM_DEC_FRESH_START_CURRENT_PENDING_RESET`.

*(Production DB was not queried directly because only local DB credentials exist in `backend/.env`.)*

---

## Summary: Confirmed Bugs vs. Expected Behaviour

| Item | Status |
| --- | --- |
| Late-paid `RENT`/`EB_BILL` leaving accrued `FINE` `PENDING` until paid/waived | **Expected Behaviour** |
| Admin paying `RENT`/`EB_BILL` alone without checking `FINE` in `CollectPaymentModal` | **Expected Behaviour** |
| `PREPAID` Unpaid row showing previous month's `FINE` when current month `RENT` is `₹0` | **Expected Behaviour** |
| `FineCronService` early `return` when `expectedByType.size === 0` leaving stale `PENDING` fines behind | **Confirmed Bug** |
| `FineCronService` `orphanFineIds` checking any-month existence instead of `(key, billingMonth)` match | **Confirmed Bug** |
| `FineCronService` stale-row cleanup only running for keys present in `expectedByType` | **Confirmed Bug** |
| `FeesService.moveToTrash` / `EbBillsService.remove` / `setCategoryTotal` not removing/re-syncing `PENDING` `FINE` rows when parent `RENT`/`EB_BILL` is deleted | **Confirmed Bug** |
| `resolveFineThrough` falling back to `createdAt` when a `COMPLETED` fee has `paidDate: null` | **Confirmed Bug (Edge Case)** |

---

## Recommended Fix (Not Implemented)

1. **Fix `FineCronService.applyStudentFines()` cleanup (`backend/src/students/fine-cron.service.ts`):**
   - Remove the early `if (expectedByType.size === 0) return;` (`line 225`) so stale-row cleanup **always** runs for all `configs` (`rent`, `mess`, `eb`), even when `expectedByType` is empty or missing a key.
   - Tighten `orphanFineIds` (`lines 142–155`) to check `(key, billingMonth)` against `nonFineTransactions` (not just any-month existence) so deleting December's `RENT` removes December's `RENT` `FINE` even if November's `RENT` exists.
2. **Cascade/Re-sync on Manual Removal:**
   - In `FeesService.moveToTrash()`, `FeesService.setCategoryTotal()`, and `EbBillsService.remove()`, when `PENDING` `RENT` or `EB_BILL` rows for `(studentId, billingMonth)` are deleted/trashed and no other non-deleted `RENT`/`EB_BILL` row remains for that `(studentId, billingMonth)`, delete/trash the matching `PENDING` `FINE` row for that `(key, billingMonth)` (or trigger `applyStudentFines` for that student).
3. **Guard `resolveFineThrough()` (`backend/src/common/fine-due-date.ts`, line 204):**
   - When `fee.status === 'COMPLETED'` and `fee.paidDate == null`, only treat `createdAt` as `fineThrough` if it is not after `dueDate` (or treat missing `paidDate` on `COMPLETED` rows as settled on time).

### Possible Side Effects of Proposed Fix
- If an admin intentionally deleted a `RENT` row **after** a student had already *partially* or *late* paid another `RENT` row in the **same** `(studentId, billingMonth)`, checking `(key, billingMonth)` existence ensures the fine is only removed when **zero** `RENT` rows remain for that `(studentId, billingMonth)`.
- Existing legacy `FINE` rows that have `billingMonth = null` or non-standard descriptions (`"Late Fine - Rent"`) will not match `(key, billingMonth)` unless normalized first.
- Triggering `applyStudentFines` synchronously on `moveToTrash` / `EbBillsService.remove` adds a small per-student DB read/write cost during bulk deletes.

---

## Required Test Cases Before Implementing the Fix

1. **Removed Rent Before Due Date:** Create `PENDING` `RENT` for `2026-12`, trash it before Dec 5, run `FineCronService` past Dec 5 → **Expected:** `0` Rent fine created; `previewFine` returns `0`.
2. **Removed Rent After Fine Accrued (Single Month):** Create `PENDING` `RENT` for `2026-12`, run `FineCronService` on Dec 15 (creates `PENDING` Rent `FINE`), then trash the `2026-12` `RENT` and re-run `FineCronService` → **Expected:** `2026-12` `PENDING` Rent `FINE` is removed; Fees page shows `Fine = ₹0`.
3. **Removed Rent After Fine Accrued (With Prior Paid Month):** Student has `COMPLETED` `RENT` for `2026-11` (paid on time) and `PENDING` `RENT` for `2026-12` with accrued `FINE`; trash `2026-12` `RENT` and re-run `FineCronService` → **Expected:** `2026-12` `FINE` is removed (not kept alive by `2026-11` `RENT`).
4. **Removed EB Bill After EB Fine Accrued (With Active Rent Fine):** Student has overdue `RENT` + `EB_BILL` and both fines; delete `EB_BILL` via `EbBillsService.remove` or `moveToTrash`, re-run `FineCronService` → **Expected:** `EB` `FINE` is removed while `RENT` `FINE` remains intact.
5. **Late Payment of Rent/EB (Legitimate Fine):** Student pays `2026-12` `RENT` on Dec 10 (due Dec 5) without paying `FINE` → **Expected:** `RENT` shows `₹0` in Unpaid, `FINE` remains `PENDING` for 5 days (`₹250` at `₹50/day`) and stops growing after Dec 10.
6. **Excel Import Setting Rent/EB to `0`:** Student has `PENDING` `RENT` and `PENDING` `RENT` `FINE`; import Fees sheet with `Rent = 0` → **Expected:** `RENT` is deleted and `RENT` `FINE` is cleaned up / re-synced.
7. **Completed Fee Without `paidDate`:** `COMPLETED` `RENT` with `billingMonth = '2026-12'`, `dueDate = 2026-12-05`, `paidDate = null` → **Expected:** Does not generate a spurious fine.
