# VSR_HMS — Production Backup, Fees/Fine Bug Analysis & Fix Implementation Plan

**Report date/time:** 25-Dec-2026 (IST)  
**Mode of this task:** BACKUP + DOCUMENTATION + PLANNING ONLY — no code fixes, no production data changes, no migrations, no PM2 restart, no deployment, no cron/env changes.  
**Baseline production audit:** `fees-production-verification.md` (commit `a13f365`) and read-only production checks performed on 25-Dec-2026.  
**Current Git commit recorded:** `8b6770b955433a13ad073364db724f43f523d4fd` (`8b6770b`, branch `main`).

> This document does not implement any fix. Every proposed change and every unresolved business rule marked `PENDING MANAGER APPROVAL` must be reviewed and approved before implementation.

---

## Section A — Backup Information

### A.1 Backup summary

| Item | Recorded value |
|---|---|
| Backup date and time (IST) | **2026-12-25 11:39:12 IST** (archive timestamp; file mtime 11:39:12.705 IST) |
| Production VPS project path | `/root/VSR_HMS` |
| Database name | `VSR-HMS` |
| PostgreSQL version | **PostgreSQL 18.7** (`18.7 (Ubuntu 18.7-0ubuntu0.26.04.1) on x86_64-pc-linux-gnu`) |
| Backup format | Custom archive (`pg_dump -Fc`), gzip compression |
| Backup filename | `VSR_HMS_20261225_113912_IST.dump` |
| Exact backup file path | `/root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump` |
| Backup directory | `/root/VSR_HMS/backups/production-fees-fine-20261225_113912/` |
| Backup file size | **1,135,965 bytes** (approximately 1.1 MiB / 1.08 MiB) |
| SHA-256 checksum | `87c5d0a1c885c1b533810f0f1f6ed6d9bc2bf65b8c07c426469aeeb20f609881` |
| Git branch | `main` |
| Git commit hash | `8b6770b955433a13ad073364db724f43f523d4fd` (short: `8b6770b`, message: `fix2`) |
| Tracked source changes at inspection | None (`git status --short --untracked-files=no` empty) |
| PM2 backend status | `VSR_HMS-backend` **online**, pid `800764`, uptime `40m` at inspection (25-Dec-2026 11:38:57 IST), restarts `1`, script `/root/VSR_HMS/backend/dist/main.js`, cwd `/root/VSR_HMS/backend`, listening on `*:4130` |
| PM2 frontend status | `VSR_HMS-frontend` **online**, pid `512047`, listening on `*:4131` |
| Deployment status | Existing production build running; no restart, rebuild, reload, deployment, migration, or env/cron change was performed |
| Disk space before backup | `/dev/sda1`: 193G total, 60G used, **134G available** (31% used); bytes: used `63,892,381,696`, available `143,162,695,680` |
| Disk space after backup | `/dev/sda1`: 193G total, 60G used, **134G available** (31% used); bytes: used `63,893,520,384`, available `143,161,556,992` |
| Disk consumed by backup operation | Used bytes increased by `1,138,688` bytes (~1.14 MB); backup file is `1,135,965` bytes |
| Backup creation status | **SUCCESS** (`pg_dump` exit code `0`) |
| Backup verification status | **VERIFIED via `pg_restore --list`** (exit code `0`); archive readable, custom-format, schema + data entries present. **Not test-restored into a separate database during this task.** |

**Backup status distinction:** This backup is a **successfully created and archive-verified backup**, verified by `pg_restore --list` and by comparing archive table/data entries with the production catalog. It has **not** yet been test-restored into another database; perform that test restore before relying on it for recovery drills or destructive remediation. It has also **not** yet been copied to external/offsite storage.

### A.2 Production environment inspection

- Project path: `/root/VSR_HMS`.
- Database: `VSR-HMS` on local PostgreSQL server (port `5432`), database size at inspection: **20 MB**.
- Backend PM2 process `VSR_HMS-backend` was online at pid `800764`, cwd `/root/VSR_HMS/backend`, port `4130`, running `/root/VSR_HMS/backend/dist/main.js`.
- PostgreSQL server version: **18.7**.
- Disk: 193G total; 134G available before and after backup.
- Current branch/commit: `main` at `8b6770b955433a13ad073364db724f43f523d4fd`.
- No passwords, credentials, tokens, `.env` contents, or connection strings are recorded in this report or were exposed in commands.

### A.3 Backup command used (no secrets)

```bash
STAMP=$(TZ=Asia/Kolkata date '+%Y%m%d_%H%M%S')
BACKUP_DIR="/root/VSR_HMS/backups/production-fees-fine-${STAMP}"
BACKUP_FILE="${BACKUP_DIR}/VSR_HMS_${STAMP}_IST.dump"
install -d -o postgres -g postgres -m 700 "$BACKUP_DIR"
sudo -u postgres pg_dump -Fc -d "VSR-HMS" -f "$BACKUP_FILE"
sha256sum "$BACKUP_FILE"
sudo -u postgres pg_restore --list "$BACKUP_FILE"
```

`pg_dump` was invoked as the `postgres` OS user without embedding any database password or connection string in the command; `-Fc` creates a complete custom-format archive containing schema and data.

### A.4 `pg_restore --list` verification result

`pg_restore --list` exited with code **0** and reported:

- Archive created at: `2026-12-25 11:39:12 IST`
- `dbname: VSR-HMS`
- `TOC Entries: 331`
- `Compression: gzip`
- `Dump Version: 1.16-0`
- `Format: CUSTOM`
- Dumped from database version `18.7`; dumped by `pg_dump` version `18.7`
- **42 public base tables** with **42 `TABLE DATA` entries** — matching all **42 public base tables** in production (`information_schema.tables` query returned 42).
- **9 views**, **6 sequences** with **6 sequence sets**, **58 indexes**, **71 constraints** (including **24 foreign keys**), ACL entries, and extension objects (including `pageinspect`).
- Expected core tables/data present in the archive include: `Student` (351 rows at snapshot), `FeeTransaction` (4,004 rows at snapshot), `College` (12), `FineMaster` (12), `FineWaiver` (10), `EbBill` (114), `Room` (58), `RazorpayOrder` (439), `InvoiceCounter` (3), and all other public tables.

**Conclusion:** The archive is readable and contains the complete database schema and data for all 42 production base tables, including all Fees/Fine-related tables. Schema/data inclusion confirmed by archive TOC entries.

### A.5 Restore instructions into a separate test database

Do **not** restore over the production database `VSR-HMS`. Use a separate database name (and preferably a separate PostgreSQL instance/host or isolated test environment) for restore verification/testing.

```bash
# Test database only — replace name with a clearly non-production name
sudo -u postgres createdb vsr_hms_restore_test_20261225

sudo -u postgres pg_restore \
  --dbname=vsr_hms_restore_test_20261225 \
  --exit-on-error \
  --single-transaction \
  /root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump

# Basic verification on the test database only
sudo -u postgres psql -d vsr_hms_restore_test_20261225 -X -c '\dt'
sudo -u postgres psql -d vsr_hms_restore_test_20261225 -X -c \
  'SELECT count(*) AS students FROM "Student"; SELECT count(*) AS fee_txns FROM "FeeTransaction";'

# Drop the test database after verification if no longer needed
sudo -u postgres dropdb vsr_hms_restore_test_20261225
```

Notes:
- If restoring onto a different cluster, ensure required roles/extensions exist first; same-cluster restore preserves owners/ACLs (the backup includes `VSR-HMS`-owned objects). If ownership differences occur, use an appropriate `pg_restore` owner/role option on the **test** database only.
- Compare restored table row counts and key Fees/Fine aggregates against production read-only queries before using the restore for any remediation test.
- The backup was archive-verified only during this task; the test restore above remains to be executed by the team before destructive maintenance.

### A.6 External backup copy recommendation

Copy the backup `.dump` file and this report to at least one encrypted external/offsite location (separate host, encrypted backup storage, or object storage with server-side encryption). Do **not** commit production dump files to Git.

Recommended procedure (placeholders only — no credentials in command history/docs):

```bash
# Generate/verify checksum and restrict permissions on the copy
sha256sum /root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump \
  > /tmp/VSR_HMS_20261225_113912_IST.dump.sha256
chmod 600 /tmp/VSR_HMS_20261225_113912_IST.dump.sha256

# Secure copy over SSH/rsync to an encrypted offsite backup host/storage
# (use key-based auth, not passwords embedded in commands or files)
rsync -a --partial --chmod=F600 \
  /root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump \
  <backup-user>@<offsite-backup-host>:/<secure-backup-path>/

# On/at the external destination, verify integrity before relying on it
sha256sum /<secure-backup-path>/VSR_HMS_20261225_113912_IST.dump
# Expected: 87c5d0a1c885c1b533810f0f1f6ed6d9bc2bf65b8c07c426469aeeb20f609881
```

Recommendations:
- Keep the local backup and at least one offsite copy; apply retention and access controls.
- Verify the SHA-256 checksum at the destination and periodically test restore from the external copy into a throwaway database.
- Store this report and the checksum with the backup, but never store database passwords/tokens in documentation or command history.

---

## Section B — Original Business Problems

Simple business meaning and technical meaning for each of the eight original problems.

### B.1 Admin manually removes monthly Rent transactions and sometimes related Fine transactions

- **Simple business terms:** Staff sometimes delete or adjust a monthly Rent charge (and occasionally the Fine attached to it) when a fee was entered incorrectly, adjusted from the fees sheet, or resolved outside the system. Because Rent and Fine are separate ledger rows, deleting one does not guarantee the other is handled consistently.
- **Technical terms:** Rent rows can be soft-deleted via the fee trash (`FeesService.moveToTrash`, setting `deletedAt`/`deletedBy`), hard-deleted through fee-sheet import adjustments (`FeesService.setCategoryTotal`), or covered by multi-month Rent/EB deletion paths. Fine rows are separate `FeeTransaction` records with `transactionType = 'FINE'`; they are not linked by a parent foreign key to the Rent/EB row. Deleting a Rent/EB row does not automatically create a waiver or clean up the associated Fine row.

### B.2 When Rent or EB is removed, the system may not correctly synchronize its associated Fine

- **Simple business terms:** Removing a Rent or EB charge can leave an old Fine visible, or the nightly job can recreate a Fine because it only looks at remaining fee rows and cannot tell the charge was intentionally removed.
- **Technical terms:** `FeesService.moveToTrash`/`remove` and `EbBillsService.remove` modify parent fee rows but do not explicitly synchronize pending FINE rows. `FineCronService.applyStudentFines` only deletes "orphan" fines when the student has **no** active non-FINE transaction of that fee type at all; it does not reconcile per billing month/replacement row. `setCategoryTotal` hard-deletes pending rows in a category but does not create a waiver marker. The cron later recomputes expected fines from remaining active parent rows.

### B.3 Students who have already paid or received a discount may still see pending Fine

- **Simple business terms:** A student paid the fee, or received a discount/concession on the Fine, yet the Fees page still shows a payable Fine even though the underlying bill was settled.
- **Technical terms:** When a fine is paid with a discount, the completed FINE row stores the net collected amount in `amount` and records `Original Amount`, `Discount`, and `Pending Balance` in description metadata. `FineCronService.applyStudentFines` and `FeesService.previewFine` calculate already-paid fines using only the completed row's `amount`, ignoring the discount metadata. A fully discounted fine has `amount = 0`, so the cron treats it as unpaid and recalculates the full fine; a partial discount leaves a residual equal to the discount. Stale pending rows that were not cleaned also continue to display.

