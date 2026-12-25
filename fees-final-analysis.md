# VSR_HMS Fees & Fine Module — Final Understanding Document

**Date:** 2026-12-25  
**Source:** Derived from `fees-issue-analysis.md` (no new code or database changes).  
**Purpose:** Plain-language summary of how Rent, EB Bill, and Fine work together, which behaviours are expected, which are bugs, and what needs to be fixed.

---

## 1. The Basic Model (How Money Is Stored)

Each charge is a separate `FeeTransaction` row:

| Transaction Type | What It Represents | Paid / Unpaid Status |
| --- | --- | --- |
| `RENT` | Monthly hostel rent for a `billingMonth` (`YYYY-MM`) | `PENDING` (unpaid) or `COMPLETED` (paid) |
| `EB_BILL` | Monthly electricity bill | `PENDING` or `COMPLETED` |
| `FINE` | Late-payment penalty generated from an overdue `RENT` / `EB_BILL` | `PENDING` or `COMPLETED` |

**Important:** A `FINE` row has **no foreign key** to the `RENT` or `EB_BILL` row that caused it. It is linked only loosely by:
- `studentId`
- `transactionType = 'FINE'`
- `billingMonth`
- description pattern `Late fine accumulation - Rent|EB|Mess` (regex `LATE_FINE_TAG_RE`)

Because of this loose link, deleting a Rent/EB row does not automatically delete its Fine row.

---

## 2. Plain-Language Scenarios

### ✅ Scenario A — Rent/EB is deleted BEFORE any fine is generated
- **Result:** No fine is ever created for that month.
- **Why:** `FineCronService` and `previewFine` only look at `deletedAt: null` Rent/EB rows.
- **Verdict:** **Expected behaviour. No bug.**

### ❌ Scenario B — Rent/EB is deleted AFTER a PENDING fine already exists
- **Result:** The old `PENDING` fine stays visible and payable forever.
- **Why:** The fine was already created before deletion, and the cleanup logic in `FineCronService` is broken in three ways:
  1. **Months are not checked:** it only asks "does this student have *any* Rent row?" If November Rent exists, December's orphan Rent fine is kept.
  2. **Early return:** if there are zero expected fines for the student, the function exits before running cleanup.
  3. **Missing key skipped:** stale cleanup only runs for fee types that are still present; a deleted EB bill's fine is never cleaned if no other EB fine is expected.
- **Also:** Manual delete paths (`moveToTrash`, Excel import `setCategoryTotal`, `EbBillsService.remove`) do not cascade or re-sync fines.
- **Verdict:** **Confirmed bug.**

### ✅ Scenario C — Rent/EB is paid AFTER the due date
- **Result:** Rent/EB becomes `COMPLETED` (shows `₹0` in Unpaid). A separate `FINE` row remains `PENDING` for the late days and stops growing at the payment date (`paidDate`).
- **Note:** The admin can pay Rent/EB alone without ticking the Fine checkbox in `CollectPaymentModal`; that is intentional partial payment.
- **Verdict:** **Expected behaviour.**

### ❌ Scenario D — Excel import sets Rent/EB to `0`
- **Result:** The `PENDING` Rent/EB row is deleted, but any existing `PENDING` `FINE` row remains untouched.
- **Verdict:** **Confirmed bug.**

### ❌ Scenario E — Completed Rent/EB has `paidDate = null`
- **Result:** `resolveFineThrough()` falls back to `createdAt`. If `createdAt` is after `dueDate`, a false fine can be generated for a fee that was already marked paid.
- **Verdict:** **Confirmed bug (edge case).**

### ❌ Scenario F — Legacy / custom fine descriptions
- **Result:** Fines whose description does not start with `Late fine accumulation` are ignored by `FineCronService` cleanup/recalculation, but still appear in totals on the Fees page.
- **Example from local DB:** Student `HST-2026-008` (Vacated) has legacy `"Late Fine - Rent"` and `"Late Fine - EB"` rows plus cron-generated fines. Vacated students are also skipped by cron.
- **Verdict:** **Confirmed bug.**

