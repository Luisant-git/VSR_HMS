# VSR_HMS — Production Fees & Fine Verification

**Investigation date:** 25-Dec-2026 (IST)  
**Environment:** Production VPS (`/root/VSR_HMS`), PM2 `VSR_HMS-backend` (`pid 800764`, listening `:4130`)  
**Database:** Local PostgreSQL 18.7 database `VSR-HMS` used by the running backend

---

## 1. Production database access verification

- Verified the running backend process is `node /root/VSR_HMS/backend/dist/main.js`, cwd `/root/VSR_HMS/backend`, listening on `*:4130`.
- Nginx site `hms.api.luisant.in` proxies to `187.126.126.74:4130`; `hms.luisant.in` proxies to `:4131`.
- The running backend uses the local PostgreSQL instance on port `5432`, database `VSR-HMS` (verified through active connections to `[::1]:5432`).
- Production data was queried read-only using:
  - `sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on' psql -d VSR-HMS -X ...`
- Only `SELECT` queries were used. No INSERT/UPDATE/DELETE/TRUNCATE/ALTER/DROP was issued.
- No credentials or connection strings are included in this report.

**Disclosure:** One `GET /fees` request was made during inspection. That endpoint's existing `ensureInvoiceNumbers()` logic backfilled missing invoice numbers on 5 rows. No amounts, statuses, payment dates, or deletion flags were changed. No code, migrations, services, or deployments were changed.

---

## 2. Overall production scope

Active (`deletedAt IS NULL`) pending fines in production:

- **161 pending FINE rows across 86 students**
- All 86 students have status `In`
- All 161 descriptions are standard `Late fine accumulation - ...` rows (no legacy custom-description pending fines)
- By billing month:
  - `2026-11`: 61 rows, ₹29,900
  - `2026-12`: 100 rows, ₹15,472.52
- Full recalculation against the backend's own fine logic produced:
  - 158 rows matching the cron's calculated target
  - 3 rows with expected fine ₹0 left pending (stale rows)
- **No ORPHAN_FINE was found** where a parent Rent/EB was manually deleted and its corresponding fine remained pending without an active replacement.
- Matching the cron calculation does **not** mean the fine is business-correct: the cron itself has several calculation/settlement bugs documented below.

---

## 3. Confirmed production bugs

### 3.1 Discounted/waived fines are recreated as pending fines

When a fine is paid with a discount/concession, the completed fine row stores:

- `amount` = net amount actually paid
- description metadata: `Original Amount: ... | Discount: ... | Pending Balance: ...`

The daily fine cron calculates "already paid fine" using only the completed fine's `amount` (net paid), ignoring the `Original Amount` and `Discount` metadata.

Result:
- Full discount: Original ₹200/Discount ₹200, net paid `amount = 0` → cron calculates 200 − 0 = **₹200 pending again**.
- Partial discount: Original ₹200/net paid ₹165.60/Discount ₹34.40 → cron calculates 200 − 165.60 = **₹34.40 pending**, equal to the discount amount.

Affected examples:
- **Lakshmi Priya.S (W1):** Rent fine ₹200 and EB fine ₹40 were both fully discounted to ₹0 on 09-Dec, yet pending fines of ₹200 and ₹40 remain.
- Partial-discount cases observed in the wider audit: Nithya Sree L.P (`15`), BENSIYA MATHAI (`HST-2026-061`), Aleena Shibu (`292`), Niveditha N (`304`), Amrutha Sumesh (`287`).

### 3.2 Stale zero-expected pending fines are not removed

When a fee is paid on or before its due date, the expected fine is ₹0. However, pending fine cleanup only runs for fee types that still have a positive expected amount; if a type has no expected entries it is skipped, and if the overall expected map is empty the cron returns early before cleanup.

Affected example:
- **Sharmili.S (B12):** November Rent paid on 15-Dec (due 15-Dec); expected rent fine is ₹0, but stale pending Rent fine ₹100 remains.

