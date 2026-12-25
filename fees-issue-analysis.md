## VSR_HMS – Production Student-wise Zero Rent/EB vs Pending Fine Report

I need a student-wise report from the Production database.

### Main objective

Find ALL students for whom:

- Rent displays ₹0 AND Fine is still showing as payable.
- EB displays ₹0 AND Fine is still showing as payable.
- Both Rent and EB display ₹0 AND Fine is still showing as payable.

I specifically need to know WHICH STUDENTS have this issue.

### Required investigation

1. Read the Production database using read-only SQL queries.
2. Follow the same logic used by the Fees page to determine displayed Rent, EB and payable Fine amounts.
3. Include students who have received discounts.
4. Match the exact student, fee type and billing month.
5. Check both current and previous billing months if the Fees page displays their Fine.
6. Do not assume that a Fine is invalid merely because Rent or EB is ₹0. Show the actual data and evidence.

### Required report

Create `VSR_HMS_ZERO_RENT_EB_WITH_PAYABLE_FINE_REPORT.md`.

Prepare these separate sections:

**Section A – Rent ₹0 but Fine Payable**

| Student Name | Student ID | Room | Billing Month | Rent Displayed | Fine Payable | Fine Record ID |

**Section B – EB ₹0 but Fine Payable**

| Student Name | Student ID | Room | Billing Month | EB Displayed | Fine Payable | Fine Record ID |

**Section C – Both Rent ₹0 and EB ₹0 but Fine Payable**

| Student Name | Student ID | Room | Billing Month | Rent | EB | Fine Payable | Fine Record ID |

### Additional details for every student

- Original Rent / EB amount.
- Discount amount.
- Paid amount.
- Final effective payable amount.
- Fine amount and status.
- Fine category and description.
- Whether Fine is system-generated or manually added, if verifiable.
- Exact reason why Fine is still payable.
- Whether it appears to be a stale/incorrect Fine or a potentially legitimate pending Fine.

### Summary

Show:
- Total unique affected students.
- Total Rent ₹0 with Fine payable.
- Total EB ₹0 with Fine payable.
- Total both Rent and EB ₹0 with Fine payable.
- Total pending Fine amount across the affected students.
- Verified incorrect Fine candidates separately from legitimate/uncertain cases.

### STRICT RULES

- READ-ONLY investigation only.
- Do not delete or update any records.
- Do not modify code, discounts or Fine calculations.
- Do not run Fine Cron.
- Do not restart PM2 or deploy.
- Do not use GET /fees if it triggers database writes.
- Use Production database SELECT queries and the existing Fees page calculation logic.

Generate the Markdown report and show its path and summary.