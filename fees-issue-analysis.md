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