### B.4 Zero Rent or EB amounts may still show a pending Fine

- **Simple business terms:** Even when the underlying Rent or EB amount is zero (for example, because the bill was fully discounted), the student can still see a Fine from the overdue calculation.
- **Technical terms:** `getFinePeriods` computes lateness from due date and payment/accrual date without checking whether the parent fee's net amount or settled amount is zero or whether the bill was fully discounted. A zero-net completed EB row (for example, Original Amount ₹178, Discount ₹178, `amount = 0`, paid after its due date) still has a schedule (`dueDate`) and is included in the fine basis, producing a non-zero fine. Completed fine rows with `amount = 0` are likewise treated as unpaid by discount reconciliation.

### B.5 Fine records deleted manually may reappear after the cron job runs

- **Simple business terms:** An admin deletes a Fine from the system, but after the daily fine job runs, the Fine appears again.
- **Technical terms:** Manual deletion (`moveToTrash`) only sets `deletedAt`/`deletedBy`; the Fine row still has no durable waiver record. `FineCronService.applyStudentFines` loads only non-deleted transactions, sees the parent fee still overdue, computes a positive expected fine, and creates a new PENDING FINE row (or recalculates the existing one). The codebase already has a `FineWaiver` table and `buildFineWaiverSet`/`isFinePeriodWaived` helpers that both `FineCronService` and `FeesService.previewFine` honor, but the inspected application removal paths do not create `FineWaiver` records.

### B.6 Outstanding Balance transactions may incorrectly contribute to Rent Fine

- **Simple business terms:** An old outstanding balance adjustment is shown under Outstanding/Other on the Fees page, not under Rent, yet the system can calculate a Rent Fine on it. Payments made against the outstanding balance can also be credited elsewhere, so the outstanding row still looks unpaid.
- **Technical terms:** Fee-sheet import creates an outstanding adjustment row with `transactionType = 'RENT'`, description `Outstanding Balance (adjusted from fees sheet)`, status `PENDING`, and sometimes a billing month but no real rent schedule. `FineCronService` matches rents solely by `transactionType === 'RENT'`, so this adjustment is treated as unpaid rent. In addition, `resolveFineThrough(feeRows, paymentRows)` includes older pending `ADVANCE` (Security Deposit) rows as obligations along with the outstanding RENT row, and allocates `OUTSTANDING_PAYMENT` receipts oldest-first. An older Advance can absorb the outstanding payments, leaving the outstanding adjustment row with no cut-off date and accruing fine. Frontend `isOutstandingDescription` classifies the row as `other`, hiding the inconsistency in the Rent column.

### B.7 EB due-date calculation may conflict with the actual stored EB due date

- **Simple business terms:** An EB bill shows one due date on the bill, but the fine calculation uses a different day from the college fine-master configuration, so fines can be charged for days that differ from the bill's own due date — or even when the EB was paid before the bill's stored due date.
- **Technical terms:** `EbBillsService.create` sets `dueDate = createdAt + 7 days` and does not set `billingMonth`. `getFinePeriods`/`resolveDueMonth` uses `dueDate`/`createdAt` only to choose the month, then calculates the actual due date with `getMonthlyDueDate(college fine-master day, year, month)` from `College.dueDate` (day component). The stored EB `dueDate` day is ignored. For example, a college due day of 5 or 15 overrides an EB stored due date of 10 or 16, changing overdue days and potentially creating a fine for an EB paid before its stored due date. Frontend overdue display uses the same fine-master day via `getOverdueDays`.

### B.8 Fine discounts may be incorrectly interpreted as unpaid balances

- **Simple business terms:** A discount granted on a fine is recorded for the receipt, but the system later treats the discounted portion as still payable, so the student sees a remaining fine even after paying the discounted amount.
- **Technical terms:** `CollectPaymentModal.tsx` records `Original Amount`, `Discount`, and `Pending Balance` in a completed row's description and sends `amount = net amount` (gross minus discount). `FineCronService.applyStudentFines` sums completed fine `amount` only (`paidByMonth`/untagged pool) and deducts that from the calculated expected fine; `FeesService.previewFine` does the same. Discount amounts are never credited or recognized as settled/waived, so full discounts recreate the full expected fine and partial discounts recreate a residual. The metadata `Pending Balance` is also a payment-level value, not a reliable per-fine remaining amount.

---

## Section C — Production Audit Evidence

### C.1 Baseline production audit snapshot

The following figures were confirmed by the production verification baseline (and re-confirmed by read-only SQL on 25-Dec-2026 around the backup window):

| Metric | Evidence |
|---|---|
| Active pending FINE rows (`status='PENDING'`, `deletedAt IS NULL`) | **161 rows** |
| Distinct students with active pending fines | **86 students** |
| Student status of all affected students | **All 86 are `In`** |
| Total active pending fine amount | **₹45,372.52** |
| Fine billing months present | **November 2026:** 61 rows, ₹29,900; **December 2026:** 100 rows, ₹15,472.52 |
| Full recalculation using backend fine logic | **158 rows matched** the cron-calculated target; **3 rows had expected fine ₹0 but remained pending** |
| Orphan fines | **No confirmed `ORPHAN_FINE` records** were found in the audit |
| Existing fine waivers | **10 rows** in `FineWaiver` (5 rent 2026-11, 2 rent 2026-12, 3 eb 2026-12) |

Problem areas identified: fine discount reconciliation, stale zero-value fines, EB due-date conflict, outstanding balance/payment allocation, and manual deletion durability. Matching the cron calculation does **not** prove business correctness, because the cron itself contains the bugs above.

**Important limitation:** The 3 stale zero-expected rows and the broader partial-discount examples below come from the previously prepared production verification report (`fees-production-verification.md`, commit `a13f365`) and baseline analysis; they are labelled as **previously reported evidence** where a fresh per-row query was not repeated in this backup task. The seven named student examples were rechecked read-only during this task and match the baseline.

### C.2 Production evidence by named student example

The seven examples below are separated into **confirmed incorrect fines**, **potentially incorrect / needs manual review**, and **legitimate fines under the existing policy**. Not every pending fine is incorrect.

#### 1. Lakshmi Priya.S — regNo `9`, Room `W1`, JKKN DENTAL / PREPAID, status `In`

**Student ID:** `393d1200-0857-49e6-8a4b-011ee02a881e`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹13,000 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `603cb08e-29b6-4c32-825f-40d606e92e08`, Original ₹13,000, Discount 0 |
| EB_BILL | COMPLETED | ₹588 | — (/billing row created for Nov bill) | 10-Dec-2026 (stored EB due) | 09-Dec-2026 | `8b1529ab-61e2-49eb-a2a9-e0f617507386` — paid before stored EB due date |
| FINE | COMPLETED | ₹0 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `ab2326a8-aaea-416a-9152-7133a73119dd` — Original ₹200, **Discount ₹200**, Pending Balance 0 |
| FINE | COMPLETED | ₹0 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `14a21f61-1463-4f6e-9b64-a16f8fd4c3ec` — Original ₹40, **Discount ₹40**, Pending Balance 0 |
| FINE | PENDING | **₹200** | 2026-12 | 05-Dec-2026 | — | `b89c6733-a372-4db5-83a8-7f71567dc25e` — Rent fine created despite full discount |
| FINE | PENDING | **₹40** | 2026-12 | 05-Dec-2026 | — | `3624a478-3f84-4de1-9f92-2939ca20192d` — EB fine created despite full discount |

**Assessment:** Both pending fines are **FALSE_FINE** due to the **fine discount reconciliation bug**. The original ₹200 Rent fine and ₹40 EB fine were fully discounted to ₹0 on 09-Dec; the cron counts only net `amount = 0` and recreates the full expected fines. Separately, EB was paid 09-Dec before its stored EB due date 10-Dec, so the ₹40 EB fine is also affected by the EB due-date conflict. Confirmed incorrect.

#### 2. Sharmili.S — regNo `42`, Room `B12`, SSM / POSTPAID, status `In`

**Student ID:** `1cfa9572-e464-4a45-b735-3a82d057696d`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹5,000 | 2026-11 | 15-Dec-2026 | 15-Dec-2026 | `ead45805-1bbf-4b33-9c94-88fd4c1efa4c` — paid on due date |
| EB_BILL | COMPLETED | ₹166 | — | 10-Dec-2026 (stored EB due) | 16-Dec-2026 | `2b3343df-2f52-4f40-9a5a-3d97fd4469ae` |
| FINE | PENDING | **₹100** | 2026-11 | 15-Dec-2026 | — | `17b50c36-d052-463b-a5e8-bd46238c19fa` — Rent, 2 days overdue claim; **stale** because expected ₹0 |
| FINE | PENDING | **₹10** | 2026-12 | 15-Dec-2026 | — | `f0184ae8-69b6-4ad1-9bc2-535a02d3493a` — EB, 1 day overdue under fine-master day 15 |
| FINE | COMPLETED | ₹0 | 2026-12 | 15-Dec-2026 | 15-Dec-2026 | `ac2f987a-5274-4de5-a9fa-8bce6e97456b` — zero adjustment row |
| OUTSTANDING | PENDING | ₹5,800 | 2026-10 | — | — | `ee3fd3d5-8542-48b2-9045-d9b19d5294f0` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹5,800 | — | — | 15-Oct-2026 | `e80a69be-3f1d-420a-a2b7-d7013780a83d` — settles outstanding ledger |

**Assessment:**
- Rent ₹100 = **FALSE_FINE** — Rent was paid on the due date 15-Dec-2026, so expected fine is ₹0; the stale pending row was not removed by cleanup.
- EB ₹10 = **LEGITIMATE_FINE (late)** under the current college fine-master due-day rule: EB was paid 16-Dec-2026, one day after 15-Dec-2026. Amount caveat: if the stored EB due date 10-Dec-2026 were used, the EB fine would be 6 days × ₹10 = ₹60, not ₹10. The classification as late remains valid under either date rule.

#### 3. Sneka.S — regNo `36`, Room `E3`, JKKN / PREPAID, status `In`

**Student ID:** `c0d7796e-20fc-4bb5-aeb9-c746b8c8f8f6`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹8,500 | 2026-12 | 05-Dec-2026 | 09-Dec-2026 | `af95e4a4-81eb-4e50-bbde-3f3c95163975` — December Rent, Razorpay |
| EB_BILL | COMPLETED | ₹199 | — | 10-Dec-2026 (stored EB due) | 09-Dec-2026 | `371a4cc2-6e6e-493b-8ee9-256c6397a1ec` — November EB, paid before stored EB due date |
| RENT | PENDING | ₹3,125 | 2026-12 | — | — | `2a361f03-a267-4503-b171-b0689529a17a` — “Outstanding Balance (adjusted from fees sheet)”, created 28-Nov |
| ADVANCE | PENDING | ₹10,000 | — | — | — | `8fe14bef-2c26-4663-9a7f-c93bc0c3dd38` — Security Deposit (Imported), created 02-Oct |
| OUTSTANDING_PAYMENT | COMPLETED | ₹199 | — | — | 07-Dec-2026 | `8b0786f6-5936-4994-84d7-3b6b0beec7fc` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹2,926 | — | — | 09-Dec-2026 | `68dc0c82-c57c-480a-bf81-0ea64205c222` |
| FINE | PENDING | **₹1,000** | 2026-12 | 05-Dec-2026 | — | `9418ca36-579a-4ba7-b7a6-5b538cca272e` — Rent, 20 days overdue @ ₹50/day |
| FINE | PENDING | **₹40** | 2026-12 | 05-Dec-2026 | — | `e5006d85-0fcb-4fb6-afb9-d9ecb788eb8e` — EB, 4 days overdue @ ₹10/day |

