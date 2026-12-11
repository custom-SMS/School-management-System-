import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";

import ProtectedRoute from "./components/ProtectedRoute";
import { ToastContainer } from "react-toastify";
import PWAInstallPrompt from "./components/PWAInstallPrompt";


// General
import Login from "./pages/Login";
import ActivateAccount from "./pages/ActivateAccount";
import Dashboard from "./pages/Dashboard";
import RegistrationGuard from "./components/RegistrationGuard";
import BiyyafWebsite from "./pages/public/BiyyafWebsite";

// Super Admin
import SuperAdminDashboard from "./pages/superadmin/SuperAdminDashboard";
import UserManagement from "./pages/superadmin/UserManagement";
import UserDetails from "./pages/superadmin/UserDetails";
import EmployeeManagement from "./pages/superadmin/EmployeeManagement";
import AcademicYears from "./pages/superadmin/AcademicYears";
import AttendanceGovernance from "./pages/superadmin/AttendanceGovernance";
import FinancialOversight from "./pages/superadmin/FinancialOversight";
import SuperAdminFees from "./pages/superadmin/Fees";
import SuperAdminGrades from "./pages/superadmin/SuperAdminGrades";
import BranchManagement from "./pages/superadmin/BranchManagement";
import Settings from "./pages/Settings";
import Permissions from "./pages/Permissions";
import AuditLogs from "./pages/AuditLogs";
import SystemAnalytics from "./pages/superadmin/SystemAnalytics";
import SystemNotifications from "./pages/superadmin/SystemNotifications";
import WebsiteCms from "./pages/superadmin/WebsiteCms";

// Admin
import AdminDashboard from "./pages/admin/AdminDashboard";
import AdminGrades from "./pages/admin/AdminGrades";
import GradingStructure from "./pages/admin/GradingStructure";
import RegisterStudent from "./pages/StudentRegistrationWizard";
import Students from "./pages/Students";
import Teachers from "./pages/Teachers";
import Academics from "./pages/Academics"; // Subjects
import Classes from "./pages/admin/Classes";
import Sections from "./pages/admin/Sections";
import SectionStudents from "./pages/admin/SectionStudents";
import AdminStudentProfile from "./pages/admin/StudentProfile";
import StudentHistory from "./pages/admin/StudentHistory";
import Assignments from "./pages/Assignments";
import Timetables from "./pages/Timetables";
import ReportCards from "./pages/ReportCards";
import AcademicReports from "./pages/admin/AcademicReports";
import ReportView from "./pages/admin/ReportView";
import Registrar from "./pages/Registrar";
import SmsCommunication from "./pages/admin/SmsCommunication";
import AdminNotifications from "./pages/admin/AdminNotifications";
import InAppCommunication from "./pages/admin/InAppCommunication";
import AcademicOversight from "./pages/admin/AcademicOversight";

// Finance (Cashier)
import FinanceDashboard from "./pages/finance/FinanceDashboard";
import FinanceCollectCash from "./pages/finance/CollectCash";
import FinancePayments from "./pages/finance/Payments";
import FinanceVerification from "./pages/finance/Verification";
import FinanceAnalytics from "./pages/finance/Analytics";
import FinanceFees from "./pages/finance/Fees";
import Bursar from "./pages/Bursar";

// Teacher
import TeacherDashboard from "./pages/teacher/TeacherDashboard";
import TeacherClasses from "./pages/teacher/AssignedClasses";
import TeacherStudents from "./pages/teacher/AssignedStudents";
import TeacherAttendance from "./pages/teacher/TeacherAttendance";
import TeacherAttendanceRecords from "./pages/teacher/TeacherAttendanceRecords";
import TeacherGradebook from "./pages/teacher/Gradebook";
import TeacherTimetable from "./pages/teacher/TeacherTimetable";
import StudentProfile from "./pages/teacher/StudentProfile";
import StudentAttendanceDetail from "./pages/teacher/StudentAttendanceDetail";
import GradeSpreadsheet from "./pages/GradeSpreadsheet";
import AttendanceChecklist from "./pages/AttendanceChecklist";
import TeacherNotifications from "./pages/teacher/TeacherNotifications";
import Homeroom from "./pages/teacher/Homeroom";
import HomeroomReportCards from "./pages/teacher/HomeroomReportCards";
import HomeroomGradeReview from "./pages/teacher/HomeroomGradeReview";
import TeacherCourseWork from "./pages/teacher/TeacherCourseWork";

