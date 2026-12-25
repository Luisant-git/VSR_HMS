# VSR_HMS — Production Backup, Fees/Fine Bug Analysis & Fix Implementation Plan

## Objective

Before making any Fees/Fine-related changes in VSR_HMS, I want to:

1. Create and verify a complete production database backup.
2. Record the current production application state.
3. Document all identified Fees/Fine bugs with production evidence.
4. Document the root causes and proposed fixes.
5. Prepare a detailed implementation and testing plan.

**This is a BACKUP + DOCUMENTATION + PLANNING task ONLY. Do not implement any fixes.**

---

## 1. Production Environment

- Project: `/root/VSR_HMS`
- Database: `VSR-HMS`
- Database: PostgreSQL
- Backend PM2 process: `VSR_HMS-backend`
- Backend port: `4130`
- Frontend and backend are deployed in production.

First inspect the current environment without modifying it.

Record:
- Current Git branch and commit hash.
- PM2 process status.
- PostgreSQL version.
- Database name.
- Available VPS disk space.
- Current application deployment status.

Do not expose passwords, credentials, tokens, or `.env` contents.

## 2. Create Production Database Backup

Before any other operation that could affect production:

1. Check available disk space.
2. Create a timestamped backup directory.
3. Use `pg_dump` to create a complete PostgreSQL custom-format backup of `VSR-HMS`.
4. Include the complete database schema and data.
5. Do not overwrite existing backups.
6. Record the exact backup filename and path.
7. Record the backup file size.
8. Verify the backup using `pg_restore --list`.
9. Confirm the archive is readable and contains the expected database objects.
10. Record the verification result.

If backup creation or verification fails, stop and report the error. Do not proceed as if the backup succeeded.

Also document how to copy the backup securely to an external storage location.

Do not expose credentials in command history or documentation.

## 3. Production Backup Report

Create this Markdown file:

`VSR_HMS_PRODUCTION_FEES_FINE_FIX_REPORT.md`

Store it in a clearly identifiable documentation/backup directory without overwriting an existing file.

The Markdown report must contain the following sections.

### Section A — Backup Information

Include:
- Backup date and time (IST).
- Production VPS project path.
- Database name.
- PostgreSQL version.
- Backup filename.
- Exact backup file path.
- Backup file size.
- Git branch and commit hash.
- PM2 process status.
- Disk space before and after backup.
- Backup verification status.
- `pg_restore --list` verification result.
- Whether schema and data are included.
- Commands used for backup and verification, without secrets.
- Instructions for restoring into a separate test database.
- External backup copy recommendation.

Clearly distinguish a successfully verified backup from an unverified backup.

### Section B — Original Business Problems

Document the original problems:

1. Admin manually removes monthly Rent transactions and sometimes related Fine transactions.
2. When Rent or EB is removed, the system may not correctly synchronize its associated Fine.
3. Students who have already paid or received a discount may still see pending Fine.
4. Zero Rent or EB amounts may still show a pending Fine.
5. Fine records deleted manually may reappear after the cron job runs.
6. Outstanding Balance transactions may incorrectly contribute to Rent Fine.
7. EB due-date calculation may conflict with the actual stored EB due date.
8. Fine discounts may be incorrectly interpreted as unpaid balances.

Explain each problem in simple business terms and technical terms.

### Section C — Production Audit Evidence

Use the previously prepared production verification findings as the baseline.

Important findings:

- 161 active pending FINE rows across 86 students.
- All 86 students have status `In`.
- Fine records were found for November and December 2026.
- Full recalculation matched 158 records; 3 records had expected fine ₹0 but remained pending.
- No confirmed ORPHAN_FINE records were found in the audit.
- Fine discount reconciliation, stale zero-value fines, EB due dates, outstanding balances, and manual deletion durability were identified as problem areas.

Document the affected student examples:

1. Lakshmi Priya.S — discounted Rent/EB fines recreated as pending.
2. Sharmili.S — Rent Fine remained pending despite on-time payment.
3. Sneka.S — outstanding Rent balance and payment allocation created a questionable Rent Fine.
4. Anusuya.R — EB due-date conflict and discounted EB bill.
5. E.Kavitha — manually deleted fines were recreated.
6. Bhavadharani.g — late Rent and EB fines appear legitimate under the current college fine-day rule.
7. Madhumitha.V — EB Fine appears legitimate under the current college fine-day rule.

Do not classify every pending Fine as incorrect.

Clearly separate:
- Confirmed incorrect fines.
- Potentially incorrect fines requiring business review.
- Legitimate fines under the existing policy.

Do not invent new production evidence. If a finding cannot be independently verified, label it as previously reported evidence.

### Section D — Detailed Root Cause Analysis

Document these five root cause categories.

#### Bug 1: Fine Discount Reconciliation

The cron logic calculates completed Fine payments using the completed transaction's net amount, but may ignore discount metadata.

This can recreate a Fine that was already fully or partially discounted.

Investigate:
- Original Amount.
- Discount.
- Pending Balance.
- Multiple Fine receipts.
- Completed transaction amount.
- Fine settlement logic.

Propose a correct reconciliation method that respects the actual remaining balance.

Do not assume that every discounted Fine is fully settled.

#### Bug 2: Stale Zero-Expected Fine Records

