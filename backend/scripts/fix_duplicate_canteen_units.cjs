const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const { PrismaClient } = require('@prisma/client');

// One-off cleanup for Canteen Master units:
//   - GM and Gram are duplicates  -> keep Gram, move all GM products to Gram, delete GM
//   - Litre and Liter are duplicates -> keep Litre (correct spelling), move any Liter
//     products to Litre, delete Liter
//
// Usage:
//   node scripts/fix_duplicate_canteen_units.cjs            (dry run)
//   node scripts/fix_duplicate_canteen_units.cjs --execute  (apply changes)

const UNIT_FIXES = [
  {
    keep: { name: 'Gram', symbol: 'g' },
    aliases: ['GM', 'Gm', 'gm'],
    textReplacements: [
      { from: ['GM', 'Gm', 'gm'], to: 'g' },
    ],
  },
  {
    keep: { name: 'Litre', symbol: 'Litre' },
    aliases: ['Liter', 'LITER', 'liter'],
    textReplacements: [
      { from: ['Liter', 'LITER', 'liter'], to: 'Litre' },
    ],
  },
];

async function findUnitByName(prisma, name) {
  return prisma.canteenUnit.findFirst({
    where: { name: { equals: name, mode: 'insensitive' } },
  });
}

async function main() {
  const execute = process.argv.includes('--execute');
  const prisma = new PrismaClient();

  try {
    const plan = [];

    for (const fix of UNIT_FIXES) {
      const keepUnit = await findUnitByName(prisma, fix.keep.name);
      const aliasUnits = await prisma.canteenUnit.findMany({
        where: {
          name: { in: fix.aliases, mode: 'insensitive' },
        },
      });
      const duplicateUnits = aliasUnits.filter(
        (unit) => !keepUnit || unit.id !== keepUnit.id,
      );

      const duplicateIds = duplicateUnits.map((unit) => unit.id);
      const productsToMove = duplicateIds.length
        ? await prisma.canteenProduct.findMany({
            where: { unitId: { in: duplicateIds } },
            select: { id: true, name: true, code: true, unitId: true },
          })
        : [];

      const purchaseItemsToUpdate = await Promise.all(
        fix.textReplacements.map((replacement) =>
          prisma.canteenPurchaseItem.count({
            where: { unit: { in: replacement.from } },
          }),
        ),
      );
      const consumptionRowsToUpdate = await Promise.all(
        fix.textReplacements.map((replacement) =>
          prisma.kitchenConsumption.count({
            where: { unit: { in: replacement.from } },
          }),
        ),
      );

      plan.push({
        keep: fix.keep.name,
        keepUnitId: keepUnit?.id || null,
        duplicatesToDelete: duplicateUnits.map((unit) => ({
          id: unit.id,
          name: unit.name,
          symbol: unit.symbol,
        })),
        productsToMove: productsToMove.map((product) => ({
          id: product.id,
          name: product.name,
          code: product.code,
        })),
        purchaseItemsToUpdate: purchaseItemsToUpdate.reduce((a, b) => a + b, 0),
        consumptionRowsToUpdate: consumptionRowsToUpdate.reduce((a, b) => a + b, 0),
      });
    }

    console.log(JSON.stringify({ mode: execute ? 'EXECUTE' : 'DRY_RUN', plan }, null, 2));

    if (!execute) {
      console.log('Dry run complete. Re-run with --execute to apply changes.');
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const summary = [];

      for (const fix of UNIT_FIXES) {
        let keepUnit = await findUnitByName(tx, fix.keep.name);
        if (!keepUnit) {
          keepUnit = await tx.canteenUnit.create({
            data: { name: fix.keep.name, symbol: fix.keep.symbol },
          });
        } else if (keepUnit.name !== fix.keep.name || keepUnit.symbol !== fix.keep.symbol) {
          keepUnit = await tx.canteenUnit.update({
            where: { id: keepUnit.id },
            data: { name: fix.keep.name, symbol: fix.keep.symbol },
          });
        }

        const aliasUnits = await tx.canteenUnit.findMany({
          where: {
            name: { in: fix.aliases, mode: 'insensitive' },
          },
        });
        const duplicateUnits = aliasUnits.filter((unit) => unit.id !== keepUnit.id);
        const duplicateIds = duplicateUnits.map((unit) => unit.id);

        let movedProducts = 0;
        if (duplicateIds.length > 0) {
          const moved = await tx.canteenProduct.updateMany({
            where: { unitId: { in: duplicateIds } },
            data: { unitId: keepUnit.id },
          });
          movedProducts = moved.count;

          await tx.canteenUnit.deleteMany({
            where: { id: { in: duplicateIds } },
          });
        }

        let updatedPurchaseItems = 0;
        let updatedConsumptionRows = 0;
        for (const replacement of fix.textReplacements) {
          const purchaseResult = await tx.$executeRawUnsafe(
            `UPDATE "CanteenPurchaseItem" SET unit = $1 WHERE unit = ANY($2::text[])`,
            replacement.to,
            replacement.from,
          );
          updatedPurchaseItems += purchaseResult;

          const consumptionResult = await tx.$executeRawUnsafe(
            `UPDATE "KitchenConsumption" SET unit = $1 WHERE unit = ANY($2::text[])`,
            replacement.to,
            replacement.from,
          );
          updatedConsumptionRows += consumptionResult;
        }

        summary.push({
          keep: keepUnit.name,
          deletedUnits: duplicateUnits.map((unit) => unit.name),
          movedProducts,
          updatedPurchaseItems,
          updatedConsumptionRows,
        });
      }

      return summary;
    });

    console.log('Applied changes:', JSON.stringify(result, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Error:', err);
  process.exitCode = 1;
});
