import { useEffect, useState } from 'react';
import { Calendar, Download, FileText, Filter, RotateCcw, RefreshCw } from 'lucide-react';
import { toast } from 'react-toastify';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PageHeader } from '../components/PageHeader';
import { Pagination } from '../components/Pagination';
import { LoadingRow } from '../components/LoadingSpinner';
import { CanteenAPI } from '../api/canteen.api';
import { formatDateDMY } from '../utils/date';

const pad = (n: number) => String(n).padStart(2, '0');
const toYMD = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const firstOfMonthStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
};

const formatRs = (val: any) =>
  `₹${Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export default function CanteenExpenseReport() {
  const [startDate, setStartDate] = useState(() => firstOfMonthStr());
  const [endDate, setEndDate] = useState(() => toYMD(new Date()));
  const [categoryId, setCategoryId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [entriesPerPage, setEntriesPerPage] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [categories, setCategories] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const loadCategories = async () => {
    try {
      const cats = await CanteenAPI.getExpenseCategories();
      setCategories(Array.isArray(cats) ? cats : []);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load expense categories');
    }
  };

  const fetchReport = async () => {
    setLoading(true);
    try {
      const data = await CanteenAPI.getExpenses({
        startDate: startDate || undefined,
        endDate: endDate || undefined,
        categoryId: categoryId || undefined,
        search: searchQuery.trim() || undefined,
      });
      setExpenses(Array.isArray(data) ? data : []);
      setCurrentPage(1);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load expense report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCategories();
  }, []);

  useEffect(() => {
    fetchReport();
  }, [startDate, endDate, categoryId, searchQuery]);

  const totalExpenseAmount = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalEntries = expenses.length;
  const isReset = !startDate && !endDate && !categoryId && !searchQuery;

  const totalPages = Math.ceil(totalEntries / entriesPerPage) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedExpenses = expenses.slice((safePage - 1) * entriesPerPage, safePage * entriesPerPage);

  const setQuickDate = (type: 'today' | 'thisMonth' | 'all') => {
    const today = toYMD(new Date());
    if (type === 'today') {
      setStartDate(today);
      setEndDate(today);
    } else if (type === 'thisMonth') {
      setStartDate(firstOfMonthStr());
      setEndDate(today);
    } else {
      setStartDate('');
      setEndDate('');
    }
  };

  const handleExcelExport = () => {
    const exportData = expenses.map((e, index) => ({
      'S.No': index + 1,
      'Date': e.date ? formatDateDMY(String(e.date).substring(0, 10)) : '-',
      'Category': e.category?.name || '-',
      'Payment Mode': e.paymentMode?.name || '-',
      'Notes / Remarks': e.notes || '-',
      'Amount (₹)': Number(e.amount || 0),
    }));
    exportData.push({
      'S.No': '' as any,
      'Date': '',
      'Category': '',
      'Payment Mode': '',
      'Notes / Remarks': 'TOTAL AMOUNT:',
      'Amount (₹)': totalExpenseAmount,
    });
    const ws = XLSX.utils.json_to_sheet(exportData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Expense Report');
    XLSX.writeFile(wb, `Expense_Report_${toYMD(new Date())}.xlsx`);
  };

  const handlePdfExport = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(14);
    doc.text('Canteen Expense Report', 40, 40);
    doc.setFontSize(9);
    doc.text(
      `Period: ${startDate || 'All'} to ${endDate || 'All'}   |   Total Entries: ${totalEntries}   |   Total Expense: Rs. ${totalExpenseAmount.toFixed(2)}`,
      40,
      58
    );

    autoTable(doc, {
      startY: 72,
      head: [['S.No', 'Date', 'Category', 'Payment Mode', 'Notes / Remarks', 'Amount (Rs.)']],
      body: [
        ...expenses.map((e, i) => [
          i + 1,
          e.date ? formatDateDMY(String(e.date).substring(0, 10)) : '-',
          e.category?.name || '-',
          e.paymentMode?.name || '-',
          e.notes || '-',
          Number(e.amount || 0).toFixed(2),
        ]),
        ['', '', '', '', 'TOTAL AMOUNT:', totalExpenseAmount.toFixed(2)],
      ],
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    doc.save(`Expense_Report_${toYMD(new Date())}.pdf`);
  };

  return (
    <div style={{ padding: '0 4px 24px' }}>
      <PageHeader
        title="Expense Report"
        subtitle="Filter, review, and export canteen expense transactions"
        rightContent={
          <button
            type="button"
            onClick={fetchReport}
            disabled={loading}
            style={{ padding: '8px 14px', borderRadius: '6px', background: 'white', color: '#334155', border: '1px solid #cbd5e1', fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      {/* Filter Section */}
      <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: '8px', padding: '14px 16px', marginBottom: '14px', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '12px', alignItems: 'end', marginBottom: '12px' }}>
          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#64748B', marginBottom: '4px', fontWeight: 700 }}>
              <Calendar size={12} /> From Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #CBD5E1', borderRadius: '4px', fontSize: '12px', color: '#334155', outline: 'none' }}
            />
          </div>
          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '12px', color: '#64748B', marginBottom: '4px', fontWeight: 700 }}>
              <Calendar size={12} /> To Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #CBD5E1', borderRadius: '4px', fontSize: '12px', color: '#334155', outline: 'none' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#64748B', marginBottom: '4px', fontWeight: 700 }}>Category</label>
            <select
              value={categoryId}
              onChange={e => setCategoryId(e.target.value)}
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #CBD5E1', borderRadius: '4px', fontSize: '12px', color: '#334155', background: 'white', outline: 'none' }}
            >
              <option value="">All Categories</option>
              {categories.map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#64748B', marginBottom: '4px', fontWeight: 700 }}>Search</label>
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search notes or category..."
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #CBD5E1', borderRadius: '4px', fontSize: '12px', color: '#334155', outline: 'none' }}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: '12px', color: '#64748B', marginBottom: '4px', fontWeight: 700 }}>Show</label>
            <select
              value={entriesPerPage}
              onChange={e => { setEntriesPerPage(Number(e.target.value)); setCurrentPage(1); }}
              style={{ width: '100%', padding: '6px 10px', border: '1px solid #CBD5E1', borderRadius: '4px', fontSize: '12px', color: '#334155', background: 'white', outline: 'none' }}
            >
              <option value={10}>10 Entries</option>
              <option value={25}>25 Entries</option>
              <option value={50}>50 Entries</option>
              <option value={100}>100 Entries</option>
            </select>
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', paddingTop: '10px', borderTop: '1px dashed #E2E8F0' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <button type="button" onClick={fetchReport} style={{ background: '#0F172A', color: 'white', border: 'none', borderRadius: '4px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Filter size={13} /> Apply Filter
            </button>
            <button type="button" onClick={() => setQuickDate('today')} style={{ background: '#F1F5F9', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '6px 10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>Today</button>
            <button type="button" onClick={() => setQuickDate('thisMonth')} style={{ background: '#F1F5F9', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '6px 10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>This Month</button>
            <button type="button" onClick={() => setQuickDate('all')} style={{ background: '#F1F5F9', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '6px 10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>All Time</button>
            <button
              type="button"
              onClick={() => { setStartDate(''); setEndDate(''); setCategoryId(''); setSearchQuery(''); }}
              style={{ background: 'white', color: !isReset ? '#DC2626' : '#0F172A', border: `1px solid ${!isReset ? '#FECACA' : '#CBD5E1'}`, borderRadius: '4px', padding: '6px 10px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
            >
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '13px', fontWeight: 700 }}>
            <span>Total Entries: <strong style={{ color: '#0F172A' }}>{totalEntries}</strong></span>
            <span>Total Expense: <strong style={{ color: '#EF4444' }}>{formatRs(totalExpenseAmount)}</strong></span>
          </div>
        </div>
      </div>

      {/* Report Table Section */}
      <div style={{ background: 'white', border: '1px solid #E2E8F0', borderRadius: '8px', overflow: 'hidden', boxShadow: '0 1px 4px rgba(0,0,0,0.04)' }}>
        <div style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#0F172A', fontWeight: 800 }}>
            <FileText size={16} />
            <h2 style={{ margin: 0, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              EXPENSE TRANSACTIONS REPORT
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button type="button" onClick={handleExcelExport} style={{ background: '#10B981', color: 'white', border: 'none', borderRadius: '4px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Download size={14} /> Export Excel
            </button>
            <button type="button" onClick={handlePdfExport} style={{ background: '#EF4444', color: 'white', border: 'none', borderRadius: '4px', padding: '6px 12px', fontSize: '12px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Download size={14} /> Export PDF
            </button>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', whiteSpace: 'nowrap' }}>
            <thead>
              <tr style={{ background: '#0F172A', color: 'white', fontWeight: 700, textAlign: 'left', fontSize: '12px' }}>
                <th style={{ padding: '12px 14px', borderRight: '1px solid #1E293B', width: '56px', textAlign: 'center' }}>S.No</th>
                <th style={{ padding: '12px 14px', borderRight: '1px solid #1E293B' }}>Date</th>
                <th style={{ padding: '12px 14px', borderRight: '1px solid #1E293B' }}>Category</th>
                <th style={{ padding: '12px 14px', borderRight: '1px solid #1E293B' }}>Payment Mode</th>
                <th style={{ padding: '12px 14px', borderRight: '1px solid #1E293B' }}>Notes / Remarks</th>
                <th style={{ padding: '12px 14px', textAlign: 'right' }}>Amount</th>
              </tr>
            </thead>
            <tbody>
              {loading && <LoadingRow colSpan={6} />}
              {!loading && expenses.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '32px', color: '#64748B', fontWeight: 700 }}>
                    No expense records found for selected criteria.
                  </td>
                </tr>
              )}
              {!loading && paginatedExpenses.map((e, index) => (
                <tr key={e.id} style={{ borderBottom: '1px solid #E2E8F0', background: index % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}>
                  <td style={{ padding: '11px 14px', borderRight: '1px solid #E2E8F0', textAlign: 'center', fontWeight: 700 }}>
                    {(safePage - 1) * entriesPerPage + index + 1}
                  </td>
                  <td style={{ padding: '11px 14px', borderRight: '1px solid #E2E8F0', fontWeight: 700 }}>
                    {e.date ? formatDateDMY(String(e.date).substring(0, 10)) : '-'}
                  </td>
                  <td style={{ padding: '11px 14px', borderRight: '1px solid #E2E8F0', fontWeight: 700, color: '#0F172A' }}>
                    {e.category?.name || '-'}
                  </td>
                  <td style={{ padding: '11px 14px', borderRight: '1px solid #E2E8F0', fontWeight: 600 }}>
                    {e.paymentMode?.name || '-'}
                  </td>
                  <td style={{ padding: '11px 14px', borderRight: '1px solid #E2E8F0', color: '#475569' }}>
                    {e.notes || '-'}
                  </td>
                  <td style={{ padding: '11px 14px', textAlign: 'right', fontWeight: 800, color: '#EF4444' }}>
                    {formatRs(e.amount)}
                  </td>
                </tr>
              ))}
              {!loading && expenses.length > 0 && (
                <tr style={{ background: '#F1F5F9', fontWeight: 800, borderTop: '2px solid #CBD5E1' }}>
                  <td colSpan={5} style={{ padding: '12px 14px', textAlign: 'right', color: '#0F172A' }}>
                    TOTAL EXPENSE:
                  </td>
                  <td style={{ padding: '12px 14px', textAlign: 'right', color: '#DC2626', fontSize: '14px' }}>
                    {formatRs(totalExpenseAmount)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {!loading && (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={totalEntries}
            itemsPerPage={entriesPerPage}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={val => { setEntriesPerPage(val); setCurrentPage(1); }}
          />
        )}
      </div>
    </div>
  );
}
