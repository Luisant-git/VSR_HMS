import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { UserMinus, AlertCircle, CheckCircle2, IndianRupee, FileText } from 'lucide-react';
import { PageHeader } from '../components/PageHeader';
import { LoadingBlock } from '../components/LoadingSpinner';
import { StudentAPI } from '../api/student.api';
import { FeesAPI } from '../api/fees.api';
import { VacatedAPI } from '../api/clearance.api';
import { calculatePendingDues } from '../utils/outstanding';
import { toast } from 'react-toastify';

const Vacated = () => {
  const navigate = useNavigate();
  const { id: studentId } = useParams();

  const [student, setStudent] = useState<any>(null);
  const [pendingDues, setPendingDues] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const [reason, setReason] = useState('Completed Course / Graduated');
  const [refundAmount, setRefundAmount] = useState('');
  const [refundMode, setRefundMode] = useState('No Refund Applicable');
  const [remarks, setRemarks] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);

  useEffect(() => {
    if (studentId) {
      setError(null);
      StudentAPI.findOne(studentId).then(data => {
        setStudent(data);
        FeesAPI.findByStudent(data.id).then(fees => {
          const safeFees = Array.isArray(fees) ? fees : (fees as any).data || [];
          setPendingDues(calculatePendingDues(safeFees));
        });
      }).catch(() => {
        setError('Failed to load student details');
      });
    }
  }, [studentId]);

  if (error) {
    return <div className="ui-page"><div className="ui-empty ui-empty--danger">{error}</div></div>;
  }

  if (!student) {
    return <div className="ui-page"><LoadingBlock text="Loading student data..." /></div>;
  }

  const advanceHeld = student.advance || 0;
  const parsedRefundAmount =
    refundMode === 'No Refund Applicable'
      ? 0
      : Math.max(0, parseFloat(refundAmount || '0') || 0);

  const processVacate = async () => {
    setIsProcessing(true);
    setShowConfirmModal(false);
    try {
      await VacatedAPI.create({
        studentId: student.id,
        reason,
        deductions: 0,
        netRefund: parsedRefundAmount,
        ...(parsedRefundAmount > 0 ? { refundMode } : {}),
        remarks
      });
      toast.success('Student vacated successfully.');
      navigate('/hostellers');
    } catch (e: any) {
      toast.error(e.response?.data?.message || 'Failed to vacate student');
      setIsProcessing(false);
    }
  };

  return (
    <>
      <div className="ui-page">
        <PageHeader
          title="Vacate Student"
          subtitle="Settle accounts, process security deposit refund, and automatically free room occupancy"
          icon={<UserMinus size={24} color="#fff" />} iconBg="linear-gradient(135deg, #84cc16 0%, #65a30d 100%)"
        />

        <div className="ui-split">
          {/* Left Column */}
          <div className="ui-split-main">

            {/* Section 1: Student Details */}
            <div className="ui-card">
              <div className="ui-card-head">
                <h3 className="ui-card-title clear-section-title">
                  <UserMinus size={18} color="var(--accent)" /> Vacate Student: {student.name}
                </h3>
              </div>
              <div className="ui-card-body">
                <div className="ui-grid-2">
                  <div className="clear-field">
                    <label className="clear-field-label">Student ID &amp; Name</label>
                    <div className="clear-field-value">{student.name} ({student.manualRegsiName || student.regNo})</div>
                  </div>
                  <div className="clear-field">
                    <label className="clear-field-label">Current Room (To be liberated)</label>
                    <div className="clear-field-value clear-field-value--danger">Room {student.roomNo || 'N/A'}</div>
                  </div>
                  <div className="clear-field">
                    <label className="clear-field-label">Course / Dept</label>
                    <div className="clear-field-value clear-field-value--muted">{student.college?.name || student.college || 'N/A'}</div>
                  </div>
                  <div className="clear-field">
                    <label className="clear-field-label">Hostel Admission Date</label>
                    <div className="clear-field-value clear-field-value--muted">{new Date(student.createdAt).toLocaleDateString('en-GB')}</div>
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Discontinuation Form */}
            <div className="ui-card">
              <div className="ui-card-head">
                <h3 className="ui-card-title clear-section-title">
                  <FileText size={18} color="var(--accent)" /> Exit Details
                </h3>
              </div>
              <div className="ui-card-body">
                <div className="clear-form">
                  <div>
                    <label className="clear-form-label">Vacate / Exit Reason *</label>
                    <select value={reason} onChange={e => setReason(e.target.value)} className="ui-select">
                      <option>Completed Course / Graduated</option>
                      <option>Transferred to another college</option>
                      <option>Personal / Medical reasons</option>
                      <option>Disciplinary Action</option>
                      <option>Other</option>
                    </select>
                  </div>

                  <div>
                    <label className="clear-form-label">Exit / Vacate Remarks</label>
                    <textarea
                      value={remarks}
                      onChange={e => setRemarks(e.target.value)}
                      placeholder="Keys returned, cupboards verified, mess no-due certificate received..."
                      className="ui-textarea"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Financial Audit */}
          <div className="ui-split-side">
            <div className="ui-card">
              <div className="ui-card-head">
                <h3 className="ui-card-title clear-section-title">
                  <IndianRupee size={18} color="#059669" /> Financial Audit &amp; Deposit Settlement
                </h3>
              </div>
              <div className="ui-card-body">
                <div className="clear-form">
                  <div className="ui-summary-row">
                    <span className="clear-summary-label">Advance Deposit Held</span>
                    <span className="ui-summary-value clear-money--success">₹{advanceHeld.toFixed(2)}</span>
                  </div>

                  <div className="ui-summary-row ui-summary-row--danger">
                    <span className="clear-summary-label">Pending Unpaid Dues</span>
                    <span className="ui-summary-value clear-money--danger">₹{pendingDues.toFixed(2)}</span>
                  </div>

                  <div>
                    <label className="clear-form-label">Refund Amount (₹)</label>
                    <input
                      type="number"
                      min="0"
                      value={refundAmount}
                      onChange={e => {
                        const val = e.target.value;
                        setRefundAmount(val);
                        if ((parseFloat(val || '0') || 0) > 0 && refundMode === 'No Refund Applicable') {
                          setRefundMode('UPI / GPay / PhonePe');
                        } else if ((parseFloat(val || '0') || 0) <= 0) {
                          setRefundMode('No Refund Applicable');
                        }
                      }}
                      placeholder="0.00 (leave 0 if no refund)"
                      className="ui-input"
                    />
                    <div className="ui-hint">Enter the refunded amount if any refund is given to the student.</div>
                  </div>

                  <div>
                    <label className="clear-form-label">Refund Mode for Net Balance</label>
                    <select
                      value={refundMode}
                      onChange={e => setRefundMode(e.target.value)}
                      className="ui-select"
                    >
                      <option>UPI / GPay / PhonePe</option>
                      <option>Cash</option>
                      <option>Bank Transfer / NEFT</option>
                      <option>No Refund Applicable</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            <div className="ui-alert ui-alert-warning">
              <AlertCircle size={20} />
              <div>
                <strong>Important:</strong> Clicking confirm will immediately mark the student as Vacated, settle their dues, and free up room occupancy in <strong>Room {student.roomNo || 'N/A'}</strong> so it becomes available for new admissions.
              </div>
            </div>

            {/* Actions */}
            <div className="clear-actions">
              <button onClick={() => navigate(-1)} className="ui-btn ui-btn-secondary">Cancel</button>
              <button disabled={isProcessing} onClick={() => setShowConfirmModal(true)} className="ui-btn ui-btn-danger">
                <CheckCircle2 size={18} /> {isProcessing ? 'Processing...' : 'Confirm Vacate'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div className="ui-modal-overlay">
          <div className="ui-modal ui-modal--sm">
            <div className="ui-modal-head">
              <div className="clear-confirm-head">
                <div className="clear-confirm-icon">
                  <AlertCircle size={24} />
                </div>
                <h3 className="ui-modal-title">Confirm Vacate</h3>
              </div>
            </div>

            <div className="ui-modal-body">
              <p className="clear-confirm-text">
                Are you sure you want to vacate <strong>{student.name}</strong>?
                This action cannot be undone and will immediately unassign their room.
              </p>
            </div>

            <div className="ui-modal-foot">
              <button onClick={() => setShowConfirmModal(false)} className="ui-btn ui-btn-secondary">
                Cancel
              </button>
              <button onClick={processVacate} className="ui-btn ui-btn-danger">
                <CheckCircle2 size={16} /> Yes, Confirm
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Vacated;
