# VSR_HMS — Production Student-wise Zero Rent/EB with Payable Fine Report

**Report date:** 25 December 2026 (IST)  
**Scope:** Production database `"VSR-HMS"` — READ-ONLY investigation  
**Current billing month:** `2026-12`; **previous billing month:** `2026-11`  
**Required output file:** `VSR_HMS_ZERO_RENT_EB_WITH_PAYABLE_FINE_REPORT.md`  
**Database backup already created (not replaced by this task):** `/root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump`  
**Backup SHA-256:** `87c5d0a1c885c1b533810f0f1f6ed6d9bc2bf65b8c07c426469aeeb20f609881`

> **Read-only statement:** This task used only read-only PostgreSQL access (`PGOPTIONS=-c default_transaction_read_only=on`) and local analysis scripts under `/tmp/opencode/`. No database record was inserted, updated, deleted, or restored; no Fine Cron was run; no PM2 process was restarted; no deployment was performed; no API `/fees` endpoint was called; no code, discount, or fee-calculation logic was modified.

## 1. Executive summary

- **Total unique affected students (Rent ₹0 and/or EB ₹0 while a pending Fine is displayed): 22 students.**
- **Total pending Fine records for those students: 34 records; total pending Fine amount: ₹4,472.52.**
- **Section A — Rent ₹0 with Fine payable:** 20 students; 30 pending Fine records; displayed pending Fine total **₹3,382.52**.
- **Section B — EB ₹0 with Fine payable:** 19 students; 31 pending Fine records; displayed pending Fine total **₹3,972.52**.
- **Section C — Both Rent ₹0 and EB ₹0 with Fine payable:** 17 students; 27 pending Fine records; displayed pending Fine total **₹2,882.52**.
- **Overlap note:** Sections A, B and C overlap; section totals therefore add up to more than the 22 unique students and ₹4,472.52 unique pending Fine total. Section C is a subset of both A and B.
- **Fine type breakdown across the 22 unique students:** Rent-type Fines **13 records / ₹3,294.72**; EB-type Fines **21 records / ₹1,177.80**.
- **Students with at least one Rent-type Fine:** 13; **with at least one EB-type Fine:** 21; **both types:** 12; **Rent-only Fine:** 1; **EB-only Fine:** 9.
- **Classification result (partitions all 34 records / ₹4,472.52):**
  - **Verified incorrect — fine discount reconciliation (full/partial discount residual recreated):** 10 Fine records, 6 students, **₹612.52**.
  - **Verified stale / incorrect — expected fine ₹0 but pending row remains:** 3 Fine records, 3 students, **₹190.00**.
  - **Confirmed incorrect as calculated, with manager reconciliation caveat:** 1 Fine records, 1 students, **₹1,000.00**.
  - **Potentially incorrect / uncertain — EB due-date policy conflict (likely false if stored EB due date governs):** 5 Fine records, 5 students, **₹190.00**.
  - **Potentially incorrect / needs manager review — zero-net discounted EB / due-date policy (likely false):** 1 Fine records, 1 students, **₹70.00**.
  - **Potentially legitimate under current policy (EB amount caveat where noted):** 14 Fine records, 13 students, **₹2,410.00**.

**Important finding:** A zero Rent or EB display does **not** make every pending Fine invalid. Some students are in Section A/B only because one fee type is zero, while the pending Fine belongs to the other fee type that is genuinely unpaid or paid late (for example, Hridika KP, Sana Fathima, Jebonatharika.S have displayed EB ₹204/₹262/₹174 and an EB fine; Akshaya princila.C and Kaviya.S have displayed Rent ₹5,500/₹5,000 and Rent fines; several other students have genuine late-paid EB bills). Each Fine is classified individually below.

## 2. Method, Fees-page logic and billing-month handling

The production data was reconstructed exactly from active rows (`deletedAt IS NULL`) exported read-only from `FeeTransaction`, `Student`, `College`, `FineWaiver` and `EbBill` on 25-Dec-2026. The frontend logic in `frontend/src/utils/billingCycle.ts`, `frontend/src/utils/outstanding.ts` and `frontend/src/pages/Fees.tsx` was replicated for the Fees page grouped pending rows:

- **Billing months:** current `2026-12`, previous `2026-11` (IST). `resolveFeeBillingMonth` uses explicit `billingMonth`, then a month in the description (e.g. “November 2026” / `2026-11`), then `paidDate`/`createdAt` in IST.
- **PREPAID colleges:** pending-row **Rent** includes only current-month (`2026-12`) rent; **EB** and **Fine** include previous or current month (`2026-11` / `2026-12`).
- **POSTPAID colleges:** pending-row **Rent/EB** include previous or current month (`2026-11` / `2026-12`); pending **Fines** are always treated as payable by `isPostpaidPayableFee` (`if type.includes("FINE") return true`).
- **Outstanding / imported rows:** rows matching `isOutstandingDescription` (e.g. “Outstanding Balance (adjusted from fees sheet)”) or `isImportedInvoice`/previous-settled rules are excluded from the Rent/EB/Fine display columns and shown as Other/outstanding separately. This is why a pending `RENT`-typed outstanding adjustment does not make displayed Rent non-zero (Sneka.S, E.Kavitha).
- **Discounts:** discounts recorded in completed fee descriptions (`Original Amount`, `Discount`, with stored `amount` = net paid) are included in the original/discount/paid/effective-payable detail tables below. No discount was ignored or modified.
- **EB month mismatch:** active `EB_BILL` rows for the November 2026 EB bill have `billingMonth = NULL` and a stored `dueDate` in December 2026 (usually 10-Dec-2026 or 16-Dec-2026). `fine-due-date.ts` therefore resolves their fine period to **December 2026** using the college fine-master due day (05-Dec for JKKM/JKKN/Ass Engineer PREPAID; 15-Dec for SSM POSTPAID), while the underlying bill description is `EB Bill for 2026-11`. All EB fine rows consequently show `billingMonth = 2026-12` and description `EB (Dec 2026)`. The report records both the fine month and underlying EB bill month, and flags the unresolved EB due-date policy conflict separately.
- **Fine generation pattern:** every one of the 34 pending Fines has `transactionType = FINE`, `status = PENDING`, `deletedAt IS NULL`, a `YYYY-MM` billingMonth, and the canonical FineCronService description `Late fine accumulation - <type> (<Mon YYYY>) for <N> days overdue (₹<rate>/day)`. `FeeTransaction` has no creation-source/createdBy column; no manual-added marker exists. All 34 therefore follow the system-generated cron pattern. Admin manual deletion events and subsequent cron recreation are separately evidenced where present. No `FineWaiver` row exists for any of the 22 affected students.

## 3. Summary tables

### 3.1 Literal displayed-zero sections (matching the Fees page)

| Scope | Unique students | Pending Fine records | Displayed pending Fine total | Rent-type Fine records / amount | EB-type Fine records / amount |
|---|---:|---:|---:|---:|---:|
| Section A — Rent ₹0 | 20 | 30 | ₹3,382.52 | 11 / ₹2,294.72 | 19 / ₹1,087.80 |
| Section B — EB ₹0 | 19 | 31 | ₹3,972.52 | 13 / ₹3,294.72 | 18 / ₹677.80 |
| Section C — Both ₹0 | 17 | 27 | ₹2,882.52 | 11 / ₹2,294.72 | 16 / ₹587.80 |
| **Unique any zero** | **22** | **34** | **₹4,472.52** | **13 / ₹3,294.72** | **21 / ₹1,177.80** |

### 3.2 Type-matched and non-matching Fine presence

| Scope | Students | With matching-type Fine | With other-type-only Fine | With both Rent & EB Fines | Rent-only Fine students | EB-only Fine students |
|---|---:|---:|---:|---:|---:|---:|
| Section A — Rent ₹0 (matching = Rent Fine) | 20 | 11 | 9 | 10 | 1 | 9 |
| Section B — EB ₹0 (matching = EB Fine) | 19 | 18 | 1 | 12 | 1 | 6 |
| Section C — Both ₹0 (matching = either) | 17 | 17 | 0 | 10 | 1 | 6 |
| **Unique any zero** | **22** | **22 (each has at least one Fine)** | **0** | **12** | **1** | **9** |

### 3.3 Verified incorrect/stale Fine candidates vs legitimate/uncertain

| Classification | Pending Fine records | Unique students | Pending Fine amount |
|---|---:|---:|---:|
| Verified incorrect — fine discount reconciliation (full/partial discount residual recreated) | 10 | 6 | ₹612.52 |
| Verified stale / incorrect — expected fine ₹0 but pending row remains | 3 | 3 | ₹190.00 |
| Confirmed incorrect as calculated, with manager reconciliation caveat | 1 | 1 | ₹1,000.00 |
| Potentially incorrect / uncertain — EB due-date policy conflict (likely false if stored EB due date governs) | 5 | 5 | ₹190.00 |
| Potentially incorrect / needs manager review — zero-net discounted EB / due-date policy (likely false) | 1 | 1 | ₹70.00 |
| Potentially legitimate under current policy (EB amount caveat where noted) | 14 | 13 | ₹2,410.00 |
| **Total** | **34** | **22** | **₹4,472.52** |

**Verified incorrect/stale (strict):** 13 Fine records across 9 students, **₹802.52** — 10 discount-residual/full-discount records (₹612.52) plus 3 expected-zero stale records (₹190.00).
**Including the confirmed-as-calculated defect with manager caveat (Sneka.S Rent ₹1,000):** 14 Fine records across 10 students, **₹1,802.52**.
**Potential incorrect / uncertain (needs manager policy decision):** 6 Fine records across 6 students, **₹260.00** — 5 EB due-date-conflict records (₹190.00) + 1 zero-net discounted-EB record (₹70.00).
**Potentially legitimate under existing policy:** 14 Fine records across 13 students, **₹2,410.00** (several EB amounts depend on the unresolved EB due-date policy; lateness itself is present under either date rule).

**Exact verified-incorrect/stale identifiers:** Discount residuals `3624a478-3f84-4de1-9f92-2939ca20192d, b89c6733-a372-4db5-83a8-7f71567dc25e, 66ce745f-c209-4ef6-9ee8-1c6586b89253, 499e0a07-dac0-458b-83bd-e10fadc2de14, 8ca3b6e4-03f1-4be8-af39-c396339e6a47, 408dc796-5cb6-4e21-bb07-50605020630b, 571c9b61-5d9b-423b-8f3c-c851da95f2b8, 5c1bc5f7-a31b-4d4b-b274-bfb9cdc2a2fd, fc10da43-291f-4e74-bae2-9ffdac803eab, 71c06417-a1cb-4f7d-a787-8f28f1f8188e`; expected-zero stale `17b50c36-d052-463b-a5e8-bd46238c19fa, f5e7b6bf-2e50-46ff-be5c-45d1a257f03b, 9271ca78-7eec-4ff0-b075-f8574f6a755a`; caveat defect `9418ca36-579a-4ba7-b7a6-5b538cca272e`.

## 4. Section A — Rent ₹0 but Fine Payable

**Definition:** Fees-page displayed pending Rent column = ₹0.00, while pending Fine payable > ₹0.00. **20 students, 30 pending Fine records, total pending Fine ₹3,382.52.** A Fine may be of Rent or EB type; type/amount are shown beside every Fine Record ID. 9 Section A students have only EB-type Fine(s) and no Rent-type Fine.