// Student
import StudentDashboard from "./pages/student/StudentDashboard";
import StudentAttendancePortal from "./pages/student/StudentAttendance";
import StudentAcademics from "./pages/student/StudentAcademics";
import StudentGrades from "./pages/student/StudentGrades";
import SubjectResultDetails from "./pages/student/SubjectResultDetails";
import StudentFinance from "./pages/student/StudentFinance";
import StudentPayment from "./pages/student/StudentPayment";
import StudentFees from "./pages/StudentFees";
import StudentCourseWork from "./pages/student/StudentCourseWork";

// Parent
import ParentDashboard from "./pages/parent/ParentDashboard";
import ParentAcademics from "./pages/parent/ParentAcademics";
import ParentGrades from "./pages/parent/ParentGrades";
import ParentAttendance from "./pages/parent/ParentAttendance";
import ParentFinance from "./pages/parent/ParentFinance";
import ParentPayment from "./pages/parent/ParentPayment";
import ParentNotifications from "./pages/parent/ParentNotifications";
import ParentCourseWork from "./pages/parent/ParentCourseWork";
import { AcademicYearProvider } from "./context/AcademicYearContext";

function App() {
  return (
    <Router>
      <AcademicYearProvider>
            <ToastContainer 
              position="top-right" 
              autoClose={3000}
              className="toast-container"
              toastClassName="toast-item"
            />
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route path="/activate-account" element={<ActivateAccount />} />
              <Route path="/" element={<BiyyafWebsite />} />
              <Route
                path="/parent-portal"
                element={<Navigate to="/parent/dashboard" replace />}
              />

              {/* Main routing dashboard */}
              <Route
                path="/dashboard"
                element={
                  <ProtectedRoute>
                    <Dashboard />
                  </ProtectedRoute>
                }
              />

              {/* ========================================================
              SUPER ADMIN ROUTES
              ======================================================== */}
              <Route
                path="/super-admin/dashboard"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <SuperAdminDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/branches"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <BranchManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/users"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <UserManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/employees"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <EmployeeManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/users/:id"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <UserDetails />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/roles"
                element={<Navigate to="/super-admin/permissions" replace />}
              />
              <Route
                path="/super-admin/permissions"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <Permissions />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/academic-years"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <AcademicYears />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/attendance-governance"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <AttendanceGovernance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/financial-oversight"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <FinancialOversight />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/analytics"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <SystemAnalytics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/notifications"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <SystemNotifications />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/website"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <WebsiteCms />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/grades"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <SuperAdminGrades />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/fees"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <SuperAdminFees />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/registration"
                element={
                  <ProtectedRoute
                    allowedRoles={["Admin", "SuperAdmin"]}
                    requiredPermission="student_registration"
                  >
                    <RegistrationGuard>
                      <RegisterStudent />
                    </RegistrationGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/audit-logs"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <AuditLogs />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/super-admin/settings"
                element={
                  <ProtectedRoute allowedRoles={["SuperAdmin"]}>
                    <Settings />
                  </ProtectedRoute>
                }
              />

              {/* Legacy links that might be accessed, redirect to new paths */}
              <Route
                path="/settings"
                element={<Navigate to="/super-admin/settings" replace />}
              />
              <Route
                path="/roles"
                element={<Navigate to="/super-admin/roles" replace />}
              />
              <Route
                path="/permissions"
                element={<Navigate to="/super-admin/permissions" replace />}
              />
              <Route
                path="/audit"
                element={<Navigate to="/super-admin/audit-logs" replace />}
              />

              {/* ========================================================
              ADMIN ROUTES
              ======================================================== */}
              <Route
                path="/admin/dashboard"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <AdminDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]} requiredPermission="manage_users">
                    <UserManagement />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/users/:id"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]} requiredPermission="manage_users">
                    <UserDetails />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/grades"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <AdminGrades />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/grading-structure"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]} allowedScopes={["SchoolAdmin", "BranchAdmin"]}>
                    <GradingStructure />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/settings"
                element={<Navigate to="/admin/grading-structure" replace />}
              />
              <Route
                path="/admin/students"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Students />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/students/:id/history"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <StudentHistory />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/teachers"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Teachers />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/subjects"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Academics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/classes"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Classes />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/sections"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Sections />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/sections/:sectionId/students"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <SectionStudents />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/assignments"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Assignments />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/timetables"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Timetables />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/report-cards"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <ReportCards />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/academic-reports"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]} requiredPermission="generate_reports">
                    <AcademicReports />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/reports/:type"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]} requiredPermission="generate_reports">
                    <ReportView />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/registration"
                element={
                  <ProtectedRoute
                    allowedRoles={["Admin", "SuperAdmin"]}
                    requiredPermission="student_registration"
                  >
                    <RegistrationGuard>
                      <RegisterStudent />
                    </RegistrationGuard>
                  </ProtectedRoute>
                }
              />
              <Route
                path="/students/:id/edit"
                element={
                  <ProtectedRoute
                    allowedRoles={["Admin", "SuperAdmin"]}
                    requiredPermission="student_registration"
                  >
                    <RegisterStudent />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/students/:id"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <AdminStudentProfile />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/registrar"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <Registrar />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/notifications"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <AdminNotifications />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/in-app-communication"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <InAppCommunication />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/admin/sms-communication"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <SmsCommunication />
                  </ProtectedRoute>
                }
              />

              {/* ========================================================
              FINANCE (CASHIER) ROUTES
              ======================================================== */}
              <Route
                path="/finance/dashboard"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]}>
                    <FinanceDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/finance/collect-cash"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]} requiredPermission="verify_payments">
                    <FinanceCollectCash />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/finance/payments"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]} requiredPermission="verify_payments">
                    <FinancePayments />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/finance/verification"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]} requiredPermission="verify_payments">
                    <FinanceVerification />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/finance/analytics"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]}>
                    <FinanceAnalytics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/finance/fees"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]} requiredPermission="manage_fees">
                    <FinanceFees />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/bursar"
                element={
                  <ProtectedRoute allowedRoles={["Cashier", "SuperAdmin"]}>
                    <Bursar />
                  </ProtectedRoute>
                }
              />

              {/* ========================================================
              TEACHER ROUTES
              ======================================================== */}
              <Route
                path="/teacher/dashboard"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/classes"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherClasses />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/students"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherStudents />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/students/:studentId"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <StudentProfile />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/students/:studentId/attendance"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <StudentAttendanceDetail />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/attendance"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherAttendance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/attendance-records"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherAttendanceRecords />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/homeroom"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <Homeroom />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/homeroom/report-cards"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <HomeroomReportCards />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/homeroom/grade-review"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <HomeroomGradeReview />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/notifications"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherNotifications />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/grades"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherGradebook />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/timetable"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherTimetable />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/classroom/grades"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <GradeSpreadsheet />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/classroom/attendance"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <AttendanceChecklist />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/teacher/registration"
                element={
                  <ProtectedRoute
                    allowedRoles={["Admin", "Teacher"]}
                    requiredPermission="student_registration"
                  >
                    <RegisterStudent />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/teacher/coursework"
                element={
                  <ProtectedRoute allowedRoles={["Teacher", "SuperAdmin"]}>
                    <TeacherCourseWork />
                  </ProtectedRoute>
                }
              />

              {/* ========================================================
              STUDENT / PARENT ROUTES
              ======================================================== */}
              <Route
                path="/my-fees"
                element={
                  <ProtectedRoute allowedRoles={["Student", "Parent"]}>
                    <StudentFees />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/student/dashboard"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/attendance"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentAttendancePortal />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentAcademics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/grades"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentGrades />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/academics/:subjectKey"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <SubjectResultDetails />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/finance"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentFinance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/student/finance/pay"
                element={
                  <ProtectedRoute
                    allowedRoles={["Student", "Parent", "SuperAdmin"]}
                  >
                    <StudentPayment />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/student/coursework"
                element={
                  <ProtectedRoute allowedRoles={["Student", "Parent", "SuperAdmin"]}>
                    <StudentCourseWork />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/admin/academic-oversight"
                element={
                  <ProtectedRoute allowedRoles={["Admin", "SuperAdmin"]}>
                    <AcademicOversight />
                  </ProtectedRoute>
                }
              />

              <Route
                path="/parent/dashboard"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentDashboard />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/academics"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentAcademics />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/coursework"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentCourseWork />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/grades"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentGrades />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/attendance"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentAttendance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/notifications"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentNotifications />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/finance"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentFinance />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/parent/finance/pay"
                element={
                  <ProtectedRoute allowedRoles={["Parent", "SuperAdmin"]}>
                    <ParentPayment />
                  </ProtectedRoute>
                }
              />
            </Routes>
            <PWAInstallPrompt />
      </AcademicYearProvider>
    </Router>
  );
}
export default App;
