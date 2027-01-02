import { useState, useEffect, useMemo, useRef, type ChangeEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { IndianRupee, Search, FileText, Wallet, FileSpreadsheet, X, Upload, Download, CheckCircle2, AlertTriangle, Trash2, RotateCcw, Eye, Send } from 'lucide-react';
import Select from 'react-select';
import { toast } from 'react-toastify';
import Swal from 'sweetalert2';
import { PageHeader } from '../components/PageHeader';
import { FeesAPI } from '../api/fees.api';
import { ReceiptModal } from '../components/ReceiptModal';
import { CollectPaymentModal } from '../components/CollectPaymentModal';
import { RoomFeesReportModal } from '../components/RoomFeesReportModal';
import { FeeGenerationNotice } from '../components/FeeGenerationNotice';
import { LoadingRow } from '../components/LoadingSpinner';
import { RoomAPI } from '../api/room.api';
import { parseFeeImportFile, type FeeImportRow } from '../utils/feeImport';
import { isWardenStudent } from '../utils/warden';
import {
  buildOutstandingSummary,
  buildOutstandingTotals,
  getStudentKey,
  isCurrentCycleFee,
  isImportedInvoice,
  isMessFee,
  isOutstandingDescription,
  isOutstandingInvoice,
  isOutstandingPayment,
  isPreviousSettledFee,
  roundMoney,
} from '../utils/outstanding';
import { formatInvoiceNumber } from '../utils/invoiceNumber';
import { formatBillingMonth, formatBillingMonthOnly, formatBillingMonthShort, getBillingMonths, isPostpaidPayableFee, resolveFeeBillingMonth } from '../utils/billingCycle';
import { getOverdueDays } from '../utils/dueDate';
import { buildFeeReconciliation } from '../utils/feeReconciliation';
import { sendReceiptViaWhatsApp } from '../utils/whatsappReceipt';
import { sendWhatsAppText } from '../api/whatsapp.api';

// Keep the compact table readable: show "UPI / QR" and put the full
// provider list in the cell's tooltip.
const formatPaymentMode = (mode?: string) => {
  const clean = (mode || '').split(/[/(]/)[0].trim();
  return clean === 'ADVANCE_RENT' ? 'Advance Rent' : clean;
};

const parseDiscountAmount = (fee: any): number => {
  const raw = String(fee?.description || '');
  const match = raw.match(/(?:^|\|)\s*Discount:\s*([^|]+)/i);
  if (!match || !match[1].trim()) return 0;
  const amount = Number(match[1].replace(/[^0-9.]/g, ''));
  return Number.isFinite(amount) ? roundMoney(amount) : 0;
};

// Legacy/imported multi-month rent records (no receipt metadata) are shown
// like the old imported multi-month advances: no receipt/invoice details,
// only "Paid till <month>" and the Advance Rent Balance. Multi-month payments
// collected through the admin panel or online gateway carry receipt metadata
// and keep showing their normal receipt.
const isLegacyMultiMonthRentPaymentRow = (fee: any): boolean => {
  if (String(fee?.status || '').toUpperCase() !== 'COMPLETED') return false;
  if (String(fee?.transactionType || '').toUpperCase() !== 'RENT') return false;
  const desc = String(fee?.description || '');
  const match = desc.match(/Paid for\s+(\d+)\s+Months?/i);
  if (!match || Number(match[1]) <= 1) return false;
  const hasReceiptMeta = /\[PAY:|Original Amount:|Ref:\s*Razorpay/i.test(desc);
  return !hasReceiptMeta;
};

const getSimpleFeeName = (fee: any): string => {
  const type = String(fee?.transactionType || '').toUpperCase();
  const desc = String(fee?.description || '').toLowerCase();
  if (type === 'FINE') {
    if (desc.includes('rent')) return 'Rent Fine';
    if (desc.includes('eb')) return 'EB Fine';
    if (desc.includes('mess')) return 'Mess Fine';
    return 'Late Fine';
  }
  if (type === 'RENT') return 'Room Rent';
  if (type === 'EB_BILL') return 'EB Bill';
  if (type === 'MESS') return 'Mess Fee';
  if (type === 'ADVANCE') return 'Advance';
  return type ? type.replace(/_/g, ' ') : 'Pending Fee';
};

// Extra report categories added on top of the existing college list.
// SSM stays on its own; every other college is reported as Seasindhu.
const collegeCategoryOf = (college: any) => {
  const name = typeof college === 'string' ? college : college?.name;
  return String(name || '').trim().toUpperCase() === 'SSM' ? 'SSM' : 'Seasindhu';
};

const formatMoney = (value: number) => {
  const rounded = Math.round((Number(value) || 0) * 100) / 100;
  const hasDecimals = Math.abs(rounded % 1) > 0.005;
  return `${rounded < 0 ? '−' : ''}₹${Math.abs(rounded).toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
};

const Fees = () => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const studentParam = searchParams.get('student');

  const [filter, setFilter] = useState('ALL');
  const [fees, setFees] = useState<any[]>([]);
  const [isDeveloper, setIsDeveloper] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [trashFees, setTrashFees] = useState<any[]>([]);
  const [trashLoading, setTrashLoading] = useState(false);
  const [rooms, setRooms] = useState<string[]>([]);
  const [allRoomsData, setAllRoomsData] = useState<any[]>([]);
  const [showRoomPdfModal, setShowRoomPdfModal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudent, setSelectedStudent] = useState<any>({
    value: studentParam || 'ALL',
    label: studentParam ? `${studentParam}` : '-- All Students --'
  });
  const [collegeFilter, setCollegeFilter] = useState<any>({ value: 'ALL', label: '-- All Colleges --' });
  const [collegeCategoryFilter, setCollegeCategoryFilter] = useState<any>({ value: 'ALL', label: '-- All Categories --' });
  const [roomFilter, setRoomFilter] = useState<any>({ value: 'ALL', label: '-- All Rooms --' });
  const [billingMonthFilter, setBillingMonthFilter] = useState<any>({ value: 'ALL', label: '-- All Billing Months --' });
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<any>({ value: 'ALL', label: '-- All Payment Methods --' });
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);

  const [selectedReceipt, setSelectedReceipt] = useState<any>(null);
  const [feeToCollect, setFeeToCollect] = useState<any>(null);
  const [feesToCollect, setFeesToCollect] = useState<any[]>([]);
  const [activeFeeId, setActiveFeeId] = useState<string | null>(null);
  const [outstandingModalData, setOutstandingModalData] = useState<any>(null);
  const [selectedFeeIds, setSelectedFeeIds] = useState<Set<string>>(new Set());
  const [bulkWhatsappSending, setBulkWhatsappSending] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const [importRows, setImportRows] = useState<FeeImportRow[] | null>(null);
  const [importPreview, setImportPreview] = useState<any | null>(null);
  const [importResult, setImportResult] = useState<any | null>(null);
  const [importBusy, setImportBusy] = useState(false);



  const fetchFees = () => {
    setError(null);
    void FeesAPI.reconcilePendingRazorpayOrders()
      .then((res) => {
        if (res?.applied > 0) {
          return FeesAPI.findAll().then((fresh) => {
            setFees(fresh);
          });
        }
      })
      .catch(() => {
        // Non-blocking: cron also reconciles pending Razorpay orders
      });
    return FeesAPI.findAll().then(data => {
      setFees(data);
      return data as any[];
    }).catch((err: Error) => {
      console.error('Failed to load fees:', err);
      const message = err.message || 'Failed to load fees';
      setError(message);
      return [] as any[];
    }).finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchFees();
  }, []);

  useEffect(() => {
    try {
      const token = localStorage.getItem('access_token') || localStorage.getItem('token');
      if (!token) return;
      const payload = JSON.parse(atob(token.split('.')[1]));
      setIsDeveloper(payload.role === 'DEVELOPER');
    } catch (error) {
      console.error('Failed to determine the signed-in role for fee trash controls:', error);
    }
  }, []);

  const fetchTrash = async () => {
    setTrashLoading(true);
    try {
      const rows = await FeesAPI.findTrash();
      setTrashFees(Array.isArray(rows) ? rows : []);
    } catch (error: any) {
      console.error('Failed to load trashed fee records:', error);
    } finally {
      setTrashLoading(false);
    }
  };

  const moveFeeToTrash = async (fee: any) => {
    const rows = fee.feesList || [fee];
    const ids = Array.from(
      new Set<string>(
        rows
          .map((row: any) => String(row?.id || ''))
          .filter(Boolean),
      ),
    );
    const fineIds = Array.from(
      new Set<string>(
        rows
          .filter((row: any) => String(row?.transactionType || '').toUpperCase() === 'FINE')
          .map((row: any) => String(row?.id || ''))
          .filter(Boolean),
      ),
    );
    if (ids.length === 0) {
      toast.error('No fee transaction records were found for this row');
      return;
    }

    const studentName = fee.student?.name || 'this student';
    const hasMixedFineAndOther = fineIds.length > 0 && fineIds.length < ids.length;
    const otherCount = ids.length - fineIds.length;

    const confirmation = hasMixedFineAndOther
      ? await Swal.fire({
          title: 'Delete Fine Only or All Records?',
          text: `${studentName} has ${fineIds.length} Fine transaction(s) and ${otherCount} other fee/outstanding transaction(s). Choose "Delete Fine Only" to keep Rent/EB/Outstanding intact.`,
          icon: 'warning',
          showDenyButton: true,
          showCancelButton: true,
          confirmButtonColor: '#f59e0b',
          denyButtonColor: '#ef4444',
          cancelButtonColor: '#64748b',
          confirmButtonText: `Delete Fine Only (${fineIds.length})`,
          denyButtonText: `Delete All (${ids.length})`,
          cancelButtonText: 'Cancel',
        })
      : await Swal.fire({
          title: 'Move fee record to Trash?',
          text: `${ids.length} fee transaction(s) for ${studentName} will be hidden from the Fees page. A developer can restore them. This does not refund or reverse any payment.`,
          icon: 'warning',
          showCancelButton: true,
          confirmButtonColor: '#ef4444',
          cancelButtonColor: '#64748b',
          confirmButtonText: 'Yes, move to Trash',
          cancelButtonText: 'No, cancel',
        });

    if (!confirmation.isConfirmed && !confirmation.isDenied) return;

    const targetIds = hasMixedFineAndOther && confirmation.isConfirmed ? fineIds : ids;

    try {
      await FeesAPI.moveToTrash(targetIds);
      toast.success(`${targetIds.length} fee transaction(s) moved to Trash`);
      await fetchFees();
      if (showTrash) await fetchTrash();
    } catch (error: any) {
      toast.error(error.message || 'Failed to move fee records to Trash');
    }
  };

  const restoreFeeFromTrash = async (fee: any) => {
    const ids = (fee.feesList || [fee]).map((row: any) => String(row?.id || '')).filter(Boolean);
    if (ids.length === 0) {
      toast.error('No fee transaction records were found to restore');
      return;
    }

    const studentName = fee.student?.name || 'this student';
    const confirmation = await Swal.fire({
      title: 'Restore fee records?',
      text: `Restore ${ids.length} trashed fee transaction(s) for ${studentName}? They will appear in the Fees page again.`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#16a34a',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, restore',
      cancelButtonText: 'No, cancel',
    });
    if (!confirmation.isConfirmed) return;

    try {
      await FeesAPI.restoreTrashRows(ids);
      toast.success(`${studentName}'s ${ids.length} fee transaction(s) restored`);
      await Promise.all([fetchTrash(), fetchFees()]);
    } catch (error: any) {
      toast.error(error.message || 'Failed to restore fee transaction');
    }
  };

  const trashGroups = useMemo(() => {
    const groups = new Map<string, any>();
    trashFees.forEach(fee => {
      const studentId = String(fee.studentId || fee.student?.id || fee.id);
      const deletedAt = fee.deletedAt ? new Date(fee.deletedAt).toISOString() : '';
      const groupId = `${studentId}-${deletedAt}`;
      if (!groups.has(groupId)) {
        groups.set(groupId, {
          id: groupId,
          studentId,
          student: fee.student,
          feesList: [],
        });
      }
      groups.get(groupId).feesList.push(fee);
    });

    return Array.from(groups.values()).map(group => {
      const rows = group.feesList;
      return {
        ...group,
        feeTypes: Array.from(new Set(rows.map((row: any) => row.transactionType).filter(Boolean))),
        billingMonths: Array.from(new Set(rows.map((row: any) => row.billingMonth).filter(Boolean))),
        invoiceNumbers: Array.from(new Set(
          rows
            .filter((row: any) => row.status === 'COMPLETED' && row.invoiceNumber)
            .map((row: any) => row.invoiceNumber),
        )),
        totalAmount: rows.reduce((sum: number, row: any) => sum + (Number(row.amount) || 0), 0),
        statuses: Array.from(new Set(rows.map((row: any) => row.status).filter(Boolean))),
        deletedAt: rows.reduce((latest: Date | null, row: any) => {
          if (!row.deletedAt) return latest;
          const date = new Date(row.deletedAt);
          return !latest || date > latest ? date : latest;
        }, null as Date | null),
      };
    });
  }, [trashFees]);

  useEffect(() => {
    RoomAPI.findAll()
      .then(data => {
        const allRooms = Array.isArray(data) ? data : (data.data || []);
        setAllRoomsData(allRooms);
        setRooms(allRooms.map((room: any) => String(room.id)));
      })
      .catch(err => {
        console.error('Failed to load rooms for Fees filter:', err);
      });
  }, []);

  const studentOptions = useMemo(() => {
    const students = new Map();
    fees.forEach(fee => {
      if (fee.student) {
        const sid = fee.student.manualRegsiName || fee.student.regNo;
        students.set(sid, {
          value: sid,
          label: `${fee.student.name} (${sid})`
        });
      }
    });
    return [{ value: 'ALL', label: '-- All Students --' }, ...Array.from(students.values())];
  }, [fees]);

  const collegeOptions = useMemo(() => {
    const colleges = new Set<string>();
    fees.forEach(fee => {
      if (fee.student?.college) {
        const c = typeof fee.student.college === 'string' ? fee.student.college : fee.student.college.name;
        if (c) colleges.add(c);
      }
    });
    return [{ value: 'ALL', label: '-- All Colleges --' }, ...Array.from(colleges).map(c => ({ value: c, label: c }))];
  }, [fees]);

  const collegeCategoryOptions = [
    { value: 'ALL', label: '-- All Categories --' },
    { value: 'SSM', label: 'SSM' },
    { value: 'Seasindhu', label: 'Seasindhu' },
  ];

  // Which billing cycle to explain in the generation notice. When a specific
  // student or college is selected we can show one schedule; otherwise we show
  // both PREPAID and POSTPAID.
  const selectedBillingCycle = useMemo(() => {
    if (selectedStudent.value !== 'ALL') {
      const fee = fees.find(
        f => (f.student?.manualRegsiName || f.student?.regNo) === selectedStudent.value,
      );
      return fee?.student?.college?.billingCycle || null;
    }
    if (collegeFilter.value !== 'ALL' || collegeCategoryFilter.value !== 'ALL') {
      const fee = fees.find(f => {
        if (
          collegeCategoryFilter.value !== 'ALL' &&
          collegeCategoryOf(f.student?.college) !== collegeCategoryFilter.value
        ) return false;
        if (collegeFilter.value === 'ALL') return true;
        const c = typeof f.student?.college === 'string' ? f.student.college : f.student?.college?.name;
        return c === collegeFilter.value;
      });
      return fee?.student?.college?.billingCycle || null;
    }
    return null;
  }, [fees, selectedStudent, collegeFilter, collegeCategoryFilter]);

  const roomOptions = useMemo(() => {
    const roomNumbers = new Set<string>(rooms);
    fees.forEach(fee => {
      const roomNo = fee.student?.roomNo;
      if (roomNo) roomNumbers.add(String(roomNo));
    });
    return [
      { value: 'ALL', label: '-- All Rooms --' },
      ...Array.from(roomNumbers)
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map(room => ({ value: room, label: `Room ${room}` })),
    ];
  }, [fees, rooms]);

  useEffect(() => {
    if (studentParam && studentOptions.length > 1) {
      const option = studentOptions.find((opt: any) => opt.value === studentParam);
      if (option) {
        setSelectedStudent(option);
      }
    }
  }, [studentParam, studentOptions]);

  const feeIdParam = searchParams.get('feeId');
  useEffect(() => {
    if (feeIdParam && fees.length > 0 && !feeToCollect) {
      const fee = fees.find(f => f.id === feeIdParam);
      if (fee && fee.status === 'PENDING') {
        const { previousMonthStr, currentMonthStr } = getBillingMonths();
        const collegeCycle = (fee.student?.college?.billingCycle || 'PREPAID').toUpperCase();
        const feeMonth = resolveFeeBillingMonth(fee);
        const feeType = String(fee.transactionType || '').toUpperCase();
        const isCycleRelevantPending =
          !feeMonth ||
          (collegeCycle === 'POSTPAID'
            ? (feeType.includes('FINE')
              ? isPostpaidPayableFee(fee, previousMonthStr)
              : feeMonth === previousMonthStr || feeMonth === currentMonthStr)
            : (feeType.includes('RENT') || feeType.includes('ADVANCE')
              ? feeMonth === currentMonthStr || feeMonth === previousMonthStr
              : (feeType.includes('EB') || feeType.includes('ELECTRIC') || feeType.includes('FINE'))
                ? feeMonth === previousMonthStr || feeMonth === currentMonthStr
                : feeMonth === currentMonthStr || feeMonth === previousMonthStr));

        if (!isCycleRelevantPending) {
          toast.error('This fee is not part of the current payable billing cycle.');
          return;
        }

        setFeeToCollect(fee);
        setActiveFeeId(`pending-${fee.student?.regNo || 'unknown'}`);
      }
    }
  }, [feeIdParam, fees, feeToCollect]);

  const selectStyles = {
    control: (base: any, state: any) => ({
      ...base,
      padding: '2px',
      borderRadius: '8px',
      borderColor: state.isFocused ? 'var(--sidebar-active)' : 'var(--border-color)',
      boxShadow: state.isFocused ? '0 0 0 1px var(--sidebar-active)' : 'none',
      '&:hover': { borderColor: state.isFocused ? 'var(--sidebar-active)' : '#cbd5e1' },
      fontSize: '13px',
      cursor: 'pointer',
      width: '200px',
      background: 'white'
    }),
    option: (base: any, state: any) => ({
      ...base,
      fontSize: '13px',
      backgroundColor: state.isSelected ? 'var(--sidebar-active)' : state.isFocused ? '#f8f9fa' : 'white',
      color: state.isSelected ? 'white' : '#334155',
      cursor: 'pointer'
    })
  };

  const statusOptions = [
    { value: 'ALL', label: '-- All Status --' },
    { value: 'PAID', label: 'Paid' },
    { value: 'UNPAID', label: 'Unpaid' },
    { value: 'OUTSTANDING', label: 'Outstanding Balance' },
    { value: 'MULTI_MONTH_RENT', label: 'Multi-Month Rent Paid' },
    { value: 'DISCOUNT', label: 'Discounted' },
  ];

  const billingMonthOptions = useMemo(() => {
    const months = Array.from(
      new Set(
        fees
          .map((fee) => resolveFeeBillingMonth(fee))
          .filter((month): month is string => Boolean(month)),
      ),
    ).sort().reverse();
    return [
      { value: 'ALL', label: '-- All Billing Months --' },
      ...months.map((month) => ({ value: month, label: formatBillingMonth(month) || month })),
    ];
  }, [fees]);

  const paymentMethodOptions = useMemo(() => {
    const methods = Array.from(
      new Set(
        fees
          .map((fee) => String(fee.paymentMode || '').trim().toUpperCase())
          .filter(Boolean),
      ),
    ).sort();
    return [
      { value: 'ALL', label: '-- All Payment Methods --' },
      ...methods.map((method) => ({
        value: method,
        label: method
          .toLowerCase()
          .split(/[_\s]+/)
          .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
          .join(' '),
      })),
    ];
  }, [fees]);

  const filteredFees = useMemo(() => fees.filter(fee => {
    // Hide old settled receipts/invoices. Cycle-relevant pending dues for both
    // PREPAID and POSTPAID must remain visible even when generated earlier.
    const { previousMonthStr, currentMonthStr } = getBillingMonths();
    const collegeCycleForFilter = (fee.student?.college?.billingCycle || 'PREPAID').toUpperCase();
    const feeMonth = resolveFeeBillingMonth(fee);
    const feeType = String(fee.transactionType || '').toUpperCase();
    const isPostpaidPayableNow =
      fee.status === 'PENDING' &&
      (!feeMonth ||
        (collegeCycleForFilter === 'POSTPAID'
          ? (feeType.includes('FINE')
            ? isPostpaidPayableFee(fee, previousMonthStr)
            : feeMonth === previousMonthStr || feeMonth === currentMonthStr)
          : (feeType.includes('RENT') || feeType.includes('ADVANCE')
            ? feeMonth === currentMonthStr || feeMonth === previousMonthStr
            : (feeType.includes('EB') || feeType.includes('ELECTRIC') || feeType.includes('FINE'))
              ? feeMonth === previousMonthStr || feeMonth === currentMonthStr
              : feeMonth === currentMonthStr || feeMonth === previousMonthStr)));
    const paidUntilYM = (() => {
      if (!fee.student?.rentPaidUntil) return null;
      const d = new Date(fee.student.rentPaidUntil);
      return Number.isNaN(d.getTime())
        ? null
        : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    })();
    const hasFutureRentPaidUntil = paidUntilYM !== null && paidUntilYM > currentMonthStr;
    const hasMultiMonthAdvance =
      hasFutureRentPaidUntil ||
      Number(fee.student?.advanceRentBalance || 0) > 0 ||
      (!isPreviousSettledFee(fee) && /Paid for \d+ Months/i.test(String(fee.description || '')));
    if (isPreviousSettledFee(fee) && !isPostpaidPayableNow && !(filter === 'MULTI_MONTH_RENT' && fee.status === 'COMPLETED' && hasMultiMonthAdvance)) return false;
    // Legacy multi-month rent records follow the old imported-advance
    // behaviour: hidden from the normal list, visible only under
    // "Multi-Month Rent Paid".
    if (isLegacyMultiMonthRentPaymentRow(fee) && filter !== 'MULTI_MONTH_RENT') return false;

    let match = true;
    if (filter === 'UNPAID' || filter === 'OUTSTANDING') {
      match =
        fee.status === 'PENDING' &&
        (!isImportedInvoice(fee) || isPostpaidPayableNow);
    }
    if (filter === 'PAID') match = fee.status === 'COMPLETED';
    if (filter === 'MULTI_MONTH_RENT') {
      match =
        fee.status === 'COMPLETED' &&
        (fee.transactionType === 'RENT' || /Paid for \d+ Months/i.test(String(fee.description || ''))) &&
        hasMultiMonthAdvance;
    }
    if (filter === 'PARTIAL') match = fee.status === 'PARTIAL';
    if (filter === 'DISCOUNT') match = fee.status === 'COMPLETED' && parseDiscountAmount(fee) > 0;

    if (selectedStudent.value !== 'ALL' && (fee.student?.manualRegsiName || fee.student?.regNo) !== selectedStudent.value) match = false;

    if (collegeFilter.value !== 'ALL') {
      const c = typeof fee.student?.college === 'string' ? fee.student.college : fee.student?.college?.name;
      if (c !== collegeFilter.value) match = false;
    }
    if (
      collegeCategoryFilter.value !== 'ALL' &&
      collegeCategoryOf(fee.student?.college) !== collegeCategoryFilter.value
    ) match = false;

    if (roomFilter.value !== 'ALL' && String(fee.student?.roomNo || '') !== roomFilter.value) match = false;

    if (billingMonthFilter.value !== 'ALL' && feeMonth !== billingMonthFilter.value) match = false;

    if (
      paymentMethodFilter.value !== 'ALL' &&
      String(fee.paymentMode || '').trim().toUpperCase() !== paymentMethodFilter.value
    ) match = false;

    if (fromDate || toDate) {
      const targetTime = new Date(
        fee.status === 'COMPLETED' ? (fee.paidDate || fee.createdAt) : fee.createdAt,
      );
      if (fromDate) {
        const startOfDay = new Date(`${fromDate}T00:00:00`);
        if (targetTime < startOfDay) match = false;
      }
      if (toDate) {
        const endOfDay = new Date(`${toDate}T23:59:59.999`);
        if (targetTime > endOfDay) match = false;
      }
    }

    const q = searchQuery.trim().replace(/\s+/g, ' ').toLowerCase();
    if (q) {
      match = match && (
        formatInvoiceNumber(fee).toLowerCase().includes(q) ||
        fee.transactionType.toLowerCase().includes(q) ||
        (fee.student?.name || '').replace(/\s+/g, ' ').trim().toLowerCase().includes(q) ||
        (fee.student?.manualRegsiName || fee.student?.regNo || '').trim().toLowerCase().includes(q) ||
        (fee.student?.mobileNo || '').trim().toLowerCase().includes(q) ||
        (fee.student?.fatherMobileNo || '').trim().toLowerCase().includes(q) ||
        (fee.referenceNumber || '').trim().toLowerCase().includes(q) ||
        (fee.id || '').toLowerCase().includes(q)
      );
    }
    return match;
  }), [
    fees,
    filter,
    selectedStudent,
    collegeFilter,
    collegeCategoryFilter,
    roomFilter,
    billingMonthFilter,
    paymentMethodFilter,
    fromDate,
    toDate,
    searchQuery,
  ]);


  // Per-student original outstanding, confirmed payments and remaining balance.
  // Built from the full list so confirmed payments are still netted when a
  // filter hides the payment rows.
  const outstandingTotals = useMemo(() => buildOutstandingTotals(fees), [fees]);

  // Original outstanding invoices per student, oldest first. Used to show the
  // original amount as an unpaid row while no payment has been recorded yet.
  const outstandingInvoicesByStudent = useMemo(() => {
    const map = new Map<string, any[]>();
    fees.forEach(fee => {
      if (!isOutstandingInvoice(fee)) return;
      const key = getStudentKey(fee);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(fee);
    });
    map.forEach(invoices => {
      invoices.sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
      );
    });
    return map;
  }, [fees]);

  const displayFees = useMemo(() => {
    const pendingByStudent = new Map();
    const notDueByStudent = new Map();
    const paidByBatch = new Map();

    // POSTPAID colleges bill the postpaid month (previous month); PREPAID
    // colleges bill current-month rent but previous-month EB and fine.
    const { previousMonthStr, currentMonthStr } = getBillingMonths();

    filteredFees.forEach(f => {
      if (isMessFee(f)) return;

      const studentId = getStudentKey(f);

      const type = (f.transactionType || '').toUpperCase();
      // Previous outstanding dues are shown in the Total Amount / Balance
      // columns only. They must never be counted under Rent / Mess / EB /
      // Fine / Advance, otherwise the same money appears twice in the row.
      // Confirmed outstanding payments are receipts, not rent / EB / mess
      // either.
      let category = 'other';
      if (isOutstandingDescription(f) || isOutstandingPayment(f)) category = 'other';
      else if (type === 'ADVANCE_RENT') category = 'advanceRent';
      else if (type.includes('RENT')) category = 'rent';
      else if (type.includes('EB') || type.includes('ELECTRIC')) category = 'eb';
      else if (type.includes('MESS')) category = 'mess';
      else if (type.includes('FINE')) category = 'fine';
      else if (type.includes('ADVANCE')) category = 'advance';

      if (f.status === 'PENDING') {
        // Original outstanding invoices are handled separately (shown as an
        // unpaid row only while no payment exists).
        const collegeCycle = (f.student?.college?.billingCycle || 'PREPAID').toUpperCase();
        const feeMonth = resolveFeeBillingMonth(f);

        const isCycleRelevant = (() => {
          if (collegeCycle === 'POSTPAID') {
            // Postpaid: show/pay the postpaid month's rent, EB and fine.
            // Invoices may be labeled/stored as previous or current billing month.
            if (category === 'fine') return isPostpaidPayableFee(f, previousMonthStr);
            if (category === 'rent' || category === 'eb') {
              return !feeMonth || feeMonth === previousMonthStr || feeMonth === currentMonthStr;
            }
            return !feeMonth || feeMonth === previousMonthStr || feeMonth === currentMonthStr;
          }

          // Prepaid: current month rent, previous month EB and fine.
          if (!feeMonth) return true;
          if (category === 'rent' || category === 'advance') {
            return feeMonth === currentMonthStr;
          }
          if (category === 'eb' || category === 'fine') {
            return feeMonth === previousMonthStr || feeMonth === currentMonthStr;
          }
          return feeMonth === currentMonthStr || feeMonth === previousMonthStr;
        })();

        if (isOutstandingInvoice(f) || (isImportedInvoice(f) && !isCycleRelevant)) return;

        if (!isCycleRelevant) {
          if (!notDueByStudent.has(studentId)) {
            notDueByStudent.set(studentId, {
              isGrouped: true,
              id: `not-due-${studentId}`,
              student: f.student,
              status: 'PENDING',
              createdAt: f.createdAt,
              paymentMode: '-',
              totalAmount: 0,
              outstanding: 0,
              displayPaid: 0,
              displayBalance: 0,
              displayStatus: 'Not Due',
              invoiceFee: null,
              rent: 0, eb: 0, mess: 0, fine: 0, advance: 0, advanceRent: 0, other: 0,
              feesList: []
            });
          }
          const notDueGroup = notDueByStudent.get(studentId);
          notDueGroup.totalAmount += Number(f.amount) || 0;
          notDueGroup[category] += Number(f.amount) || 0;
          notDueGroup.feesList.push(f);
          if (new Date(f.createdAt) < new Date(notDueGroup.createdAt)) {
            notDueGroup.createdAt = f.createdAt;
          }
          return;
        }

        if (!pendingByStudent.has(studentId)) {
          pendingByStudent.set(studentId, {
            isGrouped: true,
            id: `pending-${studentId}`,
            student: f.student,
            status: 'PENDING',
            createdAt: f.createdAt,
            paymentMode: '-',
            totalAmount: 0,
            outstanding: 0,
            displayPaid: 0,
            displayBalance: 0,
            displayStatus: 'Unpaid',
            invoiceFee: null,
            rent: 0, eb: 0, mess: 0, fine: 0, advance: 0, advanceRent: 0, other: 0,
            feesList: []
          });
        }
        const group = pendingByStudent.get(studentId);
        group.totalAmount += Number(f.amount) || 0;
        group[category] += Number(f.amount) || 0;
        group.feesList.push(f);
        if (new Date(f.createdAt) < new Date(group.createdAt)) {
          group.createdAt = f.createdAt;
        }
      } else {
        const paidTime = f.paidDate || f.createdAt || f.updatedAt;
        const isOutstandingPay = isOutstandingPayment(f);
        // Group only the rows that were actually paid together. Each payment
        // submission carries its own [PAY:...] token; Razorpay rows share one
        // payment id in their Ref. Grouping by timestamp alone used to merge
        // two separate payments made in the same minute into one receipt.
        const description = String(f.description || '');
        const paymentGroup =
          description.match(/\[PAY:([^\]]+)\]/)?.[1] ||
          description.match(/\|\s*Ref:\s*(Razorpay\s+[^\s|]+)/i)?.[1];
        // Each confirmed outstanding payment must remain its own receipt/invoice
        // entry. Do not merge them into a single student summary row or the app
        // will keep reusing the first payment's invoice number.
        // Rows from one payment share a [PAY:...] token. Keep them in a single
        // receipt even when an outstanding-balance payment is included; only
        // fall back to per-id grouping for legacy rows without a token.
        const batchKey = paymentGroup
          ? `${studentId}-payment-${paymentGroup}`
          : isOutstandingPay
            ? `${studentId}-outstanding-${f.id}`
            : `${studentId}-${new Date(paidTime).toISOString().slice(0, 16)}`;
        if (!paidByBatch.has(batchKey)) {
          paidByBatch.set(batchKey, {
            isGrouped: true,
            id: `paid-${batchKey}`,
            student: f.student,
            status: f.status,
            createdAt: f.createdAt,
            paidDate: paidTime,
            paymentMode: f.paymentMode || 'N/A',
            totalAmount: 0,
            outstanding: 0,
            displayPaid: 0,
            displayBalance: 0,
            displayStatus: 'Paid',
            invoiceFee: null,
            rent: 0, eb: 0, mess: 0, fine: 0, advance: 0, advanceRent: 0, other: 0,
            feesList: []
          });
        }
        const group = paidByBatch.get(batchKey);
        group.totalAmount += Number(f.amount) || 0;
        group[category] += Number(f.amount) || 0;
        group.feesList.push(f);
        if (isOutstandingPay && new Date(paidTime) > new Date(group.paidDate)) {
          group.paidDate = paidTime;
        }
      }
    });

    // Pending row = current-month dues only. Original outstanding invoices are
    // handled separately below.
    const result: any[] = [];
    pendingByStudent.forEach((group) => {
      const pendingDue = roundMoney(Math.max(0, group.totalAmount));
      group.displayPaid = 0;
      // Regular current-month dues (Rent / Mess / EB / Fine) are not an
      // outstanding-balance ledger. Their amounts already appear in their own
      // columns, so the Outstanding Balance column must stay zero here. It is
      // populated only for historical outstanding invoices / receipts below.
      group.displayBalance = 0;
      group.displayStatus = 'Unpaid';
      group.invoiceFee = null;
      group.pendingDue = pendingDue;
      if (pendingDue > 0.005) result.push(group);
    });

    // Students who only have non-payable-cycle charges are still listed as
    // "Not Due" (without Pay Now) so they don't disappear from the page.
    if (filter === 'ALL' || filter === 'UNPAID') {
      notDueByStudent.forEach((group) => {
        if ((group.totalAmount || 0) <= 0.005) return;
        const studentKey = getStudentKey(group.feesList[0]);
        if (pendingByStudent.has(studentKey)) return;
        result.push(group);
      });
    }

    // If a student has an outstanding balance, show that as an Unpaid row with Pay Now
    outstandingTotals.forEach((totals, studentKey) => {
      if ((totals?.remaining || 0) <= 0.005) return;

      const invoices = outstandingInvoicesByStudent.get(studentKey) || [];
      const firstInvoice = invoices[0];
      const studentObj = firstInvoice?.student || fees.find(f => getStudentKey(f) === studentKey)?.student;

      // Apply active filters
      if (filter === 'PAID' || filter === 'MULTI_MONTH_RENT' || filter === 'DISCOUNT' || paymentMethodFilter.value !== 'ALL') return;
      const studentDisplayId =
        studentObj?.manualRegsiName || studentObj?.regNo || studentKey;
      if (
        selectedStudent.value !== 'ALL' &&
        studentKey !== selectedStudent.value &&
        studentDisplayId !== selectedStudent.value &&
        studentObj?.regNo !== selectedStudent.value
      ) return;
      if (collegeFilter.value !== 'ALL') {
        const c = typeof studentObj?.college === 'string' ? studentObj.college : studentObj?.college?.name;
        if (c !== collegeFilter.value) return;
      }
      if (
        collegeCategoryFilter.value !== 'ALL' &&
        collegeCategoryOf(studentObj?.college) !== collegeCategoryFilter.value
      ) return;
      if (roomFilter.value !== 'ALL' && String(studentObj?.roomNo || '') !== roomFilter.value) return;
      if (
        billingMonthFilter.value !== 'ALL' &&
        !invoices.some((invoice: any) => resolveFeeBillingMonth(invoice) === billingMonthFilter.value)
      ) return;
      if (fromDate || toDate) {
        const matchesDate = invoices.some((invoice: any) => {
          const d = new Date(invoice.createdAt);
          if (fromDate && d < new Date(`${fromDate}T00:00:00`)) return false;
          if (toDate && d > new Date(`${toDate}T23:59:59.999`)) return false;
          return true;
        });
        if (!matchesDate) return;
      }
      const q = searchQuery.trim().replace(/\s+/g, ' ').toLowerCase();
      if (q) {
        const matches = (
          (firstInvoice ? formatInvoiceNumber(firstInvoice).toLowerCase().includes(q) : false) ||
          (studentObj?.name || '').replace(/\s+/g, ' ').trim().toLowerCase().includes(q) ||
          (studentObj?.manualRegsiName || studentObj?.regNo || '').trim().toLowerCase().includes(q) ||
          (studentObj?.mobileNo || '').trim().toLowerCase().includes(q) ||
          (studentObj?.fatherMobileNo || '').trim().toLowerCase().includes(q) ||
          (studentObj?.roomNo || '').trim().toLowerCase().includes(q)
        );
        if (!matches) return;
      }

      // A part payment never settles the whole outstanding balance. Keep the
      // remaining amount in its own Unpaid row so it can be paid later. The
      // completed receipt row only shows what was actually paid this time.

      // The student may already have a current-month "Unpaid" row (or a
      // "Not Due" row). Merge the outstanding balance into that row instead of
      // rendering a second Unpaid row for the same student.
      const existingRow: any = result.find((row: any) =>
        row.isGrouped &&
        getStudentKey(row) === studentKey &&
        (row.displayStatus === 'Unpaid' || row.displayStatus === 'Not Due'),
      );
      if (existingRow) {
        const extra = roundMoney(totals.remaining);
        existingRow.totalAmount = roundMoney((existingRow.totalAmount || 0) + extra);
        existingRow.outstanding = roundMoney((existingRow.outstanding || 0) + extra);
        existingRow.displayBalance = roundMoney((existingRow.displayBalance || 0) + extra);
        existingRow.pendingDue = roundMoney((existingRow.pendingDue || 0) + extra);
        existingRow.feesList = [...(existingRow.feesList || []), ...invoices];
        existingRow.displayStatus = 'Unpaid';
        return;
      }

      result.push({
        isGrouped: true,
        id: `outstanding-unpaid-${studentKey}`,
        student: studentObj,
        status: 'PENDING',
        createdAt: firstInvoice?.createdAt || new Date(),
        paidDate: null,
        paymentMode: '-',
        totalAmount: totals.remaining,
        outstanding: totals.remaining,
        displayPaid: 0,
        displayBalance: totals.remaining,
        displayStatus: 'Unpaid',
        invoiceFee: null,
        invoiceNumber: '—',
        rent: 0, eb: 0, mess: 0, fine: 0, advance: 0, other: 0,
        feesList: invoices,
      });
    });

    paidByBatch.forEach((group: any) => {
      // Do not display previous paid receipts prior to November 1, 2026
      const isPreNov = new Date(group.paidDate || group.createdAt) < new Date('2026-11-01T00:00:00');
      if (isPreNov && filter !== 'MULTI_MONTH_RENT') return;
      const isMultiMonthRentGroup =
        Array.isArray(group.feesList) &&
        group.feesList.length > 0 &&
        group.feesList.every(isLegacyMultiMonthRentPaymentRow);
      if ((isPreNov || isMultiMonthRentGroup) && filter === 'MULTI_MONTH_RENT') {
        group.isImportedAdvanceOnly = true;
      }

      const studentKey = getStudentKey(group.feesList[0]);
      const totals = outstandingTotals.get(studentKey);
      const hasOutstandingPayment = group.feesList.some(isOutstandingPayment);
      if (hasOutstandingPayment) {
        const currentOutstandingPayment = group.feesList.find((item: any) => isOutstandingPayment(item)) || group.feesList[0];
        const remaining = roundMoney(totals?.remaining || 0);
        const hasCurrentItems = group.feesList.some(
          (item: any) => !isOutstandingPayment(item) && !isOutstandingDescription(item),
        );
        // Money actually collected towards the outstanding balance in this
        // receipt (not the balance left over). This is what the Outstanding
        // Balance column shows on a completed row, so the columns add up to
        // Total Paid. The remaining dues get their own Pay Now row above.
        group.paidOutstanding = roundMoney(
          group.feesList
            .filter(isOutstandingPayment)
            .reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0),
        );

        // One receipt: show the whole amount paid in this submission, not just
        // the outstanding-payment row.
        const usedOutstandingCredit = roundMoney(
          group.feesList.reduce((sum: number, item: any) => {
            if (!isOutstandingPayment(item)) return sum;
            const m = String(item?.description || '').match(/Advance Rent Applied:\s*([0-9.,]+)/i);
            return sum + (m ? Number(m[1].replace(/,/g, '')) || 0 : 0);
          }, 0),
        );
        group.displayPaid = roundMoney(Math.max(0, group.totalAmount - usedOutstandingCredit));
        group.displayBalance = remaining;
        // A combined current + outstanding payment is a completed receipt.
        // Only standalone outstanding payments can be Partial.
        group.displayStatus = remaining > 0.005 && !hasCurrentItems ? 'Partial' : 'Paid';
        group.invoiceFee =
          group.feesList.find((item: any) => !isOutstandingPayment(item)) || currentOutstandingPayment;
        group.invoiceNumber = formatInvoiceNumber(group.invoiceFee);
      } else {
        group.displayPaid = group.totalAmount;
        group.displayBalance = 0;
        group.displayStatus = 'Paid';
        group.invoiceFee = group.feesList[0];
        group.invoiceNumber = formatInvoiceNumber(group.feesList[0]);
      }
      result.push(group);
    });

    // Keep the table in a single newest-first transaction timeline. Outstanding
    // balances above are still calculated in chronological payment order.
    result.sort((a, b) => {
      const aTime = new Date(a.paidDate || a.createdAt).getTime();
      const bTime = new Date(b.paidDate || b.createdAt).getTime();
      return bTime - aTime || String(b.id).localeCompare(String(a.id));
    });

    const finalResult =
      filter === 'OUTSTANDING'
        ? result.filter((row) => row.status !== 'COMPLETED' && Number(row.displayBalance || 0) > 0.005)
        : result;

    return finalResult;
  }, [filteredFees, outstandingTotals, outstandingInvoicesByStudent, billingMonthFilter, collegeCategoryFilter, paymentMethodFilter, filter]);

  // Single ledger for all three cards and the reconciliation breakdown. It is
  // built from transactions (not grouped display rows) so every invoice amount
  // is categorised exactly once.
  const reconciliation = useMemo(
    () => buildFeeReconciliation({ allFees: fees, filteredFees }),
    [fees, filteredFees],
  );

  const modalOutstandingPaid = useMemo(() => {
    const first = feesToCollect[0] || feeToCollect;
    if (!first) return 0;
    return outstandingTotals.get(getStudentKey(first))?.paid || 0;
  }, [feesToCollect, feeToCollect, outstandingTotals]);

  // On a receipt, the Outstanding Balance column shows the outstanding amount
  // collected in that payment (so Rent/EB/Fine + Outstanding = Total Paid).
  // On an unpaid row it shows the balance still owed, which is also what the
  // Pay Now modal picks up. `displayBalance` stays as the remaining dues for
  // pending-balance messages/reports.
  const getOutstandingColumnValue = (fee: any) =>
    roundMoney(
      fee.status === 'COMPLETED'
        ? (fee.paidOutstanding || 0)
        : (fee.displayBalance || 0),
    );

  const openOutstandingModal = (fee: any) => {
    const studentKey = getStudentKey(fee);
    const studentFees = fees.filter((f) => getStudentKey(f) === studentKey);
    const summary = buildOutstandingSummary(studentFees);
    const billingCycle = fee.student?.college?.billingCycle;
    const { currentMonthStr } = getBillingMonths();
    const currentPendingItems = studentFees.filter((item) =>
      isCurrentCycleFee(item, billingCycle),
    );
    const currentIds = new Set(currentPendingItems.map((item) => item.id));
    const previousMonthItems = studentFees.filter((item) => {
      if (!item || item.status !== 'PENDING' || currentIds.has(item.id)) return false;
      const t = String(item.transactionType || '').toUpperCase();
      if (!t.includes('RENT') && !t.includes('EB') && !t.includes('ELECTRIC') && !t.includes('FINE')) {
        return false;
      }
      if (t === 'ADVANCE_RENT' || isMessFee(item) || isOutstandingInvoice(item) || isImportedInvoice(item) || isPreviousSettledFee(item)) {
        return false;
      }
      if ((Number(item.amount) || 0) <= 0.005) return false;
      const bm = resolveFeeBillingMonth(item);
      return Boolean(bm && bm <= currentMonthStr);
    });
    const currentPendingAmount = roundMoney(
      currentPendingItems.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0),
    );
    const previousMonthAmount = roundMoney(
      previousMonthItems.reduce((sum: number, item: any) => sum + (Number(item.amount) || 0), 0),
    );
    const outstandingRemaining = summary.remaining;
    const pendingFeesAmount = roundMoney(currentPendingAmount + previousMonthAmount + outstandingRemaining);
    const regNo = fee.student?.manualRegsiName || fee.student?.regNo || 'N/A';

    setOutstandingModalData({
      fee,
      studentId: regNo,
      studentName: fee.student?.name || 'Unknown',
      roomNo: fee.student?.roomNo || 'N/A',
      currentPendingItems,
      currentPendingAmount,
      previousMonthItems,
      previousMonthAmount,
      outstandingRemaining,
      pendingFeesAmount,
    });
  };

  const paginatedFees = useMemo(() => {
    return displayFees.slice((page - 1) * limit, page * limit);
  }, [displayFees, page, limit]);

  const totalPages = Math.ceil(displayFees.length / limit);

  const hasFilters =
    selectedStudent.value !== 'ALL' ||
    collegeFilter.value !== 'ALL' ||
    collegeCategoryFilter.value !== 'ALL' ||
    roomFilter.value !== 'ALL' ||
    billingMonthFilter.value !== 'ALL' ||
    paymentMethodFilter.value !== 'ALL' ||
    filter !== 'ALL' ||
    fromDate !== '' ||
    toDate !== '' ||
    searchQuery !== '';

  const clearFilters = () => {
    setSelectedStudent({ value: 'ALL', label: '-- All Students --' });
    setCollegeFilter({ value: 'ALL', label: '-- All Colleges --' });
    setCollegeCategoryFilter({ value: 'ALL', label: '-- All Categories --' });
    setRoomFilter({ value: 'ALL', label: '-- All Rooms --' });
    setBillingMonthFilter({ value: 'ALL', label: '-- All Billing Months --' });
    setPaymentMethodFilter({ value: 'ALL', label: '-- All Payment Methods --' });
    setFilter('ALL');
    setFromDate('');
    setToDate('');
    setSearchQuery('');
    setPage(1);
  };

  const closePaymentModal = () => {
    setFeeToCollect(null);
    setFeesToCollect([]);
    setActiveFeeId(null);
    if (feeIdParam) {
      searchParams.delete('feeId');
      navigate(`?${searchParams.toString()}`, { replace: true });
    }
  };

  const collectibleFeesForRow = (fee: any) => {
    const base = Array.isArray(fee?.feesList) ? fee.feesList : [fee];
    const studentKey = getStudentKey(fee);
    const { currentMonthStr } = getBillingMonths();
    const existingIds = new Set(base.map((row: any) => row?.id).filter(Boolean));
    const extraOverdue = fees.filter((row: any) => {
      if (!row || row.status !== 'PENDING') return false;
      if (existingIds.has(row.id)) return false;
      if (getStudentKey(row) !== studentKey) return false;
      const t = String(row.transactionType || '').toUpperCase();
      if (!t.includes('RENT') && !t.includes('EB') && !t.includes('ELECTRIC') && !t.includes('FINE')) {
        return false;
      }
      if (t === 'ADVANCE_RENT' || isMessFee(row) || isOutstandingInvoice(row) || isImportedInvoice(row) || isPreviousSettledFee(row)) {
        return false;
      }
      if ((Number(row.amount) || 0) <= 0.005) return false;
      const bm = resolveFeeBillingMonth(row);
      return Boolean(bm && bm <= currentMonthStr);
    });
    return extraOverdue.length > 0 ? [...base, ...extraOverdue] : base;
  };

  const getExportFeeType = (fee: any) => {
    if (fee.displayStatus === 'Not Due') {
      return 'Not Due';
    }
    if (fee.displayStatus === 'Paid' || fee.displayStatus === 'Partial') {
      return 'Receipt';
    }
    return Number(fee.displayBalance || 0) > 0 ? 'Outstanding' : 'Current Due';
  };

  const handleExportExcel = () => {
    const data = displayFees.map(fee => ({
      'Receipt No': fee.displayStatus !== 'Unpaid' ? (fee.invoiceNumber || (fee.invoiceFee ? formatInvoiceNumber(fee.invoiceFee) : '—')) : '—',
      'Student ID': fee.student?.manualRegsiName || fee.student?.regNo || 'N/A',
      'Student Name': fee.student?.name || 'Unknown',
      'Student Mobile No': fee.student?.mobileNo || '—',
      'Father Mobile No': fee.student?.fatherMobileNo || '—',
      'Mother Mobile No': fee.student?.motherMobileNo || '—',
      'Room': `Room ${fee.student?.roomNo || 'N/A'}`,
      'Payment Date': fee.displayStatus !== 'Unpaid' ? new Date(fee.paidDate || fee.createdAt).toLocaleDateString('en-GB') : '—',
      'Advance': fee.advance || 0,
      'Rent': fee.rent || 0,
      'EB': fee.eb || 0,
      // 'Mess': fee.mess || 0,
      'Fine': fee.fine || 0,
      'Outstanding Balance': getOutstandingColumnValue(fee),
      'Total Paid': fee.displayPaid || 0,
      'Payment Method': fee.displayStatus !== 'Unpaid' ? (fee.paymentMode || '-') : '—',
      'Status': fee.displayStatus,
      'Fee Type': getExportFeeType(fee),
    }));

    // Calculate totals (keep the same keys/order as the data rows so the
    // sheet stays aligned for re-import).
    const totalRow = {
      'Receipt No': 'TOTAL',
      'Student ID': '',
      'Student Name': '',
      'Student Mobile No': '',
      'Father Mobile No': '',
      'Mother Mobile No': '',
      'Room': '',
      'Payment Date': '',
      'Advance': displayFees.reduce((sum, f) => sum + (f.advance || 0), 0),
      'Rent': displayFees.reduce((sum, f) => sum + (f.rent || 0), 0),
      'EB': displayFees.reduce((sum, f) => sum + (f.eb || 0), 0),
      // 'Mess': displayFees.reduce((sum, f) => sum + (f.mess || 0), 0),
      'Fine': displayFees.reduce((sum, f) => sum + (f.fine || 0), 0),
      'Outstanding Balance': roundMoney(
        displayFees.reduce((sum, f) => sum + getOutstandingColumnValue(f), 0),
      ),
      'Total Paid': displayFees.reduce((sum, f) => sum + (f.displayPaid || 0), 0),
      'Payment Method': '',
      'Status': '',
      'Fee Type': ''
    };

    data.push(totalRow as any);

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Fees");
    XLSX.writeFile(workbook, "Fees_Report.xlsx");
  };

  const handleExportMonthWiseExcel = () => {
    const { currentMonthStr, previousMonthStr } = getBillingMonths();

    const monthDiff = (payableYm: string, feeYm: string) => {
      const p = /^(\d{4})-(\d{2})$/.exec(payableYm);
      const f = /^(\d{4})-(\d{2})$/.exec(feeYm);
      if (!p || !f) return 0;
      return (Number(p[1]) - Number(f[1])) * 12 + (Number(p[2]) - Number(f[2]));
    };

    const formatMonthLabel = (ym: string, isCurrent: boolean) => {
      const m = /^(\d{4})-(\d{2})$/.exec(ym);
      if (!m) return ym;
      const year = Number(m[1]);
      const date = new Date(year, Number(m[2]) - 1, 1);
      if (isCurrent) {
        return `Current Month Rent(${date.toLocaleString('en-US', { month: 'long' })} ${year})`;
      }
      return `${date.toLocaleString('en-US', { month: 'short' })}-${String(year).slice(-2)}`;
    };

    const prevMonthOf = (ym: string) => {
      const m = /^(\d{4})-(\d{2})$/.exec(ym);
      if (!m) return ym;
      const d = new Date(Number(m[1]), Number(m[2]) - 2, 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    };

    // Track which months each student has an unpaid EB_BILL so an EB FINE
    // tagged with the collection month (e.g. 2026-12 for Nov 2026 EB) stays
    // grouped with its Nov-26 EB bill when 2026-12 has no EB bill.
    const studentEbMonths = new Map<string, Set<string>>();
    for (const f of fees) {
      if (!f || f.status !== 'PENDING' || isOutstandingInvoice(f) || isImportedInvoice(f)) continue;
      const t = String(f.transactionType || '').toUpperCase();
      if (!t.includes('EB') && !t.includes('ELECTRIC')) continue;
      const m = resolveFeeBillingMonth(f) || currentMonthStr;
      const key = getStudentKey(f);
      if (!studentEbMonths.has(key)) studentEbMonths.set(key, new Set());
      studentEbMonths.get(key)!.add(m);
    }

    const studentMap = new Map<
      string,
      {
        student: any;
        cycle: string;
        payableMonth: string;
        oldOutstanding: number;
        byOffset: Map<number, { rent: number; eb: number; fine: number }>;
        totalDue: number;
      }
    >();

    const ensureEntry = (key: string, studentObj: any) => {
      if (!studentMap.has(key)) {
        const cycle = String(studentObj?.college?.billingCycle || 'PREPAID').toUpperCase();
        const payableMonth = cycle === 'POSTPAID' ? previousMonthStr : currentMonthStr;
        const oldOutstanding = roundMoney(Math.max(0, outstandingTotals.get(key)?.remaining || 0));
        studentMap.set(key, {
          student: studentObj,
          cycle,
          payableMonth,
          oldOutstanding,
          byOffset: new Map(),
          totalDue: oldOutstanding,
        });
      } else if (studentObj && !studentMap.get(key)!.student) {
        studentMap.get(key)!.student = studentObj;
      }
      return studentMap.get(key)!;
    };

    for (const f of fees) {
      if (!f || f.status !== 'PENDING' || isMessFee(f)) continue;
      const key = getStudentKey(f);
      if (isOutstandingInvoice(f)) {
        ensureEntry(key, f.student);
        continue;
      }
      if (isImportedInvoice(f)) continue;
      const t = String(f.transactionType || '').toUpperCase();
      const bucketKey = t.includes('RENT')
        ? 'rent'
        : t.includes('EB') || t.includes('ELECTRIC')
          ? 'eb'
          : t.includes('FINE')
            ? 'fine'
            : null;
      if (!bucketKey) continue;

      const entry = ensureEntry(key, f.student);
      let month = resolveFeeBillingMonth(f) || entry.payableMonth;
      if (bucketKey === 'fine' && /\beb\b/i.test(String(f.description || ''))) {
        const ebMonths = studentEbMonths.get(key);
        const prevM = prevMonthOf(month);
        if (ebMonths && !ebMonths.has(month) && ebMonths.has(prevM)) {
          month = prevM;
        }
      }
      if (month > currentMonthStr) continue;
      const amt = roundMoney(Number(f.amount) || 0);
      if (amt <= 0.005) continue;

      // Map months <= payableMonth to offset 0 (Current Month), 1 (Previous Month 1), etc.
      const offset = Math.max(0, monthDiff(entry.payableMonth, month));
      if (!entry.byOffset.has(offset)) entry.byOffset.set(offset, { rent: 0, eb: 0, fine: 0 });
      const b = entry.byOffset.get(offset)!;
      b[bucketKey] = roundMoney(b[bucketKey] + amt);
      entry.totalDue = roundMoney(entry.totalDue + amt);
    }

    outstandingTotals.forEach((totals, key) => {
      if ((totals?.remaining || 0) <= 0.005 || studentMap.has(key)) return;
      const sample = fees.find((f) => getStudentKey(f) === key);
      ensureEntry(key, sample?.student);
    });

    const q = searchQuery.trim().toLowerCase();
    const rows = Array.from(studentMap.values())
      .filter((e) => e.totalDue > 0.005)
      .filter((e) => {
        const s = e.student || {};
        const name = String(s.name || '').toLowerCase();
        const regNo = String(s.manualRegsiName || s.regNo || '').toLowerCase();
        const phone = String(s.mobileNo || s.fatherMobileNo || s.guardianMobileNo || '').toLowerCase();
        const roomNo = String(s.roomNo || '');
        const collegeName = typeof s.college === 'string' ? s.college : s.college?.name || '';
        if (q && !name.includes(q) && !regNo.includes(q) && !phone.includes(q) && !roomNo.toLowerCase().includes(q)) {
          return false;
        }
        if (selectedStudent?.value && selectedStudent.value !== 'ALL') {
          const match =
            s.regNo === selectedStudent.value ||
            s.manualRegsiName === selectedStudent.value ||
            getStudentKey({ student: s }) === selectedStudent.value;
          if (!match) return false;
        }
        if (collegeFilter?.value && collegeFilter.value !== 'ALL' && collegeName !== collegeFilter.value) {
          return false;
        }
        if (
          collegeCategoryFilter?.value &&
          collegeCategoryFilter.value !== 'ALL' &&
          collegeCategoryOf(s.college) !== collegeCategoryFilter.value
        ) {
          return false;
        }
        if (roomFilter?.value && roomFilter.value !== 'ALL' && roomNo !== roomFilter.value) {
          return false;
        }
        return true;
      })
      .sort((a, b) => String(a.student?.name || '').localeCompare(String(b.student?.name || '')));

    const activeOffsets = new Set<number>([0]);
    rows.forEach((e) => {
      e.byOffset.forEach((b, offset) => {
        if (b.rent + b.eb + b.fine > 0.005) activeOffsets.add(offset);
      });
    });
    const offsetCols = Array.from(activeOffsets).sort((a, b) => a - b);

    const uniqueCycles = new Set(rows.map((r) => r.cycle));
    const singleCyclePayable =
      uniqueCycles.size === 1 && rows.length > 0 ? rows[0].payableMonth : null;

    const formatShortMY = (ym: string) => {
      const m = /^(\d{4})-(\d{2})$/.exec(ym);
      if (!m) return ym;
      const year = Number(m[1]);
      const date = new Date(year, Number(m[2]) - 1, 1);
      return `${date.toLocaleString('en-US', { month: 'short' })}-${String(year).slice(-2)}`;
    };

    const shiftBackMonths = (ym: string, count: number) => {
      let cur = ym;
      for (let i = 0; i < count; i++) cur = prevMonthOf(cur);
      return cur;
    };

    const getOffsetHeader = (offset: number) => {
      if (singleCyclePayable) {
        return formatMonthLabel(shiftBackMonths(singleCyclePayable, offset), offset === 0);
      }
      const postLabel = formatShortMY(shiftBackMonths(previousMonthStr, offset));
      const preLabel = formatShortMY(shiftBackMonths(currentMonthStr, offset));
      return offset === 0
        ? `Current Month (${postLabel} / ${preLabel})`
        : `Previous Month ${offset} (${postLabel} / ${preLabel})`;
    };

    const h1: (string | number)[] = ['Student Name', 'Phone No', 'Room No', 'Old Standing'];
    const h2: (string | number)[] = ['', '', '', ''];
    const merges: XLSX.Range[] = [
      { s: { r: 0, c: 0 }, e: { r: 1, c: 0 } },
      { s: { r: 0, c: 1 }, e: { r: 1, c: 1 } },
      { s: { r: 0, c: 2 }, e: { r: 1, c: 2 } },
      { s: { r: 0, c: 3 }, e: { r: 1, c: 3 } },
    ];
    let cIdx = 4;
    for (const offset of offsetCols) {
      h1.push(getOffsetHeader(offset), '', '');
      h2.push('Rent', 'EB', 'Fine');
      merges.push({ s: { r: 0, c: cIdx }, e: { r: 0, c: cIdx + 2 } });
      cIdx += 3;
    }
    h1.push('Total Due');
    h2.push('');
    merges.push({ s: { r: 0, c: cIdx }, e: { r: 1, c: cIdx } });

    const matrixRows = rows.map((entry) => {
      const s = entry.student || {};
      const phone = s.mobileNo || s.fatherMobileNo || s.guardianMobileNo || '';
      const room = s.roomNo ? String(s.roomNo).replace(/^Room\s*/i, '') : '';
      const row: (string | number)[] = [
        `${s.name || 'Unknown'}${s.manualRegsiName || s.regNo ? ` (${s.manualRegsiName || s.regNo})` : ''}`,
        phone,
        room,
        entry.oldOutstanding,
      ];
      for (const offset of offsetCols) {
        const b = entry.byOffset.get(offset) || { rent: 0, eb: 0, fine: 0 };
        row.push(b.rent, b.eb, b.fine);
      }
      row.push(entry.totalDue);
      return row;
    });

    const ws = XLSX.utils.aoa_to_sheet([h1, h2, ...matrixRows]);
    ws['!merges'] = merges;
    ws['!cols'] = [
      { wch: 28 }, // Student Name
      { wch: 15 }, // Phone No
      { wch: 10 }, // Room No
      { wch: 14 }, // Old Standing
      ...offsetCols.flatMap(() => [{ wch: 10 }, { wch: 10 }, { wch: 10 }]),
      { wch: 12 }, // Total Due
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Month-wise Unpaid');
    XLSX.writeFile(wb, `Month_Wise_Unpaid_Report_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleDownloadOutstandingTemplate = () => {
    const uniqueStudents = new Map<string, any>();
    fees.forEach(f => {
      if (f.student && !uniqueStudents.has(f.student.id)) {
        uniqueStudents.set(f.student.id, f.student);
      }
    });

    const rows = Array.from(uniqueStudents.values())
      .filter((s: any) => s.status !== 'Vacated')
      .sort((a: any, b: any) => (a.roomNo || '').localeCompare(b.roomNo || '', undefined, { numeric: true }))
      .map(s => ({
        'Reg No': s.manualRegsiName || s.regNo || '',
        'Student Name': s.name || '',
        'Room No': s.roomNo || '',
        'Mobile No': s.mobileNo || '',
        'College': typeof s.college === 'string' ? s.college : s.college?.name || '',
        'Outstanding Balance': '',
      }));

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Outstanding_Template");
    XLSX.writeFile(workbook, "Student_Outstanding_Import_Template.xlsx");
    toast.success("Downloaded Outstanding Template. Enter amounts in 'Outstanding Balance' column and upload via Import Excel.");
  };

  const handleImportClick = () => {
    importInputRef.current?.click();
  };

  const handleImportFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setImportBusy(true);
    try {
      const parsed = await parseFeeImportFile(file);
      if (parsed.errors.length > 0) {
        toast.warning(parsed.errors.slice(0, 2).join(' '));
      }
      if (parsed.rows.length === 0) {
        toast.error('No editable fee rows were found in that file. Use the exported file and edit Rent / EB / Fine / Advance / Outstanding Balance.');
        return;
      }

      const preview = await FeesAPI.importEdits(parsed.rows, true);
      const changeCount = preview.changes?.length || 0;
      const errorCount = preview.errors?.length || 0;

      if (changeCount === 0 && errorCount === 0) {
        toast.info('No changes found — the Excel values already match the current fees.');
        return;
      }

      setImportRows(parsed.rows);
      setImportPreview({ ...preview, parse: parsed });
    } catch (err: any) {
      toast.error(err?.message || 'Failed to read the Excel file.');
    } finally {
      setImportBusy(false);
    }
  };

  const closeImportPreview = () => {
    if (importBusy) return;
    setImportRows(null);
    setImportPreview(null);
  };

  const handleApplyImport = async () => {
    if (!importRows) return;

    setImportBusy(true);
    try {
      const result = await FeesAPI.importEdits(importRows, false);
      const updated = Number(result.updated) || 0;
      const skipped = result.errors?.length || 0;

      if (updated > 0) {
        toast.success(`Fees updated for ${updated} student${updated === 1 ? '' : 's'}${skipped ? ` (${skipped} skipped)` : ''}.`);
      } else if (skipped > 0) {
        toast.error('No fees were updated. Please check the skipped rows.');
      } else {
        toast.info('No changes were applied.');
      }

      if (skipped > 0) {
        const firstError = result.errors?.[0];
        const detail = firstError
          ? `${firstError.studentKey ? `${firstError.studentKey}: ` : ''}${firstError.message}`
          : '';
        toast.warning(`Skipped ${skipped} row${skipped === 1 ? '' : 's'}${detail ? ` — ${detail}` : ''}.`);
        console.warn('Fee import skipped rows', result.errors);
      }

      // Refresh first so the result download can include the live, updated
      // fee list for the students that changed.
      const freshFees = await fetchFees();

      if (updated > 0) {
        // Keep a summary of this import open so the admin can see exactly
        // whose fees changed and download the before/after Excel.
        setImportResult({ ...result, freshFees });
        setImportRows(null);
        setImportPreview(null);
      } else if (skipped === 0) {
        setImportRows(null);
        setImportPreview(null);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to import fees.');
    } finally {
      setImportBusy(false);
    }
  };

  const closeImportResult = () => {
    setImportResult(null);
  };

  const handleDownloadUpdatedExcel = () => {
    const changes = importResult?.changes || [];
    if (changes.length === 0) return;

    const categories = [
      { key: 'advance', label: 'Advance' },
      { key: 'rent', label: 'Rent' },
      { key: 'eb', label: 'EB' },
      { key: 'fine', label: 'Fine' },
    ];

    const summaryRows = changes.map((change: any) => {
      const itemsByCategory = new Map(
        (change.items || []).map((item: any) => [item.category, item]),
      );
      const row: Record<string, any> = {
        'Student ID': change.studentKey,
        'Student Name': change.studentName,
        'Room': change.roomNo ? `Room ${change.roomNo}` : '',
      };

      categories.forEach(category => {
        const item: any = itemsByCategory.get(category.key);
        row[`${category.label} Before`] = item ? item.from : '';
        row[`${category.label} After`] = item ? item.to : '';
      });

      const totalBefore = (change.items || []).reduce(
        (sum: number, item: any) => sum + Number(item.from || 0),
        0,
      );
      const totalAfter = (change.items || []).reduce(
        (sum: number, item: any) => sum + Number(item.to || 0),
        0,
      );
      row['Total Before'] = roundMoney(totalBefore);
      row['Total After'] = roundMoney(totalAfter);
      row['Difference'] = roundMoney(totalAfter - totalBefore);
      return row;
    });

    const detailRows: any[] = [];
    changes.forEach((change: any) => {
      (change.items || []).forEach((item: any) => {
        detailRows.push({
          'Student ID': change.studentKey,
          'Student Name': change.studentName,
          'Room': change.roomNo ? `Room ${change.roomNo}` : '',
          'Fee': item.label,
          'Before': item.from,
          'After': item.to,
          'Difference': item.delta,
        });
      });
    });

    // Current live fee list for only the students that were updated. This is
    // the same "updated student" view the Fees page shows after the refresh.
    const freshFees = importResult?.freshFees || [];
    const updatedIds = new Set(changes.map((change: any) => String(change.studentId)));
    const feeListByStudent = new Map<string, any>();
    changes.forEach((change: any) => {
      feeListByStudent.set(String(change.studentId), {
        'Student ID': change.studentKey,
        'Student Name': change.studentName,
        'Room': change.roomNo ? `Room ${change.roomNo}` : '',
        'Advance': 0,
        'Rent': 0,
        'EB': 0,
        'Fine': 0,
        'Other': 0,
      });
    });

    const { previousMonthStr } = getBillingMonths();
    freshFees.forEach((fee: any) => {
      if (!fee?.studentId || !updatedIds.has(String(fee.studentId))) return;
      if (fee.status !== 'PENDING') return;
      const collegeCycle = fee.student?.college?.billingCycle || 'PREPAID';
      const isPostpaidPayableNow =
        collegeCycle === 'POSTPAID' && isPostpaidPayableFee(fee, previousMonthStr);
      if (
        isOutstandingInvoice(fee) ||
        (isImportedInvoice(fee) && !isPostpaidPayableNow) ||
        (isPreviousSettledFee(fee) && !isPostpaidPayableNow) ||
        isMessFee(fee)
      ) {
        return;
      }

      const row = feeListByStudent.get(String(fee.studentId));
      if (!row) return;

      const amount = Number(fee.amount) || 0;
      const type = String(fee.transactionType || '').toUpperCase();
      if (type.includes('RENT')) row.Rent += amount;
      else if (type.includes('EB') || type.includes('ELECTRIC')) row.EB += amount;
      else if (type.includes('FINE')) row.Fine += amount;
      else if (type.includes('ADVANCE')) row.Advance += amount;
      else row.Other += amount;
    });

    const feeListRows = Array.from(feeListByStudent.values()).map((row: any) => ({
      ...row,
      'Advance': roundMoney(row.Advance),
      'Rent': roundMoney(row.Rent),
      'EB': roundMoney(row.EB),
      'Fine': roundMoney(row.Fine),
      'Other': roundMoney(row.Other),
      'Total Due': roundMoney(
        row.Advance + row.Rent + row.EB + row.Fine + row.Other,
      ),
    }));

    const workbook = XLSX.utils.book_new();
    if (freshFees.length > 0) {
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(feeListRows),
        'Updated Fee List',
      );
    }
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.json_to_sheet(summaryRows),
      'Before vs After',
    );
    if (detailRows.length > 0) {
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(detailRows),
        'All Changes',
      );
    }
    XLSX.writeFile(
      workbook,
      `Updated_Fees_${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  };

  const importTotalChanges = importPreview?.changes?.reduce(
    (sum: number, change: any) => sum + (change.items?.length || 0),
    0,
  ) || 0;

  return (
    <div className="ui-page fees-page">
      <PageHeader
        title="Fees Paid / Unpaid"
        subtitle="Track hostel fee invoices, pending dues, and issue payment receipts"
        icon={<Wallet size={24} color="#fff" />} iconBg="linear-gradient(135deg, #22c55e 0%, #16a34a 100%)"
        rightContent={
          <div className="fees-header-actions">
            <input
              ref={importInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />
            <button
              onClick={handleImportClick}
              className="ui-btn ui-btn-primary fees-action-btn"
              disabled={importBusy}
              title="Upload the client Excel sheet for bulk student outstanding balances or fee updates"
            >
              <Upload size={14} /> {importBusy ? 'Reading…' : 'Import Excel'}
            </button>
            <button
              onClick={handleDownloadOutstandingTemplate}
              className="ui-btn ui-btn-secondary fees-action-btn"
              title="Download Excel template for bulk importing student outstanding balances"
            >
              <Download size={14} /> Outstanding Template
            </button>
            <button onClick={handleExportExcel} className="ui-btn ui-btn-success fees-action-btn">
              <FileSpreadsheet size={14} /> Export Excel
            </button>
            <button
              onClick={handleExportMonthWiseExcel}
              className="ui-btn ui-btn-soft fees-action-btn"
              title="Export month-wise unpaid Rent, EB, Fine and Old Standing Excel"
            >
              <FileSpreadsheet size={14} /> Month-wise Unpaid Excel
            </button>
            <button
              onClick={() => setShowRoomPdfModal(true)}
              className="ui-btn ui-btn-primary fees-action-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                background: 'linear-gradient(135deg, #4f46e5 0%, #3730a3 100%)',
                borderColor: '#4338ca',
                color: '#fff',
              }}
              title="Download Block & Room-wise Fees Report PDF (referencing printed sheet)"
            >
              <FileText size={14} /> Room Fees PDF
            </button>
          </div>
        }
      />

      <div className="ui-stat-grid fees-stats">
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--indigo">
            <FileText size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Total Fees To Be Collected</div>
            <div className="fees-stat-breakdown">
              <span>Rent <strong>{formatMoney(reconciliation.rentInvoiced)}</strong></span>
              <span>EB <strong>{formatMoney(reconciliation.ebInvoiced)}</strong></span>
              <span>Fine <strong>{formatMoney(reconciliation.fineInvoiced)}</strong></span>
            </div>
            <div className="ui-stat-value">{formatMoney(reconciliation.rentInvoiced + reconciliation.ebInvoiced + reconciliation.fineInvoiced)}</div>
            <div className="ui-stat-sub">Total Rent + EB + Fine</div>
          </div>
        </div>
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--green">
            <IndianRupee size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Total Amount Collected</div>
            <div className="fees-stat-breakdown">
              <span>Rent <strong>{formatMoney(reconciliation.rentCollected)}</strong></span>
              <span>EB <strong>{formatMoney(reconciliation.ebCollected)}</strong></span>
              <span>Fine <strong>{formatMoney(reconciliation.fineCollected)}</strong></span>
            </div>
            <div className="ui-stat-value">{formatMoney(reconciliation.rentCollected + reconciliation.ebCollected + reconciliation.fineCollected)}</div>
            <div className="ui-stat-sub">Total Rent + EB + Fine</div>
          </div>
        </div>
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--red">
            <IndianRupee size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Total Pending Fees</div>
            <div className="fees-stat-breakdown">
              <span>Rent <strong>{formatMoney(reconciliation.rentPending)}</strong></span>
              <span>EB <strong>{formatMoney(reconciliation.ebPending)}</strong></span>
              <span>Fine <strong>{formatMoney(reconciliation.finePending)}</strong></span>
            </div>
            <div className="ui-stat-value">{formatMoney(reconciliation.rentPending + reconciliation.ebPending + reconciliation.finePending)}</div>
            <div className="ui-stat-sub">Total Pending Rent + EB + Fine</div>
          </div>
        </div>
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--indigo">
            <FileText size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Total Old Outstanding To Be Collected</div>
            <div className="ui-stat-value">{formatMoney(reconciliation.outstandingOriginal)}</div>
            <div className="ui-stat-sub">Original historical old outstanding</div>
          </div>
        </div>
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--green">
            <IndianRupee size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Old Outstanding Collected</div>
            <div className="ui-stat-value">{formatMoney(reconciliation.outstandingPaid)}</div>
            <div className="ui-stat-sub">Old outstanding receipts collected</div>
          </div>
        </div>
        <div className="ui-card ui-stat">
          <div className="ui-stat-icon ui-stat-icon--red">
            <IndianRupee size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Pending Old Outstanding</div>
            <div className="ui-stat-value">{formatMoney(reconciliation.outstandingRemaining)}</div>
            <div className="ui-stat-sub">Old outstanding balance after receipts</div>
          </div>
        </div>
        <div
          className="ui-card ui-stat"
          style={{
            cursor: 'pointer',
            borderColor: filter === 'DISCOUNT' ? '#d97706' : undefined,
          }}
          title="Click to filter discounted receipts"
          onClick={() => {
            setFilter(current => (current === 'DISCOUNT' ? 'ALL' : 'DISCOUNT'));
            setPage(1);
          }}
        >
          <div className="ui-stat-icon" style={{ background: '#fef3c7', color: '#d97706' }}>
            <IndianRupee size={24} />
          </div>
          <div>
            <div className="ui-stat-label">Discount Given</div>
            <div className="ui-stat-value">{formatMoney(reconciliation.discountTotal)}</div>
            <div className="ui-stat-sub">
              {reconciliation.discountedReceiptCount} discounted receipt{reconciliation.discountedReceiptCount === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </div>

      <FeeGenerationNotice billingCycle={selectedBillingCycle} />

      <div className="ui-toolbar">
        <div className="ui-toolbar-group">
          <span className="ui-toolbar-label">Show</span>
          <select
            className="ui-select fees-limit"
            value={limit}
            onChange={e => { setLimit(Number(e.target.value)); setPage(1); }}
          >
            <option value={10}>10</option>
            <option value={25}>25</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
            <option value={250}>250</option>
            <option value={500}>500</option>
            <option value={1000}>1000</option>
            <option value={99999}>All</option>
          </select>
          <span className="ui-toolbar-label">entries</span>
        </div>
        <div className="ui-toolbar-divider"></div>

        <div className="ui-input-icon fees-search">
          <Search size={16} />
          <input
            type="text"
            className="ui-input"
            placeholder="Search by invoice, student, reg no, mobile..."
            value={searchQuery}
            onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
          />
        </div>

        <Select
          options={collegeOptions}
          value={collegeFilter}
          onChange={(val) => { setCollegeFilter(val); setPage(1); }}
          styles={selectStyles}
          placeholder="Search college..."
          isSearchable={true}
        />

        <Select
          options={collegeCategoryOptions}
          value={collegeCategoryFilter}
          onChange={(val) => { setCollegeCategoryFilter(val || { value: 'ALL', label: '-- All Categories --' }); setPage(1); }}
          styles={selectStyles}
          placeholder="College Category"
          isSearchable={false}
        />

        <Select
          options={roomOptions}
          value={roomFilter}
          onChange={(val) => { setRoomFilter(val || { value: 'ALL', label: '-- All Rooms --' }); setPage(1); }}
          styles={selectStyles}
          placeholder="Search room..."
          isSearchable={true}
        />

        <Select
          options={studentOptions}
          value={selectedStudent}
          onChange={(val) => { setSelectedStudent(val); setPage(1); }}
          styles={selectStyles}
          placeholder="Search student..."
          isSearchable={true}
        />

        <Select
          options={billingMonthOptions}
          value={billingMonthFilter}
          onChange={(val) => { setBillingMonthFilter(val || { value: 'ALL', label: '-- All Billing Months --' }); setPage(1); }}
          styles={selectStyles}
          placeholder="Billing month..."
          isSearchable={true}
        />

        <Select
          options={paymentMethodOptions}
          value={paymentMethodFilter}
          onChange={(val) => { setPaymentMethodFilter(val || { value: 'ALL', label: '-- All Payment Methods --' }); setPage(1); }}
          styles={selectStyles}
          placeholder="Payment method..."
          isSearchable={false}
        />

        <Select
          options={statusOptions}
          value={statusOptions.find(o => o.value === filter)}
          onChange={(val: any) => { setFilter(val.value); setPage(1); }}
          styles={selectStyles}
          isSearchable={false}
        />

        <div className="ui-field-inline">
          <span className="ui-field-label">From</span>
          <input type="date" value={fromDate} onChange={e => { setFromDate(e.target.value); setPage(1); }} className="ui-input ui-input--inline" />
        </div>

        <div className="ui-field-inline">
          <span className="ui-field-label">To</span>
          <input type="date" value={toDate} onChange={e => { setToDate(e.target.value); setPage(1); }} className="ui-input ui-input--inline" />
        </div>

        {hasFilters && (
          <button
            className="ui-btn ui-btn-soft ui-btn-sm"
            onClick={clearFilters}
            title="Clear all filters"
          >
            <X size={14} strokeWidth={3} /> Clear All
          </button>
        )}
        <div className="ui-spacer"></div>
        {isDeveloper && (
          <button
            className={showTrash ? 'ui-btn ui-btn-secondary ui-btn-sm' : 'ui-btn ui-btn-soft ui-btn-sm'}
            onClick={() => {
              const next = !showTrash;
              setShowTrash(next);
              if (next) void fetchTrash();
            }}
          >
            {showTrash ? <RotateCcw size={14} /> : <Trash2 size={14} />}
            {showTrash ? 'Back to Fees' : `Trash (${trashGroups.length})`}
          </button>
        )}
      </div>

      {isDeveloper && showTrash && (
        <div className="ui-table-wrap fees-trash-wrap">
          <div className="ui-table-scroll">
            <table className="ui-table fees-trash-table">
              <thead className="fees-trash-head">
                <tr>
                  <th>Invoice No(s)</th>
                  <th>Student Name &amp; Reg. No</th>
                  <th>Fee Types</th>
                  <th>Billing Month(s)</th>
                  <th className="num">Total Amount</th>
                  <th>Status(es)</th>
                  <th>Moved to Trash</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {trashLoading ? (
                  <LoadingRow colSpan={8} />
                ) : trashGroups.length === 0 ? (
                  <tr><td colSpan={8} className="ui-empty">Trash is empty.</td></tr>
                ) : trashGroups.map((fee: any) => (
                  <tr key={fee.id} className="fees-trash-row">
                    <td>{fee.invoiceNumbers.length ? fee.invoiceNumbers.join(', ') : '—'}</td>
                    <td>
                      <div>{fee.student?.name || 'Unknown'}</div>
                      <div className="fees-person-meta">{fee.student?.manualRegsiName || fee.student?.regNo || '—'}</div>
                    </td>
                    <td>
                      <div className="fees-trash-tags">
                        {fee.feeTypes.map((type: string) => (
                          <span
                            className={`fees-trash-type ${(() => {
                              const normalized = type.toUpperCase();
                              if (normalized.includes('RENT')) return 'is-rent';
                              if (normalized.includes('EB') || normalized.includes('ELECTRIC')) return 'is-eb';
                              if (normalized.includes('FINE')) return 'is-fine';
                              if (normalized.includes('MESS')) return 'is-mess';
                              if (normalized.includes('ADVANCE')) return 'is-advance';
                              if (normalized.includes('OUTSTANDING')) return 'is-outstanding';
                              return 'is-other';
                            })()}`}
                            key={type}
                          >
                            {type.replaceAll('_', ' ')}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{fee.billingMonths.map((month: string) => formatBillingMonth(month) || month).join(', ') || '—'}</td>
                    <td className="num">{formatMoney(fee.totalAmount)}</td>
                    <td>
                      <div className="fees-trash-tags">
                        {fee.statuses.map((status: string) => (
                          <span
                            className={`fees-trash-status ${status === 'COMPLETED' ? 'is-paid' : status === 'PENDING' ? 'is-pending' : ''}`}
                            key={status}
                          >
                            {status}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>{fee.deletedAt ? new Date(fee.deletedAt).toLocaleString('en-GB') : '—'}</td>
                    <td>
                      <button
                        className="ui-btn ui-btn-success ui-btn-sm fees-trash-restore"
                        onClick={() => void restoreFeeFromTrash(fee)}
                        title={`Restore all ${fee.feesList.length} trashed fee transactions for this student`}
                      >
                        <RotateCcw size={14} /> Restore all ({fee.feesList.length})
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!(isDeveloper && showTrash) && selectedFeeIds.size > 0 && (() => {
        const unpaidMatching = displayFees.filter((f: any) => f.displayStatus === 'Unpaid');
        return (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '10px',
              padding: '10px 14px',
              marginBottom: '10px',
              borderRadius: '10px',
              background: '#f0fdf4',
              border: '1px solid #bbf7d0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <strong style={{ color: '#166534', fontSize: '13px' }}>
                {selectedFeeIds.size} unpaid row(s) selected
              </strong>
              {selectedFeeIds.size < unpaidMatching.length && (
                <button
                  type="button"
                  className="ui-btn ui-btn-soft ui-btn-sm"
                  onClick={() => setSelectedFeeIds(new Set(unpaidMatching.map((f: any) => String(f.id))))}
                >
                  Select all {unpaidMatching.length} unpaid
                </button>
              )}
              <button
                type="button"
                className="ui-btn ui-btn-soft ui-btn-sm"
                onClick={() => setSelectedFeeIds(new Set())}
              >
                Clear
              </button>
            </div>
            <button
              type="button"
              className="ui-btn ui-btn-sm"
              disabled={bulkWhatsappSending}
              style={{ background: '#16a34a', color: '#ffffff', border: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
              onClick={async () => {
                const selectedRows = displayFees.filter(
                  (f: any) => selectedFeeIds.has(String(f.id)) && f.displayStatus === 'Unpaid',
                );
                if (selectedRows.length === 0) {
                  toast.error('Only Unpaid rows can be selected for WhatsApp reminders.');
                  return;
                }

                const normalizePhone = (student: any) => {
                  const raw = student?.mobileNo || student?.fatherMobileNo || student?.guardianMobileNo || '';
                  const digits = String(raw).replace(/\D/g, '');
                  if (digits.length === 10) return `91${digits}`;
                  if (digits.length >= 10) return digits;
                  return '';
                };

                const formatMsg = (fee: any) => {
                  const name = fee.student?.name || 'Student';
                  const regNo = fee.student?.manualRegsiName || fee.student?.regNo || '';
                  const rent = roundMoney(Number(fee.rent) || 0);
                  const eb = roundMoney(Number(fee.eb) || 0);
                  const fine = roundMoney(Number(fee.fine) || 0);
                  const currentTotal = roundMoney(rent + eb + fine);
                  const outstanding = roundMoney(Number(getOutstandingColumnValue(fee)) || 0);
                  const grandTotal = roundMoney(currentTotal + outstanding);

                  const primaryFee = fee.feesList?.[0] || fee;
                  const billingMonth = resolveFeeBillingMonth(primaryFee) || fee.billingMonth || '';
                  const monthLabel = billingMonth ? formatBillingMonth(billingMonth) || billingMonth : 'Current Cycle';

                  return [
                    `Hello ${name}${regNo ? ` (${regNo})` : ''},`,
                    ``,
                    `*Hostel Fee Reminder – ${monthLabel}*`,
                    ``,
                    `Rent (₹${rent.toLocaleString('en-IN')}) + EB (₹${eb.toLocaleString('en-IN')}) + Fine (₹${fine.toLocaleString('en-IN')}) = ₹${currentTotal.toLocaleString('en-IN')}`,
                    `Outstanding Balance = ₹${outstanding.toLocaleString('en-IN')}`,
                    ``,
                    `*Total Payable = ₹${grandTotal.toLocaleString('en-IN')}*`,
                    ``,
                    `Kindly make the payment at the earliest. Thank you.`,
                  ].join('\n');
                };

                const escapeHtml = (value: string) =>
                  String(value || '')
                    .replace(/&/g, '&amp;')
                    .replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;');

                const prepared = selectedRows.map((fee: any) => {
                  const name = fee.student?.name || 'Student';
                  const regNo = fee.student?.manualRegsiName || fee.student?.regNo || '';
                  const phone = normalizePhone(fee.student);
                  const currentTotal = roundMoney((Number(fee.rent) || 0) + (Number(fee.eb) || 0) + (Number(fee.fine) || 0));
                  const outstanding = roundMoney(Number(getOutstandingColumnValue(fee)) || 0);
                  const grandTotal = roundMoney(currentTotal + outstanding);
                  return { fee, name, regNo, phone, grandTotal, message: formatMsg(fee) };
                });

                const ready = prepared.filter((item: any) => Boolean(item.phone));
                const skipped = prepared.filter((item: any) => !item.phone);

                if (ready.length === 0) {
                  toast.error('None of the selected unpaid students have a valid mobile number.');
                  return;
                }

                const readyRowsHtml = ready
                  .map(
                    (item: any) =>
                      `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid #f1f5f9;"><span><strong>${escapeHtml(item.name)}</strong>${item.regNo ? ` (${escapeHtml(item.regNo)})` : ''} · ${escapeHtml(item.phone)}</span><strong>₹${item.grandTotal.toLocaleString('en-IN')}</strong></div>`,
                  )
                  .join('');

                const skippedHtml = skipped.length
                  ? `<div style="margin-top:8px;padding:8px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:12px;color:#991b1b;"><strong>Skipped (no phone):</strong> ${skipped.map((s: any) => `${escapeHtml(s.name)}${s.regNo ? ` (${escapeHtml(s.regNo)})` : ''}`).join(', ')}</div>`
                  : '';

                const confirm = await Swal.fire({
                  title: `Send WhatsApp to ${ready.length} unpaid student(s)?`,
                  html: `<div style="text-align:left;font-size:13px;">
                    <p style="margin:0 0 8px 0;"><strong>Ready:</strong> ${ready.length} student(s)${skipped.length > 0 ? ` &nbsp;|&nbsp; <strong>Skipped:</strong> ${skipped.length}` : ''}</p>
                    <div style="max-height:170px;overflow:auto;border:1px solid #e2e8f0;border-radius:8px;padding:8px 10px;background:#ffffff;font-size:12px;">${readyRowsHtml}</div>
                    ${skippedHtml}
                    <details style="margin-top:8px;font-size:12px;">
                      <summary style="cursor:pointer;color:#475569;font-weight:600;">Sample message preview (1 of ${ready.length})</summary>
                      <pre style="white-space:pre-wrap;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:10px;margin-top:6px;font-size:12px;max-height:150px;overflow:auto;">${escapeHtml(ready[0].message)}</pre>
                    </details>
                  </div>`,
                  icon: 'question',
                  showCancelButton: true,
                  confirmButtonColor: '#16a34a',
                  confirmButtonText: `Send Now (${ready.length})`,
                });
                if (!confirm.isConfirmed) return;

                setBulkWhatsappSending(true);
                const sentList: any[] = [];
                const failedList: any[] = [];
                try {
                  for (const item of ready) {
                    try {
                      const res = await sendWhatsAppText(item.phone, item.message, {
                        studentId: item.fee?.student?.id,
                        studentName: item.name,
                        regNo: item.regNo,
                        category: 'FEE_REMINDER',
                      });
                      if (res.success) sentList.push(item);
                      else failedList.push({ ...item, reason: res.errorMessage || 'WhatsApp rejected or disconnected' });
                    } catch (err: any) {
                      failedList.push({ ...item, reason: err?.message || 'Failed to send' });
                    }
                  }

                  const sentHtml = sentList.length
                    ? `<div style="margin-bottom:8px;"><div style="font-weight:700;color:#166534;margin-bottom:4px;">Sent (${sentList.length})</div><div style="max-height:130px;overflow:auto;border:1px solid #bbf7d0;background:#f0fdf4;border-radius:8px;padding:6px 10px;font-size:12px;">${sentList.map((item: any) => `<div>${escapeHtml(item.name)}${item.regNo ? ` (${escapeHtml(item.regNo)})` : ''} · ${escapeHtml(item.phone)}</div>`).join('')}</div></div>`
                    : '';

                  const failedHtml = failedList.length
                    ? `<div style="margin-bottom:8px;"><div style="font-weight:700;color:#991b1b;margin-bottom:4px;">Failed (${failedList.length})</div><div style="max-height:130px;overflow:auto;border:1px solid #fecaca;background:#fef2f2;border-radius:8px;padding:6px 10px;font-size:12px;">${failedList.map((item: any) => `<div>${escapeHtml(item.name)}${item.regNo ? ` (${escapeHtml(item.regNo)})` : ''} · ${escapeHtml(item.phone)} — ${escapeHtml(item.reason)}</div>`).join('')}</div></div>`
                    : '';

                  const reportSkippedHtml = skipped.length
                    ? `<div><div style="font-weight:700;color:#92400e;margin-bottom:4px;">Skipped — No Phone (${skipped.length})</div><div style="max-height:100px;overflow:auto;border:1px solid #fde68a;background:#fffbeb;border-radius:8px;padding:6px 10px;font-size:12px;">${skipped.map((item: any) => `<div>${escapeHtml(item.name)}${item.regNo ? ` (${escapeHtml(item.regNo)})` : ''}</div>`).join('')}</div></div>`
                    : '';

                  await Swal.fire({
                    title: 'WhatsApp Delivery Report',
                    html: `<div style="text-align:left;font-size:13px;">${sentHtml}${failedHtml}${reportSkippedHtml}</div>`,
                    icon: failedList.length === 0 ? 'success' : sentList.length > 0 ? 'warning' : 'error',
                    confirmButtonColor: '#2563eb',
                    confirmButtonText: 'OK',
                  });
                  setSelectedFeeIds(new Set());
                } finally {
                  setBulkWhatsappSending(false);
                }
              }}
            >
              <Send size={14} />
              {bulkWhatsappSending ? 'Sending...' : `Send WhatsApp (${selectedFeeIds.size})`}
            </button>
          </div>
        );
      })()}

      {!(isDeveloper && showTrash) && <div className="ui-table-wrap">
        <div className="ui-table-scroll">
          <table className="ui-table fees-table">
            <colgroup>
              <col style={{ width: '38px' }} />
              <col className="fees-col-invoice" />
              <col className="fees-col-person" />
              <col className="fees-col-room" />
              <col className="fees-col-billing" />
              <col className="fees-col-date" />
              <col className="fees-col-advance" />
              <col className="fees-col-rent" />
              <col className="fees-col-eb" />
              {/* <col className="fees-col-mess" /> */}
              <col className="fees-col-fine" />
              <col className="fees-col-outstanding" />
              <col className="fees-col-advance-rent" />
              <col className="fees-col-total" />
              <col className="fees-col-method" />
              <col className="fees-col-status" />
              <col className="fees-col-action" />
            </colgroup>
            <thead>
              <tr>
                <th style={{ textAlign: 'center' }}>
                  {(() => {
                    const unpaidOnPage = paginatedFees.filter((f: any) => f.displayStatus === 'Unpaid');
                    return (
                      <input
                        type="checkbox"
                        aria-label="Select all unpaid rows on this page"
                        disabled={unpaidOnPage.length === 0}
                        checked={
                          unpaidOnPage.length > 0 &&
                          unpaidOnPage.every((f: any) => selectedFeeIds.has(String(f.id)))
                        }
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSelectedFeeIds((prev) => {
                            const next = new Set(prev);
                            unpaidOnPage.forEach((f: any) => {
                              if (checked) next.add(String(f.id));
                              else next.delete(String(f.id));
                            });
                            return next;
                          });
                        }}
                      />
                    );
                  })()}
                </th>
                <th>Invoice No</th>
                <th>Student Name &amp; Reg. No</th>
                <th>Room</th>
                <th>Billing Month</th>
                <th>Payment Date</th>
                <th className="num">Advance</th>
                <th className="num">Rent</th>
                <th className="num">EB</th>
                {/* <th className="num">Mess</th> */}
                <th className="num">Fine</th>
                <th className="num fees-th-outstanding" style={{ whiteSpace: 'normal', lineHeight: 1.25 }}>
                  Outstanding<br />Balance
                </th>
                <th className="num fees-th-advance-rent" style={{ whiteSpace: 'normal', lineHeight: 1.25 }}>
                  Advance<br />Rent Balance
                </th>
                <th className="num fees-total">Total Paid</th>
                <th className="fees-method">Payment Method</th>
                <th className="fees-status">Status</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading && fees.length === 0 ? (
                <LoadingRow colSpan={16} />
              ) : error ? (
                <tr>
                  <td colSpan={16} className="ui-empty ui-empty-danger">{error}</td>
                </tr>
              ) : paginatedFees.length === 0 ? (
                <tr>
                  <td colSpan={16} className="ui-empty">No fee transactions found.</td>
                </tr>
              ) : (
                paginatedFees.map((fee: any) => {
                  const regNo = fee.student?.manualRegsiName || fee.student?.regNo || 'N/A';
                  const studentName = fee.student?.name || 'Unknown';
                  const isWarden = isWardenStudent(fee.student);
                  const outstandingColumnValue = getOutstandingColumnValue(fee);
                  const rowId = String(fee.id);
                  const isChecked = selectedFeeIds.has(rowId);
                  return (
                    <tr
                      key={fee.id}
                      className={[activeFeeId === fee.id ? 'fees-row-active' : '', isWarden ? 'fees-row-warden' : ''].filter(Boolean).join(' ') || undefined}
                    >
                      <td style={{ textAlign: 'center' }}>
                        {fee.displayStatus === 'Unpaid' ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${studentName}`}
                            checked={isChecked}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSelectedFeeIds((prev) => {
                                const next = new Set(prev);
                                if (checked) next.add(rowId);
                                else next.delete(rowId);
                                return next;
                              });
                            }}
                          />
                        ) : null}
                      </td>
                      <td
                        className={!fee.isImportedAdvanceOnly && fee.displayStatus !== 'Unpaid' ? "ui-cell-link fees-invoice" : "fees-invoice"}
                        title={!fee.isImportedAdvanceOnly && fee.displayStatus !== 'Unpaid' ? (fee.invoiceNumber || (fee.invoiceFee ? formatInvoiceNumber(fee.invoiceFee) : undefined)) : undefined}
                      >
                        {!fee.isImportedAdvanceOnly && fee.displayStatus !== 'Unpaid' ? (fee.invoiceNumber || (fee.invoiceFee ? formatInvoiceNumber(fee.invoiceFee) : '—')) : '—'}
                      </td>
                      <td>
                        <div className="fees-person">
                          <div className="fees-person-info">
                            {(() => {
                              const profileId = fee.student?.manualRegsiName || fee.student?.regNo || fee.student?.id;
                              return profileId ? (
                                <button
                                  type="button"
                                  className="fees-person-name"
                                  title={`View ${studentName} profile`}
                                  onClick={() => navigate(`/hostellers/profile/${encodeURIComponent(profileId)}`)}
                                  style={{ background: 'none', border: 'none', padding: 0, textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit' }}
                                >
                                  {studentName}
                                </button>
                              ) : (
                                <div className="fees-person-name" title={studentName}>{studentName}</div>
                              );
                            })()}
                            <div className="fees-person-meta" title={regNo}>{regNo}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="ui-badge ui-badge-blue" title={fee.student?.roomNo || 'N/A'}>
                          {fee.student?.roomNo ? String(fee.student.roomNo).replace(/^Room\s*/i, '') : '—'}
                        </span>
                      </td>
                      <td>
                        <span
                          title={(() => {
                            const primaryFee = fee.feesList?.[0] || fee;
                            const primaryMonth = resolveFeeBillingMonth(primaryFee) || fee.billingMonth || '';
                            if (fee.displayStatus === 'Unpaid' || fee.displayStatus === 'Not Due') {
                              if (primaryMonth) {
                                return formatBillingMonth(primaryMonth) || primaryMonth;
                              }
                              const billingCycle = (fee.student?.college?.billingCycle || 'PREPAID').toUpperCase();
                              const { currentMonthStr, previousMonthStr } = getBillingMonths();
                              const payableMonth = billingCycle === 'POSTPAID' ? previousMonthStr : currentMonthStr;
                              return formatBillingMonth(payableMonth) || payableMonth;
                            }
                            return formatBillingMonth(primaryMonth) || primaryMonth || undefined;
                          })()}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 6px',
                            borderRadius: '12px',
                            fontSize: '11px',
                            fontWeight: 600,
                            textTransform: 'uppercase',
                            backgroundColor: '#e0f2fe',
                            color: '#0369a1',
                            border: '1px solid #bae6fd',
                          }}
                        >
                          {(() => {
                            const primaryFee = fee.feesList?.[0] || fee;
                            const primaryMonth =
                              resolveFeeBillingMonth(primaryFee) ||
                              fee.billingMonth ||
                              '';
                            if (fee.displayStatus === 'Unpaid' || fee.displayStatus === 'Not Due') {
                              if (primaryMonth) {
                                return formatBillingMonthOnly(primaryMonth) || primaryMonth;
                              }
                              // POSTPAID dues are paid for the previous month, so
                              // show that payable month on the unpaid/not-due row.
                              const billingCycle =
                                (fee.student?.college?.billingCycle || 'PREPAID').toUpperCase();
                              // Show the month the current cycle actually bills:
                              // PREPAID -> current month, POSTPAID -> previous month.
                              const { currentMonthStr, previousMonthStr } = getBillingMonths();
                              const payableMonth =
                                billingCycle === 'POSTPAID' ? previousMonthStr : currentMonthStr;
                              return formatBillingMonthOnly(payableMonth) || payableMonth;
                            }
                            // One receipt = one payment. Show the billing month
                            // of its primary fee only. Joining every month in a
                            // group produced labels like "October 2026 / November
                            // 2026" when two separate payments were merged.
                            return formatBillingMonthOnly(primaryMonth) || primaryMonth || '—';
                          })()}
                        </span>
                      </td>
                      <td>{!fee.isImportedAdvanceOnly && fee.status === 'COMPLETED' ? new Date(fee.paidDate || fee.createdAt).toLocaleDateString('en-GB') : '—'}</td>

                      <td className="num fees-credit">₹{fee.advance.toLocaleString('en-IN')}</td>
                      <td className="num">
                        {!fee.isImportedAdvanceOnly && <div>₹{fee.rent.toLocaleString('en-IN')}</div>}
                        {(() => {
                          const rentFee = fee.feesList?.find((x: any) => (x.transactionType || '').toUpperCase().includes('RENT'));
                          const match = rentFee?.description?.match(/Paid for (\d+) Months? \(([^)]+)\)/i);
                          if (match && Number(match[1]) > 1) {
                            const parts = match[2].split('-');
                            return <div className="fees-note" title={`Paid till ${parts[parts.length - 1].trim()}`}>Paid till {parts[parts.length - 1].trim()}</div>;
                          }
                          if (fee.isImportedAdvanceOnly && fee.student?.rentPaidUntil) {
                            const d = new Date(fee.student.rentPaidUntil);
                            if (!Number.isNaN(d.getTime())) {
                              const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                              const label = formatBillingMonthShort(ym);
                              if (label) {
                                return <div className="fees-note" title={`Paid till ${label}`}>Paid till {label}</div>;
                              }
                            }
                          }
                          return null;
                        })()}
                      </td>
                      <td className="num">₹{fee.eb.toLocaleString('en-IN')}</td>
                      {/*
                      <td className="num">
                        <div>₹{fee.mess.toLocaleString('en-IN')}</div>
                        {fee.feesList?.filter((x: any) => x.transactionType === 'MESS DEDUCTION').map((d: any, idx: number) => {
                          const match = d.description?.match(/\((\d+\s*days)\)/i);
                          const daysText = match ? match[1] : '';
                          return (
                            <div
                              key={idx}
                              className="fees-note fees-note--danger"
                              title={`Inc. -₹${Math.abs(d.amount).toLocaleString('en-IN')}${daysText ? ` (${daysText})` : ''}`}
                            >
                              Inc. -₹{Math.abs(d.amount).toLocaleString('en-IN')} {daysText ? `(${daysText})` : ''}
                            </div>
                          );
                        })}
                        {fee.status === 'COMPLETED' && (() => {
                          const messFee = fee.feesList?.find((x: any) => (x.transactionType || '').toUpperCase().includes('MESS') && x.transactionType !== 'MESS DEDUCTION');
                          const match = messFee?.description?.match(/Paid for \d+ Months \(([^)]+)\)/);
                          if (match) {
                            const parts = match[1].split('-');
                            return <div className="fees-note" title={`Paid till ${parts[parts.length - 1].trim()}`}>Paid till {parts[parts.length - 1].trim()}</div>;
                          }
                          return null;
                        })()}
                      </td>
                      */}
                      <td className="num">
                        <div>₹{fee.fine.toLocaleString('en-IN')}</div>
                        {(() => {
                          if (Number(fee.fine) <= 0) return null;
                          const fineFee =
                            fee.feesList?.find(
                              (item: any) =>
                                (item.transactionType || '').toUpperCase() === 'FINE' &&
                                Number(item.amount || 0) > 0,
                            ) ||
                            fee.feesList?.find(
                              (item: any) => (item.transactionType || '').toUpperCase() === 'FINE',
                            );

                          // Fine Master holds a day of month. Derive the
                          // overdue count from that day in the fee's own
                          // billing month instead of stale fine-row text.
                          const college: any = fee.student?.college;
                          const collegeDueDate = college && typeof college === 'object' ? college.dueDate : null;
                          let overdueDays: number | null = getOverdueDays(collegeDueDate, {
                            billingMonth: fee.billingMonth,
                            feeDueDate: fee.dueDate,
                            billingCycle: college?.billingCycle,
                          });
                          if (overdueDays === null) {
                            const storedDays = fineFee?.description?.match(/(\d+)\s+days?\s+overdue/i)?.[1];
                            overdueDays = storedDays ? Number(storedDays) : null;
                          }
                          return overdueDays
                            ? <div className="fees-note fees-note--danger">{overdueDays} day{Number(overdueDays) === 1 ? '' : 's'} overdue</div>
                            : null;
                        })()}
                      </td>

                      <td className={`num fees-outstanding${outstandingColumnValue > 0 && fee.status !== 'COMPLETED' ? ' fees-outstanding--due' : ' fees-outstanding--clear'}`}>
                        <button
                          type="button"
                          onClick={() => openOutstandingModal(fee)}
                          className={`hostellers-outstanding-btn ${outstandingColumnValue > 0 && fee.status !== 'COMPLETED' ? 'is-due' : ''}`}
                          title={`Outstanding: ₹${outstandingColumnValue.toLocaleString('en-IN')} (Click to view details)`}
                        >
                          <span>₹{outstandingColumnValue.toLocaleString('en-IN')}</span>
                          <Eye size={12} />
                        </button>
                      </td>

                      {(() => {
                        const credit = roundMoney(Number(fee.student?.advanceRentBalance || 0));
                        const monthlyRent = roundMoney(Number(fee.student?.rent || fee.student?.room?.rent || 0));
                        let futureMonths = 0;
                        if (monthlyRent > 0 && fee.student?.rentPaidUntil) {
                          const paidUntilDate = new Date(fee.student.rentPaidUntil);
                          if (!Number.isNaN(paidUntilDate.getTime())) {
                            const { currentMonthStr } = getBillingMonths();
                            const [curY, curM] = currentMonthStr.split('-').map(Number);
                            const paidY = paidUntilDate.getFullYear();
                            const paidM = paidUntilDate.getMonth() + 1;
                            futureMonths = Math.max(0, (paidY - curY) * 12 + (paidM - curM));
                          }
                        }
                        const bal = roundMoney(futureMonths * monthlyRent + credit);
                        return (
                          <td
                            className="num"
                            style={{
                              fontWeight: bal > 0 ? 700 : 500,
                              color: bal > 0 ? '#0284c7' : '#64748b',
                            }}
                            title="Advance Rent Balance (remaining prepaid rent + advance credit for upcoming months)"
                          >
                            ₹{bal.toLocaleString('en-IN')}
                          </td>
                        );
                      })()}

                      <td className={`num fees-total${fee.displayStatus === 'Unpaid' ? ' fees-total--pending' : ''}`}>
                        {fee.isImportedAdvanceOnly ? '—' : `₹${Number(fee.displayPaid || 0).toLocaleString('en-IN')}`}
                      </td>

                      <td
                        className="fees-method"
                        title={
                          !fee.isImportedAdvanceOnly && fee.status === 'COMPLETED'
                            ? [
                              fee.paymentMode,
                              fee.feesList?.find((item: any) => item.razorpayOrderId)?.razorpayOrderId &&
                              `Order: ${fee.feesList.find((item: any) => item.razorpayOrderId).razorpayOrderId}`,
                              fee.feesList?.find((item: any) => item.razorpayPaymentId)?.razorpayPaymentId &&
                              `Payment: ${fee.feesList.find((item: any) => item.razorpayPaymentId).razorpayPaymentId}`,
                              fee.feesList?.find((item: any) => item.paymentMethod)?.paymentMethod &&
                              `Gateway method: ${fee.feesList.find((item: any) => item.paymentMethod).paymentMethod}`,
                            ]
                              .filter(Boolean)
                              .join(' | ')
                            : undefined
                        }
                      >
                        {!fee.isImportedAdvanceOnly && fee.status === 'COMPLETED' ? formatPaymentMode(fee.paymentMode) : '—'}
                      </td>
                      <td className="fees-status">
                        <span className={`ui-badge ${fee.displayStatus === 'Paid' ? 'ui-badge-green' : fee.displayStatus === 'Not Due' ? 'ui-badge-blue' : fee.displayStatus === 'Partial' ? 'ui-badge-warning' : 'ui-badge-red'}`}>
                          {fee.displayStatus}
                        </span>
                      </td>
                      <td className="fees-actions">
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px' }}>
                          {fee.displayStatus === 'Unpaid' ? (
                            <button
                              onClick={() => { setActiveFeeId(fee.id); setFeesToCollect(collectibleFeesForRow(fee)); }}
                              className="ui-btn ui-btn-icon"
                              style={{ background: '#2563eb', color: '#ffffff', borderColor: '#2563eb' }}
                              title="Pay Now"
                              aria-label={`Pay now for ${fee.student?.name || 'student'}`}
                            >
                              <Wallet size={15} />
                            </button>
                          ) : fee.displayStatus === 'Not Due' ? (
                            <span className="fees-note" title="This month's fees are billed in the next postpaid cycle">
                              Not due yet
                            </span>
                          ) : fee.isImportedAdvanceOnly ? (
                            <span className="fees-note" title="Advance rent imported without receipt details">
                              Imported advance
                            </span>
                          ) : (
                            <>
                              <button
                                onClick={() => { setActiveFeeId(fee.id); setSelectedReceipt(fee); }}
                                className="ui-btn ui-btn-icon"
                                style={{ background: '#D0EDFE', color: '#0369a1', borderColor: '#93c5fd' }}
                                title="View Receipt"
                                aria-label={`View receipt for ${fee.student?.name || 'student'}`}
                              >
                                <FileText size={15} />
                              </button>
                              {fee.student?.status !== 'Vacated' && (Number(fee.student?.rent || fee.student?.room?.rent || 0) > 0 || Number(fee.rent || 0) > 0) && (
                                <button
                                  onClick={() => {
                                    const student = fee.student;
                                    const { currentMonthStr } = getBillingMonths();
                                    let latestPaidYM = currentMonthStr;
                                    if (student?.rentPaidUntil) {
                                      const d = new Date(student.rentPaidUntil);
                                      if (!isNaN(d.getTime())) {
                                        const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                                        if (ym > latestPaidYM) latestPaidYM = ym;
                                      }
                                    }
                                    const [yStr, mStr] = latestPaidYM.split('-');
                                    const y = Number(yStr);
                                    const m = Number(mStr);
                                    const nextY = m === 12 ? y + 1 : y;
                                    const nextM = m === 12 ? 1 : m + 1;
                                    const nextUnpaidYM = `${nextY}-${String(nextM).padStart(2, '0')}`;
                                    const nextMonthLabel = formatBillingMonth(nextUnpaidYM) || nextUnpaidYM;
                                    let rentAmt = Number(student?.rent || student?.room?.rent || 0);
                                    if (rentAmt <= 0 && Number(fee.rent || 0) > 0) {
                                      const rentTx = fee.feesList?.find((x: any) => String(x.transactionType || '').toUpperCase().includes('RENT'));
                                      const mMatch = String(rentTx?.description || '').match(/Paid for (\d+) Months/i);
                                      const mCount = mMatch ? parseInt(mMatch[1], 10) : 1;
                                      rentAmt = mCount > 1 ? Math.round((Number(fee.rent) / mCount) * 100) / 100 : Number(fee.rent);
                                    }
                                    setFeesToCollect([
                                      {
                                        id: `__UPCOMING_RENT__${student.id}`,
                                        isUpcomingAdvanceRent: true,
                                        studentId: student.id,
                                        student,
                                        transactionType: 'RENT',
                                        amount: rentAmt,
                                        billingMonth: nextUnpaidYM,
                                        description: `Room Rent for ${nextMonthLabel}`,
                                        status: 'PENDING',
                                      },
                                    ]);
                                  }}
                                  className="ui-btn ui-btn-icon"
                                  style={{ background: '#6366f1', color: '#ffffff', borderColor: '#6366f1' }}
                                  title="Pay Upcoming Rent (Advance)"
                                  aria-label={`Pay upcoming rent for ${fee.student?.name || 'student'}`}
                                >
                                  <Wallet size={15} />
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  const student = fee.student;
                                  const feesList = Array.isArray(fee.feesList) && fee.feesList.length > 0 ? fee.feesList : [fee];
                                  const totalAmount = Number(fee.displayPaid ?? fee.totalAmount ?? fee.amount ?? 0);
                                  const invoiceNo = fee.invoiceNumber || (fee.invoiceFee ? formatInvoiceNumber(fee.invoiceFee) : undefined);
                                  const items = feesList.map((f: any) => ({
                                    description: f.type ? f.type.replace(/_/g, ' ') : 'Fee',
                                    type: f.type || 'FEE',
                                    amount: Number(f.amount || 0),
                                  }));
                                  const refNo = fee.razorpayPaymentId || fee.refNo || feesList.find((f: any) => f.razorpayPaymentId)?.razorpayPaymentId;
                                  const billingMonth = resolveFeeBillingMonth(feesList[0] || fee);

                                  void sendReceiptViaWhatsApp({
                                    studentName: student?.name,
                                    regNo: student?.manualRegsiName || student?.regNo,
                                    roomNo: student?.roomNo || student?.room?.roomNumber,
                                    phone: student?.mobileNo || student?.fatherMobileNo || student?.guardianMobileNo,
                                    invoiceNo,
                                    receiptDate: fee.paidDate ? new Date(fee.paidDate).toLocaleDateString('en-GB') : undefined,
                                    totalAmount,
                                    paymentMode: fee.paymentMode || feesList[0]?.paymentMode || 'CASH',
                                    refNo,
                                    billingMonth: billingMonth || undefined,
                                    pendingBalance: Number(fee.displayBalance || 0),
                                    items,
                                  });
                                }}
                                className="ui-btn ui-btn-icon"
                                style={{ background: '#25D366', color: 'white', border: 'none' }}
                                title="Send official PDF Receipt on WhatsApp"
                              >
                                <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor">
                                  <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z" />
                                </svg>
                              </button>
                            </>
                          )}
                          {isDeveloper && (
                            <button
                              className="ui-btn ui-btn-icon"
                              style={{ background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}
                              title="Move fee record to Trash"
                              aria-label={`Move fee records for ${fee.student?.name || 'student'} to Trash`}
                              onClick={() => void moveFeeToTrash(fee)}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 0 && (
          <div className="ui-pagination">
            <div className="ui-pagination-info">
              Showing {(page - 1) * limit + 1} to {Math.min(page * limit, displayFees.length)} of {displayFees.length} entries
            </div>
            <div className="ui-pagination-pages">
              <button
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={page === 1}
                className="ui-page-btn">
                Previous
              </button>
              <button className="ui-page-btn active">
                {page}
              </button>
              <button
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={page === totalPages || totalPages === 0}
                className="ui-page-btn">
                Next
              </button>
            </div>
          </div>
        )}

      </div>}

      {/* Import Preview Modal */}
      {importPreview && (
        <div className="ui-modal-overlay">
          <div className="ui-modal ui-modal-lg">
            <div className="ui-modal-head">
              <div>
                <div className="ui-modal-title">Import Fees from Excel</div>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>
                  {importTotalChanges} change{importTotalChanges === 1 ? '' : 's'} across{' '}
                  {(importPreview.changes || []).length} student
                  {(importPreview.changes || []).length === 1 ? '' : 's'}
                </p>
              </div>
              <button className="ui-modal-close" onClick={closeImportPreview} disabled={importBusy}>
                <X size={18} />
              </button>
            </div>

            <div className="ui-modal-body">
              <div className="ui-alert ui-alert-info">
                Only current unpaid dues can be edited. Leave a cell blank to keep
                it unchanged, or enter 0 to clear that fee. Paid receipts, historical
                outstanding balances and the read-only columns stay unchanged.
              </div>

              {importPreview.parse && (
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  {importPreview.parse.skippedPaid > 0 && (
                    <span>{importPreview.parse.skippedPaid} paid/receipt row(s) skipped. </span>
                  )}
                  {importPreview.parse.skippedOutstanding > 0 && (
                    <span>{importPreview.parse.skippedOutstanding} outstanding row(s) skipped. </span>
                  )}
                  {importPreview.parse.skippedBlank > 0 && (
                    <span>{importPreview.parse.skippedBlank} blank row(s) skipped.</span>
                  )}
                </div>
              )}

              {(importPreview.changes || []).length > 0 && (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Fee Changes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(importPreview.changes || []).map((change: any) => (
                        <tr key={change.studentKey}>
                          <td style={{ verticalAlign: 'top' }}>
                            <div style={{ fontWeight: 600 }}>{change.studentName}</div>
                            <div style={{ fontSize: '12px', color: '#64748b' }}>
                              {change.studentKey}
                              {change.roomNo ? ` • Room ${change.roomNo}` : ''}
                            </div>
                          </td>
                          <td>
                            <div className="ui-stack" style={{ gap: '4px' }}>
                              {(change.items || []).map((item: any) => (
                                <div
                                  key={item.category}
                                  style={{ display: 'flex', justifyContent: 'space-between', gap: '16px' }}
                                >
                                  <span style={{ color: '#475569' }}>{item.label}</span>
                                  <span style={{ fontWeight: 600 }}>
                                    ₹{Number(item.from).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                    {' → '}
                                    <span style={{ color: item.delta > 0 ? '#dc2626' : '#16a34a' }}>
                                      ₹{Number(item.to).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                    </span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(importPreview.errors || []).length > 0 && (
                <div className="ui-alert ui-alert-warning">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>{(importPreview.errors || []).length} row(s) will be skipped</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                      {(importPreview.errors || []).slice(0, 10).map((rowError: any, index: number) => (
                        <li key={index}>
                          {rowError.studentKey ? `${rowError.studentKey}: ` : ''}
                          {rowError.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="ui-modal-foot">
              <button className="ui-btn ui-btn-secondary" onClick={closeImportPreview} disabled={importBusy}>
                Cancel
              </button>
              <button
                className="ui-btn ui-btn-primary"
                onClick={handleApplyImport}
                disabled={importBusy || (importPreview.changes || []).length === 0}
              >
                <CheckCircle2 size={16} /> {importBusy ? 'Applying…' : 'Apply Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Result Modal */}
      {importResult && (
        <div className="ui-modal-overlay">
          <div className="ui-modal ui-modal-lg">
            <div className="ui-modal-head">
              <div>
                <div className="ui-modal-title">Import Complete</div>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#64748b' }}>
                  Fees updated for {importResult.updated} student
                  {importResult.updated === 1 ? '' : 's'}
                  {(importResult.errors || []).length > 0
                    ? ` · ${(importResult.errors || []).length} row(s) skipped`
                    : ''}
                </p>
              </div>
              <button className="ui-modal-close" onClick={closeImportResult}>
                <X size={18} />
              </button>
            </div>

            <div className="ui-modal-body">
              <div className="ui-alert ui-alert-info">
                <CheckCircle2 size={16} />
                <div>
                  The fees list has been refreshed with the new amounts. Download
                  the updated Excel to keep a record of exactly whose fees changed
                  and the before / after values.
                </div>
              </div>

              {(importResult.changes || []).length > 0 && (
                <div className="ui-table-wrap">
                  <table className="ui-table">
                    <thead>
                      <tr>
                        <th>Student</th>
                        <th>Fee Changes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(importResult.changes || []).map((change: any) => (
                        <tr key={change.studentKey}>
                          <td style={{ verticalAlign: 'top' }}>
                            <div style={{ fontWeight: 600 }}>{change.studentName}</div>
                            <div style={{ fontSize: '12px', color: '#64748b' }}>
                              {change.studentKey}
                              {change.roomNo ? `  Room ${change.roomNo}` : ''}
                            </div>
                          </td>
                          <td>
                            <div className="ui-stack" style={{ gap: '4px' }}>
                              {(change.items || []).map((item: any) => (
                                <div
                                  key={item.category}
                                  style={{ display: 'flex', justifyContent: 'space-between', gap: '16px' }}
                                >
                                  <span style={{ color: '#475569' }}>{item.label}</span>
                                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    <span style={{ color: '#94a3b8', textDecoration: 'line-through' }}>
                                      ₹{Number(item.from || 0).toLocaleString('en-IN')}
                                    </span>{' '}
                                    <span style={{ color: '#64748b' }}>→</span>{' '}
                                    <span style={{ fontWeight: 600, color: '#0f172a' }}>
                                      ₹{Number(item.to || 0).toLocaleString('en-IN')}
                                    </span>
                                  </span>
                                </div>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(importResult.errors || []).length > 0 && (
                <div className="ui-alert ui-alert-warning">
                  <AlertTriangle size={16} />
                  <div>
                    <strong>{(importResult.errors || []).length} row(s) were skipped</strong>
                    <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>
                      {(importResult.errors || []).slice(0, 10).map((rowError: any, index: number) => (
                        <li key={index}>
                          {rowError.studentKey ? `${rowError.studentKey}: ` : ''}
                          {rowError.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            <div className="ui-modal-foot">
              <button className="ui-btn ui-btn-secondary" onClick={closeImportResult}>
                Close
              </button>
              <button
                className="ui-btn ui-btn-success"
                onClick={handleDownloadUpdatedExcel}
                disabled={(importResult.changes || []).length === 0}
              >
                <FileSpreadsheet size={16} /> Download Updated Excel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Modal */}
      {selectedReceipt && (
        <ReceiptModal fee={selectedReceipt} onClose={() => { setSelectedReceipt(null); setActiveFeeId(null); }} />
      )}

      {/* Collect Payment Modal */}
      {(feeToCollect || feesToCollect.length > 0) && (
        <CollectPaymentModal
          fee={feeToCollect}
          fees={feesToCollect}
          outstandingPaid={modalOutstandingPaid}
          allowPaymentDate
          onClose={closePaymentModal}
          onSuccess={(paidItems, paymentMode) => {
            closePaymentModal();
            fetchFees();
            if (paidItems?.length) {
              const firstPaidItem = paidItems[0];
              setSelectedReceipt({
                isGrouped: true,
                id: `paid-${firstPaidItem.id}`,
                student: firstPaidItem.student,
                feesList: paidItems,
                totalAmount: paidItems.reduce(
                  (total: number, item: any) => total + (Number(item.amount) || 0),
                  0,
                ),
                paymentMode: paymentMode || firstPaidItem.paymentMode,
                paidDate: firstPaidItem.paidDate,
                createdAt: firstPaidItem.createdAt,
                status: 'COMPLETED',
              });
            }
          }}
        />
      )}

      {/* Block & Room-wise Fees Report PDF Modal */}
      {showRoomPdfModal && (
        <RoomFeesReportModal
          isOpen={showRoomPdfModal}
          onClose={() => setShowRoomPdfModal(false)}
          fees={fees}
          rooms={allRoomsData}
          billingMonthFilter={billingMonthFilter.value}
        />
      )}

      {/* Outstanding Fee Details Modal */}
      {outstandingModalData && (
        <div className="ui-modal-overlay" onClick={() => setOutstandingModalData(null)}>
          <div className="ui-modal ui-modal-sm hostellers-outstanding-modal" onClick={(e) => e.stopPropagation()}>
            <div className="ui-modal-head">
              <div>
                <h3 className="ui-modal-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Wallet size={17} color="#d97706" /> Outstanding Fee Details
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                  {outstandingModalData.studentName} ({outstandingModalData.studentId}) • Room {outstandingModalData.roomNo}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOutstandingModalData(null)}
                className="ui-modal-close"
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>

            <div className="ui-modal-body" style={{ gap: '14px' }}>
              <div className="hostellers-out-summary">
                <div className="hostellers-out-stat">
                  <div className="hostellers-out-stat-label">Current Pending</div>
                  <div
                    className="hostellers-out-stat-val"
                    style={{ color: outstandingModalData.currentPendingAmount > 0 ? '#0284c7' : '#16a34a' }}
                  >
                    ₹{Number(outstandingModalData.currentPendingAmount || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                {outstandingModalData.previousMonthAmount > 0.005 && (
                  <div className="hostellers-out-stat">
                    <div className="hostellers-out-stat-label">Previous Month Unpaid</div>
                    <div
                      className="hostellers-out-stat-val"
                      style={{ color: '#ea580c' }}
                    >
                      ₹{Number(outstandingModalData.previousMonthAmount || 0).toLocaleString('en-IN')}
                    </div>
                  </div>
                )}
                <div className="hostellers-out-stat">
                  <div className="hostellers-out-stat-label">Old Outstanding</div>
                  <div
                    className="hostellers-out-stat-val"
                    style={{ color: outstandingModalData.outstandingRemaining > 0 ? '#d97706' : '#16a34a' }}
                  >
                    ₹{Number(outstandingModalData.outstandingRemaining || 0).toLocaleString('en-IN')}
                  </div>
                </div>
                <div className="hostellers-out-stat is-total">
                  <div className="hostellers-out-stat-label">Total Outstanding</div>
                  <div
                    className="hostellers-out-stat-val"
                    style={{ color: outstandingModalData.pendingFeesAmount > 0 ? '#dc2626' : '#16a34a' }}
                  >
                    ₹{Number(outstandingModalData.pendingFeesAmount || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              {outstandingModalData.pendingFeesAmount <= 0.005 ? (
                <div
                  style={{
                    textAlign: 'center',
                    padding: '18px 12px',
                    background: '#f0fdf4',
                    border: '1px solid #bbf7d0',
                    borderRadius: '8px',
                    color: '#15803d',
                    fontSize: '13px',
                    fontWeight: 600,
                  }}
                >
                  All dues are cleared. No outstanding fees pending.
                </div>
              ) : (
                <div className="hostellers-out-list">
                  {outstandingModalData.currentPendingItems?.map((item: any) => {
                    const m = resolveFeeBillingMonth(item);
                    const monthLabel = m ? formatBillingMonthShort(m) : 'Current';
                    return (
                      <div key={item.id} className="hostellers-out-item">
                        <div className="hostellers-out-item-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className="hostellers-out-item-title" style={{ marginBottom: 0 }}>
                            {getSimpleFeeName(item)}
                          </span>
                          <span className="ui-badge ui-badge-blue">{monthLabel}</span>
                        </div>
                        <div className="hostellers-out-item-amt">
                          ₹{Number(item.amount || 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                    );
                  })}

                  {outstandingModalData.previousMonthItems?.map((item: any) => {
                    const m = resolveFeeBillingMonth(item);
                    const monthLabel = m ? formatBillingMonthShort(m) : 'Previous';
                    return (
                      <div key={item.id} className="hostellers-out-item">
                        <div className="hostellers-out-item-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className="hostellers-out-item-title" style={{ marginBottom: 0 }}>
                            {getSimpleFeeName(item)}
                          </span>
                          <span className="ui-badge ui-badge-red">{monthLabel} · Unpaid</span>
                        </div>
                        <div className="hostellers-out-item-amt" style={{ color: '#ea580c' }}>
                          ₹{Number(item.amount || 0).toLocaleString('en-IN')}
                        </div>
                      </div>
                    );
                  })}

                  {outstandingModalData.outstandingRemaining > 0.005 && (
                    <div className="hostellers-out-item">
                      <div className="hostellers-out-item-left" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span className="hostellers-out-item-title" style={{ marginBottom: 0 }}>
                          Old Outstanding
                        </span>
                        <span className="ui-badge ui-badge-warning">Previous Due</span>
                      </div>
                      <div className="hostellers-out-item-amt is-amber">
                        ₹{Number(outstandingModalData.outstandingRemaining || 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="ui-modal-footer">
              <button
                type="button"
                onClick={() => setOutstandingModalData(null)}
                className="ui-btn ui-btn-secondary ui-btn-sm"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const sid = outstandingModalData.studentId;
                  setOutstandingModalData(null);
                  navigate(`/hostellers/profile/${sid}?tab=fees`);
                }}
                className="ui-btn ui-btn-outline-primary ui-btn-sm"
              >
                View Profile
              </button>
              {outstandingModalData.pendingFeesAmount > 0 && outstandingModalData.fee?.displayStatus === 'Unpaid' && (
                <button
                  type="button"
                  onClick={() => {
                    const targetFee = outstandingModalData.fee;
                    setOutstandingModalData(null);
                    setActiveFeeId(targetFee.id);
                    setFeesToCollect(collectibleFeesForRow(targetFee));
                  }}
                  className="ui-btn ui-btn-primary ui-btn-sm"
                >
                  <Wallet size={14} /> Pay Now
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Fees;