| Student Name | Student ID (regNo / internal id) | Room | Billing Month | Rent Displayed | Fine Payable | Fine Record ID (type, amount, fine month) |
|---|---|---|---|---:|---:|---|
| Lakshmi Priya.S | 9 / `393d1200-0857-49e6-8a4b-011ee02a881e` | W1 | 2026-12 (EB/Rent) | ₹0.00 | ₹240.00 | `3624a478-3f84-4de1-9f92-2939ca20192d` (EB ₹40.00, 2026-12)<br>`b89c6733-a372-4db5-83a8-7f71567dc25e` (Rent ₹200.00, 2026-12) |
| Riswana begeum.S | 13 / `0bed4006-6e0b-4270-86ca-485098d7916d` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹120.00 | `141fe41c-06cc-40c5-8041-fe9db1f8c8db` (EB ₹20.00, 2026-12)<br>`1169036f-7eff-4c49-b74a-3e0784dc0ca9` (Rent ₹100.00, 2026-12) |
| Nithya Sree L.P | 15 / `6b22ad27-fc91-429f-9b5b-54510120b848` | A11 | 2026-12 (EB/Rent) | ₹0.00 | ₹41.28 | `66ce745f-c209-4ef6-9ee8-1c6586b89253` (EB ₹6.88, 2026-12)<br>`499e0a07-dac0-458b-83bd-e10fadc2de14` (Rent ₹34.40, 2026-12) |
| Sowndarya.S | 19 / `b5a9dc22-b951-47cd-8013-2681daef87a3` | W2 | 2026-12 (Rent) | ₹0.00 | ₹100.00 | `fd87066b-b22e-4544-84d3-19ef8c172fd4` (Rent ₹100.00, 2026-12) |
| Sneka.S | 36 / `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹1,040.00 | `e5006d85-0fcb-4fb6-abf9-d9ecb788eb8e` (EB ₹40.00, 2026-12)<br>`9418ca36-579a-4ba7-b7a6-5b538cca272e` (Rent ₹1,000.00, 2026-12) |
| Sharmili.S | 42 / `1cfa9572-e464-4a45-b735-3a82d057696d` | B12 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹110.00 | `17b50c36-d052-463b-a5e8-bd46238c19fa` (Rent ₹100.00, 2026-11)<br>`f0184ae8-69b6-4ad1-9bc2-535a02d3493a` (EB ₹10.00, 2026-12) |
| Jebonatharika.S | 86 / `e2f80cdf-281f-4d47-bc1e-a21291a4e69d` | B7 | 2026-12 (EB) | ₹0.00 | ₹100.00 | `d1c5bfbc-703e-46ca-b9ef-815b5a6f718a` (EB ₹100.00, 2026-12) |
| Bhavadharani.g | 159 / `8e10836d-2438-4425-aa26-1411019375b1` | B10 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹360.00 | `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` (Rent ₹300.00, 2026-11)<br>`2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` (EB ₹60.00, 2026-12) |
| Madhumitha.V | 213 / `8f927274-9b8b-49cc-a299-cbfbdd056da3` | B3 | 2026-12 (EB) | ₹0.00 | ₹70.00 | `27cb1ff2-0e8a-4e52-b640-44c545aa502e` (EB ₹70.00, 2026-12) |
| Yuvasree.c | 256 / `137a6076-45a9-4dee-a531-69a0709c4e98` | Dorm | 2026-12 (EB) | ₹0.00 | ₹20.00 | `6d19aec1-e0bf-40ab-a7c6-61e04acc7405` (EB ₹20.00, 2026-12) |
| Hridika KP | 286 / `d5ed81f1-cc35-4572-92a5-fa1f14f675df` | C10 | 2026-12 (EB) | ₹0.00 | ₹200.00 | `9b11d735-12b3-492a-9caa-2c82aaa35f44` (EB ₹200.00, 2026-12) |
| Amrutha Sumesh | 287 / `0dbe7537-b35a-47f9-97d7-a7ac8400fec6` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹282.03 | `8ca3b6e4-03f1-4be8-af39-c396339e6a47` (EB ₹47.01, 2026-12)<br>`408dc796-5cb6-4e21-bb07-50605020630b` (Rent ₹235.02, 2026-12) |
| Sana Fathima | 290 / `f010aa1b-399e-4e0c-a748-857a354bd206` | C7 | 2026-12 (EB) | ₹0.00 | ₹200.00 | `72f803e9-56fa-4c5a-b883-25189e87c887` (EB ₹200.00, 2026-12) |
| Aleena Shibu | 292 / `a850f22a-f0af-48a3-8a1e-8240479c11cd` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹11.61 | `571c9b61-5d9b-423b-8f3c-c851da95f2b8` (EB ₹1.93, 2026-12)<br>`5c1bc5f7-a31b-4d4b-b274-bfb9cdc2a2fd` (Rent ₹9.68, 2026-12) |
| Niveditha N | 304 / `6e0caa48-cfee-43a4-b209-72675ac70d7c` | C12 | 2026-12 (EB/Rent) | ₹0.00 | ₹65.62 | `13c92c12-7d1d-4b33-958f-e97e2ae9ede7` (EB ₹50.00, 2026-12)<br>`fc10da43-291f-4e74-bae2-9ffdac803eab` (Rent ₹15.62, 2026-12) |
| Anusuya.R | HST-2026-015 / `8aa7cab4-bcd8-4fce-9fba-5af9ad913907` | D7 | 2026-12 (EB) | ₹0.00 | ₹70.00 | `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` (EB ₹70.00, 2026-12) |
| V.Nandhini | HST-2026-036 / `0cdf4cea-dee5-430a-a931-eb80ea3fe174` | E2 | 2026-12 (EB) | ₹0.00 | ₹50.00 | `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` (EB ₹50.00, 2026-12) |
| E.Kavitha | HST-2026-041 / `3297716c-d3b7-4459-9f7f-e0d6b90df8c1` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹240.00 | `2bfde241-2822-45f2-9a9f-9ea8804f1593` (EB ₹40.00, 2026-12)<br>`a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` (Rent ₹200.00, 2026-12) |
| BENSIYA MATHAI | HST-2026-061 / `f43046bb-b4ee-409c-ab70-2efa50b8806d` | C10 | 2026-12 (EB) | ₹0.00 | ₹21.98 | `71c06417-a1cb-4f7d-a787-8f28f1f8188e` (EB ₹21.98, 2026-12) |
| JEBA JENITA PEARLIN K J | HST-2026-063 / `1d5419a2-e25c-4f68-9abb-339dd29c3bca` | C5 | 2026-12 (EB) | ₹0.00 | ₹40.00 | `fb9e42d0-8f87-489c-b995-af9aab67cb10` (EB ₹40.00, 2026-12) |


## 5. Section B — EB ₹0 but Fine Payable

**Definition:** Fees-page displayed pending EB column = ₹0.00, while pending Fine payable > ₹0.00. **19 students, 31 pending Fine records, total pending Fine ₹3,972.52.** 1 Section B student (Sowndarya.S) has only a Rent-type Fine and no EB-type Fine.

| Student Name | Student ID (regNo / internal id) | Room | Billing Month | EB Displayed | Fine Payable | Fine Record ID (type, amount, fine month) |
|---|---|---|---|---:|---:|---|
| Lakshmi Priya.S | 9 / `393d1200-0857-49e6-8a4b-011ee02a881e` | W1 | 2026-12 (EB/Rent) | ₹0.00 | ₹240.00 | `3624a478-3f84-4de1-9f92-2939ca20192d` (EB ₹40.00, 2026-12)<br>`b89c6733-a372-4db5-83a8-7f71567dc25e` (Rent ₹200.00, 2026-12) |
| Riswana begeum.S | 13 / `0bed4006-6e0b-4270-86ca-485098d7916d` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹120.00 | `141fe41c-06cc-40c5-8041-fe9db1f8c8db` (EB ₹20.00, 2026-12)<br>`1169036f-7eff-4c49-b74a-3e0784dc0ca9` (Rent ₹100.00, 2026-12) |
| Nithya Sree L.P | 15 / `6b22ad27-fc91-429f-9b5b-54510120b848` | A11 | 2026-12 (EB/Rent) | ₹0.00 | ₹41.28 | `66ce745f-c209-4ef6-9ee8-1c6586b89253` (EB ₹6.88, 2026-12)<br>`499e0a07-dac0-458b-83bd-e10fadc2de14` (Rent ₹34.40, 2026-12) |
| Sowndarya.S | 19 / `b5a9dc22-b951-47cd-8013-2681daef87a3` | W2 | 2026-12 (Rent) | ₹0.00 | ₹100.00 | `fd87066b-b22e-4544-84d3-19ef8c172fd4` (Rent ₹100.00, 2026-12) |
| Sneka.S | 36 / `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹1,040.00 | `e5006d85-0fcb-4fb6-abf9-d9ecb788eb8e` (EB ₹40.00, 2026-12)<br>`9418ca36-579a-4ba7-b7a6-5b538cca272e` (Rent ₹1,000.00, 2026-12) |
| Sharmili.S | 42 / `1cfa9572-e464-4a45-b735-3a82d057696d` | B12 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹110.00 | `17b50c36-d052-463b-a5e8-bd46238c19fa` (Rent ₹100.00, 2026-11)<br>`f0184ae8-69b6-4ad1-9bc2-535a02d3493a` (EB ₹10.00, 2026-12) |
| Akshaya princila.C | 73 / `8a306273-89bb-4f60-8f74-17ca87873373` | B7 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹570.00 | `dca80e13-f6c3-4663-8de1-28511e3e151e` (Rent ₹500.00, 2026-11)<br>`f5e7b6bf-2e50-46ff-be5c-45d1a257f03b` (EB ₹70.00, 2026-12) |
| Kaviya.S | 87 / `8ccd1f7a-b1c2-42ff-a3cc-daee3952f17a` | D8 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹520.00 | `335787d3-3640-46e2-80a0-0cce318ea268` (Rent ₹500.00, 2026-11)<br>`9271ca78-7eec-4ff0-b075-f8574f6a755a` (EB ₹20.00, 2026-12) |
| Bhavadharani.g | 159 / `8e10836d-2438-4425-aa26-1411019375b1` | B10 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹360.00 | `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` (Rent ₹300.00, 2026-11)<br>`2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` (EB ₹60.00, 2026-12) |
| Madhumitha.V | 213 / `8f927274-9b8b-49cc-a299-cbfbdd056da3` | B3 | 2026-12 (EB) | ₹0.00 | ₹70.00 | `27cb1ff2-0e8a-4e52-b640-44c545aa502e` (EB ₹70.00, 2026-12) |
| Yuvasree.c | 256 / `137a6076-45a9-4dee-a531-69a0709c4e98` | Dorm | 2026-12 (EB) | ₹0.00 | ₹20.00 | `6d19aec1-e0bf-40ab-a7c6-61e04acc7405` (EB ₹20.00, 2026-12) |
| Amrutha Sumesh | 287 / `0dbe7537-b35a-47f9-97d7-a7ac8400fec6` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹282.03 | `8ca3b6e4-03f1-4be8-af39-c396339e6a47` (EB ₹47.01, 2026-12)<br>`408dc796-5cb6-4e21-bb07-50605020630b` (Rent ₹235.02, 2026-12) |
| Aleena Shibu | 292 / `a850f22a-f0af-48a3-8a1e-8240479c11cd` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹11.61 | `571c9b61-5d9b-423b-8f3c-c851da95f2b8` (EB ₹1.93, 2026-12)<br>`5c1bc5f7-a31b-4d4b-b274-bfb9cdc2a2fd` (Rent ₹9.68, 2026-12) |
| Niveditha N | 304 / `6e0caa48-cfee-43a4-b209-72675ac70d7c` | C12 | 2026-12 (EB/Rent) | ₹0.00 | ₹65.62 | `13c92c12-7d1d-4b33-958f-e97e2ae9ede7` (EB ₹50.00, 2026-12)<br>`fc10da43-291f-4e74-bae2-9ffdac803eab` (Rent ₹15.62, 2026-12) |
| Anusuya.R | HST-2026-015 / `8aa7cab4-bcd8-4fce-9fba-5af9ad913907` | D7 | 2026-12 (EB) | ₹0.00 | ₹70.00 | `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` (EB ₹70.00, 2026-12) |
| V.Nandhini | HST-2026-036 / `0cdf4cea-dee5-430a-a931-eb80ea3fe174` | E2 | 2026-12 (EB) | ₹0.00 | ₹50.00 | `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` (EB ₹50.00, 2026-12) |
| E.Kavitha | HST-2026-041 / `3297716c-d3b7-4459-9f7f-e0d6b90df8c1` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹240.00 | `2bfde241-2822-45f2-9a9f-9ea8804f1593` (EB ₹40.00, 2026-12)<br>`a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` (Rent ₹200.00, 2026-12) |
| BENSIYA MATHAI | HST-2026-061 / `f43046bb-b4ee-409c-ab70-2efa50b8806d` | C10 | 2026-12 (EB) | ₹0.00 | ₹21.98 | `71c06417-a1cb-4f7d-a787-8f28f1f8188e` (EB ₹21.98, 2026-12) |
| JEBA JENITA PEARLIN K J | HST-2026-063 / `1d5419a2-e25c-4f68-9abb-339dd29c3bca` | C5 | 2026-12 (EB) | ₹0.00 | ₹40.00 | `fb9e42d0-8f87-489c-b995-af9aab67cb10` (EB ₹40.00, 2026-12) |


## 6. Section C — Both Rent ₹0 and EB ₹0 but Fine Payable

**Definition:** Fees-page displayed pending Rent column = ₹0.00 AND EB column = ₹0.00, while pending Fine payable > ₹0.00. **17 students, 27 pending Fine records, total pending Fine ₹2,882.52.**

