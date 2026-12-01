require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const TARGET_INVOICE_NO = 'INV-2026-1652';
const TARGET_REG_NO = 'SEASIND24078';
const TARGET_MOBILE = '9443866666';
const NOTE_TEXT = '1000rs for attendance adjustment';

function upsertNotesInDescription(description, noteText) {
  const raw = String(description || 'Outstanding payment').trim();
  const payMatch = raw.match(/\[PAY:[^\]]+\]/);
  const payToken = payMatch ? payMatch[0] : '';

  const segments = raw
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  let updated = false;
  const nextSegments = segments.map((seg) => {
    if (/^Notes\s*:/i.test(seg)) {
      updated = true;
      return `Notes: ${noteText}${payToken && !seg.includes(payToken) ? ` ${payToken}` : seg.includes(payToken) ? ` ${payToken}` : ''}`;
    }
    return seg;
  });

  if (!updated) {
    // If [PAY:...] was attached to another segment, keep it there and append Notes cleanly.
    nextSegments.push(`Notes: ${noteText}`);
  }

  return nextSegments.join(' | ');
}

async function main() {
  let tx = await prisma.feeTransaction.findFirst({
    where: {
      invoiceNumber: TARGET_INVOICE_NO,
      deletedAt: null,
    },
    include: {
      student: { select: { id: true, name: true, manualRegsiName: true, mobileNo: true } },
    },
  });

  if (!tx) {
    const student = await prisma.student.findFirst({
      where: {
        OR: [{ manualRegsiName: TARGET_REG_NO }, { mobileNo: TARGET_MOBILE }],
      },
      select: { id: true, name: true, manualRegsiName: true, mobileNo: true },
    });

    if (student) {
      tx = await prisma.feeTransaction.findFirst({
        where: {
          studentId: student.id,
          transactionType: 'OUTSTANDING_PAYMENT',
          amount: 4000,
          status: 'COMPLETED',
          deletedAt: null,
        },
        orderBy: { createdAt: 'desc' },
        include: {
          student: { select: { id: true, name: true, manualRegsiName: true, mobileNo: true } },
        },
      });
    }
  }

  if (!tx) {
    console.error(`NOT FOUND: Receipt ${TARGET_INVOICE_NO} (${TARGET_REG_NO} / ${TARGET_MOBILE})`);
    process.exitCode = 1;
    return;
  }

  const nextDescription = upsertNotesInDescription(tx.description, NOTE_TEXT);
  if (nextDescription === tx.description) {
    console.log(`UNCHANGED: ${tx.invoiceNumber || tx.id} (${tx.student?.name}) -> ${tx.description}`);
    return;
  }

  await prisma.feeTransaction.update({
    where: { id: tx.id },
    data: { description: nextDescription },
  });

  console.log(`UPDATED: ${tx.invoiceNumber || tx.id} (${tx.student?.name} / ${tx.student?.manualRegsiName})`);
  console.log(`  BEFORE: ${tx.description}`);
  console.log(`  AFTER : ${nextDescription}`);
}

main()
  .catch((err) => {
    console.error('Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
