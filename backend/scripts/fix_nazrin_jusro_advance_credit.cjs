require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const TARGETS = [
  { name: 'J Jusro', mobileNo: '6282569437', advanceRentBalance: 750 },
  { name: 'Nazrin T R', mobileNo: '7736767688', advanceRentBalance: 750 },
];

async function main() {
  for (const item of TARGETS) {
    const student = await prisma.student.findFirst({
      where: { mobileNo: item.mobileNo, status: { not: 'Vacated' } },
      select: { id: true, name: true, manualRegsiName: true, advanceRentBalance: true },
    });

    if (!student) {
      console.error(`NOT FOUND: ${item.name} (${item.mobileNo})`);
      continue;
    }

    await prisma.student.update({
      where: { id: student.id },
      data: { advanceRentBalance: item.advanceRentBalance },
    });

    console.log(
      `UPDATED: ${student.name} (${student.manualRegsiName || item.mobileNo}) advanceRentBalance: ₹${student.advanceRentBalance} -> ₹${item.advanceRentBalance}`,
    );
  }
}

main()
  .catch((err) => {
    console.error('Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