| Student Name | Student ID (regNo / internal id) | Room | Billing Month | Rent | EB | Fine Payable | Fine Record ID (type, amount, fine month) |
|---|---|---|---|---:|---:|---:|---|
| Lakshmi Priya.S | 9 / `393d1200-0857-49e6-8a4b-011ee02a881e` | W1 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹240.00 | `3624a478-3f84-4de1-9f92-2939ca20192d` (EB ₹40.00, 2026-12)<br>`b89c6733-a372-4db5-83a8-7f71567dc25e` (Rent ₹200.00, 2026-12) |
| Riswana begeum.S | 13 / `0bed4006-6e0b-4270-86ca-485098d7916d` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹120.00 | `141fe41c-06cc-40c5-8041-fe9db1f8c8db` (EB ₹20.00, 2026-12)<br>`1169036f-7eff-4c49-b74a-3e0784dc0ca9` (Rent ₹100.00, 2026-12) |
| Nithya Sree L.P | 15 / `6b22ad27-fc91-429f-9b5b-54510120b848` | A11 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹41.28 | `66ce745f-c209-4ef6-9ee8-1c6586b89253` (EB ₹6.88, 2026-12)<br>`499e0a07-dac0-458b-83bd-e10fadc2de14` (Rent ₹34.40, 2026-12) |
| Sowndarya.S | 19 / `b5a9dc22-b951-47cd-8013-2681daef87a3` | W2 | 2026-12 (Rent) | ₹0.00 | ₹0.00 | ₹100.00 | `fd87066b-b22e-4544-84d3-19ef8c172fd4` (Rent ₹100.00, 2026-12) |
| Sneka.S | 36 / `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹1,040.00 | `e5006d85-0fcb-4fb6-abf9-d9ecb788eb8e` (EB ₹40.00, 2026-12)<br>`9418ca36-579a-4ba7-b7a6-5b538cca272e` (Rent ₹1,000.00, 2026-12) |
| Sharmili.S | 42 / `1cfa9572-e464-4a45-b735-3a82d057696d` | B12 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹110.00 | `17b50c36-d052-463b-a5e8-bd46238c19fa` (Rent ₹100.00, 2026-11)<br>`f0184ae8-69b6-4ad1-9bc2-535a02d3493a` (EB ₹10.00, 2026-12) |
| Bhavadharani.g | 159 / `8e10836d-2438-4425-aa26-1411019375b1` | B10 | 2026-11 (Rent); 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹360.00 | `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` (Rent ₹300.00, 2026-11)<br>`2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` (EB ₹60.00, 2026-12) |
| Madhumitha.V | 213 / `8f927274-9b8b-49cc-a299-cbfbdd056da3` | B3 | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹70.00 | `27cb1ff2-0e8a-4e52-b640-44c545aa502e` (EB ₹70.00, 2026-12) |
| Yuvasree.c | 256 / `137a6076-45a9-4dee-a531-69a0709c4e98` | Dorm | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹20.00 | `6d19aec1-e0bf-40ab-a7c6-61e04acc7405` (EB ₹20.00, 2026-12) |
| Amrutha Sumesh | 287 / `0dbe7537-b35a-47f9-97d7-a7ac8400fec6` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹282.03 | `8ca3b6e4-03f1-4be8-af39-c396339e6a47` (EB ₹47.01, 2026-12)<br>`408dc796-5cb6-4e21-bb07-50605020630b` (Rent ₹235.02, 2026-12) |
| Aleena Shibu | 292 / `a850f22a-f0af-48a3-8a1e-8240479c11cd` | A9 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹11.61 | `571c9b61-5d9b-423b-8f3c-c851da95f2b8` (EB ₹1.93, 2026-12)<br>`5c1bc5f7-a31b-4d4b-b274-bfb9cdc2a2fd` (Rent ₹9.68, 2026-12) |
| Niveditha N | 304 / `6e0caa48-cfee-43a4-b209-72675ac70d7c` | C12 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹65.62 | `13c92c12-7d1d-4b33-958f-e97e2ae9ede7` (EB ₹50.00, 2026-12)<br>`fc10da43-291f-4e74-bae2-9ffdac803eab` (Rent ₹15.62, 2026-12) |
| Anusuya.R | HST-2026-015 / `8aa7cab4-bcd8-4fce-9fba-5af9ad913907` | D7 | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹70.00 | `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` (EB ₹70.00, 2026-12) |
| V.Nandhini | HST-2026-036 / `0cdf4cea-dee5-430a-a931-eb80ea3fe174` | E2 | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹50.00 | `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` (EB ₹50.00, 2026-12) |
| E.Kavitha | HST-2026-041 / `3297716c-d3b7-4459-9f7f-e0d6b90df8c1` | E3 | 2026-12 (EB/Rent) | ₹0.00 | ₹0.00 | ₹240.00 | `2bfde241-2822-45f2-9a9f-9ea8804f1593` (EB ₹40.00, 2026-12)<br>`a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` (Rent ₹200.00, 2026-12) |
| BENSIYA MATHAI | HST-2026-061 / `f43046bb-b4ee-409c-ab70-2efa50b8806d` | C10 | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹21.98 | `71c06417-a1cb-4f7d-a787-8f28f1f8188e` (EB ₹21.98, 2026-12) |
| JEBA JENITA PEARLIN K J | HST-2026-063 / `1d5419a2-e25c-4f68-9abb-339dd29c3bca` | C5 | 2026-12 (EB) | ₹0.00 | ₹0.00 | ₹40.00 | `fb9e42d0-8f87-489c-b995-af9aab67cb10` (EB ₹40.00, 2026-12) |


## 7. Additional details for every affected student (all 22)

Each block shows the underlying Rent/EB/outstanding rows (original, discount, paid/net amount, effective remaining), completed Fine evidence where present, manual/non-system Fine deletion history where verifiable, and each pending Fine’s amount, status, category, exact description, source pattern, exact payability reason and classification. “Effective remaining” is ₹0.00 for completed rows (settled); for pending bills it is the unpaid amount still payable. For completed rows, `Paid / net` is the stored `amount` after discount, so `Original − Discount = Paid / net`.

### Lakshmi Priya.S — regNo `9`, Room `W1` (JKKN DENTA / PREPAID)

- **Student:** Lakshmi Priya.S; **Student ID/regNo:** `9`; **Internal DB id:** `393d1200-0857-49e6-8a4b-011ee02a881e`; **Room:** `W1`; **College / cycle:** JKKN DENTAL / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹240.00**, pending-row Total **₹240.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT | 2026-12 | COMPLETED | ₹13,000.00 | ₹0.00 | ₹13,000.00 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `603cb08e-29b6-4c32-825f-40d606e92e08`; Room Rent for December 2026 \| Original Amount: 13000 \| Discount: 0 \| Pending Balance: 0 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹588.00 | ₹0.00 | ₹588.00 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 18:41 IST; id `8b1529ab-61e2-49eb-a2a9-e0f617507386`; EB Bill for 2026-11 \| Original Amount: 588 \| Discount: 0 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `ab2326a8-aaea-416a-9152-7133a73119dd` | Rent / 2026-12 | ₹200.00 | ₹200.00 | ₹0.00 | 09-Dec-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 10 days overdue (₹50/day) \| Original Amount: 200 \| Discount: 200 \| Pending Balance: 0 \| [PAY:OP-1796975813740-s4lpar5c] |
| `14a21f61-1463-4f6e-9b64-a16f8fd4c3ec` | EB / 2026-12 | ₹40.00 | ₹40.00 | ₹0.00 | 09-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 10 days overdue (₹10/day) \| Original Amount: 40 \| Discount: 40 \| Pending Balance: 0 \| [PAY:OP-1796975813740-s4lpar5c] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `3624a478-3f84-4de1-9f92-2939ca20192d` | FINE — EB late-fine accumulation | 2026-12 | ₹40.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED INCORRECT — fully discounted fine recreated** | Completed EB fine 14a21f61-1463-4f6e-9b64-a16f8fd4c3ec was paid with Original ₹40 and full Discount ₹40, net amount ₹0 (gross settled ₹40). Cron counts only net ₹0 and recreated the full ₹40. EB was also paid 09-Dec-2026 before its stored due date 10-Dec-2026. |
| `b89c6733-a372-4db5-83a8-7f71567dc25e` | FINE — Rent late-fine accumulation | 2026-12 | ₹200.00 | PENDING | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | System-generated cron pattern | **VERIFIED INCORRECT — fully discounted fine recreated** | Completed Rent fine ab2326a8-aaea-416a-9152-7133a73119dd was paid with Original ₹200 and full Discount ₹200, net amount ₹0 (gross settled ₹200). Cron counts only net ₹0 and recreated the full ₹200. |

### Riswana begeum.S — regNo `13`, Room `E3` (ASS ENGINE / PREPAID)

- **Student:** Riswana begeum.S; **Student ID/regNo:** `13`; **Internal DB id:** `0bed4006-6e0b-4270-86ca-485098d7916d`; **Room:** `E3`; **College / cycle:** ass engineer / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹120.00**, pending-row Total **₹120.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT | 2026-12 | COMPLETED | ₹8,500.00 | ₹0.00 | ₹8,500.00 | ₹0.00 | 07-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹120.00 (not per-fine remaining); id `113d5c09-0755-48a0-9a25-91e80dbcddd3`; Room Rent for December 2026 \| Original Amount: 8500 \| Discount: 0 \| Pending Balance: 120 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹199.00 | ₹0.00 | ₹199.00 | ₹0.00 | 07-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹120.00 (not per-fine remaining); stored EB due 10-Dec-2026 18:38 IST; id `49047693-39a4-4f63-8ceb-5048909e7b57`; EB Bill for 2026-11 \| Original Amount: 199 \| Discount: 0 \| Pending Balance: 120 \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `141fe41c-06cc-40c5-8041-fe9db1f8c8db` | FINE — EB late-fine accumulation | 2026-12 | ₹20.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 2 days overdue (₹10/day) | System-generated cron pattern | **POTENTIALLY INCORRECT / UNCERTAIN (EB due-date policy; likely false if stored EB due date governs)** | EB paid 07-Dec-2026, before the EB bill’s stored due date 10-Dec-2026. The pending ₹20 exists only because the cron uses the college fine-master day (05-Dec) instead of the EB bill’s stored due date. |
| `1169036f-7eff-4c49-b74a-3e0784dc0ca9` | FINE — Rent late-fine accumulation | 2026-12 | ₹100.00 | PENDING | Late fine accumulation - Rent (Dec 2026) for 2 days overdue (₹50/day) | System-generated cron pattern | **LEGITIMATE under current policy** | December Rent (Original ₹8,500, Discount ₹0, net paid ₹8,500) was paid 07-Dec-2026, 2 days after the 05-Dec-2026 fine due day: 2 days × ₹50 = ₹100. |

### Nithya Sree L.P — regNo `15`, Room `A11` (JKKN PHARM / PREPAID)

- **Student:** Nithya Sree L.P; **Student ID/regNo:** `15`; **Internal DB id:** `6b22ad27-fc91-429f-9b5b-54510120b848`; **Room:** `A11`; **College / cycle:** JKKN PHARMACY / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹41.28**, pending-row Total **₹41.28** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT | 2026-12 | COMPLETED | ₹6,500.00 | ₹1,117.94 | ₹5,382.06 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `1e840d15-872f-4669-bf60-20587fd571d2`; Room Rent for December 2026 \| Notes: Paid through Office QR(Concession 1000)1179-- \| Original Amount: 6500 \| Discount: 1117.94 \| Pending Balance: 0 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹115.00 | ₹19.78 | ₹95.22 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 16:18 IST; id `8adca8dc-d351-410c-a17f-f8a47f0de498`; EB Bill for 2026-11 \| Notes: Paid through Office QR(Concession 1000)1179-- \| Original Amount: 115 \| Discount: 19.78 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `e5025eff-d3f9-4b1c-a20f-47650b3da5f2` | Rent / 2026-12 | ₹200.00 | ₹34.40 | ₹165.60 | 09-Dec-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) \| Notes: Paid through Office QR(Concession 1000)1179-- \| Original Amount: 200 \| Discount: 34.4 \| Pending Balance: 0 \| [PAY:OP-1796815153390-d4tidibs] |
| `04893019-2a1e-41a0-a2d7-2d358e222d9b` | EB / 2026-12 | ₹40.00 | ₹6.88 | ₹33.12 | 09-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) \| Notes: Paid through Office QR(Concession 1000)1179-- \| Original Amount: 40 \| Discount: 6.88 \| Pending Balance: 0 \| [PAY:OP-1796815153390-d4tidibs] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `66ce745f-c209-4ef6-9ee8-1c6586b89253` | FINE — EB late-fine accumulation | 2026-12 | ₹6.88 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed EB fine 04893019-2a1e-41a0-a2d7-2d358e222d9b already paid ₹33.12 against Original ₹40 with Discount ₹6.88 (gross settled ₹40). Cron credits only net amount ₹33.12 and recreates the ₹6.88 discount residual. |
| `499e0a07-dac0-458b-83bd-e10fadc2de14` | FINE — Rent late-fine accumulation | 2026-12 | ₹34.40 | PENDING | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed Rent fine e5025eff-d3f9-4b1c-a20f-47650b3da5f2 already paid ₹165.60 against Original ₹200 with Discount ₹34.40 (gross settled ₹200). Cron credits only net amount ₹165.60 and recreates the ₹34.40 discount residual. |

### Sowndarya.S — regNo `19`, Room `W2` (JKKN DENTA / PREPAID)

- **Student:** Sowndarya.S; **Student ID/regNo:** `19`; **Internal DB id:** `b5a9dc22-b951-47cd-8013-2681daef87a3`; **Room:** `W2`; **College / cycle:** JKKN DENTAL / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹100.00**, pending-row Total **₹100.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT | 2026-12 | COMPLETED | ₹11,500.00 | ₹2,000.00 | ₹9,500.00 | ₹0.00 | 07-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹100.00 (not per-fine remaining); id `b5aa6dde-8f29-4f9d-a90d-4207cc387c52`; Room Rent for December 2026 \| Notes: food amt less [ one month leave] \| Original Amount: 11500 \| Discount: 2000 \| Pending Balance: 100 \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `fd87066b-b22e-4544-84d3-19ef8c172fd4` | FINE — Rent late-fine accumulation | 2026-12 | ₹100.00 | PENDING | Late fine accumulation - Rent (Dec 2026) for 2 days overdue (₹50/day) | System-generated cron pattern | **LEGITIMATE under current policy** | December Rent was paid 07-Dec-2026, 2 days after the 05-Dec-2026 fine due day: 2 × ₹50 = ₹100. The ₹2,000 Rent discount was already applied (Original ₹11,500, Discount ₹2,000, net paid ₹9,500). |

### Sneka.S — regNo `36`, Room `E3` (JKKN / PREPAID)

- **Student:** Sneka.S; **Student ID/regNo:** `36`; **Internal DB id:** `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6`; **Room:** `E3`; **College / cycle:** JKKN / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹1,040.00**, pending-row Total **₹1,040.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT (Outstanding adjustment — Other on Fees page) | 2026-12 | PENDING | ₹3,125.00 | ₹0.00 | ₹0.00 | ₹3,125.00 | — | id `2a361f03-a267-4503-b171-b0689529a17a`; Outstanding Balance (adjusted from fees sheet) |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹199.00 | ₹0.00 | ₹199.00 | ₹0.00 | 09-Dec-2026 19:42 IST | stored EB due 10-Dec-2026 18:38 IST; id `371a4cc2-6e6e-493b-8ee9-256c6397a1ec`; EB Bill for 2026-11 \| Ref: Razorpay pay_U9ybDuNcjyiaN8 |
| RENT | 2026-12 | COMPLETED | ₹8,500.00 | ₹0.00 | ₹8,500.00 | ₹0.00 | 09-Dec-2026 19:42 IST | id `af95e4a4-81eb-4e50-bbde-3f3c95163975`; Room Rent for December 2026 \| Ref: Razorpay pay_U9ybDuNcjyiaN8 |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹199.00 | ₹0.00 | ₹199.00 | ₹0.00 | 07-Dec-2026 18:44 IST | id `8b0786f6-5936-4994-84d7-3b6b0beec7fc`; Outstanding payment \| Ref: Razorpay pay_U9AYDoPW5I8JlN \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹2,926.00 | ₹0.00 | ₹2,926.00 | ₹0.00 | 09-Dec-2026 19:42 IST | id `68dc0c82-c57c-480a-bf81-0ea64205c222`; Outstanding payment \| Ref: Razorpay pay_U9ybDuNcjyiaN8 \| |

**Manual / non-system Fine deletion and recreation evidence:**

| Deleted Fine ID | Type / month | Amount ₹ | Created (IST) | Deleted (IST) | Deleted by | Description |
|---|---|---:|---|---|---|---|
| `1d43dd0d-a350-4ea6-b7bb-dcb7e697c6d6` | Rent / 2026-12 | ₹200.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:40 IST | `ADMIN_MANUAL_FINE_REMOVAL` | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) |
| `23238cad-5fca-4551-ab6f-e6851955f9d0` | EB / 2026-12 | ₹40.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:40 IST | `ADMIN_MANUAL_FINE_REMOVAL` | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) |
| `e5596907-7504-48e9-89d1-d8c03b1b7851` | Rent / 2026-12 | ₹850.00 | 10-Dec-2026 00:00 IST | 22-Dec-2026 13:12 IST | `b4512655-720d-4b1d-a984-591ed8c3a536` | Late fine accumulation - Rent (Dec 2026) for 17 days overdue (₹50/day) |
| `91fe207a-05d0-495c-8317-2c27a320f2d3` | EB / 2026-12 | ₹40.00 | 10-Dec-2026 00:00 IST | 22-Dec-2026 13:12 IST | `b4512655-720d-4b1d-a984-591ed8c3a536` | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `e5006d85-0fcb-4fb6-abf9-d9ecb788eb8e` | FINE — EB late-fine accumulation | 2026-12 | ₹40.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron row (recreated after prior deletion) | **POTENTIALLY INCORRECT / UNCERTAIN (EB due-date policy + manual deletions recreated; likely false)** | EB paid 09-Dec-2026 at 19:42 IST, before the EB bill’s stored due date 10-Dec-2026 18:38 IST. Pending ₹40 exists only under the 05-Dec fine-master day (4 × ₹10). Earlier ₹40 EB fine 23238cad-5fca-4551-ab6f-e6851955f9d0 was manually deleted 09-Dec-2026 (ADMIN_MANUAL_FINE_REMOVAL); later ₹40 EB fine 91fe207a-05d0-495c-8317-2c27a320f2d3 was deleted 22-Dec-2026 and ₹40 recreated 24-Dec-2026. |
| `9418ca36-579a-4ba7-b7a6-5b538cca272e` | FINE — Rent late-fine accumulation | 2026-12 | ₹1,000.00 | PENDING | Late fine accumulation - Rent (Dec 2026) for 20 days overdue (₹50/day) | System-generated cron row (recreated after prior deletion) | **CONFIRMED INCORRECT AS CALCULATED — manager reconciliation caveat** | Cron treats the pending RENT outstanding-balance row 2a361f03-a267-4503-b171-b0689529a17a (₹3,125, categorized Other by Fees page) as unpaid December Rent. The two OUTSTANDING_PAYMENT receipts (₹199 + ₹2,926 = ₹3,125) were allocated oldest-first to the older pending ADVANCE ₹10,000, leaving the outstanding RENT row with no cut-off and accruing 20 days × ₹50 = ₹1,000. Confirmed defect. Manager may decide to retain a smaller actual-late-Rent component of ₹200 (4 days × ₹50 for Dec Rent paid 09-Dec vs 05-Dec due day); therefore not all ₹1,000 is legitimate under current facts. |

### Sharmili.S — regNo `42`, Room `B12` (SSM / POSTPAID)

- **Student:** Sharmili.S; **Student ID/regNo:** `42`; **Internal DB id:** `1cfa9572-e464-4a45-b735-3a82d057696d`; **Room:** `B12`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹110.00**, pending-row Total **₹110.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹5,800.00 | ₹0.00 | ₹0.00 | ₹5,800.00 | — | id `ee3fd3d5-8542-48b2-9045-d9b19d5294f0`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | COMPLETED | ₹5,000.00 | ₹0.00 | ₹5,000.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹5,966.00 (not per-fine remaining); id `ead45805-1bbf-4b33-9c94-88fd4c1efa4c`; Room Rent for November 2026 \| Original Amount: 5000 \| Discount: 0 \| Pending Balance: 5966 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹166.00 | ₹0.00 | ₹166.00 | ₹0.00 | 16-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹5,800.00 (not per-fine remaining); stored EB due 10-Dec-2026 17:18 IST; id `2b3343df-2f52-4f40-9a5a-3d97fd4469ae`; EB Bill for 2026-11 \| Original Amount: 166 \| Discount: 0 \| Pending Balance: 5800 \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-10 | COMPLETED | ₹5,800.00 | ₹0.00 | ₹5,800.00 | ₹0.00 | 15-Oct-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `e80a69be-3f1d-420a-a2b7-d7013780a83d`; Outstanding payment \| Original Amount: 5800 \| Discount: 0 \| Pending Balance: 0 \| \| Notes: october payment 15/10 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `ac2f987a-5274-4de5-a9fa-8bce6e97456b` | EB / 2026-12 | ₹0.00 | ₹0.00 | ₹0.00 | 15-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 2 days overdue (₹10/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 5966 \| [PAY:OP-1797319727237-u93juyvk] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `17b50c36-d052-463b-a5e8-bd46238c19fa` | FINE — Rent late-fine accumulation | 2026-11 | ₹100.00 | PENDING | Late fine accumulation - Rent (Nov 2026) for 2 days overdue (₹50/day) | System-generated cron pattern | **VERIFIED STALE / INCORRECT — expected fine ₹0** | November Rent was paid 15-Dec-2026 at 12:00 IST, on the due date (fine due day 15-Dec). Fine cut-off and due day are the same start-of-day, so expected days = 0 and expected fine = ₹0. The pending ₹100 row labelled “2 days overdue” was not cleaned up. |
| `f0184ae8-69b6-4ad1-9bc2-535a02d3493a` | FINE — EB late-fine accumulation | 2026-12 | ₹10.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 1 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB was paid 16-Dec-2026, 1 day after the fine-master due day 15-Dec-2026: 1 × ₹10 = ₹10. If the EB bill’s stored due date 10-Dec-2026 governs, the amount would be 6 × ₹10 = ₹60. Lateness is present under either rule. |

### Akshaya princila.C — regNo `73`, Room `B7` (SSM / POSTPAID)

- **Student:** Akshaya princila.C; **Student ID/regNo:** `73`; **Internal DB id:** `8a306273-89bb-4f60-8f74-17ca87873373`; **Room:** `B7`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹5,500.00**, EB **₹0.00**, Fine **₹570.00**, pending-row Total **₹6,070.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section B.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹17,100.00 | ₹0.00 | ₹0.00 | ₹17,100.00 | — | id `fff943fe-18c7-4fea-9d9c-dc652b50753a`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | PENDING | ₹5,500.00 | ₹0.00 | ₹0.00 | ₹5,500.00 | — | id `ed655814-3fb1-43d2-97b5-8659ffc7c7f2`; Room Rent for November 2026 |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹174.00 | ₹0.00 | ₹174.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹16,600.00 (not per-fine remaining); stored EB due 10-Dec-2026 17:16 IST; id `0ae312b1-7881-4d81-b653-a90173877604`; EB Bill for 2026-11 \| Original Amount: 174 \| Discount: 0 \| Pending Balance: 16600 \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹6,000.00 | ₹0.00 | ₹6,000.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹16,600.00 (not per-fine remaining); id `e84d14c3-ac37-4be4-980e-565e49a998c4`; Outstanding payment \| Original Amount: 6000 \| Discount: 0 \| Pending Balance: 16600 \| \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `dca80e13-f6c3-4663-8de1-28511e3e151e` | FINE — Rent late-fine accumulation | 2026-11 | ₹500.00 | PENDING | Late fine accumulation - Rent (Nov 2026) for 10 days overdue (₹50/day) | System-generated cron pattern | **LEGITIMATE under current policy** | November Rent ₹5,500 is still PENDING/unpaid (displayed Rent ₹5,500.00, non-zero). Rent fine accrues under the 15-Dec-2026 fine due day: 10 days × ₹50 = ₹500 as of 25-Dec-2026. |
| `f5e7b6bf-2e50-46ff-be5c-45d1a257f03b` | FINE — EB late-fine accumulation | 2026-12 | ₹70.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 7 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED STALE / INCORRECT — expected fine ₹0** | November EB was paid 15-Dec-2026 at 12:00 IST, on the fine-master due day 15-Dec-2026, so expected days = 0 and expected EB fine = ₹0. The pending ₹70 row labelled “7 days overdue” is stale. (If the EB stored due date 10-Dec-2026 were adopted, it would be late 5 days = ₹50, not ₹70; current fine-master policy gives ₹0.) |

### Jebonatharika.S — regNo `86`, Room `B7` (SSM / POSTPAID)

- **Student:** Jebonatharika.S; **Student ID/regNo:** `86`; **Internal DB id:** `e2f80cdf-281f-4d47-bc1e-a21291a4e69d`; **Room:** `B7`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹174.00**, Fine **₹100.00**, pending-row Total **₹274.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹5,500.00 | ₹0.00 | ₹0.00 | ₹5,500.00 | — | id `7620db97-8a42-4517-9dfa-c3c3d540d82b`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | COMPLETED | ₹5,500.00 | ₹0.00 | ₹5,500.00 | ₹0.00 | 10-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹5,974.00 (not per-fine remaining); id `8f6531c5-4a22-434d-98d0-9624675a904a`; Room Rent for November 2026 \| Original Amount: 5500 \| Discount: 0 \| Pending Balance: 5974 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | PENDING | ₹174.00 | ₹0.00 | ₹0.00 | ₹174.00 | — | stored EB due 10-Dec-2026 17:16 IST; id `e78a0ffa-8a06-488b-9936-ecf8025a6459`; EB Bill for 2026-11 |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹5,500.00 | ₹0.00 | ₹5,500.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹474.00 (not per-fine remaining); id `a4a85ceb-9c4b-4426-9591-7e28e1ccca77`; Outstanding payment \| Original Amount: 5500 \| Discount: 0 \| Pending Balance: 474 \| \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `d1c5bfbc-703e-46ca-b9ef-815b5a6f718a` | FINE — EB late-fine accumulation | 2026-12 | ₹100.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 10 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB bill of ₹174 is still PENDING/unpaid (displayed EB ₹174.00, non-zero). EB fine accrues under the 15-Dec-2026 fine due day: 10 days × ₹10 = ₹100 as of 25-Dec-2026. If the EB stored due date 10-Dec-2026 governs, accrued amount would be ₹150. Not invalid merely because Rent displays ₹0. |

### Kaviya.S — regNo `87`, Room `D8` (SSM / POSTPAID)

- **Student:** Kaviya.S; **Student ID/regNo:** `87`; **Internal DB id:** `8ccd1f7a-b1c2-42ff-a3cc-daee3952f17a`; **Room:** `D8`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹5,000.00**, EB **₹0.00**, Fine **₹520.00**, pending-row Total **₹5,520.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section B.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹149,550.00 | ₹0.00 | ₹0.00 | ₹149,550.00 | — | id `1261cb43-16ff-4f53-b4f4-6ed7b671ebec`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | PENDING | ₹5,000.00 | ₹0.00 | ₹0.00 | ₹5,000.00 | — | id `c8e600aa-82b6-4ea4-ba8a-5e4727feeb62`; Room Rent for November 2026 |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹238.00 | ₹0.00 | ₹238.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹154,550.00 (not per-fine remaining); stored EB due 10-Dec-2026 18:35 IST; id `7e9125e7-81a7-4800-aa02-f9b31053ccdb`; EB Bill for 2026-11 \| Original Amount: 238 \| Discount: 0 \| Pending Balance: 154550 \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `335787d3-3640-46e2-80a0-0cce318ea268` | FINE — Rent late-fine accumulation | 2026-11 | ₹500.00 | PENDING | Late fine accumulation - Rent (Nov 2026) for 10 days overdue (₹50/day) | System-generated cron pattern | **LEGITIMATE under current policy** | November Rent ₹5,000 is still PENDING/unpaid (displayed Rent ₹5,000.00, non-zero). Rent fine accrues under the 15-Dec-2026 fine due day: 10 days × ₹50 = ₹500 as of 25-Dec-2026. |
| `9271ca78-7eec-4ff0-b075-f8574f6a755a` | FINE — EB late-fine accumulation | 2026-12 | ₹20.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 2 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED STALE / INCORRECT — expected fine ₹0 under current policy** | November EB was paid 15-Dec-2026 at 12:00 IST, on the fine-master due day 15-Dec-2026, so expected days = 0 under current policy and expected EB fine = ₹0. Pending ₹20 labelled “2 days overdue” is stale. Policy caveat: the EB bill’s stored due date is 10-Dec-2026; if that date governs, EB would be 5 days late = ₹50, not ₹20. |

### Bhavadharani.g — regNo `159`, Room `B10` (SSM / POSTPAID)

- **Student:** Bhavadharani.g; **Student ID/regNo:** `159`; **Internal DB id:** `8e10836d-2438-4425-aa26-1411019375b1`; **Room:** `B10`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹360.00**, pending-row Total **₹360.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹5,800.00 | ₹0.00 | ₹0.00 | ₹5,800.00 | — | id `7c91f3ef-c420-46b4-97af-17ee4b5a712c`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | COMPLETED | ₹5,500.00 | ₹1,500.00 | ₹4,000.00 | ₹0.00 | 21-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹1,160.00 (not per-fine remaining); id `bd8f4699-fef9-44a3-b635-990f806a4ee8`; Room Rent for November 2026 \| Notes: cash \| Original Amount: 5500 \| Discount: 1500 \| Pending Balance: 1160 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹132.00 | ₹0.00 | ₹132.00 | ₹0.00 | 21-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹1,160.00 (not per-fine remaining); stored EB due 10-Dec-2026 17:17 IST; id `5030a068-7071-47dd-9ad7-bd2a629dbc0d`; EB Bill for 2026-11 \| Notes: cash \| Original Amount: 132 \| Discount: 0 \| Pending Balance: 1160 \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹5,000.00 | ₹0.00 | ₹5,000.00 | ₹0.00 | 11-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹6,432.00 (not per-fine remaining); id `2f68e2d5-1979-4839-8ab5-c7d3d32aca02`; Outstanding payment \| Original Amount: 5000 \| Discount: 0 \| Pending Balance: 6432 \| \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` | FINE — Rent late-fine accumulation | 2026-11 | ₹300.00 | PENDING | Late fine accumulation - Rent (Nov 2026) for 6 days overdue (₹50/day) | System-generated cron pattern | **LEGITIMATE under current policy** | November Rent was paid 21-Dec-2026, 6 days after the 15-Dec-2026 fine due day: 6 × ₹50 = ₹300. Rent discount was already applied (Original ₹5,500, Discount ₹1,500, net paid ₹4,000). |
| `2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` | FINE — EB late-fine accumulation | 2026-12 | ₹60.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 6 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB was paid 21-Dec-2026, 6 days after the fine-master due day 15-Dec-2026: 6 × ₹10 = ₹60. If the EB bill’s own stored due date 10-Dec-2026 governs, the amount would be 11 days × ₹10 = ₹110; lateness is present under either date rule. |