Other full-audit stale rows:
- **Kaviya.S (`87`):** EB fine ₹20 (expected ₹0)
- **Akshaya princila.C (`73`):** EB fine ₹70 (expected ₹0)

### 3.3 EB due date conflicts with fine due-date calculation

- `EbBillsService` creates EB transactions with `dueDate = now + 7 days` and `billingMonth = null`.
- The fine cron resolves the EB due month from the EB row's `dueDate`/`createdAt`, but then uses the **college fine-master due day** (`5` for PREPAID, `15` for SSM) as the actual due date, ignoring the EB row's stored `dueDate`.
- This can:
  - create an EB fine even when EB was paid on/before its stored EB due date; and
  - calculate a different number of overdue days than the stored EB due date implies.

Examples:
- **Lakshmi Priya.S / E.Kavitha:** EB paid 09-Dec before stored EB due date 10-Dec, but fine due day 05-Dec makes it 4 days late.
- **Anusuya.R:** EB stored due date 16-Dec, paid 22-Dec; cron uses 15-Dec → 7 days = ₹70 instead of 6 days = ₹60.
- **Bhavadharani.g / Madhumitha.V:** EB stored due date 10-Dec; cron uses 15-Dec → lower fine than stored due date would imply.

### 3.4 Outstanding-balance RENT rows and payment allocation

- Outstanding-balance adjustment rows can be stored with `transactionType = RENT`, description `Outstanding Balance (adjusted from fees sheet)`, `billingMonth = 2026-12`, and `status = PENDING`.
- The Fees page categorises them as outstanding/other, so they do not show in the Rent column.
- The fine cron, however, matches by `transactionType = RENT` and treats this row as unpaid rent, accruing a rent fine.
- Additionally, fine payment allocation (`resolveFineThrough`) includes pending `ADVANCE` (Security Deposit) and other pending rows as obligations. `OUTSTANDING_PAYMENT` receipts are allocated oldest-first, so they can be consumed by the older Advance/Security Deposit row instead of clearing the intended outstanding-balance row.

Example:
- **Sneka.S (E3):** Pending RENT outstanding row ₹3,125 (`2026-12`) accrues ₹1,000 rent fine; completed OUTSTANDING_PAYMENT receipts ₹199 (07-Dec) + ₹2,926 (09-Dec) = ₹3,125 exist, but an older pending ADVANCE Security Deposit ₹10,000 consumes the payment allocation first.

### 3.5 Manual fine deletion is not durable while the parent fee looks late

Deleting a pending fine with `ADMIN_MANUAL_FINE_REMOVAL` / `ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL` does not stop the daily cron from recreating it if the parent fee still produces an expected fine.

Examples:
- **E.Kavitha:** Rent/EB fines ₹200/₹40 deleted 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL`; recreated the same day by the cron.
- **Sneka.S / JEBA JENITA PEARLIN K J / Niveditha N:** fine rows were manually removed but later recreated while the underlying fee/cron condition remained.

---

## 4. Student-wise production details

Dates below are production business dates in IST. IDs are production `FeeTransaction.id` values.

### 4.1 Sneka.S — regNo `36`, Room `E3`, JKKN/PREPAID, status `In`

**Student ID:** `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹8,500 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `af95e4a4-81eb-4e50-bbde-3f3c95163975` — December Rent, Razorpay |
| EB_BILL | COMPLETED | ₹199 | — | 10-Dec-2026 | 09-Dec-2026 | `371a4cc2-6e6e-493b-8ee9-256c6397a1ec` — Nov EB, Razorpay |
| RENT | PENDING | ₹3,125 | 2026-12 | — | — | `2a361f03-a267-4503-b171-b0689529a17a` — “Outstanding Balance (adjusted from fees sheet)”, created 28-Nov |
| ADVANCE | PENDING | ₹10,000 | — | — | — | `8fe14bef-2c26-4663-9a7f-c93bc0c3dd38` — Security Deposit (Imported), created 02-Oct |
| OUTSTANDING_PAYMENT | COMPLETED | ₹199 | — | — | 07-Dec-2026 | `8b0786f6-5936-4994-84d7-3b6b0beec7fc` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹2,926 | — | — | 09-Dec-2026 | `68dc0c82-c57c-480a-bf81-0ea64205c222` |
| FINE | PENDING | ₹1,000 | 2026-12 | 05-Dec-2026 | — | `9418ca36-579a-4ba7-b7a6-5b538cca272e` — Rent, 20 days overdue @ ₹50/day |
| FINE | PENDING | ₹40 | 2026-12 | 05-Dec-2026 | — | `e5006d85-0fcb-4fb6-afb9-d9ecb788eb8e` — EB, 4 days overdue @ ₹10/day |