**Assessment:**
- **Rent ₹1,000: FALSE_FINE as calculated** — The actual December Rent ₹8,500 was paid (09-Dec), but the pending RENT outstanding-balance row ₹3,125 is also treated as unpaid December rent by the cron. The two completed `OUTSTANDING_PAYMENT` receipts total exactly ₹3,125, but `resolveFineThrough` allocates them to the older pending ADVANCE Security Deposit ₹10,000 first, leaving the outstanding RENT row with no payment cut-off and accruing 20 days × ₹50 = ₹1,000. The outstanding row is displayed under Outstanding/Other by the Fees page, not Rent. **Reconciliation note:** Rolled up, the actual December Rent paid 09-Dec vs the current fine-master due day 05-Dec could separately support a smaller late-rent amount (4 days × ₹50 = ₹200) under current policy if manager confirms it; the extra outstanding-row/allocation-driven portion is the confirmed defect. Manager must review before any correction.
- **EB ₹40: NEEDS_MANUAL_REVIEW** (due-date conflict; likely false) — EB ₹199 was paid 09-Dec-2026, before its stored EB due date 10-Dec-2026, yet the cron uses JKKN college due day 05-Dec and calculates 4 days × ₹10 = ₹40. If the stored EB due date governs, no EB fine is due.

#### 4. Anusuya.R — regNo `HST-2026-015`, Room `D7`, SSM / POSTPAID, status `In`

**Student ID:** `8aa7cab4-bcd8-4fce-9fba-5af9ad913907`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹2,000 | 2026-11 | 15-Dec-2026 | 15-Dec-2026 | `66e2bc7e-a088-4b48-91e9-75dd82526e6f` — Original ₹5,000, Discount ₹3,000 |
| EB_BILL | COMPLETED | **₹0** | — | 16-Dec-2026 (stored EB due) | 22-Dec-2026 | `c7f2f16d-2a93-415b-84b1-6566125a7d5b` — Original ₹178, **Discount ₹178**, net ₹0 |
| FINE | PENDING | **₹70** | 2026-12 | 15-Dec-2026 | — | `d0bfcdb5-6c8d-44ae-8db7-fa14a36eb77e` — EB, 7 days overdue @ ₹10/day |
| FINE | COMPLETED | ₹0 | 2026-12 | 15-Dec-2026 | 15-Dec-2026 | `1253244f-5e4e-4814-b63e-0ff8e161ed7b` — zero adjustment row, notes “10/12 2000 college 15/12 3000 already paid adjustment only” |
| OUTSTANDING | PENDING | ₹8,178 | 2026-10 | — | — | `c73f308e-d618-40d6-8bc4-2e60ae2a01c3` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹5,000 | — | — | 08-Dec-2026 | `00eaa310-a418-4014-babe-9a569be3b56e` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹3,178 | — | — | 22-Dec-2026 | `6b01335c-0d18-4853-b4f9-234284e060b5` — Original ₹3,550, Discount ₹372 |

**Assessment:** **NEEDS_MANUAL_REVIEW — likely FALSE_FINE.** The November EB bill was fully discounted to ₹0 (₹178 discount) and completed on 22-Dec-2026. The cron does not treat the zeroed/discounted EB as settled and calculates an EB fine from the SSM fine-master due day 15-Dec to 22-Dec: 7 days × ₹10 = ₹70. The EB row's own stored due date is 16-Dec; using it gives 6 days × ₹10 = ₹60. A completed ₹0 fine row already existed for the same period. Business decision required: whether a fully discounted EB bill should waive its related fine, and which due-date rule applies. Do not collect blindly.

#### 5. E.Kavitha — regNo `HST-2026-041`, Room `E3`, JKKN / PREPAID, status `In`

