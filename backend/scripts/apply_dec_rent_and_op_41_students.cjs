require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const EPS = 0.005;
const TARGET_MONTH = '2026-12';

const roundMoney = (v) => Math.round((Number(v) || 0) * 100) / 100;

const STUDENTS = [
  { name: 'ABIRA BINU', mobileNo: '9270512115', op: 0, rent: 5250 },
  { name: 'SIVAPRIYA.K', mobileNo: '9633414825', op: 0, rent: 8250 },
  { name: 'PRAVANA PRAKASH', mobileNo: '9497395130', op: 0, rent: 3750 },
  { name: 'KASHMEERA BABU', mobileNo: '6282924338', op: 0, rent: 3750 },
  { name: 'LAKSHMI SANTHOSH', mobileNo: '8921898172', op: 1750, rent: 8500 },
  { name: 'NESRIN.A', mobileNo: '9074343524', op: 0, rent: 6750 },
  { name: 'SANA FATHIMA.A', mobileNo: '8136863726', op: 750, rent: 8500 },
  { name: 'SEENA.M', mobileNo: '9544669674', op: 1750, rent: 8500 },
  { name: 'SHADA SHEERIN.K.P', mobileNo: '9249046354', op: 750, rent: 8500 },
  { name: 'ALEENA SUSAN SHIBU', mobileNo: '8592965392', op: 0, rent: 4250 },
  { name: 'SANIYYA.PA', mobileNo: '8593972120', op: 1750, rent: 8500 },
  { name: 'ARABHI.A.K', mobileNo: '6238141930', op: 1250, rent: 7500 },
  { name: 'SREE NANDHA.A', mobileNo: '9495955160', op: 0, rent: 6250 },
  { name: 'NIVEDITHA.N', mobileNo: '8921578836', op: 0, rent: 3750 },
  { name: 'IFAH HUSSAIN', mobileNo: '9746457460', op: 0, rent: 4250 },
  { name: 'FIDHA K.S', mobileNo: '9526633637', op: 0, rent: 8250 },
  { name: 'FEBA SHAREEFA', mobileNo: '9544362464', op: 1750, rent: 8500 },
  { name: 'JUBY ANN MATHEW', mobileNo: '7012189523', op: 1750, rent: 8500 },
  { name: 'AMRUTHA SURESH', mobileNo: '7306622367', op: 0, rent: 4250 },
  { name: 'SUJANNYA K.SHAJI', mobileNo: '8714417323', op: 1750, rent: 8500 },
  { name: 'HAIFA.A', mobileNo: '8075948134', op: 750, rent: 8500 },
  { name: 'DEVIKA.A', mobileNo: '8136818172', op: 0, rent: 4250 },
  { name: 'SHAHANI MARIYAM,P', mobileNo: '8156893159', op: 1750, rent: 8500 },
  { name: 'JOHANNA MERRY MATHEW', mobileNo: '9526877100', op: 0, rent: 4250 },
  { name: 'HANNAH MARIA JOSY', mobileNo: '6282468359', op: 0, rent: 4250 },
  { name: 'SANA FATHIMA.M.C', mobileNo: '9745418063', op: 1750, rent: 8500 },
  { name: 'NAURIN.N.S', mobileNo: '8129919859', op: 1750, rent: 8500 },
  { name: 'HIBA.P.J', mobileNo: '8848535302', op: 1750, rent: 8500 },
  { name: 'NASHWA.K', mobileNo: '8590975527', op: 1750, rent: 8500 },
  { name: 'RAINA SHIJU', mobileNo: '8137816667', op: 0, rent: 4250 },
  { name: 'HRIDIKA.K.P', mobileNo: '8547153618', op: 0, rent: 0 },
  { name: 'HANEENA FATHIMA', mobileNo: '8137031524', op: 0, rent: 3750 },
  { name: 'KAVITHA.E', mobileNo: '8098804729', op: 2000, rent: 8500 },
  { name: 'PARVATHI SREEKUMAR', mobileNo: '9043821395', op: 0, rent: 8250 },
  { name: 'SAKTHI.V', mobileNo: '9585142132', op: 0, rent: 7500 },
  { name: 'NESHWA.N', mobileNo: '9188480492', op: 4000, rent: 8500 },
  { name: 'FATHIMA HANAN ABDUL GAFOOR', mobileNo: '9947175441', op: 5250, rent: 8500 },
  { name: 'JEBA JENITA PEARLIN', mobileNo: '9080668589', op: 0, rent: 7500 },
  { name: 'FATHIMA NAFIA.P', mobileNo: '7510875646', op: 0, rent: 8500 },
  { name: 'KARTHIKA.T.U', mobileNo: '8086360154', op: 0, rent: 7500 },
  { name: 'AYEESHA SIMIN', mobileNo: '8086619145', op: 22500, rent: 7500 },
];

