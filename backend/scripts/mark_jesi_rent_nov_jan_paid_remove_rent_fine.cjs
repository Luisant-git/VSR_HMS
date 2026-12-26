/**
 * Mark Jesi.S (Reg 228, Room A12) November 2026 rent as paid for 3 months
 * (Nov 2026, Dec 2026, Jan 2027) and remove the November 2026 rent late fine.
 *
 * - RENT Nov 2026: ₹6,000 -> ₹18,000 COMPLETED (3 months x ₹6,000)
 * - Student.rentPaidUntil -> 31 Jan 2027 (Fees page Advance Rent Balance = ₹6,000)
 * - Rent fine Nov 2026 (₹550) -> soft-deleted
 * - FineWaiver (rent, 2026-11) -> prevents FineCronService / previewFine from
 *   ever recreating the November 2026 rent fine
 *
 * Mess, EB bill and EB fine are left untouched.
 *
 * Usage:
 *   node scripts/mark_jesi_rent_nov_jan_paid_remove_rent_fine.cjs            # dry run
 *   node scripts/mark_jesi_rent_nov_jan_paid_remove_rent_fine.cjs --execute  # apply
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const AUDIT_PATH = path.resolve(
  __dirname,
  'mark-jesi-rent-nov-jan-paid-remove-rent-fine-audit.json',
);
const STUDENT_ID = 'ea22387c-c902-4025-a8e5-4aa522949d81';
const EXPECTED = {
  name: 'Jesi.S',
  regNo: '228',
  roomNo: 'A12',
  monthlyRent: 6000,
};
const RENT_ROW_ID = 'bfd0f865-96de-42f1-9594-1fd75c6e9a78';
const RENT_FINE_ROW_ID = '033a1095-8b2c-4ac7-9ac8-190cc2e209c9';
const BILLING_MONTH = '2026-11';
const FINE_BILLING_MONTH = '2026-11';
const FINE_TYPE = 'rent';
const FINE_AMOUNT = 550;
const MONTHS = 3;
const COVERED_MONTHS = ['2026-12', '2027-01'];
const PAYMENT_DATE = '2026-12-26';
const PAYMENT_MODE = 'CASH';
const DELETED_BY_TAG = 'ADMIN_REMOVE_NOV_RENT_FINE_DEC_2026';
const WAIVER_REASON = `ADMIN_DELETED_FINE:${DELETED_BY_TAG}`;

const roundMoney = (value) => Math.round((Number(value) || 0) * 100) / 100;

function endOfMonthNoon(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0, 12, 0, 0);
}

async function main() {
  const execute = process.argv.includes('--execute');
  const now = new Date();
  const paidDate = new Date(`${PAYMENT_DATE}T12:00:00`);
  const rentPaidUntil = endOfMonthNoon('2027-01');
  const totalRentAmount = roundMoney(EXPECTED.monthlyRent * MONTHS);

  const student = await prisma.student.findUnique({ where: { id: STUDENT_ID } });
  if (!student) throw new Error(`Student not found: ${STUDENT_ID}`);
  if (
    student.name !== EXPECTED.name ||
    student.regNo !== EXPECTED.regNo ||
    student.roomNo !== EXPECTED.roomNo
  ) {
    throw new Error(
      `Student mismatch: ${student.name} (${student.regNo}) room ${student.roomNo}`,
    );
  }
  if (roundMoney(student.rent) !== EXPECTED.monthlyRent) {
    throw new Error(`Unexpected rent for ${student.name}: ${student.rent}`);
  }

  const [rentRow, fineRow, coveredRentRows] = await Promise.all([
    prisma.feeTransaction.findUnique({ where: { id: RENT_ROW_ID } }),
    prisma.feeTransaction.findUnique({ where: { id: RENT_FINE_ROW_ID } }),
    prisma.feeTransaction.findMany({
      where: {
        studentId: STUDENT_ID,
        transactionType: 'RENT',
        status: 'PENDING',
        deletedAt: null,
        billingMonth: { in: COVERED_MONTHS },
      },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  if (!rentRow) throw new Error(`Rent row not found: ${RENT_ROW_ID}`);
  if (rentRow.studentId !== STUDENT_ID) throw new Error('Rent row belongs to another student.');
  if (rentRow.deletedAt) throw new Error('Rent row is deleted.');
  if (String(rentRow.transactionType).toUpperCase() !== 'RENT') {
    throw new Error(`Unexpected type for rent row: ${rentRow.transactionType}`);
  }
  if (rentRow.status === 'COMPLETED') throw new Error('Rent row is already paid.');
  if (rentRow.billingMonth !== BILLING_MONTH) {
    throw new Error(`Unexpected rent billing month: ${rentRow.billingMonth}`);
  }
  if (roundMoney(rentRow.amount) !== EXPECTED.monthlyRent) {
    throw new Error(`Unexpected rent amount: ${rentRow.amount}`);
  }

  if (!fineRow) throw new Error(`Rent fine row not found: ${RENT_FINE_ROW_ID}`);
  if (fineRow.studentId !== STUDENT_ID) throw new Error('Fine row belongs to another student.');
  if (fineRow.deletedAt) throw new Error('Rent fine row is already removed.');
  if (String(fineRow.transactionType).toUpperCase() !== 'FINE') {
    throw new Error(`Unexpected type for fine row: ${fineRow.transactionType}`);
  }
  if (!/late fine accumulation\s*-\s*rent/i.test(String(fineRow.description || ''))) {
    throw new Error(`Row is not a rent fine: ${fineRow.description}`);
  }
  if (fineRow.billingMonth !== FINE_BILLING_MONTH) {
    throw new Error(`Unexpected fine billing month: ${fineRow.billingMonth}`);
  }
  if (roundMoney(fineRow.amount) !== FINE_AMOUNT) {
    throw new Error(`Unexpected rent fine amount: ${fineRow.amount}`);
  }

  const baseDescription = String(rentRow.description || '').split('|')[0].trim();
  const newDescription =
    `${baseDescription} | Paid for ${MONTHS} Months (Nov - Jan 2027)`;

  const audit = {
    mode: execute ? 'EXECUTE' : 'DRY_RUN',
    executedAt: execute ? now.toISOString() : null,
    student: {
      id: student.id,
      name: student.name,
      regNo: student.regNo,
      manualRegsiName: student.manualRegsiName,
      roomNo: student.roomNo,
      monthlyRent: student.rent,
    },
    paidDate: paidDate.toISOString(),
    paymentMode: PAYMENT_MODE,
    rent: {
      id: rentRow.id,
      invoiceNumber: rentRow.invoiceNumber,
      billingMonth: rentRow.billingMonth,
      previousStatus: rentRow.status,
      previousAmount: Number(rentRow.amount) || 0,
      newStatus: 'COMPLETED',
      newAmount: totalRentAmount,
      months: MONTHS,
      newDescription,
      rentPaidUntil: rentPaidUntil.toISOString(),
      expectedAdvanceRentBalance: EXPECTED.monthlyRent,
    },
    removedFine: {
      id: fineRow.id,
      invoiceNumber: fineRow.invoiceNumber,
      amount: Number(fineRow.amount) || 0,
      billingMonth: fineRow.billingMonth,
      description: fineRow.description,
      deletedBy: DELETED_BY_TAG,
    },
    fineWaiver: {
      studentId: STUDENT_ID,
      billingMonth: FINE_BILLING_MONTH,
      feeType: FINE_TYPE,
      reason: WAIVER_REASON,
    },
    coveredPendingRentRows: coveredRentRows.map((row) => ({
      id: row.id,
      billingMonth: row.billingMonth,
      amount: Number(row.amount) || 0,
      description: row.description,
    })),
  };

  console.log(`Student: ${student.name} (${student.manualRegsiName || student.regNo}, Room ${student.roomNo})`);
  console.log(`Paid date: ${paidDate.toISOString()} | Mode: ${PAYMENT_MODE}`);
  console.log(
    `  ${execute ? 'PAYING' : 'WOULD PAY'}: RENT ${BILLING_MONTH} | ₹${EXPECTED.monthlyRent} x ${MONTHS} = ₹${totalRentAmount} | ${rentRow.invoiceNumber}`,
  );
  console.log(
    `  ${execute ? 'SETTING' : 'WOULD SET'}: rentPaidUntil -> ${rentPaidUntil.toISOString()} (Advance Rent Balance ₹${EXPECTED.monthlyRent})`,
  );
  console.log(
    `  ${execute ? 'REMOVING' : 'WOULD REMOVE'}: RENT FINE ${fineRow.billingMonth} | ₹${FINE_AMOUNT} | ${fineRow.description}`,
  );
  console.log(
    `  ${execute ? 'SAVING' : 'WOULD SAVE'}: FineWaiver ${FINE_TYPE}:${FINE_BILLING_MONTH} (prevents recreation)`,
  );
  if (coveredRentRows.length > 0) {
    console.log(
      `  ${execute ? 'COVERING' : 'WOULD COVER'}: ${coveredRentRows.length} pending rent row(s) for ${COVERED_MONTHS.join(', ')}`,
    );
  }

  if (execute) {
    await prisma.$transaction(async (tx) => {
      const updatedRent = await tx.feeTransaction.updateMany({
        where: {
          id: RENT_ROW_ID,
          studentId: STUDENT_ID,
          transactionType: 'RENT',
          billingMonth: BILLING_MONTH,
          status: 'PENDING',
          deletedAt: null,
        },
        data: {
          status: 'COMPLETED',
          amount: totalRentAmount,
          paymentMode: PAYMENT_MODE,
          paidDate,
          description: newDescription,
        },
      });
      if (updatedRent.count !== 1) {
        throw new Error(`Expected to update 1 rent row, updated ${updatedRent.count}.`);
      }

      const removedFine = await tx.feeTransaction.updateMany({
        where: {
          id: RENT_FINE_ROW_ID,
          studentId: STUDENT_ID,
          transactionType: 'FINE',
          billingMonth: FINE_BILLING_MONTH,
          deletedAt: null,
        },
        data: {
          deletedAt: now,
          deletedBy: DELETED_BY_TAG,
        },
      });
      if (removedFine.count !== 1) {
        throw new Error(`Expected to remove 1 rent fine row, updated ${removedFine.count}.`);
      }

      if (coveredRentRows.length > 0) {
        await tx.feeTransaction.updateMany({
          where: {
            id: { in: coveredRentRows.map((row) => row.id) },
            studentId: STUDENT_ID,
            transactionType: 'RENT',
            status: 'PENDING',
            deletedAt: null,
          },
          data: {
            deletedAt: now,
            deletedBy: 'COVERED_BY_MULTI_MONTH_RENT',
          },
        });
      }

      await tx.fineWaiver.upsert({
        where: {
          studentId_billingMonth_feeType: {
            studentId: STUDENT_ID,
            billingMonth: FINE_BILLING_MONTH,
            feeType: FINE_TYPE,
          },
        },
        update: { reason: WAIVER_REASON },
        create: {
          studentId: STUDENT_ID,
          billingMonth: FINE_BILLING_MONTH,
          feeType: FINE_TYPE,
          reason: WAIVER_REASON,
        },
      });

      const updatedStudent = await tx.student.updateMany({
        where: { id: STUDENT_ID },
        data: { rentPaidUntil },
      });
      if (updatedStudent.count !== 1) {
        throw new Error(`Expected to update 1 student, updated ${updatedStudent.count}.`);
      }
    });
    console.log(`\nRent marked paid (Nov-Jan) and Nov rent fine removed with waiver. Audit saved to ${AUDIT_PATH}`);
  } else {
    console.log('\nDRY RUN: no changes made. Run with --execute to apply.');
  }

  fs.writeFileSync(AUDIT_PATH, JSON.stringify(audit, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