**Reason:** Actual December Rent ₹8,500 and November EB ₹199 are paid. The pending RENT outstanding-balance row ₹3,125 is treated by the fine cron as unpaid December rent, producing ₹1,000. The two OUTSTANDING_PAYMENT receipts total the exact ₹3,125 balance, but payment allocation is consumed by the older pending ADVANCE security deposit first. EB was paid 09-Dec before its stored EB due date 10-Dec, yet the fine cron uses the college due day 05-Dec and creates a ₹40 EB fine.

**Classification:** Rent fine = **FALSE_FINE** (outstanding-balance row should not accrue Rent fine / payment allocation bug). EB fine = **NEEDS_MANUAL_REVIEW** (EB due-date conflict).

---

### 4.2 Anusuya.R — regNo `HST-2026-015`, Room `D7`, SSM/POSTPAID, status `In`

**Student ID:** `8aa7cab4-bcd8-4fce-9fba-5af9ad913907`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹2,000 | 2026-11 | 15-Dec-2026 | 15-Dec-2026 | `66e2bc7e-a088-4b48-91e9-75dd82526e6f` — Original ₹5,000, Discount ₹3,000 |
| EB_BILL | COMPLETED | ₹0 | — | 16-Dec-2026 | 22-Dec-2026 | `c7f2f16d-2a93-415b-84b1-6566125a7d5b` — Original ₹178, Discount ₹178 |
| FINE | PENDING | ₹70 | 2026-12 | 15-Dec-2026 | — | `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` — EB, 7 days overdue @ ₹10/day, created 25-Dec |
| FINE | COMPLETED | ₹0 | 2026-12 | 15-Dec-2026 | 15-Dec-2026 | `1253244f-5e4e-4814-b63e-0ff8e161ed7b` — zero-amount adjustment row |
| OUTSTANDING | PENDING | ₹8,178 | 2026-10 | — | — | `c73f308e-d618-40d6-8bc4-2e60ae2a01c3` — outstanding ledger row |
| OUTSTANDING_PAYMENT | COMPLETED | ₹5,000 | — | — | 08-Dec-2026 | `00eaa310-a418-4014-babe-9a569be3b56e` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹3,178 | — | — | 22-Dec-2026 | `6b01335c-0d18-4853-b4f9-234284e060b5` — Original ₹3,550, Discount ₹372 |

**Reason:** November EB bill was reduced to ₹0 (₹178 discount) and completed on 22-Dec. The fine cron does not treat the discount/zeroed bill as settled and calculates EB late fine from the SSM due day 15-Dec to the 22-Dec payment date: 7 days × ₹10 = ₹70. The EB row's own stored due date is 16-Dec, which would give 6 days = ₹60. A completed ₹0 fine for the same period already exists.

**Classification:** **NEEDS_MANUAL_REVIEW** (likely **FALSE_FINE** because EB is zeroed/discounted; if a late fine is intended, amount should be ₹60, not ₹70).

---

