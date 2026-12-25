## VSR_HMS – Production Fees & Fine Investigation

We need to identify the exact production students for whom Fine is incorrectly displayed as payable even though their Rent and EB are already paid or zero.

### Step 1: Check Production Database Access

Inspect the current VPS environment and running VSR_HMS backend configuration to determine whether production PostgreSQL access is available.

- Identify the actual production database connection used by the running VSR_HMS application.
- Do not assume `backend/.env` points to production.
- Do not expose database passwords, connection strings, or secrets in the report or terminal output.
- Do not use the local development database as production evidence.
- If production access is unavailable, stop and report exactly what access is missing.

### Step 2: Perform Read-Only Production Queries

If production database access is available, run read-only SELECT queries against the production database.

Identify students matching these conditions:

1. Rent = ₹0, EB = ₹0, but Fine > ₹0 on the production Fees page.
2. Rent and EB are COMPLETED, but Fine remains PENDING.
3. Rent or EB was manually deleted, but its corresponding Fine remains PENDING.
4. Rent or EB was paid on or before the due date, but Fine still remains PENDING.

### Step 3: Verify Each Affected Student

For every affected student, collect:

- Student ID and student name.
- Student status (In / Vacated).
- Billing month.
- Rent transaction ID, amount, status, dueDate, paidDate and deletedAt.
- EB transaction ID, amount, status, dueDate, paidDate and deletedAt.
- Fine transaction ID, amount, status, description, billingMonth and deletedAt.
- Payment history and relevant payment allocation details.
- Whether the original Rent or EB transaction exists, was deleted, or was zeroed.
- Whether the Fine is legitimate or orphaned.

### Step 4: Trace the Fees Page Display

Verify the exact production API response and frontend grouping logic responsible for displaying the Fine amount.

Explain why each affected student sees Fine as payable even when Rent and EB are ₹0.

### Step 5: Classify Findings

Classify each case as:

- LEGITIMATE_FINE – Fee was paid after the due date.
- ORPHAN_FINE – Parent Rent/EB transaction was deleted, but Fine remains.
- FALSE_FINE – Fee was paid on time, but Fine remains incorrectly.
- LEGACY_FINE – Old or custom-description Fine transaction.
- NEEDS_MANUAL_REVIEW – Insufficient transaction history to determine correctness.

### Step 6: Create Report

Create `fees-production-verification.md` in the project root.

Include:
1. Production database access verification.
2. Affected student-wise transaction details.
3. Exact reason for each pending Fine.
4. Supporting transaction IDs and dates.
5. Confirmed production bugs.
6. Cases that need manual review.
7. Recommended fixes and regression test cases.

### STRICT SAFETY RULES

- READ-ONLY database access only.
- SELECT queries only.
- Never execute INSERT, UPDATE, DELETE, TRUNCATE, ALTER or DROP.
- Do not modify application code.
- Do not modify student fee records.
- Do not run migrations.
- Do not restart PM2 or production services.
- Do not deploy anything.
- Do not expose credentials or secrets.
- Never classify local database records as production evidence.

If production access is unavailable, clearly report the missing access and stop without guessing.