### Madhumitha.V — regNo `213`, Room `B3` (SSM / POSTPAID)

- **Student:** Madhumitha.V; **Student ID/regNo:** `213`; **Internal DB id:** `8f927274-9b8b-49cc-a299-cbfbdd056da3`; **Room:** `B3`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹70.00**, pending-row Total **₹70.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹104.00 | ₹0.00 | ₹104.00 | ₹0.00 | 22-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹4,070.00 (not per-fine remaining); stored EB due 10-Dec-2026 17:14 IST; id `fdb6add1-5574-44ab-a4c3-2a156ebe9642`; EB Bill for 2026-11 \| Original Amount: 104 \| Discount: 0 \| Pending Balance: 4070 \| |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `27cb1ff2-0e8a-4e52-b640-44c545aa502e` | FINE — EB late-fine accumulation | 2026-12 | ₹70.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 7 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB was paid 22-Dec-2026, 7 days after the fine-master due day 15-Dec-2026: 7 × ₹10 = ₹70. If the EB stored due date 10-Dec-2026 governs, the amount would be 12 × ₹10 = ₹120. Rent was manually removed by request; that does not affect the separate EB lateness. |

### Yuvasree.c — regNo `256`, Room `Dorm` (SSM / POSTPAID)

- **Student:** Yuvasree.c; **Student ID/regNo:** `256`; **Internal DB id:** `137a6076-45a9-4dee-a531-69a0709c4e98`; **Room:** `Dorm`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹20.00**, pending-row Total **₹20.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT | 2026-11 | COMPLETED | ₹6,000.00 | ₹0.00 | ₹6,000.00 | ₹0.00 | 15-Nov-2026 12:00 IST | receipt/desc Pending Balance metadata ₹164.00 (not per-fine remaining); id `62112ae7-6785-417e-9c8c-5614ba010954`; Room Rent for November 2026 \| Original Amount: 6000 \| Discount: 0 \| Pending Balance: 164 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹164.00 | ₹0.00 | ₹164.00 | ₹0.00 | 17-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 18:47 IST; id `9190f409-0ca4-451b-9e03-707ce75b5543`; EB Bill for 2026-11 \| Original Amount: 164 \| Discount: 0 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `c9103373-3f16-4094-80c9-1705fd038485` | Rent / 2026-11 | ₹0.00 | ₹0.00 | ₹0.00 | 15-Nov-2026 12:00 IST | Late fine accumulation - Rent (Nov 2026) for 2 days overdue (₹50/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 164 \| [PAY:OP-1797319981404-h3eg6tzb] |
| `0194f7b5-73f4-46b1-bf62-6cd2ade81a04` | EB / 2026-12 | ₹0.00 | ₹0.00 | ₹0.00 | 15-Nov-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 2 days overdue (₹10/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 164 \| [PAY:OP-1797319981404-h3eg6tzb] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `6d19aec1-e0bf-40ab-a7c6-61e04acc7405` | FINE — EB late-fine accumulation | 2026-12 | ₹20.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 2 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB was paid 17-Dec-2026, 2 days after the fine-master due day 15-Dec-2026: 2 × ₹10 = ₹20. If the EB stored due date 10-Dec-2026 governs, the amount would be 7 × ₹10 = ₹70. |

### Hridika KP — regNo `286`, Room `C10` (JKKM / PREPAID)

- **Student:** Hridika KP; **Student ID/regNo:** `286`; **Internal DB id:** `d5ed81f1-cc35-4572-92a5-fa1f14f675df`; **Room:** `C10`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹204.00**, Fine **₹200.00**, pending-row Total **₹404.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | PENDING | ₹204.00 | ₹0.00 | ₹0.00 | ₹204.00 | — | stored EB due 10-Dec-2026 17:54 IST; id `94c0d3a0-3108-4909-9b1e-8e7586f33393`; EB Bill for 2026-11 |
| RENT | 2026-12 | COMPLETED | ₹7,500.00 | ₹0.00 | ₹7,500.00 | ₹0.00 | 17-Sep-2026 12:00 IST | receipt/desc Pending Balance metadata ₹204.00 (not per-fine remaining); id `ddaf5f91-8656-4063-97fa-1e432daeadd0`; Room Rent for December 2026 \| Original Amount: 7500 \| Discount: 0 \| Pending Balance: 204 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `3de6d894-40d7-4323-b38f-8e94a5ce9b09` | Rent / 2026-12 | ₹0.00 | ₹0.00 | ₹0.00 | 17-Sep-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 19 days overdue (₹50/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 204 \| [PAY:OP-1798131510533-jsnjtxwc] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `9b11d735-12b3-492a-9caa-2c82aaa35f44` | FINE — EB late-fine accumulation | 2026-12 | ₹200.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 20 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB bill of ₹204 is still PENDING/unpaid (displayed EB ₹204.00, non-zero). EB fine accrues under the 05-Dec-2026 college fine due day: 20 days × ₹10 = ₹200 as of 25-Dec-2026. If the EB stored due date 10-Dec-2026 governs, the accrued amount would be ₹150. Not invalid merely because Rent displays ₹0. |

### Amrutha Sumesh — regNo `287`, Room `A9` (JKKM / PREPAID)

- **Student:** Amrutha Sumesh; **Student ID/regNo:** `287`; **Internal DB id:** `0dbe7537-b35a-47f9-97d7-a7ac8400fec6`; **Room:** `A9`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹282.03**, pending-row Total **₹282.03** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹290.00 | ₹272.62 | ₹17.38 | ₹0.00 | 10-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 16:16 IST; id `62aaf15e-8409-4379-b4df-522fb1dc4d5b`; EB Bill for 2026-11 \| Notes: ALREADY PAID 17/9 \| Original Amount: 290 \| Discount: 272.62 \| Pending Balance: 0 \| |
| RENT | 2026-12 | COMPLETED | ₹4,250.00 | ₹3,995.35 | ₹254.65 | ₹0.00 | 10-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `3a26e30a-34ec-4704-9790-ae2b3f5cc299`; Room Rent for 2026-12 \| Notes: ALREADY PAID 17/9 \| Original Amount: 4250 \| Discount: 3995.35 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `8d6c4eb4-d45a-4396-97a4-a0f8120a8055` | Rent / 2026-12 | ₹250.00 | ₹235.02 | ₹14.98 | 10-Dec-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 5 days overdue (₹50/day) \| Notes: ALREADY PAID 17/9 \| Original Amount: 250 \| Discount: 235.02 \| Pending Balance: 0 \| [PAY:OP-1796887747930-293jj6za] |
| `687a8aba-89d4-40ca-826b-53a8aa3cde19` | EB / 2026-12 | ₹50.00 | ₹47.01 | ₹2.99 | 10-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) \| Notes: ALREADY PAID 17/9 \| Original Amount: 50 \| Discount: 47.01 \| Pending Balance: 0 \| [PAY:OP-1796887747930-293jj6za] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `8ca3b6e4-03f1-4be8-af39-c396339e6a47` | FINE — EB late-fine accumulation | 2026-12 | ₹47.01 | PENDING | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed EB fine 687a8aba-89d4-40ca-826b-53a8aa3cde19 already paid ₹2.99 against Original ₹50 with Discount ₹47.01 (gross settled ₹50). Cron credits only net amount ₹2.99 and recreates ₹47.01. |
| `408dc796-5cb6-4e21-bb07-50605020630b` | FINE — Rent late-fine accumulation | 2026-12 | ₹235.02 | PENDING | Late fine accumulation - Rent (Dec 2026) for 5 days overdue (₹50/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed Rent fine 8d6c4eb4-d45a-4396-97a4-a0f8120a8055 already paid ₹14.98 against Original ₹250 with Discount ₹235.02 (gross settled ₹250). Cron credits only net amount ₹14.98 and recreates ₹235.02. |

### Sana Fathima — regNo `290`, Room `C7` (JKKM / PREPAID)

- **Student:** Sana Fathima; **Student ID/regNo:** `290`; **Internal DB id:** `f010aa1b-399e-4e0c-a748-857a354bd206`; **Room:** `C7`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹262.00**, Fine **₹200.00**, pending-row Total **₹462.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | PENDING | ₹262.00 | ₹0.00 | ₹0.00 | ₹262.00 | — | stored EB due 10-Dec-2026 17:30 IST; id `1ee40301-68f0-4c83-b226-fd9c7f6aa3e1`; EB Bill for 2026-11 |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `72f803e9-56fa-4c5a-b883-25189e87c887` | FINE — EB late-fine accumulation | 2026-12 | ₹200.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 20 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB bill of ₹262 is still PENDING/unpaid (displayed EB ₹262.00, non-zero). EB fine accrues under the 05-Dec-2026 fine due day: 20 days × ₹10 = ₹200 as of 25-Dec-2026. If the EB stored due date 10-Dec-2026 governs, accrued amount would be ₹150. Not invalid merely because Rent displays ₹0. |

### Aleena Shibu — regNo `292`, Room `A9` (JKKM / PREPAID)

- **Student:** Aleena Shibu; **Student ID/regNo:** `292`; **Internal DB id:** `a850f22a-f0af-48a3-8a1e-8240479c11cd`; **Room:** `A9`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹11.61**, pending-row Total **₹11.61** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹470.00 | ₹22.74 | ₹447.26 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 16:17 IST; id `9e253d0e-42f6-4a5c-99ec-6a5aa1bc7082`; EB Bill for 2026-11 \| Notes: Fine Discount \| Original Amount: 470 \| Discount: 22.74 \| Pending Balance: 0 \| |
| RENT | 2026-12 | COMPLETED | ₹4,250.00 | ₹205.65 | ₹4,044.35 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `b5af0cb0-e81a-49d4-9be0-2d02975a76a4`; Room Rent for 2026-12 \| Notes: Fine Discount \| Original Amount: 4250 \| Discount: 205.65 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `fec539c4-3a27-4a97-8261-930795e39e6b` | Rent / 2026-12 | ₹200.00 | ₹9.68 | ₹190.32 | 09-Dec-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) \| Notes: Fine Discount \| Original Amount: 200 \| Discount: 9.68 \| Pending Balance: 0 \| [PAY:OP-1796815564638-kgx4dvl6] |
| `1066099d-39fd-4494-a1ff-b157224302db` | EB / 2026-12 | ₹40.00 | ₹1.93 | ₹38.07 | 09-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) \| Notes: Fine Discount \| Original Amount: 40 \| Discount: 1.93 \| Pending Balance: 0 \| [PAY:OP-1796815564638-kgx4dvl6] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `571c9b61-5d9b-423b-8f3c-c851da95f2b8` | FINE — EB late-fine accumulation | 2026-12 | ₹1.93 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed EB fine 1066099d-39fd-4494-a1ff-b157224302db already paid ₹38.07 against Original ₹40 with Discount ₹1.93 (gross settled ₹40). Cron credits only net amount ₹38.07 and recreates ₹1.93. |
| `5c1bc5f7-a31b-4d4b-b274-bfb9cdc2a2fd` | FINE — Rent late-fine accumulation | 2026-12 | ₹9.68 | PENDING | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed Rent fine fec539c4-3a27-4a97-8261-930795e39e6b already paid ₹190.32 against Original ₹200 with Discount ₹9.68 (gross settled ₹200). Cron credits only net amount ₹190.32 and recreates ₹9.68. |

### Niveditha N — regNo `304`, Room `C12` (JKKM / PREPAID)

- **Student:** Niveditha N; **Student ID/regNo:** `304`; **Internal DB id:** `6e0caa48-cfee-43a4-b209-72675ac70d7c`; **Room:** `C12`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹65.62**, pending-row Total **₹65.62** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹101.00 | ₹0.00 | ₹101.00 | ₹0.00 | 10-Dec-2026 12:00 IST | stored EB due 10-Dec-2026 17:55 IST; id `58fe4faa-b854-4744-865b-dfd8594f617c`; EB Bill for 2026-11 |
| RENT | 2026-12 | COMPLETED | ₹3,750.00 | ₹234.38 | ₹3,515.62 | ₹0.00 | 10-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `12b91717-d325-4d10-974f-bfbcb90ba508`; Room Rent for 2026-12 \| Original Amount: 3750 \| Discount: 234.38 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `96bb13f4-bfe1-4708-a672-ba7b0ca4768a` | Rent / 2026-12 | ₹250.00 | ₹15.62 | ₹234.38 | 10-Dec-2026 12:00 IST | Late fine accumulation - Rent (Dec 2026) for 5 days overdue (₹50/day) \| Original Amount: 250 \| Discount: 15.62 \| Pending Balance: 0 \| [PAY:OP-1796915023358-10x77fdy] |

**Manual / non-system Fine deletion and recreation evidence:**

| Deleted Fine ID | Type / month | Amount ₹ | Created (IST) | Deleted (IST) | Deleted by | Description |
|---|---|---:|---|---|---|---|
| `ba76bc40-1a66-49b0-9dd9-f8e89b922139` | EB / 2026-12 | ₹50.00 | 06-Dec-2026 00:00 IST | 10-Dec-2026 18:41 IST | `ADMIN_REMOVE_EB_FINE_DEC_2026` | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `13c92c12-7d1d-4b33-958f-e97e2ae9ede7` | FINE — EB late-fine accumulation | 2026-12 | ₹50.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) | System-generated cron row (recreated after prior deletion) | **POTENTIALLY INCORRECT / UNCERTAIN (EB due-date policy + manual deletion recreated; likely false)** | EB paid 10-Dec-2026 at 12:00 IST, before the EB bill’s stored due date 10-Dec-2026 17:55 IST. Pending ₹50 exists only under the 05-Dec fine-master day (5 × ₹10). Admin deleted the earlier ₹50 EB fine on 10-Dec-2026 with reason ADMIN_REMOVE_EB_FINE_DEC_2026; the cron recreated ₹50 on 10-Dec 18:30 UTC (11-Dec 00:00 IST). |
| `fc10da43-291f-4e74-bae2-9ffdac803eab` | FINE — Rent late-fine accumulation | 2026-12 | ₹15.62 | PENDING | Late fine accumulation - Rent (Dec 2026) for 5 days overdue (₹50/day) | System-generated cron row (recreated after prior deletion) | **VERIFIED INCORRECT — discount residual recreated** | Completed Rent fine 96bb13f4-bfe1-4708-a672-ba7b0ca4768a already paid ₹234.38 against Original ₹250 with Discount ₹15.62 (gross settled ₹250). Cron credits only net ₹234.38 and recreates ₹15.62. |