### 4.3 Bhavadharani.g — regNo `159`, Room `B10`, SSM/POSTPAID, status `In`

**Student ID:** `8e10836d-2438-4425-aa26-1411019375b1`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹4,000 | 2026-11 | 15-Dec-2026 | 21-Dec-2026 | `bd8f4699-fef9-44a3-b635-990f806a4ee8` — Original ₹5,500, Discount ₹1,500, cash |
| EB_BILL | COMPLETED | ₹132 | — | 10-Dec-2026 | 21-Dec-2026 | `5030a068-7071-47dd-9ad7-bd2a629dbc0d` — cash |
| FINE | PENDING | ₹300 | 2026-11 | 15-Dec-2026 | — | `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` — Rent, 6 days overdue @ ₹50/day |
| FINE | PENDING | ₹60 | 2026-12 | 15-Dec-2026 | — | `2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` — EB, 6 days overdue @ ₹10/day |

**Reason:** Rent and EB were both paid on 21-Dec-2026 after the 15-Dec due date. Rent was 6 days late → ₹300; EB was late against both stored EB due date (10-Dec) and fine due day (15-Dec), giving ₹60 under the fine-master due day.

**Classification:** Both **LEGITIMATE_FINE** (paid late). EB amount has a due-date inconsistency: using stored EB due date 10-Dec would give 11 days = ₹110 instead of ₹60.

---

### 4.4 Sharmili.S — regNo `42`, Room `B12`, SSM/POSTPAID, status `In`

**Student ID:** `1cfa9572-e464-4a45-b735-3a82d057696d`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹5,000 | 2026-11 | 15-Dec-2026 | 15-Dec-2026 | `ead45805-1bbf-4b33-9c94-88fd4c1efa4c` |
| EB_BILL | COMPLETED | ₹166 | — | 10-Dec-2026 | 16-Dec-2026 | `2b3343df-2f52-4f40-9a5a-3d97fd4469ae` |
| FINE | PENDING | ₹100 | 2026-11 | 15-Dec-2026 | — | `17b50c36-d052-463b-a5e8-bd46238c19fa` — Rent, 2 days overdue @ ₹50/day — **stale** |
| FINE | PENDING | ₹10 | 2026-12 | 15-Dec-2026 | — | `f0184ae8-69b6-4ad1-9bc2-535a02d3493a` — EB, 1 day overdue @ ₹10/day |
| FINE | COMPLETED | ₹0 | 2026-12 | 15-Dec-2026 | 15-Dec-2026 | `ac2f987a-5274-4de5-a9fa-8bce6e97456b` — zero-amount adjustment row |
| OUTSTANDING | PENDING | ₹5,800 | 2026-10 | — | — | `ee3fd3d5-8542-48b2-9045-d9b19d5294f0` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹5,800 | — | — | 15-Oct-2026 | `e80a69be-3f1d-420a-a2b7-d7013780a83d` — settled outstanding ledger |

**Reason:**
- Rent ₹100 is a **stale false fine**: Rent was paid on the due date 15-Dec-2026, so expected rent fine is ₹0. The cron did not remove the existing pending rent row because no positive expected Rent period was produced.
- EB ₹10 is a late fine: EB was paid 16-Dec, 1 day after the fine-master due day 15-Dec (and 6 days after its stored EB due date 10-Dec; based on stored EB due date it would be ₹60).

**Classification:** Rent ₹100 = **FALSE_FINE**. EB ₹10 = **LEGITIMATE_FINE** (amount depends on EB due-date rule).

---

### 4.5 Madhumitha.V — regNo `213`, Room `B3`, SSM/POSTPAID, status `In`

**Student ID:** `8f927274-9b8b-49cc-a299-cbfbdd056da3`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| EB_BILL | COMPLETED | ₹104 | — | 10-Dec-2026 | 22-Dec-2026 | `fdb6add1-5574-44ab-a4c3-2a156ebe9642` |
| FINE | PENDING | ₹70 | 2026-12 | 15-Dec-2026 | — | `27cb1ff2-0e8a-4e52-b640-44c545aa502e` — EB, 7 days overdue @ ₹10/day |

