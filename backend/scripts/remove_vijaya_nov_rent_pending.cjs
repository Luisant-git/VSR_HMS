const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

// Remove Vijaya.P's already-generated November 2026 rent payable row and its
// late rent fine. Her rent is paid through June 2027 (rentPaidUntil set), so
// these rows must not remain payable. Mess and EB fine are left untouched.
const STUDENT = {
  id: '372383a9-2dfe-4409-9045-1a96a8385adb',
  regNo: '107',
  name: 'Vijaya.P',
};
const ROWS = [
  {
    id: '8311b643-25f1-4d0e-9d29-5aa5ac823aef',
    transactionType: 'RENT',
    amount: 5000,
    billingMonth: '2026-11',
    label: 'November 2026 Room Rent',
  },
  {
    id: 'ac66758f-6686-4aaa-ac99-dddbabaf5a3d',
    transactionType: 'FINE',
    amount: 450,
    billingMonth: '2026-11',
    label: 'Rent late fine for November 2026',
  },
];
const DELETED_BY = 'REMOVED_BY_REQUEST_ADVANCE_RENT_PAID';
const AUDIT_PATH = path.resolve(__dirname, 'remove-vijaya-nov-rent-pending-audit.json');

const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = new PrismaClient();

  try {
    const student = await prisma.student.findUnique({
      where: { id: STUDENT.id },
      select: {
        id: true,
        regNo: true,
        name: true,
        roomNo: true,
        rent: true,
        rentPaidUntil: true,
        advanceRentBalance: true,
      },
    });
    if (!student) throw new Error(`Student not found: ${STUDENT.id}`);
    if (student.name !== STUDENT.name || student.regNo !== STUDENT.regNo) {
      throw new Error(`Student mismatch: ${student.name} (${student.regNo})`);
    }
    if (!student.rentPaidUntil || student.rentPaidUntil < new Date('2027-06-01T00:00:00Z')) {
      throw new Error(`rentPaidUntil is not paid through June 2027: ${student.rentPaidUntil}`);
    }

    const findings = [];
    for (const row of ROWS) {
      const current = await prisma.feeTransaction.findUnique({ where: { id: row.id } });
      if (!current) throw new Error(`Fee row not found: ${row.id}`);
      if (current.studentId !== STUDENT.id) throw new Error(`Row ${row.id} belongs to another student`);
      if (current.deletedAt) throw new Error(`Fee row already deleted: ${row.id}`);
      if (current.status !== 'PENDING') throw new Error(`Fee row is not PENDING: ${row.id} = ${current.status}`);
      if (String(current.transactionType).toUpperCase() !== row.transactionType) {
        throw new Error(`Unexpected type for ${row.id}: ${current.transactionType}`);
      }
      if (roundMoney(current.amount) !== row.amount) {
        throw new Error(`Unexpected amount for ${row.id}: ${current.amount}`);
      }
      if (current.billingMonth !== row.billingMonth) {
        throw new Error(`Unexpected billing month for ${row.id}: ${current.billingMonth}`);
      }
      findings.push({
        id: current.id,
        label: row.label,
        transactionType: current.transactionType,
        amount: Number(current.amount || 0),
        billingMonth: current.billingMonth,
        status: current.status,
        description: current.description,
        invoiceNumber: current.invoiceNumber,
      });
    }

    const plan = {
      student: {
        id: student.id,
        name: student.name,
        regNo: student.regNo,
        roomNo: student.roomNo,
        rent: student.rent,
        rentPaidUntil: student.rentPaidUntil,
        advanceRentBalance: student.advanceRentBalance,
      },
      rows: findings,
      deletedBy: DELETED_BY,
    };

    console.log({ mode: execute ? 'EXECUTE' : 'DRY_RUN', ...plan });
    if (!execute) {
      console.log('DRY RUN: no changes made. Run with --execute to apply.');
      return;
    }

    const executedAt = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const update = await tx.feeTransaction.updateMany({
        where: {
          id: { in: ROWS.map((row) => row.id) },
          studentId: STUDENT.id,
          status: 'PENDING',
          deletedAt: null,
        },
        data: { deletedAt: executedAt, deletedBy: DELETED_BY },
      });
      if (update.count !== ROWS.length) {
        throw new Error(`Expected to remove ${ROWS.length} rows, updated ${update.count}.`);
      }
      return { removedRows: update.count };
    });

    const audit = {
      executedAt: executedAt.toISOString(),
      action: 'SOFT_DELETE_PENDING_NOV_2026_RENT_AND_RENT_FINE',
      ...plan,
      result,
    };
    fs.writeFileSync(AUDIT_PATH, JSON.stringify(audit, null, 2));

    console.log({ status: 'EXECUTED', ...result, auditSavedTo: AUDIT_PATH });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