### Anusuya.R — regNo `HST-2026-015`, Room `D7` (SSM / POSTPAID)

- **Student:** Anusuya.R; **Student ID/regNo:** `HST-2026-015`; **Internal DB id:** `8aa7cab4-bcd8-4fce-9fba-5af9ad913907`; **Room:** `D7`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹70.00**, pending-row Total **₹70.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹8,178.00 | ₹0.00 | ₹0.00 | ₹8,178.00 | — | id `c73f308e-d618-40d6-8bc4-2e60ae2a01c3`; Outstanding Balance (October 2026 Import - PENDING) |
| RENT | 2026-11 | COMPLETED | ₹5,000.00 | ₹3,000.00 | ₹2,000.00 | ₹0.00 | 15-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); id `66e2bc7e-a088-4b48-91e9-75dd82526e6f`; Room Rent for November 2026 \| Notes: 10/12 2000 college 15/12 3000 already paid adjustment only \| Original Amount: 5000 \| Discount: 3000 \| Pending Bal |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹178.00 | ₹178.00 | ₹0.00 | ₹0.00 | 22-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹5,420.00 (not per-fine remaining); stored EB due 16-Dec-2026 18:26 IST; id `c7f2f16d-2a93-415b-84b1-6566125a7d5b`; EB Bill for 2026-11 \| Original Amount: 178 \| Discount: 178 \| Pending Balance: 5420 \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹5,000.00 | ₹0.00 | ₹5,000.00 | ₹0.00 | 08-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹8,728.00 (not per-fine remaining); id `00eaa310-a418-4014-babe-9a569be3b56e`; Outstanding payment \| Original Amount: 5000 \| Discount: 0 \| Pending Balance: 8728 \| \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹3,178.00 | ₹0.00 | ₹3,178.00 | ₹0.00 | 22-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹5,420.00 (not per-fine remaining); id `6b01335c-0d18-4853-b4f9-234284e060b5`; Outstanding payment \| Original Amount: 3550 \| Discount: 372 \| Pending Balance: 5420 \| \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `1253244f-5e4e-4814-b63e-0ff8e161ed7b` | EB / 2026-12 | ₹0.00 | ₹0.00 | ₹0.00 | 15-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 7 days overdue (₹10/day) \| Notes: 10/12 2000 college 15/12 3000 already paid adjustment only \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 0 \| [PAY:OP-1798095888579-esmytuxo] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` | FINE — EB late-fine accumulation | 2026-12 | ₹70.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 7 days overdue (₹10/day) | System-generated cron pattern | **POTENTIALLY INCORRECT / NEEDS MANAGER REVIEW (zero-net discounted EB + due-date policy; likely false)** | November EB bill was completed 22-Dec-2026 with Original ₹178 and full Discount ₹178, net ₹0 (effective payable ₹0). A completed ₹0 EB fine 1253244f-5e4e-4814-b63e-0ff8e161ed7b also exists for the same period. Cron does not treat the zero-net EB bill as settled and calculates 7 days × ₹10 = ₹70 from the 15-Dec fine day. Stored EB due date is 16-Dec-2026; using it gives 6 days = ₹60. Business rule on fining fully discounted/zero-net EB must be confirmed. |

### V.Nandhini — regNo `HST-2026-036`, Room `E2` (SSM / POSTPAID)

- **Student:** V.Nandhini; **Student ID/regNo:** `HST-2026-036`; **Internal DB id:** `0cdf4cea-dee5-430a-a931-eb80ea3fe174`; **Room:** `E2`; **College / cycle:** SSM / POSTPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹50.00**, pending-row Total **₹50.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| OUTSTANDING (Outstanding adjustment — Other on Fees page) | 2026-10 | PENDING | ₹800.00 | ₹0.00 | ₹0.00 | ₹800.00 | — | id `f41fb6a6-c80c-4c04-a894-6ca263bd40eb`; Outstanding Balance (October 2026 Import - SSM NEW Aug-Oct) |
| RENT | 2026-11 | COMPLETED | ₹6,000.00 | ₹0.00 | ₹6,000.00 | ₹0.00 | 24-Sep-2026 12:00 IST | receipt/desc Pending Balance metadata ₹968.00 (not per-fine remaining); id `4cd2cd85-1fb6-410b-b0ad-d2e655b94e51`; Room Rent for November 2026 \| Original Amount: 6000 \| Discount: 0 \| Pending Balance: 968 \| |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹168.00 | ₹0.00 | ₹168.00 | ₹0.00 | 20-Dec-2026 14:22 IST | stored EB due 10-Dec-2026 18:38 IST; id `4fcd3243-af25-423c-962f-d29fda495721`; EB Bill for 2026-11 \| Ref: Razorpay pay_UEF24MBwcfZyTk |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹800.00 | ₹0.00 | ₹800.00 | ₹0.00 | 20-Dec-2026 14:22 IST | id `d6f9150a-e64e-4268-bcb5-498d55edbb80`; Outstanding payment \| Ref: Razorpay pay_UEF24MBwcfZyTk \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `e19a1df6-6503-46a3-9145-7857267a5e68` | Rent / 2026-11 | ₹0.00 | ₹0.00 | ₹0.00 | 24-Sep-2026 12:00 IST | Late fine accumulation - Rent (Nov 2026) for 5 days overdue (₹50/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 968 \| [PAY:OP-1797628877331-llrnicab] |
| `57ba4f7f-d177-442f-bed1-1adb91cc8f32` | EB / 2026-12 | ₹0.00 | ₹0.00 | ₹0.00 | 24-Sep-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) \| Original Amount: 0 \| Discount: 0 \| Pending Balance: 968 \| [PAY:OP-1797628877331-llrnicab] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` | FINE — EB late-fine accumulation | 2026-12 | ₹50.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 5 days overdue (₹10/day) | System-generated cron pattern | **LEGITIMATE under current policy (EB amount policy-dependent)** | November EB was paid 20-Dec-2026, 5 days after the fine-master due day 15-Dec-2026: 5 × ₹10 = ₹50. If the EB stored due date 10-Dec-2026 governs, the amount would be 10 × ₹10 = ₹100. Lateness is present under either rule. |