**Reason:** No pending rent fine. EB was paid 22-Dec-2026, after both the stored EB due date (10-Dec) and fine-master due day (15-Dec). Cron calculates 7 days from 15-Dec × ₹10 = ₹70.

**Classification:** **LEGITIMATE_FINE** (late). Amount would be ₹120 if stored EB due date 10-Dec governed.

---

### 4.6 Lakshmi Priya.S — regNo `9`, Room `W1`, JKKN DENTAL/PREPAID, status `In`

**Student ID:** `393d1200-0857-49e6-8a4b-011ee02a881e`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹13,000 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `603cb08e-29b6-4c32-825f-40d606e92e08` |
| EB_BILL | COMPLETED | ₹588 | — | 10-Dec-2026 | 09-Dec-2026 | `8b1529ab-61e2-49eb-a2a9-e0f617507386` — paid before stored EB due date |
| FINE | COMPLETED | ₹0 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `ab2326a8-aaea-416a-9152-7133a73119dd` — Original ₹200, Discount ₹200, Pending Balance ₹0 |
| FINE | COMPLETED | ₹0 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `14a21f61-1463-4f6e-9b64-a16f8fd4c3ec` — Original ₹40, Discount ₹40, Pending Balance ₹0 |
| FINE | PENDING | ₹200 | 2026-12 | 05-Dec-2026 | — | `b89c6733-a372-4db5-83a8-7f71567dc25e` — Rent, 4 days overdue @ ₹50/day |
| FINE | PENDING | ₹40 | 2026-12 | 05-Dec-2026 | — | `3624a478-3f84-4de1-9f92-2939ca20192d` — EB, 4 days overdue @ ₹10/day |

**Reason:** Rent and EB were paid 09-Dec. The original fines of ₹200 and ₹40 were fully discounted to ₹0 (net completed amounts = ₹0). The cron only sees net `amount = 0` and recalculates the full expected fines 200 and 40 as pending, ignoring the discount metadata. Additionally EB was paid before its stored EB due date 10-Dec, so the ₹40 EB fine is also invalid under the stored due date.

**Classification:** Both pending fines = **FALSE_FINE** (discount residual/recreation bug).

---

### 4.7 E.Kavitha — regNo `HST-2026-041`, Room `E3`, JKKN/PREPAID, status `In`

**Student ID:** `3297716c-d3b7-4459-9f7f-e0d6b90df8c1`

| Type | Status | Amount | Billing month | Due date | Paid date | Transaction ID / Notes |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹8,500 | 2026-12 | — (billing month 2026-12) | 09-Dec-2026 | `08dad949-1282-4aa5-a87a-8e934b561ed6` — Room Rent for 2026-12, Razorpay |
| EB_BILL | COMPLETED | ₹199 | — | 10-Dec-2026 | 09-Dec-2026 | `e4f2612f-575e-4fe0-a47f-347cd0c97f13` — Nov EB, Razorpay |
| RENT | PENDING | ₹2,000 | 2026-12 | — | — | `8c606848-15c6-4b06-96bf-68658f4d83ab` — “Outstanding Balance (adjusted from fees sheet)”, created 28-Nov |
| OUTSTANDING_PAYMENT | COMPLETED | ₹199 | — | — | 07-Dec-2026 | `1465693a-21f5-4fdc-9f88-ab5b5d437315` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹1,801 | — | — | 09-Dec-2026 | `42fc5087-70d2-40c3-8a7d-d468597256a9` |
| FINE | PENDING | ₹200 | 2026-12 | 05-Dec-2026 | — | `a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` — Rent, 4 days overdue @ ₹50/day |
| FINE | PENDING | ₹40 | 2026-12 | 05-Dec-2026 | — | `2bfde241-2822-45f2-9a9f-9ea8804f1593` — EB, 4 days overdue @ ₹10/day |
| FINE | PENDING (deleted) | ₹200 | 2026-12 | 05-Dec-2026 | — | `1f7b106f-e746-47e6-8be8-81be0d189536` — deleted 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL` |
| FINE | PENDING (deleted) | ₹40 | 2026-12 | 05-Dec-2026 | — | `ad6d16f6-986f-470a-b835-d5ccee6313f1` — deleted 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL` |

