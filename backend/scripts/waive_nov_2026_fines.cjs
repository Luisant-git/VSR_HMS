const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

// Students whose November 2026 rent fine was already confirmed as waived.
const TARGETS = [
  { regNo: 'HST-2026-042', name: 'S.Prabhavathi' },
  { regNo: '14', name: 'sumaiya begum.M' },
  { regNo: 'HST-2026-065', name: 'VIJITHYA.M' },
];
const BILLING_MONTH = '2026-11';
const FEE_TYPE = 'rent';
const REASON = 'November 2026 rent fine waived (already confirmed)';
const AUDIT_PATH = path.resolve(__dirname, 'waive-nov2026-fines-audit.json');

const isRentOrUntaggedFine = (row) => {
  const description = String(row.description || '');
  if (/late fine accumulation\s*-\s*(mess|eb)\b/i.test(description)) return false;
  if (/late fine accumulation\s*-\s*rent\b/i.test(description)) return true;
  return /late fine accumulation/i.test(description);
};

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = new PrismaClient();

  try {
    const students = await prisma.student.findMany({
      where: { regNo: { in: TARGETS.map((target) => target.regNo) } },
      select: { id: true, regNo: true, name: true, status: true },
    });

    const missing = TARGETS.filter(
      (target) => !students.some((student) => student.regNo === target.regNo),
    );
    if (missing.length > 0) {
      throw new Error(
        `Student(s) not found: ${missing.map((target) => target.regNo).join(', ')}`,
      );
    }

    const studentIds = students.map((student) => student.id);
    const activeFineRows = await prisma.feeTransaction.findMany({
      where: {
        studentId: { in: studentIds },
        transactionType: 'FINE',
        status: 'PENDING',
        deletedAt: null,
        OR: [
          { billingMonth: BILLING_MONTH },
          { description: { contains: 'Nov 2026', mode: 'insensitive' } },
        ],
      },
      select: {
        id: true,
        studentId: true,
        amount: true,
        description: true,
        billingMonth: true,
      },
    });
    const rowsToDelete = activeFineRows.filter(isRentOrUntaggedFine);

    const plan = students.map((student) => ({
      studentId: student.id,
      regNo: student.regNo,
      name: student.name,
      status: student.status,
      billingMonth: BILLING_MONTH,
      feeType: FEE_TYPE,
      reason: REASON,
      activeFineRowsToDelete: rowsToDelete
        .filter((row) => row.studentId === student.id)
        .map((row) => ({
          id: row.id,
          amount: row.amount,
          description: row.description,
          billingMonth: row.billingMonth,
        })),
    }));

    console.log({
      mode: execute ? 'EXECUTE' : 'DRY_RUN',
      plan,
    });

    if (!execute) {
      console.log('Dry run complete. Re-run with --execute to save the waivers.');
      return;
    }

    const executedAt = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const waivers = [];
      for (const student of students) {
        waivers.push(
          await tx.fineWaiver.upsert({
            where: {
              studentId_billingMonth_feeType: {
                studentId: student.id,
                billingMonth: BILLING_MONTH,
                feeType: FEE_TYPE,
              },
            },
            update: { reason: REASON },
            create: {
              studentId: student.id,
              billingMonth: BILLING_MONTH,
              feeType: FEE_TYPE,
              reason: REASON,
            },
          }),
        );
      }

      let deletedFineRows = 0;
      if (rowsToDelete.length > 0) {
        const deleted = await tx.feeTransaction.updateMany({
          where: { id: { in: rowsToDelete.map((row) => row.id) } },
          data: { deletedAt: executedAt },
        });
        deletedFineRows = deleted.count;
      }

      return { savedWaivers: waivers.length, deletedFineRows };
    });

    const audit = {
      executedAt: executedAt.toISOString(),
      billingMonth: BILLING_MONTH,
      feeType: FEE_TYPE,
      reason: REASON,
      students: plan,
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