The cron cleanup may skip stale pending Fine records when:
- Expected Fine amount is zero.
- A Rent/EB type is missing from the expected map.
- The expected map is empty.

Investigate `FineCronService.applyStudentFines()` and related cleanup logic.

Propose a reliable cleanup strategy for each student, fee type, and billing month.

#### Bug 3: EB Due-Date Conflict

Investigate the conflict between:
- EB transaction stored `dueDate`.
- College fine-master due day.
- EB billing month.
- Actual payment date.

Document the consequences and propose possible policy approaches.

**Do not choose a new EB due-date policy without manager approval.**

#### Bug 4: Outstanding Balance and Payment Allocation

Investigate:
- `Outstanding Balance (adjusted from fees sheet)` transactions.
- Rent Fine calculation.
- `OUTSTANDING_PAYMENT` allocation.
- Older ADVANCE/Security Deposit transactions.
- Whether payments are being allocated to the correct outstanding ledger.

Propose a fix that prevents unrelated outstanding or advance transactions from generating incorrect Rent Fine.

Do not change existing ledger allocation rules without verifying their business meaning.

#### Bug 5: Manual Fine Removal Is Not Durable

Investigate all manual Fine deletion and removal paths, including:
- `FeesService.moveToTrash`
- `FeesService.setCategoryTotal`
- `EbBillsService.remove`
- `FineCronService.applyStudentFines`

Determine whether manual removal is intended as:
- A permanent Fine waiver.
- A temporary deletion followed by recalculation.
- A correction of an incorrect Fine.

Propose a durable waiver mechanism if permanent waiver is the intended business rule.

Do not assume that every manual deletion should become a permanent waiver.

### Section E — Proposed Fixes

For each bug, document:

1. Root cause.
2. Affected backend files and functions.
3. Affected frontend files and components.
4. Proposed code changes.
5. Whether a database schema change is required.
6. Whether a migration is required.
7. Existing production data impact.
8. Risks and edge cases.
9. Rollback approach.

Clearly identify changes that require manager/business approval.

### Section F — Regression Test Plan

Prepare tests for:

1. Full Fine discount.
2. Partial Fine discount.
3. Multiple Fine payments.
4. Rent paid on or before due date.
5. Rent paid after due date.
6. EB paid before stored due date.
7. EB paid after stored due date.
8. Zero-value Rent.
9. Zero-value EB.
10. Outstanding Balance with matching payments.
11. Outstanding payment when an older Advance exists.
12. Manual Fine waiver followed by cron execution.
13. Deleted parent Rent/EB with existing pending Fine.
14. Fine cleanup when expected amount is zero.
15. Repeated cron execution without duplicate Fine records.
16. Legitimate late Fine preservation.

Include expected results for each scenario.

### Section G — Manager Decisions Required

Create a clear list of unresolved business decisions:

1. Should EB Fine use the stored EB due date or college fine-master due day?
2. Should a fully discounted EB bill waive its related Fine?
3. How should partial Fine discounts affect the remaining balance?
4. Should Outstanding Balance Rent rows generate Rent Fine?
5. How should `OUTSTANDING_PAYMENT` be allocated?
6. Should manual Fine removal mean permanent waiver?

Mark each decision as `PENDING MANAGER APPROVAL`.

### Section H — Implementation Sequence

Prepare a safe implementation order:

1. Complete and verify backup.
2. Review the existing code and confirm root causes.
3. Obtain manager approval for unresolved business rules.
4. Implement backend fixes.
5. Implement frontend fixes if required.
6. Add regression tests.
7. Test using a separate test database.
8. Prepare a production reconciliation report.
9. Review affected historical Fine records before any correction.
10. Obtain approval before production deployment.
11. Deploy with a rollback plan.
12. Verify production behavior after deployment.

Do not mass-delete, mass-update, or automatically waive historical production Fine records.

---

## 4. Important Audit Safety Warning

A previous production audit reported that a `GET /fees` request triggered `ensureInvoiceNumbers()` and backfilled invoice numbers on 5 rows.

Therefore:

- Do not call `/fees` or other API endpoints that may have write side effects during this task.
- Use read-only SQL queries for further production verification.
- Do not run any UPDATE, INSERT, DELETE, TRUNCATE, ALTER, or migration commands on production.
- Do not change amounts, payment statuses, paid dates, invoice numbers, or deletion flags.

---

## 5. Strict Restrictions

This entire task is documentation and backup only.

**Absolutely do not:**

- Modify frontend or backend source code.
- Implement any bug fixes.
- Modify production database records.
- Run database migrations.
- Delete or waive any Fine records.
- Restart PM2.
- Deploy or rebuild production.
- Change cron schedules.
- Modify environment variables.
- Overwrite existing backup files or documentation.

You may inspect source code and use read-only database queries.

If any operation may modify production, stop and report before executing it.

## 6. Final Output

At completion, provide:

1. Exact production database backup path.
2. Backup file size.
3. Backup verification status.
4. Exact Markdown report path.
5. Git commit hash recorded.
6. List of bugs documented.
7. List of pending manager decisions.
8. Confirmation that no application code or production business data was intentionally modified.
9. Any warnings or limitations.

**Final requirement: Create one complete, technically accurate Markdown report containing the backup details, production bug evidence, root cause analysis, proposed fixes, regression test plan, manager decisions, and safe implementation sequence.**

Do not implement any fixes until I review and explicitly approve the plan.