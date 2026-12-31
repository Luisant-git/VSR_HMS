import { Routes, Route, Navigate } from 'react-router-dom';
import { ToastContainer } from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import Layout from './components/Layout';
import Dashboard from './pages/Dashboard';
import GateLogs from './pages/GateLogs';
import LateWarnings from './pages/LateWarnings';
import Fees from './pages/Fees';
import WhatsAppLogs from './pages/WhatsAppLogs';
import Hostellers from './pages/Hostellers';
import Register from './pages/Register';
import Rooms from './pages/Rooms';
import RoomsDirectory from './pages/RoomsDirectory';
import RoomDetails from './pages/RoomDetails';
import EbBills from './pages/EbBills';
import Login from './pages/Login';
import Vacated from './pages/Vacated';
import VacatedRecords from './pages/VacatedRecords';
import StudentProfile from './pages/StudentProfile';
import NotFound from './pages/NotFound';
import Outpass from './pages/Outpass';
import CollegeMaster from './pages/CollegeMaster';
import FineMaster from './pages/FineMaster';
import MenuPermission from './pages/MenuPermission';
import UserManagement from './pages/UserManagement';
import StudentPortal from './pages/StudentPortal';
import DeveloperSettings from './pages/DeveloperSettings';
import RazorpayLogs from './pages/RazorpayLogs';
import RoleMaster from './pages/RoleMaster';
import StudentAdmissionForm from './pages/StudentAdmissionForm';
import MessDeductionMaster from './pages/MessDeductionMaster';
import SystemSettings from './pages/SystemSettings';
import CanteenMaster from './pages/CanteenMaster';
import CanteenExpenses from './pages/CanteenExpenses';
import CanteenExpenseReport from './pages/CanteenExpenseReport';
import ProfitLossReport from './pages/ProfitLossReport';
import PublicStudentId from './pages/PublicStudentId';
import PolicyPage from './pages/PolicyPage';
import { MessAttendanceReport } from './pages/MessAttendanceReport';
import StaffMaster from './pages/StaffMaster';
import StaffAttendance from './pages/StaffAttendance';
import StaffSalaryRegister from './pages/StaffSalaryRegister';
import KitchenConstruction from './pages/KitchenConstruction';
import KitchenStockReport from './pages/KitchenStockReport';
import BiometricAttendanceLayout from './pages/biometric-attendance/BiometricAttendanceLayout';
import BioAttendanceDashboard from './pages/biometric-attendance/Dashboard';
import BioLiveMonitor from './pages/biometric-attendance/LiveMonitor';
import BioCurrentlyOutside from './pages/biometric-attendance/CurrentlyOutside';
import BioLateWarnings from './pages/biometric-attendance/LateWarnings';
import BioDailyAttendance from './pages/biometric-attendance/DailyAttendance';
import BioDeviceUsers from './pages/biometric-attendance/DeviceUsers';
import BioDevices from './pages/biometric-attendance/Devices';

const ComingSoon = ({ title }: { title: string }) => (
  <div className="flex flex-col items-center justify-center" style={{ height: '60vh', color: 'var(--text-muted)' }}>
    <h1 className="text-3xl font-bold mb-4">{title} Module</h1>
    <p>This module is scheduled for the next development phase.</p>
  </div>
);

const parseJwtPayload = (token: string | null) => {
  if (!token) return null;
  try {
    return JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return null;
  }
};

const isTokenValid = (token: string | null) => {
  const payload = parseJwtPayload(token);
  if (!payload) return false;
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    return false;
  }
  return true;
};