### E.Kavitha — regNo `HST-2026-041`, Room `E3` (JKKN / PREPAID)

- **Student:** E.Kavitha; **Student ID/regNo:** `HST-2026-041`; **Internal DB id:** `3297716c-d3b7-4459-9f7f-e0d6b90df8c1`; **Room:** `E3`; **College / cycle:** JKKN / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹240.00**, pending-row Total **₹240.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| RENT (Outstanding adjustment — Other on Fees page) | 2026-12 | PENDING | ₹2,000.00 | ₹0.00 | ₹0.00 | ₹2,000.00 | — | id `8c606848-15c6-4b06-96bf-68658f4d83ab`; Outstanding Balance (adjusted from fees sheet) |
| RENT | 2026-12 | COMPLETED | ₹8,500.00 | ₹0.00 | ₹8,500.00 | ₹0.00 | 09-Dec-2026 20:11 IST | id `08dad949-1282-4aa5-a87a-8e934b561ed6`; Room Rent for 2026-12 \| Ref: Razorpay pay_U9z74ttuEvWxpL |
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹199.00 | ₹0.00 | ₹199.00 | ₹0.00 | 09-Dec-2026 20:11 IST | stored EB due 10-Dec-2026 18:38 IST; id `e4f2612f-575e-4fe0-a47f-347cd0c97f13`; EB Bill for 2026-11 \| Ref: Razorpay pay_U9z74ttuEvWxpL |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹199.00 | ₹0.00 | ₹199.00 | ₹0.00 | 07-Dec-2026 18:44 IST | id `1465693a-21f5-4fdc-9f88-ab5b5d437315`; Outstanding payment \| Ref: Razorpay pay_U9AYDBaUhQXMaJ \| |
| OUTSTANDING PAYMENT (receipt — not a Rent/EB display balance) | 2026-12 | COMPLETED | ₹1,801.00 | ₹0.00 | ₹1,801.00 | ₹0.00 | 09-Dec-2026 20:11 IST | id `42fc5087-70d2-40c3-8a7d-d468597256a9`; Outstanding payment \| Ref: Razorpay pay_U9z74ttuEvWxpL \| |

