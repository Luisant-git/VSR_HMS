Investigate why students who have already paid their Rent and EB are still showing pending Fine amounts in the production Fees page.

Perform read-only production database verification.

Identify students where:
- Rent is ₹0 and EB is ₹0, but Fine is greater than ₹0.
- Rent and EB are COMPLETED, but Fine remains PENDING.
- Rent or EB was manually deleted, but its Fine remains PENDING.

For each affected student, report:
1. Student ID.
2. Billing month.
3. Rent transaction status, amount, due date and paid date.
4. EB transaction status, amount, due date and paid date.
5. Fine transaction amount, status, description and billing month.
6. Whether the Fine is legitimate (late payment) or orphaned (parent fee removed/paid on time).
7. Exact reason why Fine appears in the production Fees page.

Do not modify, delete, update or insert any database records.

If production database access is unavailable, clearly report that and do not use local database records as production evidence.

---

## Investigation Report

**Status:** Production database verification could not be completed.

**Reason:** Only local database credentials are available in this workspace (`backend/.env` points to `localhost:5432/VSR-HMS`). No production database connection string or production shell access is present. Per the instruction above, local database records were **not** used as production evidence.

**No production student rows can be reported as verified.** To complete this investigation, provide read-only production database credentials (or a read-only export/query result) and re-run the checks below.

### Checks to Run Against Production (Read-Only)

1. **Rent = ₹0, EB = ₹0, Fine > ₹0 on Fees page**
   - Find `PENDING` `FINE` rows for students whose current billing cycle has no unpaid `RENT`/`EB_BILL` balance.
   - Check whether the fine belongs to the previous billing month or to a deleted/zeroed parent fee.
2. **Rent and EB `COMPLETED`, Fine still `PENDING`**
   - Match `FINE` rows by `(studentId, billingMonth)` against `RENT`/`EB_BILL` rows with `status = 'COMPLETED'`.
   - Compare `paidDate` with `dueDate` to determine whether the fine is legitimate (late payment) or orphaned (paid on time).
3. **Parent Rent/EB manually deleted, Fine still `PENDING`**
   - Find `PENDING` `FINE` rows whose matching `RENT`/`EB_BILL` has `deletedAt != null` or no non-deleted parent row for that `(studentId, billingMonth)`.

### Known Code-Level Causes (Not Production Evidence)

- `FineCronService.applyStudentFines()` can skip cleanup when `expectedByType.size === 0`, and its `orphanFineIds` check ignores `billingMonth`.
- Manual deletion paths (`FeesService.moveToTrash`, `FeesService.setCategoryTotal`, `EbBillsService.remove`) do not remove matching `PENDING` fines.
- Legacy fine descriptions not matching `Late fine accumulation` are never recalculated/cleaned up.
- `resolveFineThrough()` can use `createdAt` when a `COMPLETED` fee has `paidDate = null`, potentially creating a false fine.

These causes are derived from source-code review only and must be confirmed against production `FeeTransaction` rows once read-only production access is provided.