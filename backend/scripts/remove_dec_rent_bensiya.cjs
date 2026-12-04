const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

// One-off adjustment: remove the December 2026 room rent (₹7,500) for
// BENSIYA MATHAI so it no longer appears on the Fees page. The row is
// soft-deleted (moved to fee trash) so it can be restored if needed.
const STUDENT = {
  id: 'f43046bb-b4ee-409c-ab70-2efa50b8806d',
  regNo: 'HST-2026-061',
  name: 'BENSIYA MATHAI',
};
const BILLING_MONTH = '2026-12';
const EXPECTED_RENT_AMOUNT = 7500;
const DELETED_BY = 'REMOVED_BY_REQUEST_DEC_RENT';
const AUDIT_PATH = path.resolve(__dirname, 'remove-dec-rent-bensiya-audit.json');

const normalize = (value) => String(value || '').replace(/\s+/g, ' ').trim().toUpperCase();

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
        mobileNo: true,
        rent: true,
        status: true,
      },
    });

    if (!student) {
      throw new Error(`Student not found: ${STUDENT.name} (${STUDENT.regNo})`);
    }
    if (student.regNo !== STUDENT.regNo || normalize(student.name) !== normalize(STUDENT.name)) {
      throw new Error(
        `Student identity mismatch. Expected ${STUDENT.name} (${STUDENT.regNo}), found ${student.name} (${student.regNo}).`,
      );
    }

    const rentRows = await prisma.feeTransaction.findMany({
      where: {
        studentId: student.id,
        transactionType: 'RENT',
        billingMonth: BILLING_MONTH,
      },
      orderBy: { createdAt: 'asc' },
    });

    const activeRows = rentRows.filter((row) => !row.deletedAt);
    const alreadyRemovedRows = rentRows.filter((row) => row.deletedAt);

    const mismatchedRows = activeRows.filter(
      (row) => Math.round(Number(row.amount || 0) * 100) / 100 !== EXPECTED_RENT_AMOUNT,
    );
    if (mismatchedRows.length > 0) {
      throw new Error(
        `Refusing to remove rent with unexpected amount(s): ${mismatchedRows
          .map((row) => `${row.id}=₹${row.amount}`)
          .join(', ')}`,
      );
    }

    const plan = {
      student: {
        id: student.id,
        regNo: student.regNo,
        name: student.name,
        mobileNo: student.mobileNo,
        status: student.status,
      },
      billingMonth: BILLING_MONTH,
      expectedRentAmount: EXPECTED_RENT_AMOUNT,
      activeRowsToRemove: activeRows.map((row) => ({
        id: row.id,
        amount: Number(row.amount || 0),
        status: row.status,
        description: row.description,
        invoiceNumber: row.invoiceNumber,
        dueDate: row.dueDate,
        createdAt: row.createdAt,
      })),
      alreadyRemovedRows: alreadyRemovedRows.map((row) => ({
        id: row.id,
        amount: Number(row.amount || 0),
        status: row.status,
        description: row.description,
        invoiceNumber: row.invoiceNumber,
        deletedAt: row.deletedAt,
        deletedBy: row.deletedBy,
      })),
    };

    console.log({
      mode: execute ? 'EXECUTE' : 'DRY_RUN',
      ...plan,
    });

    if (activeRows.length === 0) {
      console.log(
        `Nothing to remove: December ${BILLING_MONTH.slice(0, 4)} rent for ${student.name} is already in the fee trash.`,
      );
      return;
    }

    if (!execute) {
      console.log('Dry run complete. Re-run with --execute to move the rent row to the fee trash.');
      return;
    }

    const executedAt = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const update = await tx.feeTransaction.updateMany({
        where: {
          id: { in: activeRows.map((row) => row.id) },
          studentId: student.id,
          transactionType: 'RENT',
          billingMonth: BILLING_MONTH,
          deletedAt: null,
        },
        data: { deletedAt: executedAt, deletedBy: DELETED_BY },
      });
      return { removedRows: update.count };
    });

    const audit = {
      executedAt: executedAt.toISOString(),
      action: 'SOFT_DELETE_DEC_2026_RENT',
      deletedBy: DELETED_BY,
      ...plan,
      result,
    };
    fs.writeFileSync(AUDIT_PATH, JSON.stringify(audit, null, 2));

    console.log({
      status: 'EXECUTED',
      ...result,
      auditSavedTo: AUDIT_PATH,
    });
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
