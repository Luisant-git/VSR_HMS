import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service';
import { ProfitLossQueryDto } from './dto/profit-loss-query.dto';

const roundMoney = (val: number): number =>
  Math.round((Number(val) || 0) * 100) / 100;

const parseYmdStart = (ymd: string): Date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    throw new BadRequestException(`Invalid date format '${ymd}'. Expected YYYY-MM-DD.`);
  }
  const d = new Date(`${ymd}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`Invalid date '${ymd}'.`);
  }
  return d;
};

const parseYmdEnd = (ymd: string): Date => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    throw new BadRequestException(`Invalid date format '${ymd}'. Expected YYYY-MM-DD.`);
  }
  const d = new Date(`${ymd}T23:59:59.999Z`);
  if (Number.isNaN(d.getTime())) {
    throw new BadRequestException(`Invalid date '${ymd}'.`);
  }
  return d;
};

const toMonthKey = (d: Date): string => {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

const formatMonthLabel = (ym: string): string => {
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return dt.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
};

type IncomeCategory = 'rent' | 'eb' | 'fine' | 'outstanding' | 'other';

const classifyIncomeType = (transactionType?: string | null): IncomeCategory | 'skip' => {
  const type = String(transactionType || '').trim().toUpperCase();
  if (!type) return 'other';
  if (type.startsWith('MESS')) return 'skip';
  if (type === 'ADVANCE') return 'skip';
  if (type === 'OUTSTANDING_PAYMENT') return 'outstanding';
  if (type.includes('RENT')) return 'rent';
  if (type.includes('EB') || type.includes('ELECTRIC')) return 'eb';
  if (type.includes('FINE')) return 'fine';
  return 'other';
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getProfitLoss(query: ProfitLossQueryDto) {
    const fromStr = query.fromDate?.trim() || undefined;
    const toStr = query.toDate?.trim() || undefined;

    const fromDate = fromStr ? parseYmdStart(fromStr) : undefined;
    const toDate = toStr ? parseYmdEnd(toStr) : undefined;

    if (fromDate && toDate && fromDate > toDate) {
      throw new BadRequestException('fromDate cannot be after toDate.');
    }

    // Build date filters for actual transaction dates
    const feeDateFilter: any = {};
    if (fromDate || toDate) {
      const range: any = {};
      if (fromDate) range.gte = fromDate;
      if (toDate) range.lte = toDate;
      feeDateFilter.OR = [
        { paidDate: range },
        { paidDate: null, createdAt: range },
      ];
    }

    const buildRange = (field: string) => {
      if (!fromDate && !toDate) return {};
      const range: any = {};
      if (fromDate) range.gte = fromDate;
      if (toDate) range.lte = toDate;
      return { [field]: range };
    };

    // Fetch confirmed income & actual expenses in parallel
    const [completedFees, canteenExpenses, staffSalaries, canteenPurchases] = await Promise.all([
      this.prisma.feeTransaction.findMany({
        where: {
          status: 'COMPLETED',
          deletedAt: null,
          ...feeDateFilter,
        },
        select: {
          id: true,
          transactionType: true,
          amount: true,
          paidDate: true,
          createdAt: true,
        },
      }),
      this.prisma.canteenExpense.findMany({
        where: buildRange('date'),
        include: { category: { select: { name: true } } },
      }),
      this.prisma.staffSalary.findMany({
        where: buildRange('paymentDate'),
        select: { id: true, netAmount: true, paymentDate: true },
      }),
      this.prisma.canteenPurchase.findMany({
        where: buildRange('purchaseDate'),
        select: { id: true, totalAmount: true, purchaseDate: true },
      }),
    ]);

    // 1. Income Calculation (actual completed collections only)
    let rentCollection = 0;
    let ebCollection = 0;
    let fineCollection = 0;
    let outstandingCollection = 0;
    let otherFeeCollection = 0;
    let incomeTransactionCount = 0;

    const monthlyMap = new Map<string, { income: number; expenses: number }>();
    const addMonthly = (dateVal: Date, kind: 'income' | 'expenses', amt: number) => {
      const key = toMonthKey(dateVal);
      const curr = monthlyMap.get(key) || { income: 0, expenses: 0 };
      curr[kind] = roundMoney(curr[kind] + amt);
      monthlyMap.set(key, curr);
    };

    for (const fee of completedFees) {
      const cat = classifyIncomeType(fee.transactionType);
      if (cat === 'skip') continue;

      const amt = roundMoney(Number(fee.amount) || 0);
      if (!Number.isFinite(amt) || amt <= 0) continue;

      incomeTransactionCount += 1;
      if (cat === 'rent') rentCollection = roundMoney(rentCollection + amt);
      else if (cat === 'eb') ebCollection = roundMoney(ebCollection + amt);
      else if (cat === 'fine') fineCollection = roundMoney(fineCollection + amt);
      else if (cat === 'outstanding') outstandingCollection = roundMoney(outstandingCollection + amt);
      else otherFeeCollection = roundMoney(otherFeeCollection + amt);

      const txDate = fee.paidDate || fee.createdAt;
      if (txDate) addMonthly(new Date(txDate), 'income', amt);
    }

    const otherCollection = roundMoney(outstandingCollection + otherFeeCollection);
    const totalIncome = roundMoney(
      rentCollection + ebCollection + fineCollection + otherCollection,
    );

    // 2. Expense Calculation (grouped by category)
    const expenseGroupMap = new Map<string, { amount: number; count: number }>();
    let totalExpenses = 0;
    let expenseTransactionCount = 0;

    const addExpense = (categoryName: string, amountVal: number, dateVal?: Date | null) => {
      const amt = roundMoney(Number(amountVal) || 0);
      if (!Number.isFinite(amt) || amt <= 0) return;

      totalExpenses = roundMoney(totalExpenses + amt);
      expenseTransactionCount += 1;
      const existing = expenseGroupMap.get(categoryName) || { amount: 0, count: 0 };
      existing.amount = roundMoney(existing.amount + amt);
      existing.count += 1;
      expenseGroupMap.set(categoryName, existing);

      if (dateVal) addMonthly(new Date(dateVal), 'expenses', amt);
    };

    for (const exp of canteenExpenses) {
      const catName = exp.category?.name?.trim() || 'Canteen Expenses';
      addExpense(catName, exp.amount, exp.date);
    }

    for (const sal of staffSalaries) {
      addExpense('Staff Salary', sal.netAmount, sal.paymentDate);
    }

    for (const pur of canteenPurchases) {
      addExpense('Canteen Purchases (Mess / Food)', pur.totalAmount, pur.purchaseDate);
    }

    const expenseBreakdown = Array.from(expenseGroupMap.entries())
      .map(([category, info]) => ({
        category,
        amount: info.amount,
        count: info.count,
        percentage: totalExpenses > 0 ? roundMoney((info.amount / totalExpenses) * 100) : 0,
      }))
      .sort((a, b) => b.amount - a.amount);

    const netProfit = roundMoney(totalIncome - totalExpenses);
    const isLoss = netProfit < 0;
    const profitMarginPct =
      totalIncome > 0 ? roundMoney((netProfit / totalIncome) * 100) : 0;

    // 3. Monthly Trend: if selected range covers < 2 months, compute 6-month trend ending at toDate (or today)
    const trendEnd = toDate ? new Date(toDate) : new Date();
    const trendMonthsCount = monthlyMap.size;
    let monthlyTrend: Array<{
      month: string;
      label: string;
      income: number;
      expenses: number;
      netProfit: number;
    }> = [];

    if (trendMonthsCount < 2) {
      const trendStart = new Date(
        Date.UTC(trendEnd.getUTCFullYear(), trendEnd.getUTCMonth() - 5, 1, 0, 0, 0, 0),
      );
      const trendEndCap = new Date(
        Date.UTC(trendEnd.getUTCFullYear(), trendEnd.getUTCMonth() + 1, 0, 23, 59, 59, 999),
      );

      const [tFees, tExps, tSals, tPurs] = await Promise.all([
        this.prisma.feeTransaction.findMany({
          where: {
            status: 'COMPLETED',
            deletedAt: null,
            OR: [
              { paidDate: { gte: trendStart, lte: trendEndCap } },
              { paidDate: null, createdAt: { gte: trendStart, lte: trendEndCap } },
            ],
          },
          select: { transactionType: true, amount: true, paidDate: true, createdAt: true },
        }),
        this.prisma.canteenExpense.findMany({
          where: { date: { gte: trendStart, lte: trendEndCap } },
          select: { amount: true, date: true },
        }),
        this.prisma.staffSalary.findMany({
          where: { paymentDate: { gte: trendStart, lte: trendEndCap } },
          select: { netAmount: true, paymentDate: true },
        }),
        this.prisma.canteenPurchase.findMany({
          where: { purchaseDate: { gte: trendStart, lte: trendEndCap } },
          select: { totalAmount: true, purchaseDate: true },
        }),
      ]);

      const sixMonthMap = new Map<string, { income: number; expenses: number }>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(Date.UTC(trendEnd.getUTCFullYear(), trendEnd.getUTCMonth() - i, 1));
        sixMonthMap.set(toMonthKey(d), { income: 0, expenses: 0 });
      }

      for (const fee of tFees) {
        if (classifyIncomeType(fee.transactionType) === 'skip') continue;
        const amt = roundMoney(Number(fee.amount) || 0);
        if (amt <= 0) continue;
        const key = toMonthKey(new Date(fee.paidDate || fee.createdAt));
        const bucket = sixMonthMap.get(key);
        if (bucket) bucket.income = roundMoney(bucket.income + amt);
      }
      for (const exp of tExps) {
        const amt = roundMoney(Number(exp.amount) || 0);
        if (amt <= 0) continue;
        const bucket = sixMonthMap.get(toMonthKey(new Date(exp.date)));
        if (bucket) bucket.expenses = roundMoney(bucket.expenses + amt);
      }
      for (const sal of tSals) {
        const amt = roundMoney(Number(sal.netAmount) || 0);
        if (amt <= 0) continue;
        const bucket = sixMonthMap.get(toMonthKey(new Date(sal.paymentDate)));
        if (bucket) bucket.expenses = roundMoney(bucket.expenses + amt);
      }
      for (const pur of tPurs) {
        const amt = roundMoney(Number(pur.totalAmount) || 0);
        if (amt <= 0) continue;
        const bucket = sixMonthMap.get(toMonthKey(new Date(pur.purchaseDate)));
        if (bucket) bucket.expenses = roundMoney(bucket.expenses + amt);
      }

      monthlyTrend = Array.from(sixMonthMap.entries()).map(([month, val]) => ({
        month,
        label: formatMonthLabel(month),
        income: val.income,
        expenses: val.expenses,
        netProfit: roundMoney(val.income - val.expenses),
      }));
    } else {
      monthlyTrend = Array.from(monthlyMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([month, val]) => ({
          month,
          label: formatMonthLabel(month),
          income: val.income,
          expenses: val.expenses,
          netProfit: roundMoney(val.income - val.expenses),
        }));
    }

    return {
      period: {
        fromDate: fromStr || null,
        toDate: toStr || null,
      },
      summary: {
        totalIncome,
        totalExpenses,
        netProfit,
        isLoss,
        profitMarginPct,
      },
      incomeBreakdown: {
        rentCollection,
        ebCollection,
        fineCollection,
        outstandingCollection,
        otherFeeCollection,
        otherCollection,
        totalIncome,
      },
      expenseBreakdown,
      monthlyTrend,
      counts: {
        incomeTransactions: incomeTransactionCount,
        expenseTransactions: expenseTransactionCount,
      },
    };
  }
}
