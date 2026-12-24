/**
 * Mark Vijaya.P (Reg 107, Room E2) rent as paid through June 2027.
 *
 * Fees page advance rent balance = upcoming prepaid months × monthly rent:
 * Jan–Jun 2027 = 6 months × ₹5,000 = ₹30,000.
 * Only Student.rentPaidUntil and advanceRentBalance are updated; pending fee
 * rows are intentionally left untouched.
 *
 * Usage:
 *   node scripts/apply_vijaya_advance_rent.cjs            # dry run
 *   node scripts/apply_vijaya_advance_rent.cjs --execute  # apply
 */

const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const AUDIT_PATH = path.resolve(__dirname, 'apply-vijaya-advance-rent-audit.json');
const STUDENT_ID = '372383a9-2dfe-4409-9045-1a96a8385adb';
const EXPECTED = {
  name: 'Vijaya.P',
  regNo: '107',
  roomNo: 'E2',
  rent: 5000,
};
const PAID_THROUGH_FULL_MONTH = '2027-06';
const ADVANCE_RENT_BALANCE = 0;

function endOfMonthNoon(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m, 0, 12, 0, 0);
}

async function main() {
  const execute = process.argv.includes('--execute');
  const rentPaidUntil = endOfMonthNoon(PAID_THROUGH_FULL_MONTH);

  const student = await prisma.student.findUnique({ where: { id: STUDENT_ID } });
  if (!student) throw new Error(`Student not found: ${STUDENT_ID}`);
  if (student.name !== EXPECTED.name || student.regNo !== EXPECTED.regNo || student.roomNo !== EXPECTED.roomNo) {
    throw new Error(`Student mismatch: ${student.name} (${student.regNo}) room ${student.roomNo}`);
  }
  if (Number(student.rent) !== EXPECTED.rent) {
    throw new Error(`Unexpected rent for ${student.name}: ${student.rent}`);
  }

  const audit = {
    mode: execute ? 'EXECUTE' : 'DRY_RUN',
    executedAt: execute ? new Date().toISOString() : null,
    student: {
      id: student.id,
      name: student.name,
      regNo: student.regNo,
      manualRegsiName: student.manualRegsiName,
      roomNo: student.roomNo,
      rent: student.rent,
    },
    previous: {
      rentPaidUntil: student.rentPaidUntil,
      advanceRentBalance: student.advanceRentBalance,
    },
    next: {
      rentPaidUntil: rentPaidUntil.toISOString(),
      advanceRentBalance: ADVANCE_RENT_BALANCE,
    },
    expectedFeesPageAdvanceRentBalance: 6 * EXPECTED.rent,
  };

  console.log(`${execute ? 'EXECUTE' : 'DRY_RUN'}: ${student.name} (Reg ${student.regNo}, Room ${student.roomNo})`);
  console.log(
    `  rentPaidUntil: ${student.rentPaidUntil ? student.rentPaidUntil.toISOString() : 'null'} -> ${rentPaidUntil.toISOString()}`,
  );
  console.log(
    `  advanceRentBalance: ₹${Number(student.advanceRentBalance || 0).toLocaleString('en-IN')} -> ₹${ADVANCE_RENT_BALANCE.toLocaleString('en-IN')}`,
  );
  console.log(`  Expected Fees page advance rent balance: ₹${(6 * EXPECTED.rent).toLocaleString('en-IN')}`);

  if (execute) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.student.updateMany({
        where: { id: STUDENT_ID },
        data: {
          rentPaidUntil,
          advanceRentBalance: ADVANCE_RENT_BALANCE,
        },
      });
      if (updated.count !== 1) {
        throw new Error(`Expected to update 1 student, updated ${updated.count}.`);
      }
    });
    console.log(`\nUpdated. Audit saved to ${AUDIT_PATH}`);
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