**Student ID:** `3297716c-d3b7-4459-9f7f-e0d6b90df8c1`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹8,500 | 2026-12 | (billing month 2026-12) | 09-Dec-2026 | `08dad949-1282-4aa5-a87a-8e934b561ed6` — Room Rent for 2026-12, Razorpay |
| EB_BILL | COMPLETED | ₹199 | — | 10-Dec-2026 (stored EB due) | 09-Dec-2026 | `e4f2612f-575e-4fe0-a47f-347cd0c97f13` — November EB, paid before stored EB due date |
| RENT | PENDING | ₹2,000 | 2026-12 | — | — | `8c606848-15c6-4b06-96bf-68658f4d83ab` — “Outstanding Balance (adjusted from fees sheet)”, created 28-Nov |
| OUTSTANDING_PAYMENT | COMPLETED | ₹199 | — | — | 07-Dec-2026 | `1465693a-21f5-4fdc-9f88-ab5b5d437315` |
| OUTSTANDING_PAYMENT | COMPLETED | ₹1,801 | — | — | 09-Dec-2026 | `42fc5087-70d2-40c3-8a7d-d468597256a9` |
| FINE | PENDING | **₹200** | 2026-12 | 05-Dec-2026 | — | `a1cf40e3-c9b7-40cf-a1ee-046d7d7153a7` — Rent, 4 days overdue @ ₹50/day |
| FINE | PENDING | **₹40** | 2026-12 | 05-Dec-2026 | — | `2bfde241-2822-45f2-9a9f-9ea8804f1593` — EB, 4 days overdue @ ₹10/day |
| FINE | PENDING (deleted/trash) | ₹200 | 2026-12 | 05-Dec-2026 | — | `1f7b106f-e746-47e6-8be8-81be0d189536` — deleted 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL` |
| FINE | PENDING (deleted/trash) | ₹40 | 2026-12 | 05-Dec-2026 | — | `ad6d16f6-986f-470a-b835-d5ccee6313f1` — deleted 09-Dec by `ADMIN_MANUAL_FINE_REMOVAL` |

**Assessment:**
- **Rent ₹200: LEGITIMATE_FINE under the current fine-master due-day rule** — Actual December Rent/outstanding receipts were settled 09-Dec-2026 against due day 05-Dec-2026 (4 days × ₹50 = ₹200). (The outstanding row is also affected by the broader outstanding classification, but the rent itself was late under current rule; manager may confirm ledger handling during reconciliation.)
- **EB ₹40: NEEDS_MANUAL_REVIEW — likely FALSE_FINE** — EB was paid 09-Dec-2026, before its stored EB due date 10-Dec-2026; the fine is created only because the cron uses college due day 05-Dec. If the stored EB due date policy is confirmed, this EB fine should be removed/not charged.
- **Manual deletion durability issue:** Both fines were deleted 09-Dec via `ADMIN_MANUAL_FINE_REMOVAL` (`deletedAt` rows above), but the daily cron recreated them because the parent fees remained late under its rules. This example must also be reviewed to determine whether the manual removal was intended as permanent waiver, temporary deletion, or correction.

#### 6. Bhavadharani.g — regNo `159`, Room `B10`, SSM / POSTPAID, status `In`

**Student ID:** `8e10836d-2438-4425-aa26-1411019375b1`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| RENT | COMPLETED | ₹4,000 | 2026-11 | 15-Dec-2026 | 21-Dec-2026 | `bd8f4699-fef9-44a3-b635-990f806a4ee8` — Original ₹5,500, Discount ₹1,500, cash |
| EB_BILL | COMPLETED | ₹132 | — | 10-Dec-2026 (stored EB due) | 21-Dec-2026 | `5030a068-7071-47dd-9ad7-bd2a629dbc0d` — cash |
| FINE | PENDING | **₹300** | 2026-11 | 15-Dec-2026 | — | `e4e6c697-27e8-460a-a5ce-0f3ca2f3c955` — Rent, 6 days overdue @ ₹50/day |
| FINE | PENDING | **₹60** | 2026-12 (EB Nov bill fine row) | 15-Dec-2026 | — | `2bd7f8e0-ce07-4dfd-88aa-5701a07487d3` — EB, 6 days overdue @ ₹10/day |

**Assessment:** **Both LEGITIMATE_FINE** under the current policy — Rent and EB were both paid 21-Dec-2026, after the 15-Dec-2026 due date. Rent: 6 days × ₹50 = ₹300. EB: 6 days × ₹10 = ₹60 under the college fine-master due day 15. Due-date caveat: using the EB row's stored due date 10-Dec-2026 would make EB 11 days overdue = ₹110, not ₹60. The legitimacy of the late charge remains; amount depends on the pending EB due-date policy decision.

#### 7. Madhumitha.V — regNo `213`, Room `B3`, SSM / POSTPAID, status `In`

**Student ID:** `8f927274-9b8b-49cc-a299-cbfbdd056da3`

| Type | Status | Amount | Billing month | Due date | Paid date | Evidence / ID |
|---|---|---:|---|---|---|---|
| EB_BILL | COMPLETED | ₹104 | — | 10-Dec-2026 (stored EB due) | 22-Dec-2026 | `fdb6add1-5574-44ab-a4c3-2a156ebe9642` |
| FINE | PENDING | **₹70** | 2026-12 (EB Nov bill fine row) | 15-Dec-2026 | — | `27cb1ff2-0e8a-4e52-b640-44c545aa502e` — EB, 7 days overdue @ ₹10/day |

**Assessment:** **LEGITIMATE_FINE** (late) under the current fine-master due-day rule: no pending rent fine; EB was paid 22-Dec-2026, 7 days after the 15-Dec-2026 fine due day → 7 × ₹10 = ₹70. Due-date caveat: using the stored EB due date 10-Dec-2026 would make EB 12 days overdue = ₹120.

### C.3 Classification summary

| Category | Student / fine | Amount | Basis |
|---|---|---:|---|
| **Confirmed incorrect** | Lakshmi Priya.S — Rent | ₹200 | Fully discounted fine recreated (Original ₹200, Discount ₹200, net 0) |
| **Confirmed incorrect** | Lakshmi Priya.S — EB | ₹40 | Fully discounted fine recreated + EB paid before stored EB due date |
| **Confirmed incorrect** | Sharmili.S — Rent | ₹100 | Stale pending fine; Rent paid on due date, expected ₹0 |
| **Confirmed incorrect (as calculated)** | Sneka.S — Rent | ₹1,000 | Outstanding-balance RENT row treated as rent + payment allocated to older ADVANCE; manager reconciliation may retain a smaller actual-late-rent component if policy applies |
| **Potentially incorrect / needs review** | Sneka.S — EB | ₹40 | EB paid 09-Dec before stored EB due 10-Dec; cron uses 05-Dec |
| **Potentially incorrect / needs review** | Anusuya.R — EB | ₹70 | Fully discounted ₹0 EB still fined; stored EB due 16-Dec vs fine day 15-Dec (₹60 if stored date) |
| **Potentially incorrect / needs review** | E.Kavitha — EB | ₹40 | EB paid 09-Dec before stored EB due 10-Dec; also manually deleted fines recreated |
| **Legitimate under existing policy** | E.Kavitha — Rent | ₹200 | Actual December rent/outstanding receipts settled 09-Dec vs due 05-Dec (4 days × ₹50) |
| **Legitimate under existing policy** | Bhavadharani.g — Rent | ₹300 | Paid 21-Dec vs due 15-Dec (6 days × ₹50) |
| **Legitimate under existing policy** | Bhavadharani.g — EB | ₹60 | Paid 21-Dec vs fine day 15-Dec (6 days × ₹10); ₹110 if stored EB due 10-Dec |
| **Legitimate under existing policy** | Sharmili.S — EB | ₹10 | Paid 16-Dec vs fine day 15-Dec (1 day × ₹10); ₹60 if stored EB due 10-Dec |
| **Legitimate under existing policy** | Madhumitha.V — EB | ₹70 | Paid 22-Dec vs fine day 15-Dec (7 days × ₹10); ₹120 if stored EB due 10-Dec |

**Previously reported wider-audit examples (not independently re-queried in this backup task; labels from `fees-production-verification.md`):**
- 3 stale pending rows with expected fine ₹0: Sharmili.S rent ₹100, Kaviya.S (`87`) EB ₹20, Akshaya princila.C (`73`) EB ₹70.
- Partial-discount residual cases previously reported: Nithya Sree L.P (`15`), BENSIYA MATHAI (`HST-2026-061`), Aleena Shibu (`292`), Niveditha N (`304`), Amrutha Sumesh (`287`).
- Other manually removed/recreated fine examples previously reported: Sneka.S, JEBA JENITA PEARLIN K J, Niveditha N. Production `deletedBy` markers observed also include `ADMIN_MANUAL_FINE_REMOVAL`, `ADMIN_MANUAL_CURRENT_RENT_FINE_REMOVAL`, `ADMIN_MANUAL_RENT_FINE_REMOVAL`, `ADMIN_MANUAL_EB_FINE_REMOVAL`, `ADMIN_REMOVE_EB_FINE_DEC_2026`, `REMOVED_BY_REQUEST_DEC_RENT`, `SYSTEM_DEC_FRESH_START_CURRENT_PENDING_RESET`, and `SYSTEM_OUTSTANDING_CURRENT_PENDING_RESET`.

---

## Section D — Detailed Root Cause Analysis

### Bug 1: Fine Discount Reconciliation

**Observed code path:**
- Frontend `frontend/src/components/CollectPaymentModal.tsx` (approx. lines 820–866) builds discount allocation and `receiptMeta(gross, lineDiscount)` as `Original Amount: <gross> | Discount: <lineDiscount> | Pending Balance: <pendingBalance> | [PAY:<requestId>]`, then updates/creates the transaction with `amount = netParts[index]` (gross minus line discount).
- Backend `backend/src/students/fine-cron.service.ts` (`applyStudentFines`):
  - `completedLateFines` filters completed rows where description matches `late fine accumulation`.
  - At lines 296–304 it sums `Number(paidRow.amount) || 0` into `paidByMonth` (keyed by `billingMonth`) or `untaggedPaidPool`. It never parses `Original Amount`, `Discount`, or `Pending Balance`.
  - At lines 308–313 it computes `afterExplicit = expected - explicitPaid`, `targetAmount = max(0, afterExplicit - untaggedUsed)`. Therefore:
    - Full discount: Original ₹200, Discount ₹200, paid amount `0` → target = 200.
    - Partial discount: Original ₹200, Discount ₹34.40, paid amount ₹165.60 → target = 200 − 165.60 = ₹34.40.
- Backend `backend/src/fees/fees.service.ts` (`previewFine`, lines 872–904) applies the same net-amount-only logic to `completedFines` for `paidByType`/`paidByTypeMonth`/`untaggedPaidByType`, so the preview modal also misstates remaining fine.
- `Pending Balance` in the metadata is the payment's overall remaining balance for the student (e.g., values like ₹1,160 / ₹5,966 / ₹5,420 in production rows), not the fine-specific balance; it cannot be blindly used as a per-fine credit.

**Investigation points and facts:**
- **Original Amount**, **Discount**, **Pending Balance** are embedded as pipe-delimited description segments; existing receipt/reconciliation parsing reads them, but the fine settlement calculators do not.
- **Multiple Fine receipts**: completed rows are summed as net amounts per type and month; there is no credit/discount distinction and no cap/validation against the period's expected fine; duplicate/partial receipts depend only on sum of `amount`.
- **Completed transaction amount**: stores net collected money; gross and concession live only in text metadata (no structured columns).
- **Fine settlement logic**: completed fines are treated as paid credit against a freshly recalculated expected fine; expected fine itself is based on continuous days to payment/status, and stale cleanup only runs for periods with positive expectations (see Bug 2).
- **Do not assume every discounted fine is fully settled:** A row may have only partial payment, mixed payment types, or discount metadata that does not cover the full expected fine; `Pending Balance` may include non-fine dues; legacy rows may lack metadata or have notes containing similar text.

**Correct reconciliation method to propose (subject to manager decision #3):**
1. Parse structured completed-fine metadata with a shared, narrowly anchored parser (prefer fields added to schema later; until then match pipe-delimited `Original Amount:`/`Discount:`/`Pending Balance:` segments and never parse arbitrary `Notes:` text).
2. Compute a per-row settlement credit:
   - Validate `amount` = net collected; parse `discount` and `originalAmount`.
   - A discount concession should be recognized as settled amount for that fine (gross credit = net paid + validated discount, capped at stated Original Amount / expected period amount), so a fully discounted fine (net 0, discount = original) credits the full original and leaves zero pending. A partial discount should reduce the remaining balance by the discount only if manager confirms discount is a concession; otherwise it should remain a partial payment (manager decision).
3. Aggregate credits per `(feeType, billingMonth)` safely across multiple completed receipts (using explicit `billingMonth`; separate legacy untagged pool) with `roundMoney` and cap at the expected period amount to avoid over-crediting; never double-count the same row; handle multiple receipts summing to expected.
4. Reconcile `FineCronService` and `FeesService.previewFine` through one shared helper so the stored fine and preview/receipt agree.
5. Keep auditability: record/report missing/malformed metadata rather than silently waiving; do not auto-waive historical discounts before manager approval.

### Bug 2: Stale Zero-Expected Fine Records

**Observed code path (`backend/src/students/fine-cron.service.ts`, `applyStudentFines`):**
- For each fee type (`rent`, `mess`, `eb`), parents are filtered, `getFinePeriods(...)` is called, and periods are filtered to `p.days > 0` and not waived (lines 198–209).
- If `periods.length === 0`, line 210 executes `continue`, so that fee type is **not added** to `expectedByType`.
- Line 228: `if (expectedByType.size === 0) return;` — early return **before** any pending-fine cleanup. This means a student whose only/ all fees are paid on time (or have expected ₹0) never reaches stale-row deletion.
- Lines 285–399: cleanup (`staleIds`, line 390–398) only iterates over `expectedByType.entries()`; pending late fines for a type with no expected entries are never visited.
- Orphan cleanup (lines 137–161) only runs when the student has **no active non-FINE transaction matching that fee type at all**; if any active parent exists (for example another month's Rent, or an outstanding/adjustment row), a stale fine for a paid month is not considered an orphan.
- Result: pending fine rows whose expected amount is ₹0 (e.g., paid on/before due date) remain and keep appearing as payable until another path deletes them.

**Reliable cleanup strategy to propose:**
1. Build a complete reconciliation map for every configured fee type (rate > 0) and every relevant billing month, including entries whose expected amount is zero (paid on time, waived, no active parent, or fully settled).
2. Never early-return before stale cleanup; run cleanup for all active late-fine pending rows for the student.
3. For each `(feeType, billingMonth)` target:
   - If target amount is 0 (or period absent/waived/paid on time), delete/soft-delete the matching pending late-fine row(s).
   - If target > 0, update/create exactly one row for that key with correct description/due date.
   - Preserve non-late/manual/legacy rows per defined migration rules; preserve completed fines/history.
4. Ensure per-month matching uses normalized fee type + billing month, handles EB rows whose raw `billingMonth` currently derives from due month (see Bug 3), and handles duplicate pending rows without deleting legitimate positive expectations.
5. Add explicit tests for zero expected map, missing fee type, and mixed types.

### Bug 3: EB Due-Date Conflict

**Observed code path:**
- `backend/src/eb-bills/eb-bills.service.ts`:
  - `create` (lines 123–132): EB_BILL fee transaction gets `dueDate = new Date(new Date().setDate(new Date().getDate() + 7))` and **no `billingMonth`**.
  - `update` (lines 217–240): creates missing EB_BILL rows with the same `createdAt + 7 days` due date and no `billingMonth`.
- `backend/src/common/fine-due-date.ts`:
  - `resolveDueMonth` (lines 106–135): if explicit `billingMonth` exists, uses it (and shifts one month for POSTPAID); otherwise uses `fee.dueDate` or `fee.createdAt` to choose the calendar month.
  - `getFinePeriods` (lines 142–182): gets the college fine-master day via `getFineDueDay(config.collegeDueDate)` (day component of legacy `College.dueDate`), then sets due date with `getMonthlyDueDate(day, year, monthIndex)`. The EB transaction's own stored `dueDate` day is never used.
  - For POSTPAID colleges, an EB with null `billingMonth` is not shifted by the POSTPAID billing-cycle rule (only explicit `billingMonth` branches shift); its raw month comes from its stored due/created date.
- `backend/src/students/fine-cron.service.ts` and `backend/src/fees/fees.service.ts` pass `college.dueDate`/`billingCycle` into `getFinePeriods`; `previewFine` previews and stores same basis.
- Frontend `frontend/src/utils/dueDate.ts` (`getOverdueDays`) independently derives overdue days from college fine-master day + billingMonth/feeDueDate month, reinforcing the same contradiction in the Fees table note (`frontend/src/pages/Fees.tsx` lines 1985–2001); `frontend/src/components/CollectPaymentModal.tsx` consumes backend preview quotes.

**Consequences (production examples):**
- Sneka.S / E.Kavitha EB paid 09-Dec, stored EB due 10-Dec, college due day 05-Dec → cron creates/changes a ₹40 EB fine although paid before stored EB due date.
- Anusuya.R EB stored due 16-Dec, paid 22-Dec, college due day 15-Dec → ₹70 instead of ₹60 (6 days).
- Bhavadharani.g EB stored due 10-Dec, paid 21-Dec, college due day 15-Dec → ₹60 under fine-master day vs ₹110 under stored EB due date.
- Madhumitha.V EB stored due 10-Dec, paid 22-Dec, college due day 15-Dec → ₹70 vs ₹120.
- EB rows without `billingMonth` produce fine rows whose `billingMonth` becomes the due-month (e.g., November EB fine stored with billingMonth `2026-12`), complicating waiver/reconciliation matching for `eb:2026-11` vs `eb:2026-12`.

**Possible policy approaches (do NOT choose without manager approval — see Section G decision 1):**
- **Policy A — Stored EB due date governs:** Make `getFinePeriods` use the EB transaction's own stored `dueDate` for EB_BILL rows (fallback to the college fine-master due day only when stored due date is missing), define EB billing/fine period from the EB bill cycle, and align frontend overdue display. Historical EB fines need review/recalculation.
- **Policy B — College fine-master due day governs for EB too:** Keep current fine-master day calculation but make EB creation/update store a consistent due date or explicitly treat EB due dates as informational, set explicit `billingMonth` from the EB cycle, and document the override; this may produce fines for days before stored EB due date unless EB due date creation is also aligned.
- **Policy C — Hybrid explicit schedule:** Add/use an explicit due-date field (or set `dueDate` + `billingMonth` consistently) for EB rows and honor that field uniformly; legacy EB rows without it use a documented fallback (possibly college fine day). Requires migration/backfill if applied to existing rows.
- All policies must be tested against PREPAID/POSTPAID examples and manager-approved before code changes.

### Bug 4: Outstanding Balance and Payment Allocation

**Observed code path:**
- `backend/src/fees/fees.service.ts`:
  - `applyFeeImportRow` (around lines 1993–2001) creates outstanding adjustments as:
    `transactionType: 'RENT'`, `amount: delta`, `status: 'PENDING'`, `description: 'Outstanding Balance (adjusted from fees sheet)'` (no `billingMonth`/`dueDate` in this creation path; production rows can also carry `billingMonth` from other import/script paths, e.g. Sneka/E.Kavitha pending RENT rows have `billingMonth = 2026-12`).
  - `setCategoryTotal` (lines 2075–2135) adjusts/creates/deletes rows by category; no waiver or fine sync.
  - `payOutstanding` (lines 1333–… and later) maintains outstanding invoice/payment ledger and creates separate COMPLETED `OUTSTANDING_PAYMENT` rows; it does not mutate original invoices.
- `backend/src/common/fine-due-date.ts` `resolveFineThrough` (lines 204–268):
  - `fees` obligations are every non-COMPLETED/non-settled fee row with `remaining > 0`, sorted by `feeTime = paidDate ?? createdAt ?? dueDate`, regardless of transaction type.
  - `payments` are passed only as `OUTSTANDING_PAYMENT` COMPLETED rows from `fine-cron.service.ts` lines 169–174 / `fees.service.ts` lines 860–864.
  - It allocates payments oldest-first across all obligations. In Sneka.S, older pending `ADVANCE` (Security Deposit ₹10,000, created 02-Oct) sorts before the ₹3,125 outstanding-balance RENT row (created 28-Nov), so the two `OUTSTANDING_PAYMENT` receipts (₹199 + ₹2,926 = ₹3,125) are consumed by the Advance obligation; the RENT row remains with `fineThrough = null` and accrues rent fine indefinitely. E.Kavitha has no older pending Advance in the compared rows, so her ₹2,000 outstanding receipts clear on 09-Dec and the fine shows 4 days (matching her actual late rent timing).
- `backend/src/students/fine-cron.service.ts`:
  - `feeRows` includes every non-FINE/non-OUTSTANDING_PAYMENT row, including `ADVANCE` and `RENT` rows whose description matches `Outstanding Balance`.
  - Rent `configs` matches `type === 'RENT'` only; it does not exclude `isOutstandingDescription` (unlike frontend `outstanding.ts` and import-edit helper).
  - `resolveDueMonth` for outstanding RENT rows with explicit billingMonth uses that month; otherwise uses dueDate/createdAt month; the row can therefore generate/continue a Rent fine even though it is an outstanding-adjustment ledger item.
- Frontend `frontend/src/utils/outstanding.ts` / `frontend/src/pages/Fees.tsx` lines 623–675 categorize `isOutstandingDescription` or `isOutstandingPayment` as `other`, while plain `RENT` rows go to Rent; `CollectPaymentModal.tsx` sends outstanding payments through `FeesAPI.payOutstanding` with gross/discount/pending metadata.

**Consequences / verification:**
- Sneka.S: outstanding balance row ₹3,125 is in Outstanding/Other display, not Rent, but fine cron calculates ₹1,000 rent fine for 20 days because the row remains `PENDING` RENT with no payment cut-off. Actual December Rent ₹8,500 was also paid 09-Dec (late under due day 05-Dec, which could separately imply smaller late-rent fine if policy retains it).
- E.Kavitha: outstanding rows/payments affect ledger allocation too, but because no older pending Advance absorbed the outstanding payment, fine shows 4 days based on 09-Dec settlement (actual rent late under due day 05). Manual deletion of that fine was recreated.
- Any student with a pending ADVANCE security deposit older than `OUTSTANDING_PAYMENT` receipts is at risk of misallocated outstanding payments and persistent outstanding rent fines. This could affect more than the examples listed; full audit needed before any ledger correction.

**Proposed fix direction (do not change ledger allocation rules without manager approval — decision 4/5):**
- Introduce explicit ledger/fee subtype classification instead of relying on `transactionType = 'RENT'`: distinguish actual monthly rent invoices from `OUTSTANDING`/outstanding-balance adjustments (e.g., dedicated type/metadata or explicit helper exclusion in backend identical to `isOutstandingDescription`), exclude outstanding adjustments from Rent fine basis (or follow manager-approved rule if outstanding balance is meant to fine).
- Restrict `resolveFineThrough` obligations to the appropriate ledger: `OUTSTANDING_PAYMENT` should allocate only against actual outstanding invoices/adjustments it is meant to settle, not against unrelated pending `ADVANCE`/Security Deposit rows; classify obligations (e.g., only rows flagged outstanding, excluding `ADVANCE`, `ADVANCE_RENT`, `OUTSTANDING_PAYMENT`), and preserve existing general payment/allocation behavior for ordinary rent/EB/mess until business confirms.
- Align frontend `outstanding.ts`/`Fees.tsx`/`CollectPaymentModal.tsx` with backend classification and display so the outstanding row and fine basis agree.
- Add regression tests with older pending Advance + OUTSTANDING_PAYMENT and combined rows, plus an explicit ledger reconciliation report using read-only queries before data changes.

### Bug 5: Manual Fine Removal Is Not Durable

**Manual fine deletion/removal paths inspected:**

1. **`FeesService.moveToTrash(ids, userId)`** (`backend/src/fees/fees.service.ts` lines 405–429; controller routes `POST /fees/trash`, `DELETE /fees/:id` → `remove()` lines 2181–2184 and developer guard `assertDeveloper`):
   - Verifies active rows and updates `deletedAt = now`, `deletedBy = userId` in one transaction.
   - No `FineWaiver` row is created, no reason/waiver type is stored; trash rows can be restored via `restoreFromTrash`. Because the cron only sees non-deleted rows and recomputes from parent fees, a trashed pending fine is recreated on the next run when expected fine > 0. `findTrash` shows deleted rows for developer.
2. **`FeesService.setCategoryTotal(...)`** (`fees.service.ts` lines 2075–2135, called from `applyFeeImportRow` inside fee-sheet import):
   - Used for categories including `rent`, `eb`, `fine`, `advance` (`IMPORTABLE_CATEGORIES`). When lowering a total, it hard-deletes the newest pending rows (`tx.feeTransaction.delete`); when raising, updates/creates rows. For `fine` category, pending fines can be trimmed/deleted hard; no waiver is recorded and no fine-specific audit; the cron recalculates later.
3. **`EbBillsService.remove(id)`** (`backend/src/eb-bills/eb-bills.service.ts` lines 247–293):
   - Refuses if any student has a COMPLETED EB_BILL for that `billingCycle`; otherwise inside a transaction hard-deletes pending `EB_BILL` rows matching `description: EB Bill for <billingCycle>` for active students and deletes the `EbBill` row.
   - Does **not** explicitly delete or waive related pending FINE rows. Depending on other parent rows/orphan logic, stale/recreated EB fines can remain or reappear; no `FineWaiver` is created.
4. **`FineCronService.applyStudentFines(...)`** (`backend/src/students/fine-cron.service.ts`):
   - It removes pending late-fine rows in multiple places: `FineWaiver` matched rows (lines 99–117), orphan fines when no parent of that type exists (lines 137–161), duplicates/fully paid/stale rows, and legacy migration rows.
   - It creates/recreates pending fines whenever expected target > 0 and no pending row exists. It never treats a deleted/trashed fine as a waiver; only `FineWaiver` table rows (loaded as `student.fineWaivers` and checked through `buildFineWaiverSet`/`isFinePeriodWaived`) suppress generation.
5. **Existing `FineWaiver` infrastructure** (`backend/prisma/schema.prisma` model `FineWaiver`; `backend/src/common/fine-waiver.ts`; used in `fine-cron.service.ts` and `fees.service.ts`):
   - Schema: unique `(studentId, billingMonth, feeType)` with optional `reason`, timestamps; feeType values `rent`, `mess`, `eb`; production has 10 rows.
   - Cron deletes matching pending waived fines and filters waived periods out of expected calculation; preview excludes waived pending rows; but no controller/service method in the inspected `backend/src` writes `FineWaiver` rows (only reads; existing rows likely script/manual-created). Thus normal admin manual deletion does not create a durable waiver.

**Business semantics are unresolved:** manual removal might be intended as (a) a permanent waiver, (b) a temporary deletion that recalculation may recreate, or (c) correction of an incorrect fine. **Do not assume every manual deletion should become a permanent waiver.** Manager decision #6 is required. If permanent waiver is chosen, implement an explicit audited waiver action writing `FineWaiver` (and removing/hiding the pending row) with actor/reason; do not retroactively convert all historical deletions without review. If temporary/correction, preserve recalculation but add audit/reason and prevent accidental stale data; if correction, ensure corrected parent data stops lateness rather than relying on fine deletion.

---

## Section E — Proposed Fixes

Each bug section below lists: root cause; affected backend files/functions; affected frontend files/components; proposed code changes; schema/migration need; existing production data impact; risks/edge cases; rollback; and approval requirements.

### E.1 Fix Proposal — Fine Discount Reconciliation (Bug 1)

1. **Root cause:** Completed fine net `amount` is the only settlement credited; description metadata `Original Amount`, `Discount`, `Pending Balance` is ignored by cron and preview, recreating discounted residual/full fines.
2. **Affected backend files/functions:**
   - `backend/src/students/fine-cron.service.ts` → `applyStudentFines` (completedLateFines filtering, paidByMonth/untagged paid accumulation, target amount calculation).
   - `backend/src/fees/fees.service.ts` → `previewFine` (completedFines aggregation) and ideally shared reconciliation helper.
   - `backend/src/fees/fine-calculator.ts` (add shared parsing/settlement helpers or new `common/fine-settlement.ts`).
   - `backend/src/fees/fees.service.ts` `dispatchWhatsappReceiptForTransaction` / receipt parsing already reads metadata for receipts; ensure consistent parsing conventions.
3. **Affected frontend files/components:**
   - `frontend/src/components/CollectPaymentModal.tsx` (where metadata is written; ensure structured consistent values; possibly send explicit discount metadata if API fields added).
   - `frontend/src/pages/Fees.tsx` (`parseDiscountAmount` display/filter) and `frontend/src/utils/feeReconciliation.ts` (discount totals) for consistency.
   - `frontend/src/components/ReceiptModal.tsx` (receipt display; avoid showing stale payable fine after fix).
4. **Proposed code changes:**
   - Add shared parser for pipe-delimited metadata (`Original Amount`, `Discount`, `Pending Balance`) with strict anchored patterns and numeric validation; ignore notes text false positives.
   - Calculate settlement credit respecting full and partial discount policy once manager approves decision #3; recommended: credit net paid + validated granted discount capped by original/expected period; full discount yields zero pending; partial follows approved rule; do not use full-student `Pending Balance` as authoritative.
   - Sum multiple completed receipts per fee type/month safely, cap at expected target, preserve untagged legacy pool behavior and rounding to paise; ensure completed rows for non-matching fee types/months are not double-applied.
   - Use same helper in `previewFine` and cron for consistent amounts and descriptions.
   - Report/log malformed discount metadata rather than silently waiving or inflating.
5. **Schema change required?** Not strictly required for minimal parse-based fix. Recommended robust enhancement: add structured `originalAmount`, `discountAmount` (or JSON metadata) columns on `FeeTransaction`; optional audit fields for settlement. **Requires schema/migration only if structured columns chosen.**
6. **Migration required?** No migration for parse-only fix. If adding columns, a migration + optional conservative backfill from existing description metadata is required; no production data changes before approval.
7. **Existing production data impact:** Full-discount cases (Lakshmi Priya.S etc.) and previously reported partial-discount cases would stop showing residual fines after fix; **do not auto-delete/update historical fines** in this task. After approval, prepare read-only reconciliation identifying rows where discount metadata equals residual, review before any correction. Existing completed rows retained as receipts.
8. **Risks / edge cases:** partial discount policy unresolved; metadata malformed/absent; multiple receipts same month; over-credit if sum > expected; `Pending Balance` is overall not per fine; description notes containing `Discount:` could be misparsed; timezone/rounding; legacy untagged fines. Ensure completed fine rows for other fee types (`mess` etc.) handled; avoid hiding legitimate remaining balance under partial payment.
9. **Rollback approach:** Code revert to previous cron/preview behavior; parse-only fix writes no DB schema; any reconciliation corrections must use recorded audit/backup and be reversible (prefer not deleting history; use backup/report). Production backup available at path in Section A.
10. **Approval:** Partial discount semantics and whether discount waives remaining amount are `PENDING MANAGER APPROVAL` (Section G #3); fully discounted fine treatment requires review in conjunction with #2/#3.

### E.2 Fix Proposal — Stale Zero-Expected Fine Cleanup (Bug 2)

1. **Root cause:** Zero-expected periods/types are omitted from `expectedByType`; early return when `expectedByType.size === 0` skips all stale cleanup; cleanup loops only over positive expected types/months; orphan logic only checks whether any parent of type exists.
2. **Affected backend files/functions:**
   - `backend/src/students/fine-cron.service.ts` → `applyStudentFines` (period mapping, early return at line 228, expected map loop, stale deletion lines 390–399; orphan cleanup lines 137–161).
   - `backend/src/fees/fees.service.ts` → `previewFine` pending fine listing and `getFinePeriods` usage should reflect reconciled state.
   - `backend/src/fees/fine-calculator.ts` / shared reconciliation module for normalized period keys.
3. **Affected frontend files/components:** No direct calculation change required for cleanup; `frontend/src/pages/Fees.tsx` and `frontend/src/components/CollectPaymentModal.tsx` display the resulting pending fines from APIs; after backend cleanup, stale fine rows disappear from Fine column/preview. Ensure frontend `getOverdueDays`/`fine` display stays consistent.
4. **Proposed code changes:**
   - Remove early return before cleanup; run reconciliation for every student with active late-fine pending rows and every configured fee type, even when expected map is empty.
   - Build complete desired targets for every `(feeType, billingMonth)` including zero targets; treat paid-on-time, fully settled, waived, or absent-parent periods as target 0; delete/soft-delete stale pending rows for zero targets.
   - Normalize keys by fee type + billingMonth; for rows lacking billingMonth/description keys, handle migration carefully (do not wipe legacy/untagged pending rows without explicit migration rule).
   - Keep duplicate cleanup and legacy conversion; only operate on `isLateFine` late-fine rows; preserve completed receipts/history; consider soft-delete via `deletedAt` with reason for audit if business approves, otherwise existing hard-delete behavior with logging.
   - Add tests for all-zero expected, missing type, mixed positive/zero, EB month mapping (after Bug 3 policy).
5. **Schema change required?** No for core cleanup; optional use existing `deletedAt`/`deletedBy` soft-delete for audit (no schema change) or new audit record table if required by business.
6. **Migration required?** No migration required; existing stale pending rows become cleanup candidates and need review/approval before production execution (stale rows were identified read-only: Sharmili.S rent ₹100, Kaviya.S EB ₹20, Akshaya princila.C EB ₹70).
7. **Existing production data impact:** After deployment, cron would remove stale zero-expected pending fines and possibly change displayed totals; this task does not run cron/modify data. Review historical records before correction; do not mass-delete without approval. Positive expected fines (legitimate late cases) must remain unchanged.
8. **Risks / edge cases:** Incorrect zero calculation due to EB due-date policy or missing parents could delete legitimate fines; legacy rows without type/month tags; duplicate rows; paid-on-due-date boundary/timezone; `Amount = 0` but later correction; interactions with manual trash/waiver. Guard cleanup with dry-run/reconciliation report first and tests; never delete completed fines.
9. **Rollback approach:** Code revert; if soft-deleted rows used, restore from `deletedAt`; if hard-deleted in code, recover from production backup after review (backup path in Section A). Prefer soft-delete/audit for reversibility.
10. **Approval:** Cleanup of historical stale rows in production requires manager approval after reconciliation report (Section H steps 8–10).

### E.3 Fix Proposal — EB Due-Date Conflict (Bug 3)

1. **Root cause:** `EbBillsService` stores `dueDate = createdAt + 7` with null `billingMonth`; `getFinePeriods`/`resolveDueMonth` calculates due date solely from college fine-master day, ignoring stored EB due day; EB month inference from dueDate/createdAt conflicts with billing cycle and fine waiver keying.
2. **Affected backend files/functions:**
   - `backend/src/eb-bills/eb-bills.service.ts` → `create` (lines 123–132), `update` (lines 217–240), possibly `remove` synchronization.
   - `backend/src/common/fine-due-date.ts` → `resolveDueMonth`, `getFinePeriods`, `getFineDueDay`, `getMonthlyDueDate`, `resolveFineThrough` (depending policy).
   - `backend/src/students/fine-cron.service.ts` → `applyStudentFines` EB config and due-date basis.
   - `backend/src/fees/fees.service.ts` → `previewFine` and fine display/date logic.
   - `backend/src/fees/fine-calculator.ts` → description/date formatting if needed.
3. **Affected frontend files/components:**
   - `frontend/src/utils/dueDate.ts` → `getOverdueDays` (currently always uses college due day; must follow approved policy).
   - `frontend/src/pages/Fees.tsx` (overdue day note, EB row display/due dates).
   - `frontend/src/components/CollectPaymentModal.tsx` (fine preview quote/due display).
   - Receipt/WhatsApp templates if they print EB due date (backend `fees.service.ts`/`whatsapp`).
4. **Proposed code changes (post manager decision):**
   - **If Policy A (stored EB due date governs):** Teach `getFinePeriods`/`resolveDueMonth` to accept an explicit effective due date for EB_BILL rows from stored `dueDate` (fallback to fine-master day when missing); set/derive `billingMonth`/period key from EB billing cycle (e.g., `EB Bill for 2026-11` or new field) consistently; update preview/frontend overdue day display to use EB stored due date; ensure EB payment stop date and POSTPAID behavior are coherent.
   - **If Policy B (college fine-master due day governs):** Make EB creation/update set a consistent due date/description for the fine-master day (or explicitly document stored due date as informational) and set explicit billing period from EB cycle; mark older EB stored due dates as legacy; recalculate? Manager decision.
   - **If Policy C (explicit schedule):** Set both `billingMonth` and effective due date consistently on EB_BILL rows via `EbBillsService`, use them in fine engine; backfill legacy EB rows with approved rule.
   - Do not silently mix rules; centralize one function used by cron, preview, and frontend/tests. Keep no new policy selected by default until approval.
5. **Schema change required?** Existing `FeeTransaction.dueDate` and `billingMonth` already exist; schema change only if adding explicit EB fine due-date/billing-cycle columns or audit fields. Not mandatory if using existing dueDate/billingMonth + policy helper.
6. **Migration required?** Code-only possible for new EB rows; **data migration/backfill likely required** for existing EB rows with null `billingMonth`/inconsistent due dates if policy requires consistent stored schedule. Migration must be planned separately, backup first, and approved.
7. **Existing production data impact:** Changing EB due-date rule changes EB fine amounts for several students (examples: Anusuya ₹70→₹60 if stored due date, Bhavadharani ₹60→₹110, Madhumitha ₹70→₹120, Sneka/E.Kavitha ₹40→₹0 since paid before stored due date 10-Dec). Do not auto-update historical rows now; prepare before/after reconciliation report; manager review before corrections.
8. **Risks / edge cases:** PREPAID vs POSTPAID month shift; EB rows created before billingMonth existed; timezone midnight; description-based month parsing; partially paid/discounted EB; EB stored due date null/legacy; waivers keyed by wrong EB billing month; frontend overdue note mismatch; multiple EB bills in one month; `EbBillsService.update` description changes and existing EB rows.
9. **Rollback approach:** Implement policy behind a reviewed setting/feature flag if feasible or simple code revert; no schema/data mutation without approval; restore backup if migration/correction applied; re-run read-only verification.
10. **Approval:** **`PENDING MANAGER APPROVAL` — do not choose or implement a new EB due-date policy without manager approval (Section G #1).** Related fully discounted EB bill fine waiver is also pending (#2).

### E.4 Fix Proposal — Outstanding Balance & Payment Allocation (Bug 4)

1. **Root cause:** Outstanding-balance adjustments are stored as `transactionType = 'RENT'` and are treated as rent parents by cron; `resolveFineThrough` includes pending `ADVANCE`/other rows as obligations and applies `OUTSTANDING_PAYMENT` oldest-first across them, misallocating receipts; frontend categorizes outstanding rows separately from Rent.
2. **Affected backend files/functions:**
   - `backend/src/fees/fees.service.ts` → `applyFeeImportRow` (outstanding row creation lines ~1993–2001), `setCategoryTotal`, `payOutstanding`, `findAll`/`previewFine` ledger calculations, `isEditablePendingFeeRow`/`isOutstandingDescription` helpers.
   - `backend/src/common/fine-due-date.ts` → `resolveFineThrough` (obligation filtering/allocation).
   - `backend/src/students/fine-cron.service.ts` → `configs` rent matching (`type === 'RENT'` must exclude outstanding adjustments per approved rule), `feeRows`/`paymentRows` construction and `fineThrough` usage.
   - `backend/src/fees/fine-calculator.ts` if ledger classification helpers added.
3. **Affected frontend files/components:**
   - `frontend/src/utils/outstanding.ts` (`isOutstandingDescription`, `isOutstandingInvoice`, `isOutstandingPayment`, `buildOutstandingSummary`, `buildOutstandingTotals`, `calculatePendingDues`).
   - `frontend/src/pages/Fees.tsx` (grouping `category = 'other'` for outstanding; outstanding modal; payable rows).
   - `frontend/src/components/CollectPaymentModal.tsx` (outstanding payment payload; display/preview) and `frontend/src/utils/feeReconciliation.ts`.
4. **Proposed code changes (subject to decisions #4/#5):**
   - Explicitly classify outstanding adjustment rows in backend (shared helper matching frontend `isOutstandingDescription`; optionally dedicated `transactionType`/flag, e.g., `OUTSTANDING` or explicit `isOutstanding` boolean); exclude them from rent-fine parent matching per manager policy. If manager chooses outstanding balances should generate fine, implement explicit documented rule rather than accidental RENT match.
   - Change `feeRows`/`resolveFineThrough` obligations to exclude `ADVANCE`/Security Deposit and any non-outstanding rows from `OUTSTANDING_PAYMENT` allocation; allocate `OUTSTANDING_PAYMENT` only to actual outstanding ledger invoices, oldest-first within that ledger, preserving existing `payOutstanding` ledger model and no mutation of invoice amounts. For ordinary completed Rent/EB rows fineThrough continues from paidDate; payment allocation must not consume Advance or unrelated rows.
   - Ensure frontend display/outstanding modal/payment preview use same classification and ordering; no mismatch between Outstanding column and Rent fine basis.
   - Add reconciliation report queries before production data changes; if historical correction needed (e.g., allocate Sneka receipts), review with manager; do not rewrite existing payment/ledger rows automatically.
5. **Schema change required?** Optional: add explicit ledger/type/flag column or update allowed `transactionType` semantics/constraint for outstanding adjustments. Minimal fix can use existing description classification/helper without schema change; robust design recommends explicit structured field to avoid text-based classification. Migration required only if adding/changing columns; any transformation of existing RENT outstanding rows would be a data migration requiring approval (avoid silent type changes affecting frontend/API).
6. **Migration required?** Not for read-only logic/helper fix; yes if adding explicit outstanding flag/column or reclassifying existing historical rows. Prefer code fix first with read-only audit; do not change existing ledger allocation rules without verifying business meaning (manager decision #5).
7. **Existing production data impact:** Sneka.S rent fine ₹1,000 (and potentially other similar students with old Advance + OUTSTANDING_PAYMENT) would change after fix; E.Kavitha and others with outstanding rows should be reviewed; existing ledger rows remain untouched until approved corrections. Prepare read-only report of all outstanding-description RENT rows, ADVANCE rows, and OUTSTANDING_PAYMENT allocation to identify impacted students.
8. **Risks / edge cases:** Overpayment/partial outstanding payments, multiple outstanding invoices with same student, mixed rent/EB outstanding, `ADVANCE` vs `ADVANCE_RENT` distinct semantics, old imported rows lacking description marker, allocation ordering ties, POSTPAID/current cycle visibility, display vs payment mismatch, outstanding row with zero/negative adjustments, historical data with scripts/manual edits. Do not accidentally exclude legitimate rent rows or write off outstanding balances.
9. **Rollback approach:** Code revert; no DB changes for logic-only fix; any corrected allocation/ledger changes require audit trail/backup restore and manager-approved reconciliation; production backup available.
10. **Approval:** Whether outstanding balance rows may generate Rent fine (#4) and how `OUTSTANDING_PAYMENT` should be allocated (#5) are **`PENDING MANAGER APPROVAL`**. No ledger/allocation behavior change before approval.

### E.5 Fix Proposal — Durable Manual Fine Removal / Waiver (Bug 5)

1. **Root cause:** Manual removal paths (`moveToTrash`, `setCategoryTotal`, `EbBillsService.remove`) do not create durable waiver records; cron recomputes fines from parent fees and recreates them whenever target > 0. Existing `FineWaiver` table/helper is honored by cron/preview but no inspected admin write path creates waivers.
2. **Affected backend files/functions:**
   - `backend/src/fees/fees.service.ts` → `moveToTrash`, `restoreFromTrash`, `remove`, `setCategoryTotal`, `applyFeeImportRow`, `previewFine` (waiver display/filter).
   - `backend/src/eb-bills/eb-bills.service.ts` → `remove` (synchronize/waive related pending fines only per approved rule).
   - `backend/src/students/fine-cron.service.ts` → `applyStudentFines` (already honors `FineWaiver`; ensure robust handling).
   - `backend/src/common/fine-waiver.ts`; add controller/service endpoint(s) for explicit waiver/restoration.
   - `backend/src/students/students.controller.ts` or fees controller for waiver API with authorization/audit.
3. **Affected frontend files/components:**
   - `frontend/src/pages/Fees.tsx` (fee actions/trash; add/confirm explicit Waive vs Delete UI semantics, confirmation/reason).
   - `frontend/src/api/fees.api.ts` or students API client for waiver endpoint.
   - `frontend/src/components/CollectPaymentModal.tsx` / `Fees.tsx` display waived periods if applicable; `ReceiptModal.tsx` if waiver note shown.
4. **Proposed code changes (subject to decision #6):**
   - Manager decides semantics first. If permanent waiver: implement explicit "Waive fine" operation that writes `FineWaiver` `(studentId, billingMonth, feeType, reason)` (with actor/audit ideally) and removes/hides matching pending FINE row(s); cron already skips waived periods and deletes pending waived rows; preview filters waived. Do **not** convert existing manual deletions automatically; require explicit list/manager verification for historical waivers.
   - If temporary deletion / correction: keep recalculation semantics but add clearer audit/reason and ensure parent fee correction (amount/paidDate/deleted) is the primary action; do not call it a waiver; perhaps warn admin that cron will recalculate unless waiver is recorded.
   - Add interface authorization (admin/manager approval role), audit trail for reason/actor, conflict handling with restoreFromTrash; align `billingMonth` keys with EB policy (#1); optionally handle parent deletion synchronization per approved semantics.
   - `EbBillsService.remove` should explicitly reconcile related pending fines on EB deletion per approved rule (e.g., delete/waive? Do not assume permanent waiver without approval; maybe remove pending fine only if EB bill removed and no replacement, with audit).
   - `setCategoryTotal`: when fine rows are reduced/deleted via import, record audit/reason; avoid silent hard-delete where traceability needed (existing `deletedAt` can support soft delete).
5. **Schema change required?** Existing `FineWaiver` already stores student/month/feeType/reason/timestamps; no schema change strictly required for basic waiver. Optional recommended schema enhancement: add `createdBy`/`source`/approval/audit fields on `FineWaiver` or a `FineWaiverAudit` table; add structured audit on fee rows if soft delete reason needed. Requires schema/migration if chosen.
6. **Migration required?** No migration required to start honoring FineWaiver for new explicit waivers. If converting historical manual deletions to waivers, data migration/insert is required and must be approved/reviewed; not part of this task. If adding audit columns, migration required.
7. **Existing production data impact:** E.Kavitha, Sneka.S, JEBA JENITA PEARLIN K J, Niveditha N and others with historical manual deletion/recreation; existing `FineWaiver` 10 rows should be reviewed before change; do not bulk convert or mass-delete/waive historical fines. After explicit waiver feature, future waivers durable; historical cases need manual business decision.
8. **Risks / edge cases:** Accidental permanent waiver hiding genuinely owed fines; waiver key mismatch for EB due-month/billing-month and POSTPAID; duplicate/restored trash rows; multiple fine rows same period; permission misuse; reason/audit requirements; monthly recurring periods and partial months; waiver vs completed fine receipt (paid fines should remain receipts, not deleted); interaction with Bug 2 cleanup (don't delete completed history).
9. **Rollback approach:** Code revert; waiver rows are additive/auditable and can be removed by authorized operator after review; avoid hard-deleting original fine rows (prefer soft-delete/trash or preserve audit); rely on backup/report; test restore workflow.
10. **Approval:** Semantics of manual fine removal (permanent waiver vs temporary deletion vs correction) and rules for who may waive are **`PENDING MANAGER APPROVAL`** (Section G #6). Do not assume every manual deletion becomes permanent waiver.

---

## Section F — Regression Test Plan

All tests should run against a separate test database/environment (never production `VSR-HMS`), using frozen clock dates and deterministic timezone (`Asia/Kolkata` business dates) as appropriate. Extend existing specs: `backend/src/students/fine-cron.service.spec.ts`, `backend/src/common/fine-due-date.spec.ts`, `backend/src/fees/fine-scenarios.spec.ts`, `backend/src/fees/fees.service.spec.ts`; add frontend tests where UI behavior changes.

| # | Scenario | Setup / Steps | Expected result |
|---|---|---|---|
| 1 | **Full Fine discount** | Completed fine row for a month with expected fine ₹200, description metadata `Original Amount: 200 \| Discount: 200`, net `amount = 0`; parent fee paid. Run preview and cron. | Pending fine for that type/month is **₹0 / absent**; cron does not recreate ₹200; completed receipt preserved; preview matches cron. |
| 2 | **Partial Fine discount** | Completed fine row expected ₹200, `Original Amount: 200 \| Discount: 34.40`, net `amount = 165.60`; run preview/cron. | Behavior follows manager-approved rule (decision #3): if discount is concession → pending **₹0**; if discount is not a concession → remaining **₹34.40**; test explicitly asserts chosen policy, never the current inconsistent residual bug silently. |
| 3 | **Multiple Fine payments** | Two or more completed fine receipts for same fee type/month (e.g., ₹100 + ₹50 against ₹150), including one discounted receipt; parent paid; run preview/cron. | Credits sum correctly and are capped at expected; no duplicate pending fine if fully settled; correct residual only if underpaid; no double counting. |
| 4 | **Rent paid on or before due date** | Pending/paid Rent with `billingMonth` due on day 5; paid on day 5 (or earlier); run cron with all types zero and with another fee type positive. | Expected Rent fine **₹0**; any existing pending Rent fine is removed even when expected map is empty or other types positive. |
| 5 | **Rent paid after due date** | Rent due day 5 paid on day 11 (6 days late); run cron same day and next day. | Fine = **6 × daily rate** (e.g., ₹300 @ ₹50/day), stops accruing after paid date, description matches; next-day run does not increase or duplicate. |
| 6 | **EB paid before stored due date** | EB_BILL stored `dueDate` 10-Dec, paid 09-Dec; college fine due day 5; run cron/preview/UI. | Under manager-approved policy: if stored EB due date governs → **no EB fine**; test asserts policy; explicitly guards against current contradictory fine. For example Sneka/E.Kavitha-style case. |
| 7 | **EB paid after stored due date** | EB_BILL stored `dueDate` 10-Dec, paid 21-Dec; college fine day 15; run cron/preview. | Expected days/amount based on approved policy: stored due date → 11 days × rate (e.g., ₹110 @₹10/day); college due day → 6 days × ₹10 = ₹60; test asserts chosen policy and consistent displayed due date/days. |
| 8 | **Zero-value Rent** | Completed/pending Rent with amount ₹0 (fully discounted/zero) and/or zero amount row; run cron. | No Rent fine generated; any stale pending Rent fine removed; zero parent does not cause division/NaN or phantom overdue days. |
| 9 | **Zero-value EB** | EB_BILL amount ₹0 (Original ₹178, Discount ₹178, paid after stored due); run cron/preview/UI. | Under manager-approved decision #2, zeroed/discounted EB does not create fine (or if business explicitly requires late fine on gross, amount/rule is explicitly documented and tested); no stale pending residual. Anusuya.R-style case must not silently charge ₹70. |
| 10 | **Outstanding Balance with matching payments** | Pending `RENT` row description `Outstanding Balance (adjusted from fees sheet)` with matching completed `OUTSTANDING_PAYMENT` receipts; no other overdue rent. Run cron/preview. | No Rent fine is generated from the outstanding adjustment row; outstanding ledger shows paid/remaining correctly; no double counting in Fees page. |
| 11 | **Outstanding payment when an older Advance exists** | Student has older pending `ADVANCE` (Security Deposit) and newer outstanding-balance invoice; `OUTSTANDING_PAYMENT` receipts settle outstanding invoice; run `resolveFineThrough`/cron/preview. | OUTSTANDING_PAYMENT applies only to intended outstanding ledger, not older Advance; outstanding row fine cutoff = payment date; Advance balance untouched; no continuing Rent fine (Sneka.S-style). |
| 12 | **Manual Fine waiver followed by cron execution** | Explicit waiver action creates `FineWaiver` for (student, feeType, billingMonth, reason); pending fine exists; run cron twice and preview. | Waived pending fine is removed/not recreated across repeated cron runs; preview excludes it; completed/paid fines remain; unauthorized user cannot waive. Also test deletion-only behavior separately per manager decision #6. |
| 13 | **Deleted parent Rent/EB with existing pending Fine** | Delete parent via fee trash (`moveToTrash`) and via EB bill removal (`EbBillsService.remove`), both with and without replacement parent row; existing pending fine present; run cron. | Pending fine for deleted period/type is removed as orphan/stale per approved policy; replacement parent does not leave duplicate/stale fine; no orphan fines; audit/trash behavior recorded; paid parents refused/handled safely. |
| 14 | **Fine cleanup when expected amount is zero** | Student has pending late fine row but parent fee paid on due date/zero expected; ensure expected map would be empty; run cron. | Cleanup executes despite empty expected map; stale pending row is deleted/soft-deleted; no other students/legitimate rows affected; repeated run idempotent. |
| 15 | **Repeated cron execution without duplicate Fine records** | Run `handleDailyFines`/`applyStudentFines` twice same day and across next day with fixed data. | Same fine row updated in place (amount/description/due date), no duplicate pending rows for same type/month; amounts stable same day; deterministic. |
| 16 | **Legitimate late Fine preservation** | Late Rent/EB (e.g., Bhavadharani.g Rent ₹300/EB ₹60; Madhumitha.V EB ₹70; E.Kavitha Rent ₹200 under current rule) with paid dates after due; run cron and cleanup. | Legitimate positive fines are preserved with correct amounts/days under approved policy; zero-cleanup/waiver logic does not remove them; no mass deletion/update. |

Additional test hygiene:
- Cover `getFinePeriods` due-date boundary (due day itself not overdue; next day 1 day), POSTPAID month shift, short-month clamp, timezone IST vs UTC, rounding to paise, partial payments and legacy/untagged fine rows.
- Test both cron and `previewFine` agree for every scenario; test frontend overdue note and payable Fine amounts reflect same policy and don't show stale rows.
- For any test involving manager decisions (#1–#6), encode the approved decision explicitly; do not assert the old buggy behavior as expected.

---

## Section G — Manager Decisions Required

All items below are unresolved business rules and are marked **`PENDING MANAGER APPROVAL`**. No policy has been changed in this task; do not implement guesses.

1. **EB Fine due date: stored EB due date or college fine-master due day?**
   - Decision needed on whether EB fine accrual uses the EB_BILL transaction's stored `dueDate` (`createdAt + 7 days`) or the college fine-master day (`College.dueDate` day, e.g., 5 for PREPAID/JKKN, 15 for SSM/POSTPAID), including how EB billing month/POSTPAID cycle and legacy null `billingMonth` rows are treated.
   - Impacts amounts/validity examples: Sneka.S and E.Kavitha EB ₹40 (paid 09-Dec before stored EB due 10-Dec); Anusuya.R ₹70 vs ₹60; Bhavadharani.g ₹60 vs ₹110; Madhumitha.V ₹70 vs ₹120; Lakshmi Priya.S EB ₹40.
   - **Status: `PENDING MANAGER APPROVAL`.**

2. **Should a fully discounted / zeroed EB bill waive its related Fine?**
   - Decision needed whether an EB bill fully discounted to ₹0 (e.g., Anusuya.R: Original ₹178, Discount ₹178, net ₹0, paid 22-Dec) should have no related late fine (and any previously generated fine removed), or whether a fine on the gross amount before discount is still intended.
   - **Status: `PENDING MANAGER APPROVAL`.**

3. **How should partial Fine discounts affect the remaining balance?**
   - Decision needed whether a granted discount is a permanent concession that counts toward settling the fine (recommended for avoiding residual equal to discount) or only reduces the payable amount while leaving the discounted portion as a remaining balance; also confirm treatment of `Original Amount`, `Discount`, `Pending Balance` metadata, multiple fine receipts, and whether `Pending Balance` can ever be used per fine.
   - **Status: `PENDING MANAGER APPROVAL`.**

4. **Should Outstanding Balance Rent rows generate Rent Fine?**
   - Decision needed whether `Outstanding Balance (adjusted from fees sheet)` / historical outstanding adjustment rows stored as `transactionType = 'RENT'` should accrue Rent fine at all (current frontend hides them from Rent column), and how actual completed Rent late fines (e.g., Sneka/E.Kavitha December Rent paid 09-Dec vs due 05-Dec) should be treated separately during reconciliation.
   - **Status: `PENDING MANAGER APPROVAL`.**

5. **How should `OUTSTANDING_PAYMENT` be allocated?**
   - Decision needed on whether `OUTSTANDING_PAYMENT` receipts apply only to actual outstanding invoice/adjustment rows (oldest-first within that outstanding ledger) and must never consume older pending `ADVANCE`/Security Deposit or unrelated pending fees; confirm behavior for partial/multiple outstanding invoices, overpayments, and existing historical allocations (Sneka.S ₹199+₹2,926 vs older `ADVANCE` ₹10,000).
   - **Status: `PENDING MANAGER APPROVAL`.**

6. **Should manual Fine removal mean permanent waiver?**
   - Decision needed on the intended meaning of manual deletion/removal (`FeesService.moveToTrash`, `FeesService.setCategoryTotal`, `EbBillsService.remove`, admin manual deletions): permanent fine waiver (requiring audited `FineWaiver`/reason/actor), temporary deletion subject to cron recalculation, or correction of an incorrect fine (fix parent data instead).
   - Also decide whether historic manual deletions (e.g., E.Kavitha deleted 09-Dec via `ADMIN_MANUAL_FINE_REMOVAL`, Sneka/JEBA/Niveditha previously reported) should be treated as waivers or recalculated/reviewed individually; do not bulk-convert.
   - **Status: `PENDING MANAGER APPROVAL`.**

---

## Section H — Safe Implementation Sequence

Do not mass-delete, mass-update, or automatically waive historical production Fine records. Future work should follow this order and stop at approval gates.

1. **Complete and verify backup.**
   - Done for this task: custom-format `pg_dump` created at `/root/VSR_HMS/backups/production-fees-fine-20261225_113912/VSR_HMS_20261225_113912_IST.dump` (1,135,965 bytes) and verified via `pg_restore --list`.
   - Before any later remediation, perform a test restore into a separate test database (Section A.5) and copy the backup to encrypted external storage with checksum verification (Section A.6).
2. **Review existing code and confirm root causes.**
   - Done in this report (Sections C–E). Read-only production checks confirm the seven named student examples and baseline scope; do not call write-capable endpoints (including `/fees`) or run any UPDATE/INSERT/DELETE/TRUNCATE/ALTER/migration on production during planning.
3. **Obtain manager approval for unresolved business rules.**
   - Resolve Section G decisions #1–#6 (`PENDING MANAGER APPROVAL`), especially EB due-date policy, fully discounted EB bill treatment, partial fine discount, outstanding balance rent fine, OUTSTANDING_PAYMENT allocation, and manual deletion/waiver semantics.
4. **Implement backend fixes.**
   - Following approved rules, implement shared settlement/classification helpers, fix `FineCronService.applyStudentFines`, `FeesService.previewFine`/trash/import paths, `EbBillsService`, `fine-due-date.ts`, and waiver API/audit as approved.
5. **Implement frontend fixes if required.**
   - Align `CollectPaymentModal.tsx`, `Fees.tsx`, `dueDate.ts`, `outstanding.ts`, `feeReconciliation.ts`, and waiver/trash UI with approved backend behavior; ensure displayed overdue days/fines match.
6. **Add regression tests.**
   - Implement Section F scenarios 1–16 plus unit tests; update existing test suites; all tests must encode approved business rules, not old buggy behavior.
7. **Test using a separate test database.**
   - Restore backup into a fresh test database (never production), apply migrations only to test database, run automated tests and manual/API scenario tests there; verify backup restore works and compare expected outputs.
8. **Prepare a production reconciliation report.**
   - Using read-only production SQL only, produce before/after impact lists per bug: affected pending fines, students, amounts, differences under approved policy; flag cases requiring business judgement (e.g., Sneka outstanding row vs actual late rent; Anusuya zeroed EB; manual deletion cases; legitimate late fines such as Bhavadharani/Madhumitha/"E.Kavitha Rent"). Do not modify production data.
9. **Review affected historical Fine records before any correction.**
   - Manager/business reviews the reconciliation report and explicitly approves or rejects each category/correction; distinguish confirmed incorrect, potentially incorrect, and legitimate fines. Never mass-delete/mass-update/auto-waive historical records; if corrections approved, use audited, backed-up, reversible procedures.
10. **Obtain approval before production deployment.**
    - Review code diff, test results, rollback plan, migration plan (if any), and production reconciliation scope; obtain explicit deployment approval.
11. **Deploy with a rollback plan.**
    - Deploy during an agreed window with backups/verified restore path, feature/config controls if available, migration backup first (if approved), and documented rollback steps (code revert; restore/restore-audit for data changes). No PM2 restart/deploy/migration is performed in this task.
12. **Verify production behavior after deployment.**
    - Read-only post-deploy checks: cron/preview results, fine rows/amounts per approved policy, no duplicate/stale fines, no unintended changes to legitimate fines, outstanding ledger consistency, frontend display and receipts; monitor logs/audit and keep backup until sign-off.

---

## Appendix — Task Compliance / Warnings

- **No application source code modified:** `git status --short --untracked-files=no` remained empty; only documentation and backup files were created, outside existing files.
- **No production business data modified:** no UPDATE/INSERT/DELETE/TRUNCATE/ALTER/migration was run; all database inspections used read-only SQL with `PGOPTIONS='-c default_transaction_read_only=on'`; no API endpoint with write side effects was called during this task (the earlier `GET /fees` invoice-number side effect is disclosed in the baseline report and was not repeated here).
- **No PM2 restart, deploy/rebuild, cron change, or env change performed.**
- **Existing backups/reports not overwritten:** new timestamped backup directory/file created; report stored in new backup directory with unique filename; prior `fees-production-verification.md` and root backup files were untouched.
- **Limitations/warnings:**
  - Backup is archive-verified (`pg_restore --list`) but **not yet test-restored**; perform test restore and external copy before destructive remediation.
  - Production evidence for the 7 named students was verified read-only; broader audit examples (other partial discounts, stale rows, manual deletions) are labelled as previously reported evidence from `fees-production-verification.md` where not independently re-queried.
  - Business policies for EB due date, fully discounted EB bills, partial fine discounts, outstanding balance rent fines, OUTSTANDING_PAYMENT allocation, and manual removal/waiver semantics remain **`PENDING MANAGER APPROVAL`**. No policy has been chosen and no fixes implemented.
  - Do not expose backup contents (contains complete production data) or credentials; secure external copies.
