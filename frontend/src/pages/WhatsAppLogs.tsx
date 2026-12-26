import { useEffect, useMemo, useState } from 'react';
import { MessageSquare, RefreshCw, Search, X, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'react-toastify';
import { PageHeader } from '../components/PageHeader';
import { LoadingRow } from '../components/LoadingSpinner';
import { getWhatsAppLogs, type WhatsAppLogRecord } from '../api/whatsapp.api';

export default function WhatsAppLogs() {
  const [logs, setLogs] = useState<WhatsAppLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'SENT' | 'FAILED'>('ALL');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [selectedMessage, setSelectedMessage] = useState<WhatsAppLogRecord | null>(null);

  const fetchLogs = async () => {
    setLoading(true);
    try {
      const data = await getWhatsAppLogs({
        status: statusFilter,
        search: search.trim() || undefined,
        fromDate: fromDate || undefined,
        toDate: toDate || undefined,
        limit: 500,
      });
      setLogs(Array.isArray(data) ? data : []);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to load WhatsApp logs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchLogs();
  }, [statusFilter, fromDate, toDate]);

  const counts = useMemo(() => {
    let sent = 0;
    let failed = 0;
    for (const row of logs) {
      if (row.status === 'SENT') sent += 1;
      else if (row.status === 'FAILED') failed += 1;
    }
    return { total: logs.length, sent, failed };
  }, [logs]);

  const hasFilters = statusFilter !== 'ALL' || search.trim() !== '' || fromDate !== '' || toDate !== '';

  return (
    <div className="ui-page">
      <PageHeader
        title="WhatsApp Logs"
        subtitle="Track sent and failed WhatsApp fee reminder messages"
        icon={<MessageSquare size={22} color="#fff" />}
        rightContent={
          <button
            type="button"
            className="ui-btn ui-btn-soft ui-btn-sm"
            onClick={() => void fetchLogs()}
            disabled={loading}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        }
      />

      <div className="ui-stat-grid" style={{ marginBottom: '20px' }}>
        <div
          className="ui-card ui-stat"
          style={{
            cursor: 'pointer',
            borderColor: statusFilter === 'ALL' ? '#3b82f6' : undefined,
          }}
          onClick={() => setStatusFilter('ALL')}
          title="Show all WhatsApp messages"
        >
          <div className="ui-stat-icon is-info">
            <MessageSquare size={22} />
          </div>
          <div>
            <div className="ui-stat-label">Total Messages</div>
            <div className="ui-stat-value">{counts.total}</div>
            <div className="ui-stat-sub">All logged reminders</div>
          </div>
        </div>

        <div
          className="ui-card ui-stat"
          style={{
            cursor: 'pointer',
            borderColor: statusFilter === 'SENT' ? '#16a34a' : undefined,
          }}
          onClick={() => setStatusFilter((prev) => (prev === 'SENT' ? 'ALL' : 'SENT'))}
          title="Click to filter Sent messages"
        >
          <div className="ui-stat-icon ui-stat-icon--green">
            <CheckCircle2 size={22} />
          </div>
          <div>
            <div className="ui-stat-label">Sent</div>
            <div className="ui-stat-value" style={{ color: '#16a34a' }}>{counts.sent}</div>
            <div className="ui-stat-sub">Delivered on WhatsApp</div>
          </div>
        </div>

        <div
          className="ui-card ui-stat"
          style={{
            cursor: 'pointer',
            borderColor: statusFilter === 'FAILED' ? '#dc2626' : undefined,
          }}
          onClick={() => setStatusFilter((prev) => (prev === 'FAILED' ? 'ALL' : 'FAILED'))}
          title="Click to filter Failed messages"
        >
          <div className="ui-stat-icon ui-stat-icon--red">
            <XCircle size={22} />
          </div>
          <div>
            <div className="ui-stat-label">Failed</div>
            <div className="ui-stat-value" style={{ color: '#dc2626' }}>{counts.failed}</div>
            <div className="ui-stat-sub">Not delivered / invalid number</div>
          </div>
        </div>
      </div>

      <div className="ui-toolbar" style={{ marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
        <div className="ui-search" style={{ minWidth: '240px', flex: '1 1 240px', maxWidth: '340px' }}>
          <Search size={15} />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void fetchLogs();
            }}
            placeholder="Search name, reg no, phone..."
            className="ui-input"
          />
        </div>

        <select
          className="ui-input ui-input--inline"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'SENT' | 'FAILED')}
        >
          <option value="ALL">All Status</option>
          <option value="SENT">Sent</option>
          <option value="FAILED">Failed</option>
        </select>

        <div className="ui-field-inline">
          <span className="ui-field-label">From</span>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="ui-input ui-input--inline"
          />
        </div>

        <div className="ui-field-inline">
          <span className="ui-field-label">To</span>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="ui-input ui-input--inline"
          />
        </div>

        <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => void fetchLogs()}>
          Search
        </button>

        {hasFilters && (
          <button
            type="button"
            className="ui-btn ui-btn-soft ui-btn-sm"
            onClick={() => {
              setStatusFilter('ALL');
              setSearch('');
              setFromDate('');
              setToDate('');
            }}
          >
            <X size={14} /> Clear
          </button>
        )}
      </div>

      <div className="ui-table-wrap">
        <div className="ui-table-scroll">
          <table className="ui-table">
            <thead>
              <tr>
                <th>Date &amp; Time</th>
                <th>Student Name &amp; Reg. No</th>
                <th>Phone</th>
                <th>Category</th>
                <th>Status</th>
                <th>Message</th>
                <th>Error</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <LoadingRow colSpan={7} />
              ) : logs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="ui-empty">No WhatsApp logs found.</td>
                </tr>
              ) : (
                logs.map((row) => (
                  <tr key={row.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {new Date(row.createdAt).toLocaleString('en-GB', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{row.studentName || '—'}</div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{row.regNo || '—'}</div>
                    </td>
                    <td>{row.phone}</td>
                    <td>
                      <span className="ui-badge ui-badge-blue">
                        {String(row.category || 'FEE_REMINDER').replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td>
                      {row.status === 'SENT' ? (
                        <span
                          className="ui-badge ui-badge-green"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <CheckCircle2 size={12} /> SENT
                        </span>
                      ) : (
                        <span
                          className="ui-badge ui-badge-red"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                        >
                          <XCircle size={12} /> FAILED
                        </span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="ui-btn ui-btn-soft ui-btn-sm"
                        onClick={() => setSelectedMessage(row)}
                      >
                        View Message
                      </button>
                    </td>
                    <td style={{ color: '#dc2626', fontSize: '12px' }}>
                      {row.errorMessage || '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedMessage && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.5)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: '16px',
          }}
          onClick={() => setSelectedMessage(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: '12px',
              maxWidth: '520px',
              width: '100%',
              padding: '20px',
              boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.15)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px' }}>
                  {selectedMessage.studentName || 'Student'} {selectedMessage.regNo ? `(${selectedMessage.regNo})` : ''}
                </h3>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  {selectedMessage.phone} · {selectedMessage.status}
                </div>
              </div>
              <button
                type="button"
                className="ui-btn ui-btn-soft ui-btn-sm"
                onClick={() => setSelectedMessage(null)}
              >
                <X size={14} />
              </button>
            </div>
            <pre
              style={{
                whiteSpace: 'pre-wrap',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '8px',
                padding: '12px',
                fontSize: '13px',
                margin: 0,
                maxHeight: '320px',
                overflow: 'auto',
              }}
            >
              {selectedMessage.message}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
