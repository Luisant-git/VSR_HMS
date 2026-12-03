import React, { useState, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CheckCircle, Wallet, IdCard, Building, GraduationCap, Phone, AlertCircle } from 'lucide-react';
import { StudentAPI } from '../api/student.api';
import { FeesAPI } from '../api/fees.api';
import { setDocumentTitle } from '../utils/documentTitle';
import { BRAND_NAME } from '../utils/branding';
import {
  clearStudentPortalPaymentReturn,
  STUDENT_PORTAL_PAYMENT_RETURN_MOBILE_KEY,
  STUDENT_PORTAL_PAYMENT_RETURN_ORDER_KEY,
} from '../utils/studentPortalPayment';
import { CollectPaymentModal } from '../components/CollectPaymentModal';
import { FeeGenerationNotice } from '../components/FeeGenerationNotice';
import { ReceiptModal } from '../components/ReceiptModal';
import PortalTopBar from '../components/PortalTopBar';
import PortalFooter from '../components/PortalFooter';
import {
  buildOutstandingSummary,
  calculatePendingDues,
  isCurrentCycleFee,
  roundMoney,
} from '../utils/outstanding';
import { formatBillingMonth, getBillingMonths } from '../utils/billingCycle';

export default function StudentPortal() {
  const location = useLocation();
  const fromPolicy =
    new URLSearchParams(location.search).get('fromPolicy') === '1' ||
    sessionStorage.getItem('student_portal_return_from_policy') === '1';
  const [mobileNo, setMobileNo] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpNotice, setOtpNotice] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [student, setStudent] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [feesToPay, setFeesToPay] = useState<any[]>([]);
  const [receiptToShow, setReceiptToShow] = useState<any>(null);
  const [error, setError] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [unconfirmedPaymentOrderId, setUnconfirmedPaymentOrderId] = useState<string | null>(null);
  const [paymentCheckRequired, setPaymentCheckRequired] = useState(false);
  const [paymentStatusNotice, setPaymentStatusNotice] = useState('');
  const [checkingPaymentStatus, setCheckingPaymentStatus] = useState(false);
  const checkPreviousPaymentRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    setDocumentTitle(BRAND_NAME);
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!unconfirmedPaymentOrderId) return;
    const timer = setTimeout(() => {
      void checkPreviousPaymentRef.current?.();
    }, 2 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [unconfirmedPaymentOrderId]);

  const showPaymentReceipt = (
    payments: any[],
    studentData: any,
    paymentMode = 'RAZORPAY',
  ) => {
    const paidItems = payments.map((item: any) => ({
      ...item,
      student: item.student || studentData,
    }));
    setReceiptToShow({
      isGrouped: true,
      feesList: paidItems,
      student: studentData,
      totalAmount: paidItems.reduce(
        (total: number, item: any) => total + (Number(item.amount) || 0),
        0,
      ),
      paymentMode,
      paidDate:
        paidItems[0]?.paidDate ||
        paidItems[0]?.createdAt ||
        new Date().toISOString(),
    });
  };

  const loadStudent = async (searchMobile: string, openPaymentModal = true) => {
    setLoading(true);
    try {
      let data = await StudentAPI.findByMobile(searchMobile);
      if (!data) {
        setError("No student registered with this mobile number. Please check the number and try again.");
        setStudent(null);
        sessionStorage.removeItem('student_portal_mobile');
      } else if (data.status === 'Vacated') {
        // Inactive students must not be able to open the payment portal.
        setError('This student account is inactive. Please contact the hostel office for assistance.');
        setStudent(null);
        setFeesToPay([]);
        sessionStorage.removeItem('student_portal_mobile');
      } else {
        let paymentNeedsCheck = false;
        const orderStorageKey = `razorpay_pending_order_${data.id}`;
        const returningOrderId =
          localStorage.getItem(STUDENT_PORTAL_PAYMENT_RETURN_ORDER_KEY) ||
          sessionStorage.getItem(orderStorageKey);
        try {
          const result = await FeesAPI.reconcileRecentRazorpayStudentOrders({
            studentId: data.id,
          });
          if (result.paymentApplied) {
            data = await StudentAPI.findByMobile(searchMobile);
          }
          let recoveredPayments: any[] = [];
          let recoveredPaymentFound = false;
          if (returningOrderId) {
            try {
              const orderResult = await FeesAPI.reconcileRazorpayOrder({
                orderId: returningOrderId,
              });
              if (
                orderResult.status === 'PAID' ||
                orderResult.payments?.length > 0
              ) {
                recoveredPayments = orderResult.payments || [];
                recoveredPaymentFound = true;
                data = await StudentAPI.findByMobile(searchMobile);
                sessionStorage.removeItem(orderStorageKey);
                clearStudentPortalPaymentReturn();
                setPaymentStatusNotice('Payment received successfully. Your receipt is ready to download.');
                setUnconfirmedPaymentOrderId(null);
                setPaymentCheckRequired(false);
              } else if (orderResult.paymentStatus === 'failed' || orderResult.paymentStatus === 'abandoned') {
                sessionStorage.removeItem(orderStorageKey);
                clearStudentPortalPaymentReturn();
              }
            } catch {
              // Stale order ID from another environment or already removed
              sessionStorage.removeItem(orderStorageKey);
              clearStudentPortalPaymentReturn();
            }
          }
          if (recoveredPayments.length > 0) {
            showPaymentReceipt(recoveredPayments, data);
          }
          if (result.refundRequired) {
            setUnconfirmedPaymentOrderId(result.pendingOrderId || null);
            setPaymentCheckRequired(true);
            paymentNeedsCheck = true;
            setPaymentStatusNotice(
              'A captured payment needs hostel-office reconciliation. Do not pay again; contact the hostel office.',
            );
          } else if (result.paymentApplied && result.pendingOrderId) {
            sessionStorage.setItem(orderStorageKey, result.pendingOrderId);
            setUnconfirmedPaymentOrderId(result.pendingOrderId);
            setPaymentCheckRequired(true);
            paymentNeedsCheck = true;
            setPaymentStatusNotice(
              'Your captured payment was verified and applied. Another checkout is still being confirmed; do not pay again until it is checked.',
            );
          } else if (result.pendingOrderId) {
            sessionStorage.setItem(orderStorageKey, result.pendingOrderId);
            setUnconfirmedPaymentOrderId(result.pendingOrderId);
            setPaymentCheckRequired(true);
            paymentNeedsCheck = true;
            setPaymentStatusNotice(
              'Please wait up to 2 minutes while we check your payment status. You can try again if Razorpay confirms it was not completed.',
            );
          } else {
            sessionStorage.removeItem(orderStorageKey);
            setUnconfirmedPaymentOrderId(null);
            setPaymentCheckRequired(false);
            setPaymentStatusNotice(
              recoveredPaymentFound
                ? 'Payment received successfully. Your receipt is ready to download.'
                : result.paymentApplied
                  ? 'Your online payment was verified.'
                  : '',
            );
          }
        } catch {
          paymentNeedsCheck = true;
          setUnconfirmedPaymentOrderId(
            sessionStorage.getItem(orderStorageKey),
          );
          setPaymentCheckRequired(true);
          setPaymentStatusNotice(
            'We could not confirm your recent payment status. Do not pay again until it is checked below.',
          );
        }
        if (!paymentNeedsCheck) {
          setUnconfirmedPaymentOrderId(null);
        }
        if (data.transactions) {
          data.transactions.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        }
        setStudent(data);
        sessionStorage.setItem('student_portal_mobile', searchMobile);
        // Only open the payment modal when there is an actual balance. Fully
        // settled outstanding invoices remain PENDING on purpose (their
        // original amounts are preserved), so net them with confirmed payments.
        const pendingDues = calculatePendingDues(
          data.transactions || [],
          data.college?.billingCycle,
        );
        if (pendingDues > 0.005 && openPaymentModal && !paymentNeedsCheck) {
          const currentFees = (data.transactions || []).filter((fee: any) =>
            isCurrentCycleFee(fee, data.college?.billingCycle),
          );
          const historicalOutstanding = buildOutstandingSummary(
            data.transactions || [],
          );
          const pending = [
            ...currentFees,
            ...(historicalOutstanding.remaining > 0.005
              ? historicalOutstanding.invoices
              : []),
          ];
          setFeesToPay(pending.map((p: any) => ({ ...p, student: data })));
        } else {
          setFeesToPay([]);
        }
      }
    } catch (err: any) {
      setError(err.message || "Failed to find student");
    }
    setLoading(false);
  };

  useEffect(() => {
    const savedMobile =
      sessionStorage.getItem('student_portal_mobile') ||
      localStorage.getItem(STUDENT_PORTAL_PAYMENT_RETURN_MOBILE_KEY);
    if (savedMobile) {
      setMobileNo(savedMobile);
      // Returning from a policy page should restore the student details but
      // must not pop the payment modal automatically.
      loadStudent(savedMobile, !fromPolicy);
    }
  }, []);

  const handleSendOtp = async (cleanMobile: string) => {
    setLoading(true);
    setError('');
    setOtpNotice('');
    try {
      const res = await StudentAPI.sendPortalOtp(cleanMobile);
      setOtpSent(true);
      setOtp('');
      setResendCooldown(30);
      setOtpNotice(res?.message || 'OTP sent to your registered WhatsApp number.');
    } catch (err: any) {
      setError(err.message || 'Failed to send WhatsApp OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    // A deliberate search from the portal is a fresh visit, so future
    // restores may show the payment modal again.
    sessionStorage.removeItem('student_portal_return_from_policy');

    if (!agreedToTerms) {
      setError('Please accept the Terms and Conditions to continue.');
      return;
    }

    const cleanMobile = mobileNo.trim().replace(/\D/g, '');
    if (cleanMobile.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (!otpSent) {
      await handleSendOtp(cleanMobile);
      return;
    }

    const cleanOtp = otp.trim();
    if (!/^\d{4}$/.test(cleanOtp)) {
      setError('Please enter the 4-digit OTP sent to your WhatsApp.');
      return;
    }

    setLoading(true);
    try {
      await StudentAPI.verifyPortalOtp(cleanMobile, cleanOtp);
      setOtp('');
      setOtpSent(false);
      setOtpNotice('');
      setResendCooldown(0);
      await loadStudent(cleanMobile);
    } catch (err: any) {
      setError(err.message || 'Invalid OTP. Please try again.');
      setLoading(false);
    }
  };

  const handlePaymentSuccess = (paidItems?: any[], paymentMode?: string) => {
    setFeesToPay([]);
    // Update the local student object to reflect completed fees. Outstanding
    // payments are new ledger rows (the original invoices stay untouched), so
    // append them instead of only replacing existing rows.
    if (student && paidItems) {
      sessionStorage.removeItem(`razorpay_pending_order_${student.id}`);
      clearStudentPortalPaymentReturn();
      setUnconfirmedPaymentOrderId(null);
      setPaymentCheckRequired(false);
      setPaymentStatusNotice('Payment received successfully. Your receipt is ready to download.');
      const updatedTransactions = [...(student.transactions || [])];
      paidItems.forEach((paidItem: any) => {
        const index = updatedTransactions.findIndex((t: any) => t.id === paidItem.id);
        if (index >= 0) updatedTransactions[index] = paidItem;
        else updatedTransactions.push(paidItem);
      });
      setStudent({ ...student, transactions: updatedTransactions });

      // Generate a grouped fee object to show the receipt immediately
      const totalAmount = paidItems.reduce(
        (acc, curr) => acc + (Number(curr.amount) || 0),
        0,
      );
      const groupedFee = {
        isGrouped: true,
        feesList: paidItems,
        student: student,
        totalAmount,
        paymentMode: paymentMode || 'ONLINE',
        paidDate: new Date().toISOString()
      };
      setReceiptToShow(groupedFee);
    }
  };

  const checkPreviousPayment = async () => {
    if (!student) return;
    setCheckingPaymentStatus(true);
    try {
      const result = await FeesAPI.reconcileRecentRazorpayStudentOrders({
        studentId: student.id,
      });
      const returnOrderId =
        localStorage.getItem(STUDENT_PORTAL_PAYMENT_RETURN_ORDER_KEY) ||
        sessionStorage.getItem(`razorpay_pending_order_${student.id}`);
      let recoveredPaymentFound = false;
      if (returnOrderId) {
        try {
          const orderResult = await FeesAPI.reconcileRazorpayOrder({
            orderId: returnOrderId,
          });
          if (
            orderResult.status === 'PAID' ||
            orderResult.payments?.length > 0
          ) {
            const paidItems = orderResult.payments || [];
            const refreshedStudent = await StudentAPI.findByMobile(student.mobileNo);
            if (refreshedStudent) {
              setStudent(refreshedStudent);
              showPaymentReceipt(paidItems, refreshedStudent);
            }
            sessionStorage.removeItem(`razorpay_pending_order_${student.id}`);
            clearStudentPortalPaymentReturn();
            recoveredPaymentFound = true;
          } else if (orderResult.paymentStatus === 'failed' || orderResult.paymentStatus === 'abandoned') {
            sessionStorage.removeItem(`razorpay_pending_order_${student.id}`);
            clearStudentPortalPaymentReturn();
          }
        } catch {
          sessionStorage.removeItem(`razorpay_pending_order_${student.id}`);
          clearStudentPortalPaymentReturn();
        }
      }
      if (result.paymentApplied) {
        const refreshedStudent = await StudentAPI.findByMobile(student.mobileNo);
        if (refreshedStudent) setStudent(refreshedStudent);
      }
      if (result.refundRequired) {
        setUnconfirmedPaymentOrderId(result.pendingOrderId || null);
        setPaymentCheckRequired(true);
        setPaymentStatusNotice(
          'A captured payment needs hostel-office reconciliation. Do not pay again; contact the hostel office.',
        );
      } else if (result.paymentApplied && result.pendingOrderId) {
        sessionStorage.setItem(
          `razorpay_pending_order_${student.id}`,
          result.pendingOrderId,
        );
        setUnconfirmedPaymentOrderId(result.pendingOrderId);
        setPaymentCheckRequired(true);
        setPaymentStatusNotice(
          'Your captured payment was verified and applied. Another checkout is still being confirmed; do not pay again until it is checked.',
        );
      } else if (result.pendingOrderId) {
        sessionStorage.setItem(
          `razorpay_pending_order_${student.id}`,
          result.pendingOrderId,
        );
        setUnconfirmedPaymentOrderId(result.pendingOrderId);
        setPaymentCheckRequired(true);
        setPaymentStatusNotice(
          'Please wait up to 2 minutes while we check your payment status. You can try again if Razorpay confirms it was not completed.',
        );
      } else {
        sessionStorage.removeItem(
          `razorpay_pending_order_${student.id}`,
        );
        setUnconfirmedPaymentOrderId(null);
        setPaymentCheckRequired(false);
        setPaymentStatusNotice(
          recoveredPaymentFound
            ? 'Payment received successfully. Your receipt is ready to download.'
            : result.paymentApplied
              ? 'Your online payment was verified.'
              : 'No successful payment was found. You can try paying again.',
        );
      }
    } catch (statusError: any) {
      setPaymentCheckRequired(true);
      setPaymentStatusNotice(
        `Could not check payment status: ${statusError.message || 'try again shortly'}. Do not pay again yet.`,
      );
    } finally {
      setCheckingPaymentStatus(false);
    }
  };
  checkPreviousPaymentRef.current = checkPreviousPayment;


  // Current-month dues and the net historical outstanding (original invoices
  // minus confirmed OUTSTANDING_PAYMENT rows). Original invoices are never
  // edited, so they must not be added at full value.
  const transactions = student?.transactions || [];
  const outstandingSummary = buildOutstandingSummary(transactions);
  const currentPendingFees = transactions.filter((fee: any) =>
    isCurrentCycleFee(fee, student?.college?.billingCycle),
  );
  const currentPendingAmount = currentPendingFees.reduce(
    (sum: number, fee: any) => sum + (Number(fee.amount) || 0),
    0,
  );
  const totalPendingAmount = roundMoney(
    currentPendingAmount + outstandingSummary.remaining,
  );
  const pendingInvoiceCount =
    currentPendingFees.length + (outstandingSummary.remaining > 0.005 ? 1 : 0);
  const pendingFeesToPay = [
    ...currentPendingFees,
    ...(outstandingSummary.remaining > 0.005 ? outstandingSummary.invoices : []),
  ].map((fee: any) => ({ ...fee, student }));

  const studentInitials = (student?.name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part: string) => part.charAt(0).toUpperCase())
    .join('');

  if (!student) {
    return (
      <div className="portal-login-shell" style={{ height: '100vh', width: '100%', overflowY: 'auto', boxSizing: 'border-box', background: '#f8fafc', fontFamily: '"Inter", sans-serif', padding: '24px 20px' }}>
        <style>
          {`
            @media (max-width: 640px) {
              .portal-login-shell { padding: 16px 14px !important; }
              .portal-login-shell-inner { padding: 14px !important; border-radius: 20px !important; min-height: calc(100vh - 32px) !important; }
              .portal-login-body { padding: 4px 0 18px !important; }
              .portal-footer { margin: 24px -14px -14px !important; padding: 24px 20px !important; border-radius: 0 0 19px 19px !important; box-shadow: none !important; }
              .login-card { padding: 24px !important; }
            }
          `}
        </style>
        <div
          className="portal-login-shell-inner"
          style={{
            maxWidth: '860px',
            margin: '0 auto',
            minHeight: 'calc(100vh - 48px)',
            display: 'flex',
            flexDirection: 'column',
            background: 'linear-gradient(180deg, #ffffff 0%, #fbfdff 100%)',
            border: '1px solid #dbeafe',
            borderRadius: '28px',
            padding: '22px',
            boxShadow: '0 24px 60px -45px rgba(30, 64, 175, 0.35)',
            boxSizing: 'border-box',
          }}
        >
          <PortalTopBar flush />
          <div className="portal-login-body" style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px 0 26px' }}>
            <div className="login-card" style={{ background: 'white', width: '100%', maxWidth: '440px', padding: '32px', borderRadius: '22px', boxShadow: '0 20px 40px -15px rgba(0,0,0,0.08)', border: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: '16px' }}>
              <div style={{ width: '56px', height: '56px', background: '#eff6ff', borderRadius: '14px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6' }}>
                <Wallet size={28} />
              </div>
            </div>

            <div style={{ textAlign: 'center', marginBottom: '24px' }}>
              <h1 style={{ fontSize: '22px', fontWeight: 900, color: '#1e3a8a', margin: '0 0 6px 0', letterSpacing: '0.2px', lineHeight: 1.25 }}>{BRAND_NAME}</h1>
              <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#0f172a', margin: '0 0 6px 0', letterSpacing: '-0.3px' }}>Student Payment Portal</h2>
              <p style={{ color: '#64748b', margin: 0, fontSize: '14px' }}>Pay your hostel fees securely.</p>
            </div>

            <form onSubmit={handleSearch} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ color: '#334155', fontSize: '14px', fontWeight: 600 }}>Registered Mobile Number</label>
                  {otpSent && (
                    <button
                      type="button"
                      onClick={() => {
                        setOtpSent(false);
                        setOtp('');
                        setOtpNotice('');
                        setError('');
                      }}
                      style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: '12px', fontWeight: 600, cursor: 'pointer', padding: 0 }}
                    >
                      Change Number
                    </button>
                  )}
                </div>
                <div style={{ position: 'relative' }}>
                  <Phone size={20} color="#94a3b8" style={{ position: 'absolute', left: '16px', top: '50%', transform: 'translateY(-50%)' }} />
                  <input
                    type="text"
                    value={mobileNo}
                    disabled={otpSent}
                    onChange={(e) => setMobileNo(e.target.value)}
                    placeholder="e.g. 9876543210"
                    style={{
                      width: '100%', padding: '14px 16px 14px 48px', borderRadius: '12px', border: '2px solid #e2e8f0', fontSize: '16px', outline: 'none', transition: 'all 0.2s ease', background: otpSent ? '#f1f5f9' : '#f8fafc', color: otpSent ? '#64748b' : '#1e293b', boxSizing: 'border-box'
                    }}
                    onFocus={(e) => { if (!otpSent) { e.target.style.borderColor = '#3b82f6'; e.target.style.background = 'white'; e.target.style.boxShadow = '0 0 0 4px rgba(59, 130, 246, 0.1)'; } }}
                    onBlur={(e) => { if (!otpSent) { e.target.style.borderColor = '#e2e8f0'; e.target.style.background = '#f8fafc'; e.target.style.boxShadow = 'none'; } }}
                  />
                </div>
              </div>

              {otpSent && (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <label style={{ color: '#334155', fontSize: '14px', fontWeight: 600 }}>WhatsApp OTP</label>
                    <button
                      type="button"
                      disabled={resendCooldown > 0 || loading}
                      onClick={() => handleSendOtp(mobileNo.trim().replace(/\D/g, ''))}
                      style={{
                        background: 'none',
                        border: 'none',
                        color: resendCooldown > 0 ? '#94a3b8' : '#2563eb',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: resendCooldown > 0 ? 'not-allowed' : 'pointer',
                        padding: 0,
                      }}
                    >
                      {resendCooldown > 0 ? `Resend OTP (${resendCooldown}s)` : 'Resend OTP'}
                    </button>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'center', gap: '12px' }}>
                    {[0, 1, 2, 3].map((idx) => {
                      const digit = otp[idx] || '';
                      return (
                        <input
                          key={idx}
                          ref={(el) => { otpInputRefs.current[idx] = el; }}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          aria-label={`OTP digit ${idx + 1}`}
                          onChange={(e) => {
                            const val = e.target.value.replace(/\D/g, '');
                            if (!val) {
                              const next = otp.split('');
                              next[idx] = '';
                              setOtp(next.join(''));
                              return;
                            }
                            const char = val.slice(-1);
                            const next = [0, 1, 2, 3].map((i) => otp[i] || '');
                            next[idx] = char;
                            setOtp(next.join(''));
                            if (idx < 3) {
                              otpInputRefs.current[idx + 1]?.focus();
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Backspace' && !digit && idx > 0) {
                              otpInputRefs.current[idx - 1]?.focus();
                            }
                          }}
                          onPaste={(e) => {
                            const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
                            if (pasted) {
                              e.preventDefault();
                              setOtp(pasted);
                              const focusIdx = Math.min(pasted.length, 4) - 1;
                              if (focusIdx >= 0) otpInputRefs.current[focusIdx]?.focus();
                            }
                          }}
                          style={{
                            width: '56px',
                            height: '56px',
                            textAlign: 'center',
                            borderRadius: '12px',
                            border: '2px solid #e2e8f0',
                            fontSize: '22px',
                            fontWeight: 700,
                            outline: 'none',
                            transition: 'all 0.2s ease',
                            background: '#f8fafc',
                            color: '#1e293b',
                            boxSizing: 'border-box',
                          }}
                          onFocus={(e) => {
                            e.target.style.borderColor = '#3b82f6';
                            e.target.style.background = 'white';
                            e.target.style.boxShadow = '0 0 0 4px rgba(59, 130, 246, 0.1)';
                            e.target.select();
                          }}
                          onBlur={(e) => {
                            e.target.style.borderColor = '#e2e8f0';
                            e.target.style.background = '#f8fafc';
                            e.target.style.boxShadow = 'none';
                          }}
                        />
                      );
                    })}
                  </div>
                  {otpNotice && (
                    <div style={{ marginTop: '6px', fontSize: '12.5px', color: '#15803d', fontWeight: 500 }}>
                      {otpNotice}
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                <input
                  id="portal-terms"
                  type="checkbox"
                  checked={agreedToTerms}
                  onChange={(e) => {
                    setAgreedToTerms(e.target.checked);
                    if (e.target.checked) setError('');
                  }}
                  style={{ width: '17px', height: '17px', accentColor: '#2563eb', flexShrink: 0, cursor: 'pointer' }}
                />
                <label htmlFor="portal-terms" style={{ color: '#475569', fontSize: '13px', cursor: 'pointer' }}>I agree to the</label>
                <Link to="/terms-and-conditions" style={{ color: '#2563eb', fontSize: '13px', fontWeight: 600, textDecoration: 'underline' }}>Terms &amp; Conditions</Link>
              </div>

              {error && (
                <div style={{ padding: '12px 16px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '12px', color: '#ef4444', fontSize: '14px', display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <AlertCircle size={20} style={{ flexShrink: 0 }} /> <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  background: '#2563eb', color: 'white', padding: '14px', borderRadius: '12px', border: 'none', fontSize: '16px', fontWeight: 600, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1, marginTop: '4px', transition: 'all 0.2s ease', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px'
                }}
                onMouseOver={(e) => { if (!loading) { e.currentTarget.style.background = '#1d4ed8'; e.currentTarget.style.transform = 'translateY(-2px)'; e.currentTarget.style.boxShadow = '0 10px 25px -5px rgba(37, 99, 235, 0.4)'; } }}
                onMouseOut={(e) => { if (!loading) { e.currentTarget.style.background = '#2563eb'; e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = 'none'; } }}
              >
                {loading
                  ? (otpSent ? 'Verifying OTP...' : 'Sending OTP...')
                  : (otpSent ? 'Verify OTP & Continue →' : 'Send OTP on WhatsApp →')}
              </button>
            </form>
          </div>
        </div>
        <PortalFooter />
        </div>
      </div>
    );
  }

  return (
    <div className="portal-container" style={{ height: '100vh', overflowY: 'auto', background: '#f8fafc', padding: '40px 20px', fontFamily: '"Inter", sans-serif' }}>
      <style>
        {`
          @media (max-width: 640px) {
            .profile-card { flex-direction: column !important; align-items: flex-start !important; gap: 15px; }
            .profile-main { align-items: flex-start !important; gap: 12px !important; }
            .profile-avatar { width: 56px !important; height: 56px !important; font-size: 17px !important; }
            .profile-details { flex-direction: column !important; gap: 8px !important; }
            .pending-block { flex-direction: column !important; align-items: flex-start !important; gap: 15px; }
            .pending-block button { width: 100%; justify-content: center; }
            .history-table { display: none !important; }
            .history-cards { display: flex !important; flex-direction: column; gap: 12px; max-height: 400px; overflow-y: auto; padding-right: 5px; -webkit-overflow-scrolling: touch; }
            .portal-title { font-size: 24px !important; }
            .portal-subtitle { font-size: 14px !important; }
            .login-card { padding: 24px !important; }
            .portal-container { padding: 20px 15px !important; }
            .student-header-box { flex-direction: column; text-align: center; }
            .portal-topbar { padding: 8px 10px !important; border-radius: 14px !important; gap: 8px !important; }
            .portal-topbar-brand { font-size: 11px !important; }
            .portal-topbar-back { width: 30px !important; height: 30px !important; }
            .portal-footer { margin: 24px -14px -14px !important; padding: 24px 20px !important; border-radius: 0 0 19px 19px !important; box-shadow: none !important; }
            .portal-shell { padding: 14px !important; border-radius: 20px !important; }
          }
          .history-cards { display: none; }
          .history-cards::-webkit-scrollbar { width: 4px; }
          .history-cards::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 4px; }
        `}
      </style>
      <div className="portal-shell" style={{ maxWidth: '860px', margin: '0 auto', background: 'linear-gradient(180deg, #ffffff 0%, #fbfdff 100%)', border: '1px solid #dbeafe', borderRadius: '28px', padding: '22px', boxShadow: '0 24px 60px -45px rgba(30, 64, 175, 0.35)', boxSizing: 'border-box' }}>
        <PortalTopBar
          studentName={student.name}
          studentRegNo={student.manualRegsiName || student.regNo}
          onBack={() => {
            setStudent(null);
            setMobileNo('');
            setOtp('');
            setOtpSent(false);
            setOtpNotice('');
            setResendCooldown(0);
            setAgreedToTerms(false);
            setError('');
            setFeesToPay([]);
            setReceiptToShow(null);
            sessionStorage.removeItem('student_portal_mobile');
          }}
        />

        <div>
          {/* Profile Card */}
          <div className="profile-card" style={{ background: 'white', borderRadius: '16px', padding: '30px', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', marginBottom: '30px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <div className="profile-main" style={{ display: 'flex', alignItems: 'center', gap: '16px', minWidth: 0 }}>
              <div className="profile-avatar" style={{ position: 'relative', width: '68px', height: '68px', borderRadius: '50%', overflow: 'hidden', flexShrink: 0, background: 'linear-gradient(135deg, #eff6ff, #dbeafe)', border: '2px solid #e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#2563eb', fontSize: '20px', fontWeight: 800, letterSpacing: '0.5px', boxShadow: '0 4px 10px -4px rgba(37, 99, 235, 0.35)' }}>
                {studentInitials || <IdCard size={24} />}
                {student.photoUrl && (
                  <img
                    src={student.photoUrl}
                    alt={student.name}
                    onError={(e) => { e.currentTarget.style.display = 'none'; }}
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: 'top center' }}
                  />
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <h2 style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', margin: '0 0 8px 0' }}>{student.name}</h2>
                <div className="profile-details" style={{ display: 'flex', gap: '20px', color: '#475569', fontSize: '14px' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><IdCard size={16} color="#94a3b8" /><strong style={{ color: '#1e293b' }}>Reg No:</strong> {student.manualRegsiName || student.regNo}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><Building size={16} color="#94a3b8" /><strong style={{ color: '#1e293b' }}>Room:</strong> {student.roomNo || 'N/A'}</span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: '6px' }}><GraduationCap size={16} color="#94a3b8" /><strong style={{ color: '#1e293b' }}>College:</strong> {student.college?.name || 'N/A'}</span>
                </div>
              </div>
            </div>
            <div style={{ background: '#dcfce7', color: '#166534', padding: '6px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px' }}>
              <CheckCircle size={14} /> Active Resident
            </div>
          </div>

          {/* Room & Accommodation */}
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1e293b', marginBottom: '16px' }}>Room & Accommodation</h3>
          <div style={{ background: 'white', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', marginBottom: '30px', padding: '24px' }}>
            <div className="room-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '20px' }}>
              <style>{`
                  @media (max-width: 640px) {
                    .room-grid { grid-template-columns: 1fr 1fr !important; }
                  }
                `}</style>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: 600, textTransform: 'uppercase' }}>Room Type</div>
                <div style={{ fontSize: '15px', color: '#0f172a', fontWeight: 700 }}>{student.room?.type || 'N/A'}</div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: 600, textTransform: 'uppercase' }}>Block / Room No</div>
                <div style={{ fontSize: '15px', color: '#0f172a', fontWeight: 700 }}>{student.room ? `Block ${student.room.block} - Room ${student.room.id ? student.room.id.replace(/^[a-zA-Z\s_-]+/, '') : ''}` : 'N/A'}</div>
              </div>
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: 600, textTransform: 'uppercase' }}>Monthly Rent</div>
                <div style={{ fontSize: '15px', color: '#0f172a', fontWeight: 700 }}>
                  ₹{((student.rent && student.rent > 0) ? student.rent : (student.room?.rent || 0)).toLocaleString('en-IN')}
                </div>
              </div>
              {/*
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: 600, textTransform: 'uppercase' }}>Monthly Mess Fee</div>
                <div style={{ fontSize: '15px', color: '#0f172a', fontWeight: 700 }}>
                  ₹{(() => {
                    const tList = student.transactions?.filter((f: any) => f.transactionType === 'MESS') || [];
                    if (tList.length === 0) return (student.room?.messFee || 0).toLocaleString('en-IN');
                    tList.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
                    for (const t of tList) {
                      const match = t.description?.match(/@ ₹([0-9,.]+)\/month/);
                      if (match) return match[1];
                      const match2 = t.description?.match(/Paid for (\d+) Months/);
                      if (match2) {
                        const months = parseInt(match2[1], 10);
                        if (months > 0) return (t.amount / months).toLocaleString('en-IN');
                      }
                      return t.amount?.toLocaleString('en-IN') || 0;
                    }
                    return (student.room?.messFee || 0).toLocaleString('en-IN');
                  })()}
                </div>
              </div>
              */}
              <div>
                <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: 600, textTransform: 'uppercase' }}>Food Type</div>
                <div style={{ fontSize: '15px', color: '#0f172a', fontWeight: 700 }}>{student.foodType || 'N/A'}</div>
              </div>
            </div>
          </div>

          {/* Pending Fees */}
          <FeeGenerationNotice billingCycle={student.college?.billingCycle} compact />
          <h3 style={{ fontSize: '18px', fontWeight: 700, color: '#1e293b', marginBottom: '16px' }}>Pending Fees</h3>
          {paymentStatusNotice && (
            <div
              role="status"
              style={{
                background: unconfirmedPaymentOrderId
                  ? '#fff7ed'
                  : paymentStatusNotice.startsWith('Payment received')
                    ? '#f0fdf4'
                    : '#eff6ff',
                color: unconfirmedPaymentOrderId
                  ? '#9a3412'
                  : paymentStatusNotice.startsWith('Payment received')
                    ? '#166534'
                    : '#1e40af',
                border: `1px solid ${
                  unconfirmedPaymentOrderId
                    ? '#fed7aa'
                    : paymentStatusNotice.startsWith('Payment received')
                      ? '#bbf7d0'
                      : '#bfdbfe'
                }`,
                borderRadius: '10px',
                padding: '12px 16px',
                marginBottom: '16px',
                fontSize: '14px',
              }}
            >
              {paymentStatusNotice}
            </div>
          )}
          {totalPendingAmount > 0.005 ? (
            <div style={{ background: 'white', borderRadius: '16px', overflow: 'hidden', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', marginBottom: '40px', padding: '30px' }}>
              <div className="pending-block" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h4 style={{ fontSize: '18px', fontWeight: 800, color: '#dc2626', margin: '0 0 8px 0' }}>{pendingInvoiceCount} Pending Invoice(s)</h4>
                  <div style={{ color: '#64748b', fontSize: '14px' }}>
                    You have outstanding dues totaling <strong style={{ color: '#0f172a' }}>₹{totalPendingAmount.toLocaleString('en-IN')}</strong>. Please clear them to avoid late fines.
                  </div>
                </div>
                {paymentCheckRequired ? (
                  <button
                    onClick={checkPreviousPayment}
                    disabled={checkingPaymentStatus}
                    style={{ background: checkingPaymentStatus ? '#94a3b8' : '#d97706', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '8px', fontSize: '15px', fontWeight: 600, cursor: checkingPaymentStatus ? 'wait' : 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
                  >
                    {checkingPaymentStatus ? 'Checking Payment...' : 'Check Payment Status'}
                  </button>
                ) : (
                  <button
                    onClick={() => setFeesToPay(pendingFeesToPay)}
                    style={{ background: '#2563eb', color: 'white', border: 'none', padding: '12px 24px', borderRadius: '8px', fontSize: '15px', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 6px -1px rgba(37,99,235,0.2)' }}
                  >
                    <Wallet size={18} /> Pay All Dues Now
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div style={{ background: 'white', borderRadius: '16px', padding: '40px', textAlign: 'center', color: '#64748b', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.05)', marginBottom: '40px' }}>
              <CheckCircle size={40} color="#10b981" style={{ margin: '0 auto 12px' }} />
              <div style={{ fontSize: '16px', fontWeight: 600, color: '#1e293b', marginBottom: '4px' }}>You're all caught up!</div>
              <div style={{ fontSize: '14px', marginBottom: Number(student?.rent || student?.room?.rent || 0) > 0 ? '20px' : '0' }}>
                There are no outstanding fees to be paid at the moment.
              </div>
              {Number(student?.rent || student?.room?.rent || 0) > 0 && (
                <button
                  onClick={() => {
                    const { currentMonthStr } = getBillingMonths();
                    let latestPaidYM = currentMonthStr;
                    if (student?.rentPaidUntil) {
                      const d = new Date(student.rentPaidUntil);
                      if (!Number.isNaN(d.getTime())) {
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
                    const rentAmt = Number(student?.rent || student?.room?.rent || 0);
                    setFeesToPay([
                      {
                        id: '__UPCOMING_RENT__',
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
                  style={{ background: '#2563eb', color: 'white', border: 'none', padding: '10px 22px', borderRadius: '8px', fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '8px', boxShadow: '0 4px 6px -1px rgba(37,99,235,0.2)' }}
                >
                  <Wallet size={16} /> Pay Upcoming Rent →
                </button>
              )}
            </div>
          )}

        </div>

        <PortalFooter />

      </div>

      {feesToPay.length > 0 && (
        <CollectPaymentModal
          fees={feesToPay}
          outstandingPaid={outstandingSummary.paid}
          onClose={() => setFeesToPay([])}
          onSuccess={handlePaymentSuccess}
          onOnlinePaymentPending={(orderId) => {
            setUnconfirmedPaymentOrderId(orderId);
            setPaymentCheckRequired(true);
            setPaymentStatusNotice(
              'Payment is being confirmed with Razorpay. Do not pay again; click "Check Payment Status" below if it does not update automatically.',
            );
          }}
          isStudentMode={true}
        />
      )}

      {receiptToShow && (
        <ReceiptModal fee={receiptToShow} onClose={() => setReceiptToShow(null)} />
      )}
    </div>
  );
}
