## VSR_HMS – Production Fine Cleanup Candidate List (READ-ONLY)

A production database backup has already been created:

`/root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump`

### Objective

Prepare a complete, verified list of Production Fine records that may need cleanup for these two bugs only:

1. Rent / EB payable is ₹0, but an old pending Fine is still displayed.
2. Admin manually deleted a Fine, but the Fine Cron recreated it.

### 1. Zero Rent / EB candidates

Identify students where:

- Final effective Rent payable is ₹0 after existing discounts and payments.
- Final effective EB payable is ₹0 after existing discounts and payments.
- A related pending system-generated Fine still exists.
- Match the correct student, fee type, and billing month.

Include students who previously received discounts. Do not exclude them.

Do not treat a partially payable Rent / EB balance as zero.

### 2. Manually deleted Fine candidates

Inspect:

- Fine deletion service logic.
- Fine deletion audit/history records.
- Existing FineWaiver records.
- Fine Cron generation history and descriptions.
- Deleted Fine records and subsequently recreated Fine records, where traceable.

Identify cases where an admin deleted a Fine but the cron later recreated the same Fine.

Do not assume every deleted Fine was recreated. Provide evidence for each candidate.

### 3. Required report columns

Prepare separate tables for both categories.

| Column | Required information |
|---|---|
| Student Name | Student name |
| Student ID | Exact ID |
| Room | Room number |
| Fee Type | Rent / EB |
| Billing Month | Relevant month |
| Original Fee | Original amount |
| Discount | Existing discount amount |
| Paid Amount | Amount already paid |
| Effective Payable | Final payable balance |
| Pending Fine | Current pending Fine amount |
| Fine Record ID | Exact database record ID |
| Reason | Why it qualifies for cleanup |
| Evidence | Relevant transaction / deletion history |

For manually deleted Fine cases, additionally include:
- Original Fine ID, if available.
- Original deletion date.
- Admin deletion evidence.
- Recreated Fine ID.
- Recreated Fine date.
- Evidence linking both records.

### 4. Verification rules

- Use read-only SQL queries against Production.
- Do not call GET /fees or other endpoints that may modify data.
- Follow existing backend calculation logic when determining effective payable amounts.
- Verify billing month and fee type carefully.
- Do not include legitimate pending Fine records.
- Do not change discount calculations or existing business rules.
- Identify uncertain cases separately instead of guessing.

### 5. Final output

Create:

`VSR_HMS_PRODUCTION_FINE_CLEANUP_CANDIDATES.md`

Include:
1. Total zero-Rent candidates.
2. Total zero-EB candidates.
3. Total manually deleted and recreated Fine candidates.
4. Unique affected student count.
5. Total candidate Fine amount.
6. Separate verified and uncertain cases.
7. Exact record IDs proposed for cleanup.
8. SQL queries and evidence used.
9. Any cases that need manager clarification.

### STRICT SAFETY RULES

- DO NOT DELETE ANY FINE.
- DO NOT UPDATE ANY DATABASE RECORD.
- DO NOT MODIFY SOURCE CODE.
- DO NOT RUN MIGRATIONS.
- DO NOT RUN OR TRIGGER FINE CRON.
- DO NOT RESTART PM2.
- DO NOT DEPLOY.
- DO NOT CHANGE DISCOUNT DATA.
- DO NOT MODIFY OR REPLACE THE BACKUP.

This is an investigation and reporting task only. Finish by showing the report path and a concise summary of the candidate counts.