**Reason:**
- December Rent ₹8,500 and outstanding-balance receipts ₹199 + ₹1,801 = ₹2,000 were paid 09-Dec-2026 (outstanding receipts 07-Dec and 09-Dec). Under the fine-master due day 05-Dec, that is 4 days late → Rent fine ₹200.
- EB ₹199 was paid 09-Dec-2026, which is **before** its stored EB due date 10-Dec; however the fine cron uses JKKN's due day 05-Dec and treats it as 4 days late → EB fine ₹40.
- Both fines had been manually removed on 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL`, but the daily cron recreated them the same day because the parent fees remained late under its rules.

**Classification:** Rent fine ₹200 = **LEGITIMATE_FINE** under fine-master due-day logic (paid after 05-Dec). EB fine ₹40 = **NEEDS_MANUAL_REVIEW** (EB paid before stored EB due date 10-Dec; likely FALSE_FINE due to due-date mismatch). The manual removal was also overwritten by cron recreation.

---

## 5. Summary classification of detailed cases

| Student | Room | Pending fine(s) | Classification |
|---|---|---|---|
| Sneka.S (`36`) | E3 | Rent ₹1,000; EB ₹40 | Rent **FALSE_FINE** (outstanding-balance/allocation bug); EB **NEEDS_MANUAL_REVIEW** (EB due-date mismatch) |
| Anusuya.R (`HST-2026-015`) | D7 | EB ₹70 | **NEEDS_MANUAL_REVIEW** — likely **FALSE_FINE**; ₹60 if stored EB due date used |
| Bhavadharani.g (`159`) | B10 | Rent ₹300; EB ₹60 | Both **LEGITIMATE_FINE**; EB amount depends on due-date rule (₹110 if stored due date used) |
| Sharmili.S (`42`) | B12 | Rent ₹100; EB ₹10 | Rent **FALSE_FINE** (stale zero-expected); EB **LEGITIMATE_FINE** (₹60 if stored EB due date used) |
| Madhumitha.V (`213`) | B3 | EB ₹70 | **LEGITIMATE_FINE**; ₹120 if stored EB due date used |
| Lakshmi Priya.S (`9`) | W1 | Rent ₹200; EB ₹40 | Both **FALSE_FINE** (fully discounted fines recreated) |
| E.Kavitha (`HST-2026-041`) | E3 | Rent ₹200; EB ₹40 | Rent **LEGITIMATE_FINE**; EB **NEEDS_MANUAL_REVIEW** — likely **FALSE_FINE** |

---

## 6. Cases needing manual review

1. **EB due-date policy:** Decide whether EB bills are due on the stored EB `dueDate` (`createdAt + 7 days`) or on the college fine-master due day (`5` / `15`). Current production uses different dates in the two places, changing fine amounts and occasionally charging fine for EB paid before its stored due date.
2. **Zeroed/discounted EB bills:** Anusuya.R; confirm whether discount/waiver should also waive accrued EB fine.
3. **Discounted fine settlements:** Nithya Sree L.P, BENSIYA MATHAI, Aleena Shibu, Niveditha N, Amrutha Sumesh, Lakshmi Priya.S — confirm that discount/concession settles the full fine and no residual should be payable.
4. **Outstanding-balance rows vs Rent fine:** Sneka.S, E.Kavitha — confirm outstanding-balance adjustments should not accrue Rent fines and that `OUTSTANDING_PAYMENT` receipts clear the intended outstanding row, not an older Security Deposit/Advance row.
5. **Manual fine removals:** E.Kavitha, Sneka.S, JEBA, Niveditha N — confirm whether manual removal was intended as a permanent waiver. If yes, the cron must honour a waiver flag/record; if not, correct fine policy must be communicated.

---

## 7. Recommended fixes

1. **Honour fine discount/waiver metadata**
   - When calculating paid fines in `fine-cron.service.ts` and `fees.service.ts`, treat `Original Amount` minus `Discount` as settled (or parse completed fine's Original Amount/Discount) so full and partial discounts do not create pending residuals.
2. **Clean up zero-expected pending fines**
   - For each fine `(key, billingMonth)` target, if target is ₹0, delete any matching pending fine rows. Also run stale cleanup even when the overall expected map is empty and for fee types with no expected entries.
3. **Unify EB due date**
   - Either store `billingMonth` and use the same due-date rule as Rent, or make fine calculation use the EB transaction's stored `dueDate`/billing month consistently. Do not mix `createdAt + 7` with college due day.
4. **Exclude non-Rent outstanding-balance rows from Rent fine basis**
   - Exclude `OUTSTANDING` / `OUTSTANDING_PAYMENT` / `ADVANCE` / `ADVANCE_RENT` and descriptions matching `Outstanding Balance` from fine parent matching and from `resolveFineThrough` obligations; allocate `OUTSTANDING_PAYMENT` against actual outstanding invoices only.
5. **Make manual fine removal/waiver durable**
   - Record a waiver/removal marker (or `FineWaiver`) that the cron respects, instead of hard-deleting a fine that the next cron run recreates.
6. **Add audit/reconciliation**
   - Add a production check that alerts when:
     - a pending fine has a completed matching fine with discount metadata;
     - expected fine = 0 for a pending row;
     - an EB fine exists while paidDate <= stored EB dueDate;
     - a pending fine is backed only by an outstanding-balance row.

---

## 8. Regression test cases

1. **Full fine discount** — Original fine ₹200, Discount ₹200, net paid ₹0, parent fee paid → next cron run should leave **no pending fine**; no recreation of ₹200.
2. **Partial fine discount** — Original fine ₹200, Discount ₹34.40, net paid ₹165.60 → next cron run should leave **no pending residual**.
3. **Fine paid with parent fee** — Fine settled with discount in same payment; pending fine should be deleted, not recreated.
4. **On-time Rent payment** — Rent paid on due date (paidDate = dueDate), expected fine 0 → existing pending rent fine must be deleted; verify even when another fee type has a positive expected fine.
5. **On-time EB payment** — EB paid on/before stored EB dueDate → no EB fine, regardless of college due day.
6. **EB due date after +7 days** — EB created and paid before stored dueDate but after college due day → define intended rule and assert no contradictory fine.
7. **Late Rent payment** — Rent paid 6 days after due date → fine = 6 × rate; no stale duplicate.
8. **Outstanding balance row** — Pending RENT row described `Outstanding Balance (adjusted from fees sheet)` with matching completed OUTSTANDING_PAYMENT receipts → no Rent fine should accrue on the outstanding row; payment allocated correctly even when older pending ADVANCE/Security Deposit exists.
9. **Manual fine removal** — Remove pending fine after fee is late; rerun cron → removed fine must not be recreated if waiver/removal is intended to persist.
10. **No orphans** — Delete parent Rent/EB with no replacement → corresponding pending fine should be removed; deleting with replacement should not create duplicate fines.
11. **Idempotency** — Running the fine cron twice on the same day must not change amounts or duplicate rows.
12. **Rounding/partial payments** — Verify ₹0.01 rounding and multiple completed fine receipts for same type/month sum correctly against expected fine.
