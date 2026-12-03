import { useEffect, useState } from 'react';
import { Activity, ChevronLeft, ChevronRight, RefreshCw, Search, ShieldCheck, X } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { DeveloperAPI } from '../api/developer.api';

type RazorpayLog = {
  id: string;
  createdAt: string;
  amount: number;
  currency: string;
  status: string;
  paymentStatus: string | null;
  orderId: string | null;
  paymentId: string | null;
  paymentMethod: string | null;
  student: {
    id: string;
    name: string;
    regNo: string;
    mobileNo: string | null;
    emailId: string | null;
    roomNo: string | null;
  };
};

type RazorpayLogResponse = {
  items: RazorpayLog[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
};

const STATUS_FILTERS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'CREATED', label: 'Created' },
  { value: 'CAPTURED', label: 'Captured' },
  { value: 'REFUNDED', label: 'Refunded' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'TIMED_OUT', label: 'Payment timed out' },
];

const statusLabel = (status: string) =>
  status === 'TIMED_OUT'
    ? 'Payment timed out'
    : status.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());

const statusColor = (status: string) => {
  if (status === 'CAPTURED') return { background: '#dcfce7', color: '#166534' };
  if (status === 'FAILED' || status === 'TIMED_OUT') return { background: '#fee2e2', color: '#991b1b' };
  if (status === 'REFUNDED' || status === 'REFUND_REQUIRED') return { background: '#fef3c7', color: '#92400e' };
  return { background: '#dbeafe', color: '#1e40af' };
};

const formatDate = (value: string) =>
  new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));

const formatMoney = (value: number, currency: string) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(value);

