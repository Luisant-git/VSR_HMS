require('dotenv').config();
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const ITEMS = [
  { name: 'Manjal Thool', unit: 'KG', category: 'Grocery' },
  { name: 'Chicken Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Briyani Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Kari Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Garam Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Sambar Thool', unit: 'KG', category: 'Grocery' },
  { name: 'Milagu Thool', unit: 'KG', category: 'Grocery' },
  { name: 'Jeeragam', unit: 'KG', category: 'Grocery' },
  { name: 'Sombu', unit: 'KG', category: 'Grocery' },
  { name: 'Vendhayam', unit: 'KG', category: 'Grocery' },
  { name: 'Milagu', unit: 'KG', category: 'Grocery' },
  { name: 'Kasakasa', unit: 'KG', category: 'Grocery' },
  { name: 'Elakkai', unit: 'KG', category: 'Grocery' },
  { name: 'Dratchai', unit: 'KG', category: 'Grocery' },
  { name: 'Kadugu', unit: 'KG', category: 'Grocery' },
  { name: 'Pattai', unit: 'KG', category: 'Grocery' },
  { name: 'Kirambu', unit: 'KG', category: 'Grocery' },
  { name: 'Perungaya Thool LG', unit: 'Box', category: 'Grocery' },
  { name: 'Kadalai Maavu', unit: 'KG', category: 'Grocery' },
  { name: 'Briyani Ilai', unit: 'GM', category: 'Grocery' },
  { name: 'Corn Flour Maavu (ORIGINAL)', unit: 'KG', category: 'Grocery' },
  { name: 'Godhumai Maavu (Pillsbury)', unit: 'KG', category: 'Grocery' },
  { name: 'Maida Maavu (VERY NICE)', unit: 'KG', category: 'Grocery' },
  { name: 'Poondu (GOOD QUALITY)', unit: 'KG', category: 'Grocery' },
  { name: 'Puli', unit: 'KG', category: 'Grocery' },
  { name: 'Kal Uppu (TATA)', unit: 'KG', category: 'Grocery' },
  { name: 'Thool Uppu', unit: 'KG', category: 'Grocery' },
  { name: 'Paasi Paruppu', unit: 'KG', category: 'Grocery' },
  { name: 'Pachai Payir', unit: 'KG', category: 'Grocery' },
  { name: 'Thattai Payir', unit: 'KG', category: 'Grocery' },
  { name: 'Kadalai Paruppu', unit: 'KG', category: 'Grocery' },
  { name: 'Thuvaram Paruppu', unit: 'KG', category: 'Grocery' },
  { name: 'Pottukadalai', unit: 'KG', category: 'Grocery' },
  { name: 'Pachai Pattani', unit: 'KG', category: 'Grocery' },
  { name: 'Karuppu Sundal', unit: 'KG', category: 'Grocery' },
  { name: 'Vellai Sundal Periyadhu', unit: 'KG', category: 'Grocery' },
  { name: 'Ulundhu', unit: 'KG', category: 'Grocery' },
  { name: 'Appalam (NO:3)', unit: 'KG', category: 'Grocery' },
  { name: 'Noodles (GOOD QUALITY)', unit: 'Pack', category: 'Grocery' },
  { name: 'Sarkarai', unit: 'KG', category: 'Grocery' },
  { name: 'Tea Thool (3 ROSES)', unit: 'KG', category: 'Grocery' },
  { name: 'Idli Soda', unit: 'KG', category: 'Grocery' },
  { name: 'VIM Soap (BOX) RS 5', unit: 'Nos', category: 'Cleaning & Household' },
  { name: 'Vara Milagai (Nattu Milagai)', unit: 'KG', category: 'Grocery' },
  { name: 'Kothamalli', unit: 'KG', category: 'Grocery' },
  { name: 'Pachai Nilakadalai', unit: 'KG', category: 'Grocery' },
  { name: 'Vellai Mocha Kottai', unit: 'KG', category: 'Grocery' },
  { name: 'Vellai Ravai - (1/2 KG)', unit: 'KG', category: 'Grocery' },
  { name: 'Javvarisi', unit: 'KG', category: 'Grocery' },
  { name: 'Gundu Vellam', unit: 'KG', category: 'Grocery' },
  { name: 'Kudal Appalam (Color)', unit: 'KG', category: 'Grocery' },
  { name: 'Dalda (COCONUT BRAND ORIGINAL)', unit: 'KG', category: 'Grocery' },
  { name: 'Nei (RKG)', unit: 'Litre', category: 'Grocery' },
  { name: 'Annachi Poo', unit: 'KG', category: 'Grocery' },
  { name: 'TOMATO Sauce 5 Litre RED Can', unit: 'Litre', category: 'Grocery' },
  { name: 'GREEN CHILLI SAUCE', unit: 'Litre', category: 'Grocery' },
  { name: 'RED CHILLI SAUCE', unit: 'Litre', category: 'Grocery' },
  { name: 'SOYA SAUCE', unit: 'Litre', category: 'Grocery' },
  { name: 'BOOST 1/2KG', unit: 'KG', category: 'Grocery' },
  { name: 'CHANA MASALA', unit: 'Pack', category: 'Grocery' },
  { name: 'Meal Maker Periyadhu', unit: 'KG', category: 'Grocery' },
  { name: 'Mutton Masala', unit: 'Box', category: 'Grocery' },
  { name: 'Kesari Powder RED & ORANGE', unit: 'Box', category: 'Grocery' },
  { name: 'Kesari Powder yellow', unit: 'Box', category: 'Grocery' },
  { name: 'Meen Kulambu Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Jeeraga Podi (Sakthi)', unit: 'KG', category: 'Grocery' },
  { name: 'Kizhangu Maavu', unit: 'KG', category: 'Grocery' },
  { name: 'Sakthi Milagai Podi', unit: 'KG', category: 'Grocery' },
  { name: 'Bajji Maavu', unit: 'KG', category: 'Grocery' },
  { name: 'Meal Maker Siriyadhu', unit: 'KG', category: 'Grocery' },
  { name: 'Chicken 65 Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Aachi Kulambu Masala', unit: 'KG', category: 'Grocery' },
  { name: 'Aval', unit: 'KG', category: 'Grocery' },
  { name: 'Vadai Paruppu', unit: 'KG', category: 'Grocery' },
  { name: 'Kalpaasi', unit: 'KG', category: 'Grocery' },
  { name: 'Meen ROAST Podi', unit: 'KG', category: 'Grocery' },
  { name: 'Jaathi Pathi', unit: 'KG', category: 'Grocery' },
  { name: 'Jaathikkai', unit: 'KG', category: 'Grocery' },
  { name: 'Sunda Vathal', unit: 'KG', category: 'Grocery' },
];