**Manual / non-system Fine deletion and recreation evidence:**

| Deleted Fine ID | Type / month | Amount ₹ | Created (IST) | Deleted (IST) | Deleted by | Description |
|---|---|---:|---|---|---|---|
| `1f7b106f-e746-47e6-8be8-81be0d189536` | Rent / 2026-12 | ₹200.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:40 IST | `ADMIN_MANUAL_FINE_REMOVAL` | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) |
| `ad6d16f6-986f-470a-b835-d5ccee6313f1` | EB / 2026-12 | ₹40.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:40 IST | `ADMIN_MANUAL_FINE_REMOVAL` | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `2bfde241-2822-45f2-9a9f-9ea8804f1593` | FINE — EB late-fine accumulation | 2026-12 | ₹40.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron row (recreated after prior deletion) | **POTENTIALLY INCORRECT / UNCERTAIN (EB due-date policy + manual deletion recreated; likely false)** | November EB was paid 09-Dec-2026 at 20:11 IST, before the EB bill’s stored due date 10-Dec-2026. Pending ₹40 exists only under the 05-Dec fine-master day (4 × ₹10). Earlier ₹40 EB fine ad6d16f6-986f-470a-b835-d5ccee6313f1 was manually deleted 09-Dec-2026 (ADMIN_MANUAL_FINE_REMOVAL) and ₹40 was recreated 09-Dec 18:30 UTC. |
| `a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` | FINE — Rent late-fine accumulation | 2026-12 | ₹200.00 | PENDING | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) | System-generated cron row (recreated after prior deletion) | **LEGITIMATE under current policy (manual deletion recreated a consistent amount)** | December Rent was paid 09-Dec-2026, 4 days after the 05-Dec-2026 fine due day: 4 × ₹50 = ₹200. Outstanding receipts (₹199 + ₹1,801 = ₹2,000) match the December outstanding adjustment and provide a 09-Dec cut-off, so the amount equals the actual late-Rent period. Earlier ₹200 Rent fine 1f7b106f-e746-47e6-8be8-81be0d189536 was manually deleted 09-Dec-2026 (ADMIN_MANUAL_FINE_REMOVAL) and recreated. |

### BENSIYA MATHAI — regNo `HST-2026-061`, Room `C10` (JKKM / PREPAID)

- **Student:** BENSIYA MATHAI; **Student ID/regNo:** `HST-2026-061`; **Internal DB id:** `f43046bb-b4ee-409c-ab70-2efa50b8806d`; **Room:** `C10`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹21.98**, pending-row Total **₹21.98** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹182.00 | ₹100.02 | ₹81.98 | ₹0.00 | 09-Dec-2026 12:00 IST | receipt/desc Pending Balance metadata ₹0.00 (not per-fine remaining); stored EB due 10-Dec-2026 17:21 IST; id `67706410-7983-4831-9171-73df835b7226`; EB Bill for 2026-11 \| Notes: she stayed only 15 days so reduction for eb \| Original Amount: 182 \| Discount: 100.02 \| Pending Balance: 0 \| |

**Completed Fine evidence (active, non-deleted):**

| Fine ID | Type / month | Original ₹ | Discount ₹ | Paid / net ₹ | Paid date (IST) | Description |
|---|---|---:|---:|---:|---|---|
| `64237aab-9317-4436-8bbb-be06148bd63f` | EB / 2026-12 | ₹40.00 | ₹21.98 | ₹18.02 | 09-Dec-2026 12:00 IST | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) \| Notes: she stayed only 15 days so reduction for eb \| Original Amount: 40 \| Discount: 21.98 \| Pending Balance: 0 \| [PAY:OP-1796816111025-10m1fpz9] |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `71c06417-a1cb-4f7d-a787-8f28f1f8188e` | FINE — EB late-fine accumulation | 2026-12 | ₹21.98 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron pattern | **VERIFIED INCORRECT — discount residual recreated** | Completed EB fine 64237aab-9317-4436-8bbb-be06148bd63f already paid ₹18.02 against Original ₹40 with Discount ₹21.98 (gross settled ₹40). Cron credits only net ₹18.02 and recreates ₹21.98. |

### JEBA JENITA PEARLIN K J — regNo `HST-2026-063`, Room `C5` (JKKM / PREPAID)

- **Student:** JEBA JENITA PEARLIN K J; **Student ID/regNo:** `HST-2026-063`; **Internal DB id:** `1d5419a2-e25c-4f68-9abb-339dd29c3bca`; **Room:** `C5`; **College / cycle:** JKKM / PREPAID.
- **Fees-page displayed pending columns:** Rent **₹0.00**, EB **₹0.00**, Fine **₹40.00**, pending-row Total **₹40.00** (outstanding/imported balances shown separately by the Fees page are excluded from Rent/EB/Fine columns).
- **Section membership:** Section A, Section B and Section C.

**Rent / EB / outstanding basis (active rows relevant to the displayed cycle and fine):**

| Type | Resolved billing month | Status | Original ₹ | Discount ₹ | Paid / net ₹ | Effective remaining ₹ | Paid date (IST) | Transaction ID / notes |
|---|---|---|---:|---:|---:|---:|---|---|
| EB BILL (Nov EB bill; fine period Dec 2026) | 2026-11 | COMPLETED | ₹170.00 | ₹0.00 | ₹170.00 | ₹0.00 | 09-Dec-2026 18:16 IST | stored EB due 10-Dec-2026 17:22 IST; id `b970bea8-e376-4877-af72-cb79e8829da5`; EB Bill for 2026-11 \| Ref: Razorpay pay_U9x9UWZT7K2Q5M |

**Manual / non-system Fine deletion and recreation evidence:**

| Deleted Fine ID | Type / month | Amount ₹ | Created (IST) | Deleted (IST) | Deleted by | Description |
|---|---|---:|---|---|---|---|
| `1edf3e36-bd9a-4501-ab5c-8dd406f52516` | Rent / 2026-12 | ₹200.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:18 IST | `ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL` | Late fine accumulation - Rent (Dec 2026) for 4 days overdue (₹50/day) |
| `f0a390c4-0196-4c8b-a422-e235ca3ea886` | EB / 2026-12 | ₹40.00 | 06-Dec-2026 00:00 IST | 09-Dec-2026 17:18 IST | `ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL` | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) |

**Pending Fine records and classification:**

| Fine Record ID | Category / Type | Fine month | Amount ₹ | Status | Description | Source | Classification | Exact reason payable / assessment |
|---|---|---|---:|---|---|---|---|---|
| `fb9e42d0-8f87-489c-b995-af9aab67cb10` | FINE — EB late-fine accumulation | 2026-12 | ₹40.00 | PENDING | Late fine accumulation - EB (Dec 2026) for 4 days overdue (₹10/day) | System-generated cron row (recreated after prior deletion) | **POTENTIALLY INCORRECT / UNCERTAIN (EB due-date policy + manual deletion; likely false)** | November EB was paid 09-Dec-2026 at 18:16 IST, before the EB bill’s stored due date 10-Dec-2026 17:22 IST. Pending ₹40 exists only under the 05-Dec fine-master day (4 × ₹10). Admin had deleted the December Rent row (₹7,500) and both Dec fines (₹200 Rent, ₹40 EB) on 09-Dec-2026 under ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL; the EB ₹40 was recreated by cron while the Rent fine was not. |


## 8. SQL queries and read-only evidence trail

All queries were executed against production `"VSR-HMS"` with PostgreSQL forced read-only mode: `sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on' psql -d "VSR-HMS" -X ...`. Only `SELECT`/`WITH` data exports were run; no API call was made.

