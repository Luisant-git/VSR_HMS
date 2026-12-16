import React, { useEffect, useState } from 'react';
import {
  Briefcase, Download, RefreshCw, Edit, Trash2, PlusSquare, XCircle, RotateCcw, Filter
} from 'lucide-react';
import { toast } from 'react-toastify';
import Swal from 'sweetalert2';
import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PageHeader } from '../components/PageHeader';
import { SearchableSelect } from '../components/SearchableSelect';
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

export default function CanteenExpenses() {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [categories, setCategories] = useState<any[]>([]);
  const [paymentModes, setPaymentModes] = useState<any[]>([]);
  const [expenses, setExpenses] = useState<any[]>([]);

  // Form state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [expenseDate, setExpenseDate] = useState(() => toYMD(new Date()));
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [paymentModeId, setPaymentModeId] = useState('');
  const [notes, setNotes] = useState('');

  // History filter state
  const [filterStartDate, setFilterStartDate] = useState(() => firstOfMonthStr());
  const [filterEndDate, setFilterEndDate] = useState(() => toYMD(new Date()));
  const [filterCategoryId, setFilterCategoryId] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const loadMasters = async () => {
    try {
      const [cats, pmodes] = await Promise.all([
        CanteenAPI.getExpenseCategories(),
        CanteenAPI.getPaymentModes(),
      ]);
      setCategories(Array.isArray(cats) ? cats : []);
      setPaymentModes(Array.isArray(pmodes) ? pmodes : []);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load expense masters');
    }
  };

  const loadExpenses = async () => {
    setLoading(true);
    try {
      const data = await CanteenAPI.getExpenses({
        startDate: filterStartDate || undefined,
        endDate: filterEndDate || undefined,
        categoryId: filterCategoryId || undefined,
        search: searchQuery.trim() || undefined,
      });
      setExpenses(Array.isArray(data) ? data : []);
      setCurrentPage(1);
    } catch (e: any) {
      toast.error(e.message || 'Failed to load expenses');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMasters();
  }, []);

  useEffect(() => {
    loadExpenses();
  }, [filterStartDate, filterEndDate, filterCategoryId, searchQuery]);

  const resetForm = () => {
    setEditingId(null);
    setExpenseDate(toYMD(new Date()));
    setCategoryId('');
    setAmount('');
    setPaymentModeId('');
    setNotes('');
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!categoryId || !amount || !paymentModeId) {
      toast.error('Please fill out Category, Amount, and Payment Mode.');
      return;
    }
    const numAmt = Number(amount);
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error('Amount must be greater than 0.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        date: expenseDate,
        expenseCategoryId: categoryId,
        amount: numAmt,
        paymentModeId,
        notes,
      };
      if (editingId) {
        await CanteenAPI.updateExpense(editingId, payload);
        toast.success('Expense updated successfully!');
      } else {
        await CanteenAPI.createExpense(payload);
        toast.success('Expense saved successfully!');
      }
      resetForm();
      loadExpenses();
    } catch (err: any) {
      toast.error(err.message || 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  const handleEdit = (exp: any) => {
    setEditingId(exp.id);
    setExpenseDate(exp.date ? String(exp.date).substring(0, 10) : toYMD(new Date()));
    setCategoryId(exp.expenseCategoryId || exp.category?.id || '');
    setAmount(exp.amount != null ? String(exp.amount) : '');
    setPaymentModeId(exp.paymentModeId || exp.paymentMode?.id || '');
    setNotes(exp.notes || '');
  };

  const handleDelete = (exp: any) => {
    Swal.fire({
      title: 'Delete Expense?',
      text: `Delete ${exp.category?.name || 'expense'} of ${formatRs(exp.amount)}?`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#dc3545',
      cancelButtonColor: '#6c757d',
      confirmButtonText: 'Yes, Delete',
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          await CanteenAPI.deleteExpense(exp.id);
          toast.success('Expense deleted successfully!');
          if (editingId === exp.id) resetForm();
          loadExpenses();
        } catch (err: any) {
          toast.error(err.message || 'Failed to delete expense');
        }
      }
    });
  };

  const setQuickDate = (type: 'today' | 'thisMonth' | 'all') => {
    const today = toYMD(new Date());
    if (type === 'today') {
      setFilterStartDate(today);
      setFilterEndDate(today);
    } else if (type === 'thisMonth') {
      setFilterStartDate(firstOfMonthStr());
      setFilterEndDate(today);
    } else {
      setFilterStartDate('');
      setFilterEndDate('');
    }
  };

  const totalExpenseAmount = expenses.reduce((sum, e) => sum + Number(e.amount || 0), 0);
  const totalItems = expenses.length;
  const totalPages = Math.ceil(totalItems / pageSize) || 1;
  const safePage = Math.min(currentPage, totalPages);
  const paginatedList = expenses.slice((safePage - 1) * pageSize, safePage * pageSize);

  const handleExcelExport = () => {
    const rows = expenses.map((e, i) => ({
      'S.No': i + 1,
      'Date': e.date ? formatDateDMY(String(e.date).substring(0, 10)) : '-',
      'Category': e.category?.name || '-',
      'Payment Mode': e.paymentMode?.name || '-',
      'Description': e.notes || '-',
      'Amount (₹)': Number(e.amount || 0),
    }));
    rows.push({
      'S.No': '' as any,
      'Date': '',
      'Category': '',
      'Payment Mode': '',
      'Description': 'TOTAL',
      'Amount (₹)': totalExpenseAmount,
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Expenses');
    XLSX.writeFile(wb, `Daily_Expenses_${toYMD(new Date())}.xlsx`);
  };

  const handlePdfExport = () => {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    doc.setFontSize(14);
    doc.text('Canteen Daily Expenses', 40, 40);
    doc.setFontSize(9);
    doc.text(
      `Period: ${filterStartDate || 'All'} to ${filterEndDate || 'All'}   |   Records: ${expenses.length}   |   Total: Rs. ${totalExpenseAmount.toFixed(2)}`,
      40,
      58
    );

    autoTable(doc, {
      startY: 72,
      head: [['S.No', 'Date', 'Category', 'Payment Mode', 'Description', 'Amount (Rs.)']],
      body: [
        ...expenses.map((e, i) => [
          i + 1,
          e.date ? formatDateDMY(String(e.date).substring(0, 10)) : '-',
          e.category?.name || '-',
          e.paymentMode?.name || '-',
          e.notes || '-',
          Number(e.amount || 0).toFixed(2),
        ]),
        ['', '', '', '', 'TOTAL', totalExpenseAmount.toFixed(2)],
      ],
      styles: { fontSize: 9, cellPadding: 5 },
      headStyles: { fillColor: [15, 23, 42] },
    });
    doc.save(`Daily_Expenses_${toYMD(new Date())}.pdf`);
  };

  const categoryOptions = categories.map(c => ({ value: c.id, label: c.name }));
  const paymentModeOptions = paymentModes.map(pm => ({ value: pm.id, label: pm.name }));

  return (
    <div style={{ padding: '0 4px 24px' }}>
      <PageHeader
        title="Daily Expenses Management"
        subtitle="Record daily canteen expenses and review expense log history"
        rightContent={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleExcelExport}
              style={{ padding: '8px 14px', borderRadius: '6px', background: '#10B981', color: 'white', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Download size={14} /> Export Excel
            </button>
            <button
              type="button"
              onClick={handlePdfExport}
              style={{ padding: '8px 14px', borderRadius: '6px', background: '#EF4444', color: 'white', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <Download size={14} /> Export PDF
            </button>
            <button
              type="button"
              onClick={() => { loadMasters(); loadExpenses(); }}
              disabled={loading}
              style={{ padding: '8px 14px', borderRadius: '6px', background: 'white', color: '#334155', border: '1px solid #cbd5e1', fontSize: '13px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        }
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '20px', alignItems: 'flex-start' }}>
        {/* Left Panel: Log New Expense */}
        <div style={{ flex: '1 1 320px', minWidth: '280px', background: 'white', borderRadius: '8px', border: '1px solid #E5E7EB', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflow: 'hidden' }}>
          <div style={{ background: '#0F172A', color: 'white', padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Briefcase size={16} color="#60A5FA" />
            <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px' }}>
              {editingId ? 'EDIT EXPENSE' : 'LOG NEW EXPENSE'}
            </h3>
          </div>

          <form onSubmit={handleSave} style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1F2937', marginBottom: '4px' }}>Expense Date</label>
              <input
                type="date"
                value={expenseDate}
                onChange={e => setExpenseDate(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 600, outline: 'none' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1F2937', marginBottom: '4px' }}>Expense Category *</label>
              <SearchableSelect
                options={categoryOptions}
                value={categoryId}
                onChange={val => setCategoryId(val || '')}
                placeholder="Search Category..."
                width="100%"
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1F2937', marginBottom: '4px' }}>Amount (₹) *</label>
              <input
                type="number"
                step="any"
                min="0"
                placeholder="0.00"
                value={amount}
                onChange={e => setAmount(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '13px', fontWeight: 700, outline: 'none' }}
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1F2937', marginBottom: '4px' }}>Payment Mode *</label>
              <SearchableSelect
                options={paymentModeOptions}
                value={paymentModeId}
                onChange={val => setPaymentModeId(val || '')}
                placeholder="Search Payment Mode..."
                width="100%"
              />
            </div>

            <div>
              <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#1F2937', marginBottom: '4px' }}>Description / Notes</label>
              <textarea
                rows={3}
                placeholder="Additional details..."
                value={notes}
                onChange={e => setNotes(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '13px', outline: 'none', resize: 'vertical' }}
              />
            </div>

            <div style={{ display: 'flex', gap: '8px', paddingTop: '4px' }}>
              <button
                type="submit"
                disabled={saving}
                style={{ flex: 1, background: '#0F172A', color: 'white', border: 'none', borderRadius: '6px', padding: '10px 14px', fontSize: '13px', fontWeight: 700, cursor: saving ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px', opacity: saving ? 0.6 : 1 }}
              >
                <PlusSquare size={16} /> {editingId ? (saving ? 'Updating...' : 'Update Expense') : (saving ? 'Saving...' : 'Save Expense')}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  style={{ background: '#EF4444', color: 'white', border: 'none', borderRadius: '6px', padding: '10px 12px', fontSize: '13px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                >
                  <XCircle size={16} /> Cancel
                </button>
              )}
            </div>
          </form>
        </div>

        {/* Right Panel: Expense Log History */}
        <div style={{ flex: '2 1 540px', minWidth: 0, width: '100%', background: 'white', borderRadius: '8px', border: '1px solid #E5E7EB', boxShadow: '0 2px 8px rgba(0,0,0,0.04)', overflow: 'hidden' }}>
          <div style={{ padding: '12px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
            <h3 style={{ margin: 0, fontSize: '13px', fontWeight: 800, color: '#0F172A', textTransform: 'uppercase' }}>
              EXPENSE LOG HISTORY
            </h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: '16px', fontSize: '12px', fontWeight: 700 }}>
              <span style={{ color: '#475569' }}>{expenses.length} Records</span>
              <span style={{ background: '#FEF2F2', color: '#DC2626', padding: '4px 10px', borderRadius: '6px', border: '1px solid #FECACA' }}>
                Total: {formatRs(totalExpenseAmount)}
              </span>
            </div>
          </div>

          {/* Filter Bar */}
          <div style={{ padding: '14px 16px', background: '#F8FAFC', borderBottom: '1px solid #E2E8F0' }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', alignItems: 'end', marginBottom: '10px' }}>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>From Date</label>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={e => setFilterStartDate(e.target.value)}
                  style={{ width: '100%', padding: '6px 10px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, background: 'white' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>To Date</label>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={e => setFilterEndDate(e.target.value)}
                  style={{ width: '100%', padding: '6px 10px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', fontWeight: 600, background: 'white' }}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Category</label>
                <SearchableSelect
                  options={[{ value: '', label: 'All Categories' }, ...categoryOptions]}
                  value={filterCategoryId}
                  onChange={val => setFilterCategoryId(val || '')}
                  placeholder="All Categories"
                  width="100%"
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: '11px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>Search Description</label>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  placeholder="Search notes or category..."
                  style={{ width: '100%', padding: '6px 10px', borderRadius: '4px', border: '1px solid #CBD5E1', fontSize: '12px', background: 'white' }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              <button type="button" onClick={loadExpenses} style={{ background: '#0F172A', color: 'white', border: 'none', borderRadius: '4px', padding: '5px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}>
                <Filter size={12} /> Apply
              </button>
              <button type="button" onClick={() => setQuickDate('today')} style={{ background: '#E2E8F0', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '5px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>Today</button>
              <button type="button" onClick={() => setQuickDate('thisMonth')} style={{ background: '#E2E8F0', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '5px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>This Month</button>
              <button type="button" onClick={() => setQuickDate('all')} style={{ background: '#E2E8F0', color: '#0F172A', border: 'none', borderRadius: '4px', padding: '5px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}>All Dates</button>
              <button
                type="button"
                onClick={() => { setFilterStartDate(''); setFilterEndDate(''); setFilterCategoryId(''); setSearchQuery(''); }}
                style={{ background: 'white', color: '#DC2626', border: '1px solid #FECACA', borderRadius: '4px', padding: '5px 10px', fontSize: '11px', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
              >
                <RotateCcw size={12} /> Reset
              </button>
            </div>
          </div>

          {/* Table */}
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#0F172A', color: 'white', textAlign: 'left', fontSize: '12px' }}>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B', width: '50px', textAlign: 'center' }}>S.No</th>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B' }}>Date</th>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B' }}>Category</th>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B' }}>Payment Mode</th>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B' }}>Description</th>
                  <th style={{ padding: '10px 12px', borderRight: '1px solid #1E293B', textAlign: 'right' }}>Amount</th>
                  <th style={{ padding: '10px 12px', textAlign: 'center', width: '100px' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading && <LoadingRow colSpan={7} />}
                {!loading && paginatedList.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: '32px', color: '#64748B', fontWeight: 600 }}>
                      No expense records found.
                    </td>
                  </tr>
                )}
                {!loading && paginatedList.map((exp, idx) => (
                  <tr key={exp.id} style={{ borderBottom: '1px solid #E5E7EB', background: idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC' }}>
                    <td style={{ padding: '10px 12px', textAlign: 'center', fontWeight: 700 }}>{(safePage - 1) * pageSize + idx + 1}</td>
                    <td style={{ padding: '10px 12px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {exp.date ? formatDateDMY(String(exp.date).substring(0, 10)) : '-'}
                    </td>
                    <td style={{ padding: '10px 12px' }}>
                      <span style={{ background: '#E0F2FE', color: '#0369A1', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 700 }}>
                        {exp.category?.name || '-'}
                      </span>
                    </td>
                    <td style={{ padding: '10px 12px', fontWeight: 600, color: '#334155' }}>{exp.paymentMode?.name || '-'}</td>
                    <td style={{ padding: '10px 12px', color: '#475569' }}>{exp.notes || '-'}</td>
                    <td style={{ padding: '10px 12px', textAlign: 'right', fontWeight: 800, color: '#DC2626', whiteSpace: 'nowrap' }}>
                      {formatRs(exp.amount)}
                    </td>
                    <td style={{ padding: '10px 12px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <button
                        type="button"
                        onClick={() => handleEdit(exp)}
                        style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #3B82F6', background: '#EFF6FF', color: '#3B82F6', marginRight: '6px', cursor: 'pointer' }}
                        title="Edit"
                      >
                        <Edit size={14} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(exp)}
                        style={{ padding: '4px 8px', borderRadius: '4px', border: '1px solid #EF4444', background: '#FEF2F2', color: '#EF4444', cursor: 'pointer' }}
                        title="Delete"
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            totalItems={totalItems}
            itemsPerPage={pageSize}
            onPageChange={setCurrentPage}
            onItemsPerPageChange={setPageSize}
          />
        </div>
      </div>
    </div>
  );
}