### ⚠️ Scenario G — Prepaid college shows previous month's Fine with ₹0 Rent
- **Result:** On `Fees.tsx`, a prepaid college's Unpaid row can show `Rent = ₹0, EB = ₹0, Fine > 0` because Fine from the previous month is still in the billing-cycle window.
- **Verdict:** **Expected behaviour** (the fine is genuinely still owed), though it can look confusing in the UI.

---

## 3. Quick Verdict Table

| Situation | Correct? |
| --- | --- |
| Delete Rent/EB before fine exists → no fine | ✅ Expected |
| Pay Rent/EB late → fine stays payable and stops accruing | ✅ Expected |
| Admin pays Rent/EB without selecting Fine | ✅ Expected |
| Prepaid Unpaid row shows previous-month Fine with ₹0 Rent | ✅ Expected (UI may confuse) |
| Delete Rent/EB after fine exists → fine left behind | ❌ Bug |
| Excel import `Rent/EB = 0` → fine left behind | ❌ Bug |
| `COMPLETED` fee with `paidDate = null` generates false fine | ❌ Bug (edge case) |
| Legacy `"Late Fine - ..."` descriptions never cleaned up | ❌ Bug |

---

## 4. Root Causes (Where the Code Breaks)

| File | Problem |
| --- | --- |
| `backend/src/students/fine-cron.service.ts` | Early `return` when `expectedByType.size === 0` skips cleanup; `orphanFineIds` ignores `billingMonth`; stale cleanup runs only for keys present in `expectedByType`; regex only matches `Late fine accumulation` |
| `backend/src/fees/fees.service.ts` | `moveToTrash()` and `setCategoryTotal()` delete Rent/EB rows without cleaning matching `PENDING` fines |
| `backend/src/eb-bills/eb-bills.service.ts` | `remove()` deletes EB rows only, not linked `PENDING` EB fines |
| `backend/src/common/fine-due-date.ts` | `resolveFineThrough()` uses `paidDate ?? createdAt`; missing `paidDate` can create a false fine |
| `frontend/src/pages/Fees.tsx` | Sums every `PENDING` fine in the cycle window; does not check if a parent Rent/EB still exists |

---

## 5. Recommended Fix Plan (Not Yet Implemented)

1. **Always run fine cleanup** in `applyStudentFines()` — remove the early return and iterate all fee types (`rent`, `mess`, `eb`).
2. **Match by `(key, billingMonth)`** when detecting orphan fines, not by "any row of this type exists".
3. **Cascade/re-sync on deletion** in `moveToTrash()`, `setCategoryTotal()`, and `EbBillsService.remove()`: only remove the fine when no non-deleted Rent/EB row remains for that student + billing month.
4. **Guard `resolveFineThrough()`**: for `COMPLETED` fees with `paidDate == null`, do not use a `createdAt` after `dueDate` as the fine end date.
5. **Handle legacy fine rows** with null `billingMonth` or non-standard descriptions before relying on strict matching.

### Side Effects to Watch
- Deleting a Rent row when another Rent row exists for the same student/month should keep the fine unless zero rows remain.
- Legacy fines without `billingMonth` will not match new cleanup logic.
- Synchronously running fine recalculation during bulk deletes adds DB cost.

---

## 6. Test Cases to Verify the Fix

1. Trash Rent before due date → no fine created, `previewFine` = 0.
2. Trash Rent after fine accrued (single month) → that month's pending Rent fine is removed.
3. Trash current-month Rent while a previous month's Rent is paid → current-month fine is still removed.
4. Delete EB bill while Rent fine is active → EB fine removed, Rent fine stays.
5. Pay Rent late without paying fine → Rent shows ₹0, fine remains for late days and stops growing.
6. Excel import with `Rent = 0` → Rent deleted and its pending fine cleaned/re-synced.
7. `COMPLETED` Rent with `paidDate = null` → no spurious fine generated.

---

## 7. One-Line Summary

> The system correctly charges fines for genuinely late Rent/EB and lets admins pay Rent/EB while leaving the fine pending, **but fails to clean up already-created pending fines when the parent Rent/EB is deleted, zeroed via Excel import, skipped due to vacated status, or stored with legacy descriptions.**