const clearAuthTokens = () => {
  localStorage.removeItem('access_token');
  localStorage.removeItem('token');
};

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const token = localStorage.getItem('access_token');
  if (!isTokenValid(token)) {
    clearAuthTokens();
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const isDeveloperToken = (token: string | null) => {
  const payload = parseJwtPayload(token);
  return payload?.role === 'DEVELOPER';
};

const DeveloperRoute = ({ children }: { children: React.ReactNode }) => {
  const token = localStorage.getItem('access_token') || localStorage.getItem('token');
  if (!isTokenValid(token)) {
    clearAuthTokens();
    return <Navigate to="/login" replace />;
  }
  if (!isDeveloperToken(token)) return <Navigate to="/" replace />;
  return <>{children}</>;
};

function App() {
  return (
    <>
      <ToastContainer
        position="top-right"
        autoClose={3000}
        hideProgressBar={true}
        newestOnTop={true}
        closeOnClick
        rtl={false}
        pauseOnFocusLoss
        draggable
        pauseOnHover
        theme="light"
      />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/student-portal" element={<StudentPortal />} />
        <Route path="/privacy-policy" element={<PolicyPage />} />
        <Route path="/return-policy" element={<PolicyPage />} />
        <Route path="/terms-and-conditions" element={<PolicyPage />} />
        <Route path="/student-admission" element={<StudentAdmissionForm />} />
        <Route path="/id/:id" element={<PublicStudentId />} />
        <Route path="/canteen" element={<ProtectedRoute><CanteenMaster /></ProtectedRoute>} />
        <Route path="/" element={<ProtectedRoute><Layout /></ProtectedRoute>}>
          <Route index element={<Dashboard />} />
          <Route path="mess-attendance-reports" element={<MessAttendanceReport />} />
          <Route path="biometric-attendance" element={<BiometricAttendanceLayout />}>
            <Route index element={<BioAttendanceDashboard />} />
            <Route path="live-monitor" element={<BioLiveMonitor />} />
            <Route path="outside" element={<BioCurrentlyOutside />} />
            <Route path="late-warnings" element={<BioLateWarnings />} />
            <Route path="daily" element={<BioDailyAttendance />} />
            <Route path="device-users" element={<BioDeviceUsers />} />
            <Route path="devices" element={<BioDevices />} />
          </Route>
          <Route path="hostellers">
            <Route index element={<Hostellers />} />
            <Route path="vacated/:id" element={<Vacated />} />
            {/* Old links / bookmarks */}
            <Route path="clearance/:id" element={<Navigate to="/vacated" replace />} />
            <Route path="profile/:id" element={<StudentProfile />} />
          </Route>
          <Route path="gate-logs" element={<GateLogs />} />
          <Route path="late-warnings" element={<LateWarnings />} />
          <Route path="fees" element={<Fees />} />
          <Route path="whatsapp-logs" element={<WhatsAppLogs />} />
          <Route path="outpass" element={<Outpass />} />
          <Route path="vacated" element={<VacatedRecords />} />
          <Route path="clearance" element={<Navigate to="/vacated" replace />} />
          <Route path="colleges" element={<CollegeMaster />} />
          <Route path="register" element={<Register />} />
          <Route path="rooms">
            <Route index element={<Rooms />} />
            <Route path="directory" element={<RoomsDirectory />} />
            <Route path="eb-bills" element={<EbBills />} />
            <Route path=":id" element={<RoomDetails />} />
          </Route>
          
          <Route path="settings">
            <Route path="system-settings" element={<SystemSettings />} />
            <Route path="fine-master" element={<FineMaster />} />
            <Route path="mess-deduction" element={<MessDeductionMaster />} />
            <Route path="menu-permission" element={<MenuPermission />} />
            <Route path="user-management" element={<UserManagement />} />
          </Route>
          <Route path="developer">
            <Route path="settings" element={<DeveloperSettings />} />
            <Route path="role-master" element={<RoleMaster />} />
            <Route path="razorpay-logs" element={<DeveloperRoute><RazorpayLogs /></DeveloperRoute>} />
          </Route>
          <Route path="staff" element={<StaffMaster />} />
          <Route path="staff/attendance" element={<StaffAttendance />} />
          <Route path="staff/salary" element={<StaffSalaryRegister />} />
          <Route path="staff-attendance" element={<StaffAttendance />} />
          <Route path="kitchen-construction" element={<KitchenConstruction />} />
          <Route path="kitchen-stock-report" element={<KitchenStockReport />} />
          <Route path="canteen-expenses" element={<CanteenExpenses />} />
          <Route path="canteen-expense-report" element={<CanteenExpenseReport />} />
          <Route path="profit-loss-report" element={<ProfitLossReport />} />
          <Route path="admin" element={<ComingSoon title="Admin" />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  );
}

export default App;