export default function RazorpayLogs() {
  const [status, setStatus] = useState('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [debouncedStudentSearch, setDebouncedStudentSearch] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RazorpayLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedStudentSearch(studentSearch.trim()), 300);
    return () => window.clearTimeout(timeout);
  }, [studentSearch]);

  useEffect(() => {
    let active = true;
    DeveloperAPI.razorpayLogs({
      status,
      fromDate,
      toDate,
      studentSearch: debouncedStudentSearch,
      page,
      limit: 20,
    })
      .then((result: RazorpayLogResponse) => {
        if (active) setData(result);
      })
      .catch((requestError: Error) => {
        if (active) setError(requestError.message || 'Failed to load Razorpay payment logs');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [status, fromDate, toDate, debouncedStudentSearch, page, reloadKey]);

  const startRequest = () => {
    setLoading(true);
    setError('');
  };
  const updateStatus = (value: string) => {
    if (value === status) return;
    startRequest();
    setStatus(value);
    setPage(1);
  };
  const updateFromDate = (value: string) => {
    if (value === fromDate) return;
    startRequest();
    setFromDate(value);
    setPage(1);
  };
  const updateToDate = (value: string) => {
    if (value === toDate) return;
    startRequest();
    setToDate(value);
    setPage(1);
  };
  const updateStudentSearch = (value: string) => {
    if (value === studentSearch) return;
    startRequest();
    setStudentSearch(value);
    setPage(1);
  };
  const goToPage = (nextPage: number) => {
    if (nextPage < 1 || nextPage > (data?.totalPages ?? 0) || nextPage === page) return;
    startRequest();
    setPage(nextPage);
  };

  return (
    <div style={{ padding: 0 }}>
      <PageHeader
        title="Razorpay Payment Logs"
        subtitle="Developer view of online payment attempts and their current status"
        icon={<Activity size={24} color="#fff" />}
        iconBg="linear-gradient(135deg, #1e293b 0%, #0f172a 100%)"
      />

      <div style={{ padding: 24 }}>
        <section style={{ padding: 18, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 14, marginBottom: 18 }}>
            <label style={{ display: 'grid', gap: 6, color: '#475569', fontSize: 13, fontWeight: 600 }}>
              Status
              <select
                value={status}
                onChange={(event) => updateStatus(event.target.value)}
                style={inputStyle}
              >
                {STATUS_FILTERS.map((option) => (
                  <option key={option.value} value={option.value}>{option.label}</option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6, color: '#475569', fontSize: 13, fontWeight: 600 }}>
              From date
              <input type="date" value={fromDate} onChange={(event) => updateFromDate(event.target.value)} style={inputStyle} />
            </label>
            <label style={{ display: 'grid', gap: 6, color: '#475569', fontSize: 13, fontWeight: 600 }}>
              To date
              <input type="date" value={toDate} onChange={(event) => updateToDate(event.target.value)} style={inputStyle} />
            </label>
            <div className="ui-search">
              <Search size={16} />
              <input
                type="search"
                value={studentSearch}
                onChange={(event) => updateStudentSearch(event.target.value)}
                placeholder="Search student name, reg. no., phone or email..."
                aria-label="Search student by name, registration number, phone or email"
              />
              {studentSearch && (
                <button
                  type="button"
                  onClick={() => updateStudentSearch('')}
                  aria-label="Clear student search"
                  className="ui-search-clear"
                >
                  <X size={16} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                startRequest();
                setReloadKey((value) => value + 1);
              }}
              disabled={loading}
              style={refreshButtonStyle}
            >
              <RefreshCw size={15} /> Refresh
            </button>
            <div style={{ marginLeft: 'auto', color: '#64748b', fontSize: 13 }}>
              {data?.total ?? 0} payment log{data?.total === 1 ? '' : 's'}
            </div>
          </div>

          {error && (
            <div role="alert" style={{ padding: 12, marginBottom: 14, color: '#991b1b', background: '#fee2e2', borderRadius: 8 }}>
              {error}
            </div>
          )}

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', minWidth: 1050, borderCollapse: 'collapse', textAlign: 'left' }}>
              <thead>
                <tr style={{ background: '#f8fafc', color: '#475569', fontSize: 12, textTransform: 'uppercase' }}>
                  {['Created on', 'Status', 'Amount', 'Student details', 'Order ID', 'Payment ID', 'Method'].map((heading) => (
                    <th key={heading} style={cellHeaderStyle}>{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={7} style={emptyCellStyle}>Loading payment logs…</td></tr>
                ) : data?.items.length ? data.items.map((row) => (
                  <tr key={row.id} style={{ borderTop: '1px solid #e2e8f0', color: '#1e293b', fontSize: 13 }}>
                    <td style={cellStyle}>{formatDate(row.createdAt)}</td>
                    <td style={cellStyle}>
                      <span style={{ ...statusColor(row.status), padding: '4px 9px', borderRadius: 999, fontSize: 12, fontWeight: 700, whiteSpace: 'nowrap' }}>
                        {statusLabel(row.status)}
                      </span>
                      {row.paymentStatus && row.status !== row.paymentStatus && (
                        <div style={{ marginTop: 5, color: '#64748b', fontSize: 11 }}>{row.paymentStatus}</div>
                      )}
                    </td>
                    <td style={{ ...cellStyle, fontWeight: 700, whiteSpace: 'nowrap' }}>{formatMoney(row.amount, row.currency)}</td>
                    <td style={cellStyle}>
                      <div style={{ fontWeight: 600 }}>{row.student.name}</div>
                      <div style={mutedTextStyle}>{row.student.regNo}{row.student.roomNo ? ` · Room ${row.student.roomNo}` : ''}</div>
                      {row.student.mobileNo && <div style={mutedTextStyle}>{row.student.mobileNo}</div>}
                      {row.student.emailId && <div style={mutedTextStyle}>{row.student.emailId}</div>}
                    </td>
                    <td style={idCellStyle}>{row.orderId || '—'}</td>
                    <td style={idCellStyle}>{row.paymentId || '—'}</td>
                    <td style={cellStyle}>{row.paymentMethod || '—'}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={7} style={emptyCellStyle}>No Razorpay payment logs match these filters.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 16 }}>
            <div style={{ color: '#64748b', fontSize: 13 }}>
              Page {data?.page ?? page} of {Math.max(data?.totalPages ?? 0, 1)}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                onClick={() => goToPage(page - 1)}
                disabled={loading || page <= 1}
                style={paginationButtonStyle}
              >
                <ChevronLeft size={16} /> Previous
              </button>
              <button
                type="button"
                onClick={() => goToPage(page + 1)}
                disabled={loading || page >= (data?.totalPages ?? 0)}
                style={paginationButtonStyle}
              >
                Next <ChevronRight size={16} />
              </button>
            </div>
          </div>
        </section>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, marginTop: 12, color: '#64748b', fontSize: 12 }}>
          <ShieldCheck size={14} /> Visible to developer accounts only. Timed-out status is inferred for stale, unfinished attempts.
        </div>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  minWidth: 170,
  padding: '9px 10px',
  border: '1px solid #cbd5e1',
  borderRadius: 7,
  background: '#fff',
  color: '#0f172a',
};

const refreshButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 7,
  padding: '9px 12px',
  border: '1px solid #cbd5e1',
  borderRadius: 7,
  background: '#fff',
  color: '#334155',
  cursor: 'pointer',
};

const cellHeaderStyle: React.CSSProperties = { padding: '11px 12px', fontWeight: 700, whiteSpace: 'nowrap' };
const cellStyle: React.CSSProperties = { padding: '12px', verticalAlign: 'top' };
const idCellStyle: React.CSSProperties = {
  ...cellStyle,
  maxWidth: 190,
  fontFamily: 'monospace',
  fontSize: 12,
  overflowWrap: 'anywhere',
};
const mutedTextStyle: React.CSSProperties = { marginTop: 3, color: '#64748b', fontSize: 12 };
const emptyCellStyle: React.CSSProperties = { padding: 36, textAlign: 'center', color: '#64748b' };
const paginationButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  padding: '8px 10px',
  border: '1px solid #cbd5e1',
  borderRadius: 7,
  background: '#fff',
  color: '#334155',
  cursor: 'pointer',
};