async function getOrCreateCategory(name) {
  const clean = String(name || '').trim();
  if (!clean) return null;
  let existing = await prisma.canteenCategory.findFirst({
    where: { name: { equals: clean, mode: 'insensitive' } },
  });
  if (!existing) {
    existing = await prisma.canteenCategory.create({
      data: { name: clean },
    });
    console.log(`CREATED CATEGORY: ${existing.name}`);
  }
  return existing;
}

const UNIT_ALIASES = {
  gm: 'Gram',
  gram: 'Gram',
  liter: 'Litre',
  litre: 'Litre',
};

async function getOrCreateUnit(name) {
  const raw = String(name || '').trim();
  if (!raw) return null;
  const clean = UNIT_ALIASES[raw.toLowerCase()] || raw;
  let existing = await prisma.canteenUnit.findFirst({
    where: {
      OR: [
        { name: { equals: clean, mode: 'insensitive' } },
        { symbol: { equals: clean, mode: 'insensitive' } },
      ],
    },
  });
  if (!existing) {
    existing = await prisma.canteenUnit.create({
      data: { name: clean, symbol: clean },
    });
    console.log(`CREATED UNIT: ${existing.name}`);
  }
  return existing;
}

async function main() {
  const categoryCache = new Map();
  const unitCache = new Map();

  for (const item of ITEMS) {
    const catKey = item.category.toLowerCase();
    if (item.category && !categoryCache.has(catKey)) {
      categoryCache.set(catKey, await getOrCreateCategory(item.category));
    }
    const unitKey = item.unit.toLowerCase();
    if (item.unit && !unitCache.has(unitKey)) {
      unitCache.set(unitKey, await getOrCreateUnit(item.unit));
    }
  }

  const lastProduct = await prisma.canteenProduct.findFirst({
    where: { code: { startsWith: 'P' } },
    orderBy: { code: 'desc' },
  });
  let nextSerial = 1;
  if (lastProduct?.code) {
    const parsed = parseInt(lastProduct.code.substring(1), 10);
    if (!Number.isNaN(parsed)) nextSerial = parsed + 1;
  } else {
    nextSerial = (await prisma.canteenProduct.count()) + 1;
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;

  for (const item of ITEMS) {
    const categoryId = categoryCache.get(item.category.toLowerCase())?.id || null;
    const unitId = unitCache.get(item.unit.toLowerCase())?.id || null;

    const existing = await prisma.canteenProduct.findFirst({
      where: { name: { equals: item.name, mode: 'insensitive' } },
    });

    if (existing) {
      if (existing.categoryId !== categoryId || existing.unitId !== unitId) {
        await prisma.canteenProduct.update({
          where: { id: existing.id },
          data: { categoryId, unitId },
        });
        updated += 1;
      } else {
        skipped += 1;
      }
      continue;
    }

    let code = `P${String(nextSerial).padStart(6, '0')}`;
    while (await prisma.canteenProduct.findUnique({ where: { code } })) {
      nextSerial += 1;
      code = `P${String(nextSerial).padStart(6, '0')}`;
    }
    nextSerial += 1;

    await prisma.canteenProduct.create({
      data: {
        name: item.name,
        code,
        categoryId,
        unitId,
        price: 0,
        costPrice: 0,
        availableStock: 0,
        status: 'Active',
      },
    });
    created += 1;
  }

  console.log(`\nSummary: total=${ITEMS.length}, created=${created}, updated=${updated}, skipped=${skipped}`);
}

main()
  .catch((err) => {
    console.error('Error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