async function applyForStudent(student, targetOp, targetRent) {
  await prisma.$transaction(async (tx) => {
    // 1) Adjust PENDING Outstanding Balance to targetOp (keeping billingMonth = 2026-12)
    const outstandingInvoices = await tx.feeTransaction.findMany({
      where: {
        studentId: student.id,
        status: 'PENDING',
        deletedAt: null,
        transactionType: { notIn: ['MESS', 'MESS DEDUCTION'] },
        description: { startsWith: 'Outstanding', mode: 'insensitive' },
      },
      orderBy: { createdAt: 'asc' },
    });

    const confirmedPayments = await tx.feeTransaction.findMany({
      where: {
        studentId: student.id,
        status: 'COMPLETED',
        deletedAt: null,
        transactionType: 'OUTSTANDING_PAYMENT',
      },
      select: { amount: true },
    });

    const originalOutstanding = roundMoney(
      outstandingInvoices.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    );
    const previouslyPaid = roundMoney(
      confirmedPayments.reduce((s, r) => s + (Number(r.amount) || 0), 0),
    );
    const currentRemaining = roundMoney(Math.max(0, originalOutstanding - previouslyPaid));
    const opTarget = roundMoney(targetOp);
    const opDelta = roundMoney(opTarget - currentRemaining);

    if (opDelta > EPS) {
      await tx.feeTransaction.create({
        data: {
          studentId: student.id,
          transactionType: 'RENT',
          amount: opDelta,
          status: 'PENDING',
          billingMonth: TARGET_MONTH,
          description: 'Outstanding Balance (adjusted from fees sheet)',
        },
      });
    } else if (opDelta < -EPS) {
      let toReduce = roundMoney(-opDelta);
      for (let idx = outstandingInvoices.length - 1; idx >= 0 && toReduce > EPS; idx -= 1) {
        const inv = outstandingInvoices[idx];
        const amt = roundMoney(Number(inv.amount) || 0);
        if (amt <= 0) continue;
        if (amt <= toReduce + EPS) {
          toReduce = roundMoney(toReduce - amt);
          await tx.feeTransaction.delete({ where: { id: inv.id } });
        } else {
          await tx.feeTransaction.update({
            where: { id: inv.id },
            data: { amount: roundMoney(amt - toReduce), billingMonth: TARGET_MONTH },
          });
          toReduce = 0;
        }
      }
    } else if (opTarget > EPS && outstandingInvoices.length > 0) {
      await tx.feeTransaction.updateMany({
        where: { id: { in: outstandingInvoices.map((inv) => inv.id) } },
        data: { billingMonth: TARGET_MONTH },
      });
    }

    // 2) Set PENDING Dec 2026 RENT to targetRent (does not modify student.rent)
    const decRentRows = await tx.feeTransaction.findMany({
      where: {
        studentId: student.id,
        transactionType: 'RENT',
        status: 'PENDING',
        billingMonth: TARGET_MONTH,
        deletedAt: null,
        NOT: { description: { startsWith: 'Outstanding', mode: 'insensitive' } },
      },
      orderBy: { createdAt: 'asc' },
    });

    const rentTarget = roundMoney(targetRent);
    if (rentTarget <= EPS) {
      if (decRentRows.length > 0) {
        await tx.feeTransaction.deleteMany({
          where: { id: { in: decRentRows.map((r) => r.id) } },
        });
      }
    } else if (decRentRows.length > 0) {
      const [primary, ...extras] = decRentRows;
      await tx.feeTransaction.update({
        where: { id: primary.id },
        data: {
          amount: rentTarget,
          description: primary.description || `Room Rent for ${TARGET_MONTH}`,
        },
      });
      if (extras.length > 0) {
        await tx.feeTransaction.deleteMany({
          where: { id: { in: extras.map((r) => r.id) } },
        });
      }
    } else {
      await tx.feeTransaction.create({
        data: {
          studentId: student.id,
          transactionType: 'RENT',
          amount: rentTarget,
          status: 'PENDING',
          billingMonth: TARGET_MONTH,
          description: `Room Rent for ${TARGET_MONTH}`,
        },
      });
    }

    if (opTarget > EPS || rentTarget > EPS) {
      await tx.student.update({
        where: { id: student.id },
        data: { feeStatus: 'Un-Paid' },
      });
    }

    console.log(
      `OK: ${student.name} (${student.manualRegsiName || student.mobileNo}) -> OP: ₹${opTarget}, Dec Rent: ₹${rentTarget}`,
    );
  });
}

async function findStudent(item) {
  const mobileWhere = {
    OR: [
      { mobileNo: item.mobileNo },
      { fatherMobileNo: item.mobileNo },
      { guardianMobileNo: item.mobileNo },
    ],
  };

  let student = await prisma.student.findFirst({
    where: { ...mobileWhere, status: { not: 'Vacated' } },
    orderBy: { createdAt: 'desc' },
  });

  if (!student) {
    student = await prisma.student.findFirst({
      where: mobileWhere,
      orderBy: { createdAt: 'desc' },
    });
  }

  if (!student) {
    const firstWord = item.name.split(/[.\s,]+/)[0];
    if (firstWord && firstWord.length >= 4) {
      student =
        (await prisma.student.findFirst({
          where: { name: { contains: firstWord, mode: 'insensitive' }, status: { not: 'Vacated' } },
          orderBy: { createdAt: 'desc' },
        })) ||
        (await prisma.student.findFirst({
          where: { name: { contains: firstWord, mode: 'insensitive' } },
          orderBy: { createdAt: 'desc' },
        }));
    }
  }

  return student;
}

async function main() {
  let processed = 0;
  let notFound = 0;

  for (const item of STUDENTS) {
    const student = await findStudent(item);
    if (!student) {
      console.error(`NOT FOUND: ${item.name} (${item.mobileNo})`);
      notFound += 1;
      continue;
    }

    await applyForStudent(student, item.op, item.rent);
    processed += 1;
  }

  console.log(`\nSummary: processed=${processed}, notFound=${notFound}`);
}

main()
  .catch((err) => {
    console.error('Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