```sql
-- 1) Read-only snapshots exported on 25-Dec-2026 to /tmp/opencode/prod_cleanup_*.json
SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
FROM (SELECT * FROM "FeeTransaction" ORDER BY "studentId", "createdAt", id) t;

SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
FROM (SELECT * FROM "Student" ORDER BY id) t;

SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
FROM (SELECT * FROM "College" ORDER BY id) t;

SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json)
FROM (SELECT * FROM "FineWaiver" ORDER BY "studentId", "billingMonth", "feeType") t;

-- 2) Pending FINE verification (all rows are active/deletedAt IS NULL)
SELECT s."regNo", s.name, s."roomNo", ft.id, ft."transactionType", ft.amount,
       ft.status, ft."billingMonth", ft."dueDate", ft."paidDate", ft."createdAt",
       ft."deletedAt", ft."deletedBy", ft.description
FROM "FeeTransaction" ft
JOIN "Student" s ON s.id = ft."studentId"
WHERE UPPER(ft."transactionType") = 'FINE'
  AND ft.status = 'PENDING'
  AND ft."deletedAt" IS NULL
ORDER BY s."regNo", ft."billingMonth", ft.id;

-- 3) Underlying Rent/EB/outstanding/payment rows for a student (run per affected student)
SELECT ft.id, ft."transactionType", ft.status, ft.amount, ft."billingMonth",
       ft."dueDate", ft."paidDate", ft."createdAt", ft."deletedAt", ft."deletedBy", ft.description
FROM "FeeTransaction" ft
WHERE ft."studentId" = '<student internal id>'
ORDER BY ft."createdAt", ft.id;

-- 4) Manual/non-system deleted Fine rows (audit evidence)
SELECT s."regNo", ft.id, ft."transactionType", ft.amount, ft."billingMonth",
       ft."createdAt", ft."deletedAt", ft."deletedBy", ft.description
FROM "FeeTransaction" ft
JOIN "Student" s ON s.id = ft."studentId"
WHERE UPPER(ft."transactionType") = 'FINE'
  AND ft."deletedAt" IS NOT NULL
  AND COALESCE(ft."deletedBy", '') NOT IN (
    'SYSTEM_DEC_FRESH_START_CURRENT_PENDING_RESET',
    'SYSTEM_OUTSTANDING_CURRENT_PENDING_RESET'
  )
ORDER BY s."regNo", ft."deletedAt";

-- 5) Waiver check
SELECT w.*, s."regNo", s.name
FROM "FineWaiver" w
JOIN "Student" s ON s.id = w."studentId"
ORDER BY s."regNo", w."billingMonth", w."feeType";
```

**Analysis scripts used (local, `/tmp/opencode/`):** `zeros_fines_analysis.py` (Fees-page replication), `summary_sections.py` (section/type totals), `build_case_data.py` (per-student evidence), `generate_report.py` (this document). All inputs came from read-only JSON snapshots; counts were cross-checked against the database baseline (161 active pending FINE rows across 86 students, ₹45,372.52 total; the 22 affected students hold 34 of those rows, ₹4,472.52).

## 9. Manager decisions / clarification items before any cleanup

1. **EB due-date policy (unresolved):** decide whether the EB bill’s own stored due date (typically 10-Dec-2026, sometimes 16-Dec-2026) or the college FineMaster day (05-Dec or 15-Dec) governs EB fines. This affects 5 uncertain EB records (₹190) and changes amounts for several legitimate EB fines (e.g. ₹60 vs ₹110, ₹10 vs ₹60, ₹70 vs ₹120, ₹20 vs ₹70, ₹50 vs ₹100, ₹100 vs ₹150, ₹200 vs ₹150).
2. **Discount settlement credit:** confirm that full/partial Fine discounts recorded in completed Fine receipts (`Original Amount` − `Discount` = gross settled) should permanently credit the Fine. If confirmed, the 10 discount-residual/full-discount records (₹612.52) are verified incorrect; no auto-delete/update was performed here.
3. **Zero-net discounted EB bills:** confirm whether a fully discounted EB bill (Anusuya.R ₹178 → ₹0) should waive/stop its EB fine. Pending ₹70 is classified uncertain/likely false pending this decision.
4. **Sneka.S Rent ₹1,000:** decide whether to remove the entire outstanding-allocation-driven ₹1,000 or retain a smaller ₹200 component for the actual late December Rent paid 09-Dec vs 05-Dec due day. The ₹800 excess above 4 late days is confirmed caused by the outstanding row being treated as rent and payments being allocated to the older ₹10,000 ADVANCE.
5. **Manual deletion intent:** confirm whether admin deletions such as `ADMIN_REMOVE_EB_FINE_DEC_2026`, `ADMIN_MANUAL_FINE_REMOVAL` and `ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL` were temporary removals or intended permanent waivers. Pending Fines were recreated by cron for Niveditha.N, Sneka.S, E.Kavitha and JEBA JENITA PEARLIN K J; no FineWaiver row was written. Do not convert historical deletions into waivers without approval.
6. **Cleanup safety:** this report is investigative only. Before any correction, take/verify a fresh backup, obtain manager approval on the above policies, and verify the exact Fine record IDs against production immediately before any approved action.

---

## 10. Student Portal Razorpay Fine Investigation (Case A vs Case B)

**Investigation mode:** Read-only code and report analysis. No source code, database records, cron jobs, or PM2 services were modified.

### 10.1 Due Date Discrepancy (`10-Dec-2026` vs `15-Dec-2026`)

- **Source of `10-Dec-2026` (`EB_BILL.dueDate`):**
  In `backend/src/eb-bills/eb-bills.service.ts` (`create()`, line 130), `EB_BILL` `FeeTransaction` rows are created with `billingMonth: undefined` (`NULL` in DB) and:
  ```ts
  dueDate: new Date(new Date().setDate(new Date().getDate() + 7))
  ```
  For V.Nandhini (`4fcd3243-af25-423c-962f-d29fda495721`), the November EB bill was generated on `03-Dec-2026 18:38 IST`, producing stored `dueDate = 10-Dec-2026 18:38 IST`. `ReceiptModal.tsx` (`lines 120–122`) renders `detailFee.dueDate` directly, which is why the receipt displays `Due Date: 10/12/2026`.
- **Source of `15-Dec-2026` (Fine calculation due date):**
  Both `FineCronService.applyStudentFines()` (`fine-cron.service.ts`, line 191) and `FeesService.previewFine()` (`fees.service.ts`, lines 1020–1022) delegate to `getFinePeriods()` in `backend/src/common/fine-due-date.ts` (`lines 136–180`):
  1. `resolveDueMonth()` (`lines 109–134`) sees `fee.billingMonth` is `NULL`, so it reads `fee.dueDate` (`10-Dec-2026`) **only** to determine `{ year: 2026, monthIndex: 11 }` (December 2026).
  2. `getFinePeriods()` (`line 158`) then computes the actual due date via `getMonthlyDueDate(day, year, monthIndex)` using `day = getFineDueDay(config.collegeDueDate)`. For SSM (`POSTPAID`), `College.dueDate` day is **`15`**, yielding **`15-Dec-2026`**.
  - **Result:** Both `previewFine()` and `FineCronService` use **`15-Dec-2026`**, ignoring the `10`th day stored on `EB_BILL.dueDate`.

### 10.2 Evidence & Timestamps Available for Case A (V.Nandhini, `SEASIND26324` / `HST-2026-036`)

From Section 7 of this report (read-only production export on `25-Dec-2026`):
- **EB Bill (`4fcd3243-af25-423c-962f-d29fda495721`):** `COMPLETED`, `₹168.00`, stored `dueDate = 10-Dec-2026 18:38 IST`, **`paidDate = 20-Dec-2026 14:22 IST`**, `Ref: Razorpay pay_UEF24MBwcfZyTk`.
- **Outstanding Payment (`d6f9150a-e64e-4268-bcb5-498d55edbb80`):** `COMPLETED`, `₹800.00`, **`paidDate = 20-Dec-2026 14:22 IST`**, `Ref: Razorpay pay_UEF24MBwcfZyTk` (total Razorpay receipt = `₹968.00`).
- **Prior Completed Fine (`57ba4f7f-d177-442f-bed1-1adb91cc8f32`):** `COMPLETED`, `EB / 2026-12`, `amount: ₹0.00`, `paidDate = 24-Sep-2026 12:00 IST`, `Pending Balance: 968 | [PAY:OP-1797628877331-llrnicab]`.
- **Current Pending Fine (`efa63cdc-ead3-42a6-b6c2-99b741b2aaef`):** `PENDING`, `EB / 2026-12`, `₹50.00` (`5 days overdue` × `₹10/day`: `15-Dec-2026` → `20-Dec-2026`).

### 10.3 Root Cause Trace (Why Case B Included Fines, While Case A Did Not)

1. **`StudentPortal.tsx` (`lines 214–226`):** `feesToPay` is built strictly from `student.transactions` matching `isCurrentCycleFee()` (existing `PENDING` rows) plus `historicalOutstanding.invoices`.
2. **`CollectPaymentModal.tsx` (`lines 290–390`, `1177–1194`):** `previewFine()` returns `fineQuote`, which updates amounts only on **existing** `PENDING` `FINE` rows in `itemsToPay`. When no `PENDING` `FINE` row exists in `itemsToPay`, `activeItemsToPay` and `createRazorpayOrder()` only receive the parent `EB_BILL` / `RENT` IDs.
3. **`RazorpayPaymentService.createOrder()` & `applyCapturedPayment()`:** Only process `FeeTransaction` IDs in `dto.feeItems` (plus `outstandingAmount` and `__UPCOMING_RENT__`).
4. **Difference between Case A and Case B:**
   - **Case B:** `PENDING` `RENT FINE` (`₹500`) and `EB FINE` (`₹100`) rows already existed in `FeeTransaction` at checkout time, so `StudentPortal.tsx` → `CollectPaymentModal.tsx` → `createRazorpayOrder()` included all 4 rows (`₹6,792`).
   - **Case A:** No `PENDING` `EB FINE` row existed in `FeeTransaction` when V.Nandhini checked out on `20-Dec-2026 14:22 IST`, so Razorpay charged only `EB ₹168 + Outstanding ₹800 = ₹968`, and `FineCronService` created `efa63cdc` (`₹50`) afterward.

### 10.4 Remaining Uncertainties (Require Direct Production VPS Read-Only Access)

Because this local Windows workspace has no SSH key / direct connection to the production VPS (`VSR-HMS`) or its PM2 logs, the following timestamps could **not** be directly observed and require a read-only check on the VPS:
1. Exact `createdAt` and `updatedAt` of `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` (`EB FINE ₹50`) and `4fcd3243-af25-423c-962f-d29fda495721` (`EB_BILL ₹168`).
2. Exact `RazorpayOrder` row (`createdAt`, `feeItems`, `amountPaise`, `status`) for `pay_UEF24MBwcfZyTk`.
3. Exact PM2 log timestamps for `FineCronService` (`handleDailyFines`) before and after `20-Dec-2026 14:22 IST` (to confirm why `efa63cdc` did not exist at `14:22 IST` on `20-Dec-2026`).

### 10.5 Final Production Timestamp Verification Status (Read-Only)

- **Status:** **UNVERIFIED (Production VPS / DB access unavailable from local Windows workspace)** — `C:\Users\Administrator\.ssh` contains no SSH key or `config` file and `backend/.env` points only to local `VSR-HMS-local`. No timestamps were guessed or extrapolated.
- **Unverified items for V.Nandhini (`SEASIND26324` / `pay_UEF24MBwcfZyTk` / `efa63cdc-ead3-42a6-b6c2-99b741b2aaef`):**
  1. `FeeTransaction` `createdAt` / `updatedAt` for `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` (`₹50` EB Fine).
  2. `RazorpayOrder` `createdAt`, `updatedAt`, `feeItems`, and `status` for `pay_UEF24MBwcfZyTk`.
  3. PM2 `FineCronService` execution timestamps on `20-Dec-2026`.
  4. Direct timestamp proof of whether `efa63cdc-ead3-42a6-b6c2-99b741b2aaef` was created before or after Razorpay payment capture.

**Read-only commands to run directly on the production VPS (no writes):**

```bash
sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on' psql -d "VSR-HMS" -X -c "
SELECT id, \"transactionType\", status, amount, \"billingMonth\", \"dueDate\", \"paidDate\", \"createdAt\", \"updatedAt\", description
FROM \"FeeTransaction\"
WHERE id IN ('efa63cdc-ead3-42a6-b6c2-99b741b2aaef', '4fcd3243-af25-423c-962f-d29fda495721', 'd6f9150a-e64e-4268-bcb5-498d55edbb80');
"

sudo -u postgres env PGOPTIONS='-c default_transaction_read_only=on' psql -d "VSR-HMS" -X -c "
SELECT id, \"orderId\", \"paymentId\", status, \"paymentStatus\", \"amountPaise\", \"feeItems\", \"createdAt\", \"updatedAt\"
FROM \"RazorpayOrder\"
WHERE \"paymentId\" = 'pay_UEF24MBwcfZyTk';
"

grep -n "FineCronService" ~/.pm2/logs/VSR_HMS-backend-out*.log | grep "12/20/2026\|2026-12-20"
```


