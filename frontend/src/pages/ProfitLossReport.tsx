import { useEffect, useState } from 'react';
import {
  Download, Printer, Filter, PieChart as PieChartIcon, Loader2, TrendingUp, BarChart3
} from 'lucide-react';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReportsAPI, type ProfitLossResponse } from '../api/reports.api';
import { PageHeader } from '../components/PageHeader';
import { formatDateDMY } from '../utils/date';

const pad = (n: number) => String(n).padStart(2, '0');
const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const firstOfMonth = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
const firstOfYear = (d = new Date()) => `${d.getFullYear()}-01-01`;
const lastMonthRange = () => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const end = new Date(now.getFullYear(), now.getMonth(), 0);
  return { from: toYMD(start), to: toYMD(end) };
};

const formatRs = (val: number) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const formatRsCompact = (val: number) => {
  const n = Number(val || 0);
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`;
  if (Math.abs(n) >= 1000) return `₹${(n / 1000).toFixed(1)}k`;
  return `₹${n.toFixed(0)}`;
};

const PIE_COLORS = ['#EF4444', '#F59E0B', '#3B82F6', '#8B5CF6', '#10B981', '#EC4899', '#14B8A6', '#6366F1'];

type PresetKey = 'today' | 'month' | 'lastMonth' | 'year' | 'all' | 'custom';

export default function ProfitLossReport({ embedded = false }: { embedded?: boolean }) {
  const [fromDate, setFromDate] = useState(() => firstOfMonth());
  const [toDate, setToDate] = useState(() => toYMD(new Date()));
  const [activePreset, setActivePreset] = useState<PresetKey>('month');
  const [data, setData] = useState<ProfitLossResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const fetchReport = async (f = fromDate, t = toDate) => {
    setLoading(true);
    setError('');
    try {
      const res = await ReportsAPI.getProfitLoss({
        fromDate: f || undefined,
        toDate: t || undefined,
      });
      setData(res);
    } catch (err: any) {
      console.error('Failed to load Profit & Loss report:', err);
      setError(err?.message || 'Unable to load Profit & Loss report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchReport(fromDate, toDate);
  }, []);

  const handleDatePreset = (preset: Exclude<PresetKey, 'custom'>) => {
    setActivePreset(preset);
    const today = new Date();
    const todayStr = toYMD(today);
    let f = '';
    let t = todayStr;

    if (preset === 'today') {
      f = todayStr;
      t = todayStr;
    } else if (preset === 'month') {
      f = firstOfMonth(today);
      t = todayStr;
    } else if (preset === 'lastMonth') {
      const lm = lastMonthRange();
      f = lm.from;
      t = lm.to;
    } else if (preset === 'year') {
      f = firstOfYear(today);
      t = todayStr;
    } else if (preset === 'all') {
      f = '';
      t = '';
    }

    setFromDate(f);
    setToDate(t);
    fetchReport(f, t);
  };

  const handleCustomDateChange = (isStart: boolean, val: string) => {
    setActivePreset('custom');
    if (isStart) setFromDate(val);
    else setToDate(val);
  };

  const summary = data?.summary || {
    totalIncome: 0,
    totalExpenses: 0,
    netProfit: 0,
    isLoss: false,
    profitMarginPct: 0,
  };

  const income = data?.incomeBreakdown || {
    rentCollection: 0,
    ebCollection: 0,
    fineCollection: 0,
    outstandingCollection: 0,
    otherFeeCollection: 0,
    otherCollection: 0,
    totalIncome: 0,
  };

  const expenses = data?.expenseBreakdown || [];
  const monthlyTrend = data?.monthlyTrend || [];

  const isLoss = summary.isLoss;
  const expenseRatio = summary.totalIncome > 0 ? (summary.totalExpenses / summary.totalIncome) * 100 : 0;

  const handleExportExcel = () => {
    const exportData = [
      { Particulars: 'I. OPERATING INCOME', Amount: '' },
      { Particulars: 'Rent Collection', Amount: income.rentCollection },
      { Particulars: 'EB Collection', Amount: income.ebCollection },
      { Particulars: 'Fine Collection', Amount: income.fineCollection },
      { Particulars: 'Other Fee Collections (incl. Outstanding Receipts)', Amount: income.otherCollection },
      { Particulars: 'TOTAL INCOME', Amount: summary.totalIncome },
      { Particulars: '', Amount: '' },
      { Particulars: 'II. OPERATING EXPENSES', Amount: '' },
      ...expenses.map(e => ({
        Particulars: `${e.category} (${e.percentage}%)`,
        Amount: e.amount,
      })),
      { Particulars: 'TOTAL OPERATING EXPENSES', Amount: summary.totalExpenses },
      { Particulars: '', Amount: '' },
      { Particulars: isLoss ? 'NET LOSS FOR PERIOD' : 'NET PROFIT FOR PERIOD', Amount: summary.netProfit },
    ];
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Profit & Loss');
    XLSX.writeFile(wb, `PNL_Statement_${fromDate || 'all'}_to_${toDate || 'all'}.xlsx`);
  };

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(14);
    doc.text('Hostel Statement of Profit and Loss (P&L Ledger)', 40, 40);
    doc.setFontSize(9);
    const periodText = `${fromDate ? formatDateDMY(fromDate) : 'All Time'} to ${toDate ? formatDateDMY(toDate) : 'Present'}`;
    doc.text(`Period: ${periodText}   |   Margin: ${summary.profitMarginPct}%`, 40, 58);

    autoTable(doc, {
      startY: 72,
      head: [['Particulars', 'Amount (Rs.)']],
      body: [
        ['I. OPERATING INCOME', ''],
        ['Rent Collection', income.rentCollection.toFixed(2)],
        ['EB Collection', income.ebCollection.toFixed(2)],
        ['Fine Collection', income.fineCollection.toFixed(2)],
        ['Other Fee Collections (incl. Outstanding)', income.otherCollection.toFixed(2)],
        ['TOTAL INCOME', summary.totalIncome.toFixed(2)],
        ['', ''],
        ['II. OPERATING EXPENSES', ''],
        ...expenses.map(e => [`${e.category} (${e.percentage}%)`, e.amount.toFixed(2)]),
        ['TOTAL OPERATING EXPENSES', summary.totalExpenses.toFixed(2)],
        ['', ''],
        [isLoss ? 'NET LOSS FOR PERIOD' : 'NET PROFIT FOR PERIOD', summary.netProfit.toFixed(2)],
      ],
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [31, 41, 55] },
    });
    doc.save(`PNL_${fromDate || 'all'}_to_${toDate || 'all'}.pdf`);
  };

  const presetBtnStyle = (preset: PresetKey): React.CSSProperties => ({
    padding: '4px 10px',
    fontSize: '11px',
    borderRadius: '4px',
    fontWeight: 700,
    cursor: 'pointer',
    border: 'none',
    background: activePreset === preset ? '#1F2937' : 'transparent',
    color: activePreset === preset ? '#FFFFFF' : '#374151',
    boxShadow: activePreset === preset ? '0 1px 3px rgba(0,0,0,0.15)' : 'none',
  });

  // Chart scaling helpers
  const maxBarCompare = Math.max(summary.totalIncome, summary.totalExpenses, Math.abs(summary.netProfit), 1);
  const maxTrendVal = Math.max(...monthlyTrend.map(m => Math.max(m.income, m.expenses)), 1);

  let cumulativePct = 0;
  const donutSegments = expenses.slice(0, 7).map((item, idx) => {
    const pct = summary.totalExpenses > 0 ? (item.amount / summary.totalExpenses) * 100 : 0;
    const startPct = cumulativePct;
    cumulativePct += pct;
    return { ...item, pct, startPct, color: PIE_COLORS[idx % PIE_COLORS.length] };
  });
  if (expenses.length > 7) {
    const restAmt = expenses.slice(7).reduce((s, e) => s + e.amount, 0);
    const pct = summary.totalExpenses > 0 ? (restAmt / summary.totalExpenses) * 100 : 0;
    donutSegments.push({
      category: 'Other Categories',
      amount: restAmt,
      count: expenses.slice(7).reduce((s, e) => s + e.count, 0),
      percentage: Math.round(pct * 100) / 100,
      pct,
      startPct: cumulativePct,
      color: PIE_COLORS[7],
    });
  }

  const periodBadgeText = `${fromDate ? formatDateDMY(fromDate) : 'All Time'} to ${toDate ? formatDateDMY(toDate) : 'Present'}`;

  return (
    <div style={{ background: '#F8FAFC', padding: '4px 4px 20px', fontFamily: 'inherit' }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .pnl-main-grid { display: block !important; }
          .pnl-right-col { display: none !important; }
        }
      `}</style>

      {/* POS-Style Top Toolbar */}
      {!embedded && (
        <div className="no-print">
          <PageHeader
            title="Profit & Loss Report"
            subtitle="Actual student fee collections vs recorded hostel & canteen expenses"
            icon={<PieChartIcon size={22} color="#fff" />}
          />
        </div>
      )}
      <div
        className="no-print"
        style={{
          background: 'white',
          padding: '10px 14px',
          borderRadius: '6px',
          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
          border: '1px solid #E5E7EB',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '12px',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '12px', fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: '0.4px', display: 'flex', alignItems: 'center', gap: '5px' }}>
              <PieChartIcon size={14} /> P&amp;L Statement Period:
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontSize: '12px', color: '#6B7280' }}>From:</span>
              <input
                type="date"
                value={fromDate}
                onChange={e => handleCustomDateChange(true, e.target.value)}
                style={{ border: '1px solid #D1D5DB', borderRadius: '4px', padding: '3px 8px', fontSize: '12px', fontWeight: 700 }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
              <span style={{ fontSize: '12px', color: '#6B7280' }}>To:</span>
              <input
                type="date"
                value={toDate}
                onChange={e => handleCustomDateChange(false, e.target.value)}
                style={{ border: '1px solid #D1D5DB', borderRadius: '4px', padding: '3px 8px', fontSize: '12px', fontWeight: 700 }}
              />
            </div>
            <button
              type="button"
              onClick={() => fetchReport()}
              disabled={loading}
              style={{ background: '#2563EB', color: 'white', padding: '5px 12px', borderRadius: '4px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <Filter size={13} /> Calculate
            </button>
          </div>

          {/* Quick Presets */}
          <div style={{ display: 'flex', flexWrap: 'wrap', background: '#F3F4F6', padding: '3px', borderRadius: '6px', border: '1px solid #E5E7EB', gap: '4px' }}>
            <button type="button" onClick={() => handleDatePreset('today')} style={presetBtnStyle('today')}>Today</button>
            <button type="button" onClick={() => handleDatePreset('month')} style={presetBtnStyle('month')}>This Month</button>
            <button type="button" onClick={() => handleDatePreset('lastMonth')} style={presetBtnStyle('lastMonth')}>Last Month</button>
            <button type="button" onClick={() => handleDatePreset('year')} style={presetBtnStyle('year')}>This Year</button>
            <button type="button" onClick={() => handleDatePreset('all')} style={presetBtnStyle('all')}>All Time</button>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
          <button
            type="button"
            onClick={handleExportExcel}
            style={{ background: '#10B981', color: 'white', padding: '6px 12px', borderRadius: '4px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Download size={14} /> Export Excel
          </button>
          <button
            type="button"
            onClick={handleExportPdf}
            style={{ background: '#EF4444', color: 'white', padding: '6px 12px', borderRadius: '4px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Download size={14} /> Export PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            style={{ background: 'white', color: '#374151', padding: '6px 12px', borderRadius: '4px', border: '1px solid #D1D5DB', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <Printer size={14} /> Print
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#B91C1C', padding: '10px 14px', borderRadius: '6px', marginBottom: '12px', fontSize: '13px', fontWeight: 600 }}>
          {error}
        </div>
      )}

      {/* Main 2-Column Layout (POS Style: 8-col Ledger + 4-col Analytics) */}
      <div className="pnl-main-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(300px, 1fr)', gap: '14px', alignItems: 'start' }}>
        {/* Left Side: Statement of Profit and Loss (P&L Ledger) */}
        <div style={{ background: 'white', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #E5E7EB', overflow: 'hidden' }}>
          {/* Dark Ledger Header */}
          <div style={{ background: '#1F2937', color: 'white', padding: '10px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <div>
              <h2 style={{ fontSize: '15px', fontWeight: 800, color: '#FBBF24', letterSpacing: '0.5px', margin: 0 }}>
                HOSTEL MANAGEMENT SYSTEM
              </h2>
              <p style={{ fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.6px', opacity: 0.85, margin: '2px 0 0' }}>
                Statement of Profit and Loss (P&amp;L Ledger)
              </p>
            </div>
            <div style={{ background: '#F59E0B', color: '#000000', fontSize: '11px', fontWeight: 800, padding: '3px 10px', borderRadius: '999px' }}>
              {periodBadgeText}
            </div>
          </div>

          {/* Ledger Body */}
          <div style={{ padding: '12px 16px', fontSize: '13px' }}>
            {loading ? (
              <div style={{ padding: '48px 0', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', color: '#6B7280' }}>
                <Loader2 size={28} className="animate-spin" color="#3B82F6" />
                <span style={{ fontWeight: 700 }}>Loading P&amp;L data...</span>
              </div>
            ) : (
              <>
                {/* I. OPERATING INCOME */}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: '#1E3A8A', borderBottom: '1px solid #E5E7EB', paddingBottom: '6px', marginBottom: '6px', fontSize: '12px' }}>
                  <span>I. OPERATING INCOME (ACTUAL COLLECTIONS)</span>
                  <span>AMOUNT</span>
                </div>

                {[
                  { label: 'Rent Collection', tag: 'Rent', value: income.rentCollection },
                  { label: 'EB Collection', tag: 'EB Bill', value: income.ebCollection },
                  { label: 'Fine Collection', tag: 'Fines', value: income.fineCollection },
                  { label: 'Other Fee Collections (incl. Outstanding Receipts)', tag: 'Other', value: income.otherCollection },
                ].map(item => (
                  <div key={item.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 4px', color: '#374151', borderBottom: '1px solid #F3F4F6' }}>
                    <span>{item.label}</span>
                    <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                      <span style={{ color: '#9CA3AF', fontSize: '11px', width: '70px', textAlign: 'right' }}>{item.tag}</span>
                      <span style={{ fontWeight: 700, minWidth: '105px', textAlign: 'right' }}>{formatRs(item.value)}</span>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 10px', color: '#2563EB', fontWeight: 800, fontSize: '13px', background: '#EFF6FF', borderRadius: '4px', marginTop: '6px', marginBottom: '14px' }}>
                  <span>TOTAL INCOME ({data?.counts.incomeTransactions ?? 0} Receipts)</span>
                  <span>{formatRs(summary.totalIncome)}</span>
                </div>

                {/* II. OPERATING EXPENSES */}
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: '#4B5563', borderBottom: '1px solid #E5E7EB', paddingBottom: '6px', marginBottom: '6px', fontSize: '12px' }}>
                  <span>II. OPERATING EXPENSES (ITEMIZED)</span>
                  <span>AMOUNT</span>
                </div>

                {expenses.length === 0 ? (
                  <div style={{ padding: '10px 4px', color: '#9CA3AF', fontStyle: 'italic', fontSize: '12px', borderBottom: '1px solid #F3F4F6', display: 'flex', justifyContent: 'space-between' }}>
                    <span>No operating expenses recorded for this period</span>
                    <span>{formatRs(0)}</span>
                  </div>
                ) : (
                  <div style={{ borderBottom: '1px solid #F3F4F6', paddingBottom: '4px', marginBottom: '6px' }}>
                    {expenses.map((exp, idx) => (
                      <div key={exp.category} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '5px 8px', color: '#374151', background: idx % 2 === 0 ? '#FFFFFF' : '#F9FAFB', borderRadius: '4px' }}>
                        <span>
                          {exp.category}{' '}
                          <span style={{ fontSize: '11px', color: '#9CA3AF' }}>({exp.count})</span>
                        </span>
                        <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
                          <span style={{ color: '#6B7280', fontSize: '11px', width: '56px', textAlign: 'right', fontWeight: 600 }}>
                            {exp.percentage}%
                          </span>
                          <span style={{ fontWeight: 700, color: '#4B5563', minWidth: '105px', textAlign: 'right' }}>
                            {formatRs(exp.amount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 10px', fontWeight: 800, fontSize: '13px', background: '#FEF2F2', color: '#1F2937', borderRadius: '4px', marginTop: '6px' }}>
                  <span>TOTAL OPERATING EXPENSES ({data?.counts.expenseTransactions ?? 0} Entries)</span>
                  <span style={{ color: '#EF4444' }}>{formatRs(summary.totalExpenses)}</span>
                </div>
              </>
            )}
          </div>

          {/* Net Profit / Loss Footer Banner */}
          <div
            style={{
              background: isLoss ? '#EF4444' : '#10B981',
              color: 'white',
              padding: '12px 16px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '10px',
            }}
          >
            <div>
              <h3 style={{ fontSize: '17px', fontWeight: 800, letterSpacing: '0.5px', margin: 0 }}>
                NET {isLoss ? 'LOSS' : 'PROFIT'} FOR PERIOD
              </h3>
              <p style={{ fontSize: '11px', opacity: 0.9, margin: '2px 0 0' }}>
                Total Income less Operating Expenses
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
              <span style={{ fontSize: '22px', fontWeight: 800 }}>
                {isLoss ? `-${formatRs(Math.abs(summary.netProfit))}` : formatRs(summary.netProfit)}
              </span>
              <span style={{ background: 'rgba(255,255,255,0.2)', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700, marginTop: '3px' }}>
                Margin: {summary.profitMarginPct}%
              </span>
            </div>
          </div>
        </div>

        {/* Right Side: Charts & Key Financial Ratios */}
        <div className="pnl-right-col no-print" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Summary KPI Cards */}
          <div style={{ background: 'white', padding: '12px', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #E5E7EB' }}>
            <h3 style={{ fontSize: '12px', fontWeight: 800, color: '#D97706', textTransform: 'uppercase', margin: '0 0 10px' }}>
              Key Financial Summary
            </h3>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#6B7280', margin: '0 0 3px', textTransform: 'uppercase' }}>Total Income</p>
                <p style={{ fontSize: '15px', fontWeight: 800, color: '#16A34A', margin: 0 }}>{formatRs(summary.totalIncome)}</p>
              </div>
              <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#6B7280', margin: '0 0 3px', textTransform: 'uppercase' }}>Total Expenses</p>
                <p style={{ fontSize: '15px', fontWeight: 800, color: '#EF4444', margin: 0 }}>{formatRs(summary.totalExpenses)}</p>
              </div>
              <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#6B7280', margin: '0 0 3px', textTransform: 'uppercase' }}>Net Margin</p>
                <p style={{ fontSize: '16px', fontWeight: 800, color: summary.profitMarginPct < 0 ? '#EF4444' : '#16A34A', margin: 0 }}>
                  {summary.profitMarginPct}%
                </p>
              </div>
              <div style={{ background: '#F9FAFB', border: '1px solid #E5E7EB', borderRadius: '6px', padding: '8px', textAlign: 'center' }}>
                <p style={{ fontSize: '10px', fontWeight: 700, color: '#6B7280', margin: '0 0 3px', textTransform: 'uppercase' }}>Expense Ratio</p>
                <p style={{ fontSize: '16px', fontWeight: 800, color: expenseRatio > 100 ? '#EF4444' : '#2563EB', margin: 0 }}>
                  {expenseRatio.toFixed(1)}%
                </p>
              </div>
            </div>
          </div>

          {/* Chart 1: Income vs Expenses */}
          <div style={{ background: 'white', padding: '12px', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #E5E7EB' }}>
            <h3 style={{ fontSize: '12px', fontWeight: 800, color: '#1E3A8A', textTransform: 'uppercase', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <BarChart3 size={14} /> Income vs Expenses
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {[
                { label: 'Income', value: summary.totalIncome, color: '#2563EB' },
                { label: 'Expenses', value: summary.totalExpenses, color: '#EF4444' },
                {
                  label: isLoss ? 'Net Loss' : 'Net Profit',
                  value: Math.abs(summary.netProfit),
                  displayValue: isLoss ? `-${formatRs(Math.abs(summary.netProfit))}` : formatRs(summary.netProfit),
                  color: isLoss ? '#EF4444' : '#10B981',
                },
              ].map(bar => {
                const pct = Math.max(2, Math.round((bar.value / maxBarCompare) * 100));
                return (
                  <div key={bar.label}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 700, marginBottom: '3px' }}>
                      <span style={{ color: '#374151' }}>{bar.label}</span>
                      <span style={{ color: bar.color }}>{bar.displayValue || formatRs(bar.value)}</span>
                    </div>
                    <div style={{ width: '100%', height: '10px', background: '#F3F4F6', borderRadius: '5px', overflow: 'hidden' }}>
                      <div style={{ width: `${bar.value === 0 ? 0 : pct}%`, height: '100%', background: bar.color, borderRadius: '5px' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chart 2: Monthly Profit / Loss Trend */}
          <div style={{ background: 'white', padding: '12px', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #E5E7EB' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
              <h3 style={{ fontSize: '12px', fontWeight: 800, color: '#1E3A8A', textTransform: 'uppercase', margin: 0, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <TrendingUp size={14} /> Monthly P&amp;L Trend
              </h3>
              <div style={{ display: 'flex', gap: '8px', fontSize: '10px', fontWeight: 700 }}>
                <span style={{ color: '#10B981' }}>● Inc</span>
                <span style={{ color: '#EF4444' }}>● Exp</span>
              </div>
            </div>
            {monthlyTrend.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#9CA3AF', fontSize: '11px', fontStyle: 'italic' }}>
                No trend data
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '130px', borderBottom: '1px solid #E5E7EB', overflowX: 'auto' }}>
                {monthlyTrend.map(m => {
                  const incH = Math.round((m.income / maxTrendVal) * 84);
                  const expH = Math.round((m.expenses / maxTrendVal) * 84);
                  return (
                    <div key={m.month} style={{ flex: '1 0 42px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '3px', height: '88px' }}>
                        <div title={`Income: ${formatRs(m.income)}`} style={{ width: '11px', height: `${Math.max(m.income > 0 ? 3 : 0, incH)}px`, background: '#10B981', borderRadius: '3px 3px 0 0' }} />
                        <div title={`Expenses: ${formatRs(m.expenses)}`} style={{ width: '11px', height: `${Math.max(m.expenses > 0 ? 3 : 0, expH)}px`, background: '#EF4444', borderRadius: '3px 3px 0 0' }} />
                      </div>
                      <div style={{ textAlign: 'center', paddingBottom: '4px' }}>
                        <div style={{ fontSize: '9px', fontWeight: 700, color: '#374151', whiteSpace: 'nowrap' }}>{m.label}</div>
                        <div style={{ fontSize: '9px', fontWeight: 700, color: m.netProfit < 0 ? '#EF4444' : '#10B981' }}>
                          {m.netProfit < 0 ? `-${formatRsCompact(Math.abs(m.netProfit))}` : `+${formatRsCompact(m.netProfit)}`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Chart 3: Expense Category Breakdown */}
          <div style={{ background: 'white', padding: '12px', borderRadius: '6px', boxShadow: '0 1px 4px rgba(0,0,0,0.06)', border: '1px solid #E5E7EB' }}>
            <h3 style={{ fontSize: '12px', fontWeight: 800, color: '#1E3A8A', textTransform: 'uppercase', margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <PieChartIcon size={14} /> Expense Category Breakdown
            </h3>
            {donutSegments.length === 0 ? (
              <div style={{ padding: '20px 0', textAlign: 'center', color: '#9CA3AF', fontSize: '11px', fontStyle: 'italic' }}>
                No expense data to display
              </div>
            ) : (
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                <svg width="104" height="104" viewBox="0 0 42 42" style={{ flexShrink: 0 }}>
                  <circle cx="21" cy="21" r="15.9154943" fill="transparent" stroke="#F3F4F6" strokeWidth="6" />
                  {donutSegments.map(seg => (
                    <circle
                      key={seg.category}
                      cx="21"
                      cy="21"
                      r="15.9154943"
                      fill="transparent"
                      stroke={seg.color}
                      strokeWidth="6"
                      strokeDasharray={`${seg.pct} ${100 - seg.pct}`}
                      strokeDashoffset={25 - seg.startPct}
                    />
                  ))}
                  <text x="21" y="21.5" textAnchor="middle" fontSize="4.6" fontWeight="bold" fill="#1F2937">
                    {formatRsCompact(summary.totalExpenses)}
                  </text>
                </svg>
                <div style={{ flex: 1, minWidth: '130px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {donutSegments.map(seg => (
                    <div key={seg.category} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: '5px', color: '#374151', fontWeight: 600 }}>
                        <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: seg.color, display: 'inline-block' }} />
                        {seg.category}
                      </span>
                      <span style={{ fontWeight: 700, color: '#111827' }}>{seg.percentage}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
