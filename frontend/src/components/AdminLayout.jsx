import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import axios from '../api/axios';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../hooks/useSettings';

import MaintenanceBanner from './MaintenanceBanner';

// ── Icons ──────────────────────────────────────────────────────────────────
const DashboardIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z" />
  </svg>
);
const UsersIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
  </svg>
);
const RegisterIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M18 9v3m0 0v3m0-3h3m-3 0h-3m-2-5a4 4 0 11-8 0 4 4 0 018 0zM3 20a6 6 0 0112 0v1H3v-1z" />
  </svg>
);
const TeacherIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
  </svg>
);
const ClassIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 14v3m4-3v3m4-3v3M3 21h18M3 10h18M3 7l9-4 9 4M4 10h16v11H4V10z" />
  </svg>
);
const SectionIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
  </svg>
);
const SubjectIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
  </svg>
);
const GradeIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
  </svg>
);
const AssignmentIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" />
  </svg>
);
const TimetableIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
  </svg>
);
const ReportCardIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
  </svg>
);
const ReportIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
  </svg>
);
const SmsIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 10h.01M12 10h.01M16 10h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
  </svg>
);
const BellIcon = () => (
  <svg className="w-5 h-5 text-[#3b6b82]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
  </svg>
);
const SearchIcon = () => (
  <svg className="h-4 w-4 text-[#799cb0]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
  </svg>
);
const LogoutIcon = () => (
  <svg className="w-5 h-5 text-[#8daec0]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
  </svg>
);
const MenuIcon = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
  </svg>
);
const CloseIcon = () => (
  <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 18L18 6M6 6l12 12" />
  </svg>
);
const SettingsIcon = () => (
  <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
  </svg>
);

const navItems = [
  { to: '/admin/dashboard', label: 'Dashboard', icon: <DashboardIcon /> },
  { to: '/admin/registration', label: 'Student Registration', icon: <RegisterIcon />, permission: 'student_registration' },
  { to: '/admin/students', label: 'Students', icon: <UsersIcon /> },
  { to: '/admin/teachers', label: 'Teachers', icon: <TeacherIcon /> },
  { to: '/admin/users', label: 'User Management', icon: <UsersIcon />, permission: 'manage_users' },
  { to: '/admin/classes', label: 'Classes', icon: <ClassIcon /> },
  { to: '/admin/sections', label: 'Sections', icon: <SectionIcon /> },
  { to: '/admin/subjects', label: 'Subjects', icon: <SubjectIcon /> },
  { to: '/admin/grades', label: 'Gradebook', icon: <GradeIcon /> },
  { to: '/admin/assignments', label: 'Assignments', icon: <AssignmentIcon /> },
  { to: '/admin/timetables', label: 'Timetables', icon: <TimetableIcon /> },
  { to: '/admin/academic-oversight', label: 'Academic Oversight', icon: <ReportIcon /> },
  { to: '/admin/report-cards', label: 'Report Cards', icon: <ReportCardIcon /> },
  { to: '/admin/academic-reports', label: 'Academic Reports', icon: <ReportIcon />, permission: 'generate_reports' },
  { to: '/admin/notifications', label: 'Announcements', icon: <BellIcon /> },
  { to: '/admin/in-app-communication', label: 'In-App Notice', icon: <ReportIcon /> },
  { to: '/admin/sms-communication', label: 'SMS Notice', icon: <SmsIcon /> },
];

export default function AdminLayout({ children, pageTitle = 'Dashboard', searchPlaceholder = 'Search students, classes...', headerAction = null }) {
  const { user, logout, permissions = [] } = useAuth();
  const { branding, logoUrl } = useSettings();
  const navigate = useNavigate();
  const location = useLocation();
  const notificationsRef = useRef(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const canManageGrading =
    user?.role === 'SuperAdmin' || ['SchoolAdmin', 'BranchAdmin'].includes(user?.scopeType);
  const isSettingsRoute =
    location.pathname.startsWith('/admin/grading-structure') ||
    location.pathname.startsWith('/admin/settings');
  const [settingsOpen, setSettingsOpen] = useState(isSettingsRoute);
  const safeNotifications = Array.isArray(notifications) ? notifications : [];

  useEffect(() => {
    if (isSettingsRoute) setSettingsOpen(true);
  }, [isSettingsRoute]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const fetchNotifications = async () => {
    try {
      const res = await axios.get('/notifications');
      const data = res.data;
      setNotifications(Array.isArray(data) ? data : (data?.notifications || data?.data || []));
    } catch { /* silent */ }
  };

  useEffect(() => {
    if (!user) return undefined;
    fetchNotifications();
    const interval = setInterval(fetchNotifications, 30000);
    return () => clearInterval(interval);
  }, [user]);

  useEffect(() => {
    const closeOnOutsideClick = (event) => {
      if (notificationsRef.current && !notificationsRef.current.contains(event.target)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener('mousedown', closeOnOutsideClick);
    return () => document.removeEventListener('mousedown', closeOnOutsideClick);
  }, []);

  const markAsRead = async (id) => {
    try {
      await axios.patch(`/notifications/${id}/read`);
      setNotifications((prev) => (Array.isArray(prev) ? prev : []).map((n) => (n.id === id ? { ...n, read: true } : n)));
    } catch { /* silent */ }
  };

  const markAllAsRead = async () => {
    try {
      await axios.patch('/notifications/read-all');
      setNotifications((prev) => (Array.isArray(prev) ? prev : []).map((n) => ({ ...n, read: true })));
    } catch { /* silent */ }
  };

  const initials = (user?.name || 'A')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const unreadCount = safeNotifications.filter((n) => !n.read).length;

  const filteredNavItems = navItems.filter((item) => {
    const hasPermission =
      !item.permission || permissions.includes('*') || permissions.includes(item.permission);
    const hasScope =
      !item.scopes || user?.role === 'SuperAdmin' || item.scopes.includes(user?.scopeType);
    return hasPermission && hasScope;
  });

  return (
    <div className="flex min-h-screen bg-[#e7eff3] font-sans text-[#203e4f]">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 lg:hidden" onClick={() => setMobileOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-screen w-64 flex-col bg-[#203e4f] text-[#cbe1eb] shadow-2xl transition-transform duration-300 lg:sticky lg:top-0 lg:z-auto lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Top School Branding Header */}
        <div className="flex flex-col items-center pt-5 sm:pt-6 pb-4 sm:pb-5 px-3 sm:px-4 border-b border-white/10 relative">
          <button
            className="text-[#9bbcc9] hover:text-white lg:hidden absolute top-4 right-4"
            onClick={() => setMobileOpen(false)}
          >
            <CloseIcon />
          </button>

          {/* Big Circular School Logo */}
          <div className="relative mb-2.5 sm:mb-3">
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-[#33566b] border border-white/30 ring-4 ring-white/10 flex items-center justify-center overflow-hidden shadow-md text-white font-black text-xl sm:text-2xl">
              {logoUrl ? (
                <img src={logoUrl} alt="" className="w-full h-full object-cover p-1 rounded-full" />
              ) : (
                <span>{(branding?.institutionNameEn || 'S')[0]}</span>
              )}
            </div>
          </div>

          <h2 className="text-white font-black text-sm sm:text-base leading-tight text-center tracking-tight truncate max-w-full px-1">
            {branding?.institutionNameEn || 'School Management System'}
          </h2>
          <p className="text-[10px] font-extrabold uppercase tracking-widest text-[#9bbcc9] mt-0.5 text-center">
            {user?.scopeType === 'SchoolAdmin' ? 'School Admin' : 'Branch Admin'}
          </p>

        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {filteredNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) => {
                const isItemActive = isActive || window.location.pathname.startsWith(item.to);
                return `w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 ${
                  isItemActive
                    ? 'bg-white text-[#203e4f] shadow-lg font-bold translate-x-1'
                    : 'text-[#d3e5ed] hover:bg-[#2a4e63] hover:text-white'
                }`;
              }}
            >
              {({ isActive }) => {
                const isItemActive = isActive || window.location.pathname.startsWith(item.to);
                return (
                  <>
                    <span className={isItemActive ? 'text-[#203e4f]' : 'text-[#8daec0]'}>
                      {item.icon}
                    </span>
                    <span className="truncate">{item.label}</span>
                  </>
                );
              }}
            </NavLink>
          ))}

          {canManageGrading && (
            <div className="pt-2 mt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setSettingsOpen((open) => !open)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 ${
                  isSettingsRoute
                    ? 'bg-[#2a4e63] text-white'
                    : 'text-[#d3e5ed] hover:bg-[#2a4e63] hover:text-white'
                }`}
              >
                <span className="flex items-center gap-3 min-w-0">
                  <span className="text-[#8daec0]">
                    <SettingsIcon />
                  </span>
                  <span className="truncate">Settings</span>
                </span>
                <svg
                  className={`w-4 h-4 text-[#8daec0] transition-transform duration-200 ${
                    settingsOpen ? 'rotate-180' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {settingsOpen && (
                <div className="mt-1 pl-4 space-y-1">
                  <NavLink
                    to="/admin/grading-structure"
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) => {
                      const isItemActive = isActive || location.pathname.startsWith('/admin/grading-structure');
                      return `w-full flex items-center gap-3 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all duration-200 ${
                        isItemActive
                          ? 'bg-white text-[#203e4f] shadow-lg font-bold translate-x-1'
                          : 'text-[#d3e5ed] hover:bg-[#2a4e63] hover:text-white'
                      }`;
                    }}
                  >
                    {({ isActive }) => {
                      const isItemActive = isActive || location.pathname.startsWith('/admin/grading-structure');
                      return (
                        <>
                          <span className={isItemActive ? 'text-[#203e4f]' : 'text-[#8daec0]'}>
                            <GradeIcon />
                          </span>
                          <span className="truncate">Grading Structure</span>
                        </>
                      );
                    }}
                  </NavLink>
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Bottom User Profile Card */}
        <div className="p-3 border-t border-[#2d566e]/60 bg-[#1a3443]/60">
          <div className="flex items-center gap-2.5 p-2 sm:p-2.5 rounded-2xl bg-[#284c60]/90 border border-[#3b6b82]/40 shadow-sm">
            <div className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-full bg-[#3d697e] border-2 border-white/40 flex items-center justify-center overflow-hidden text-white font-black text-xs shadow-inner">
              {user?.profileImage ? (
                <img src={user.profileImage} alt="" className="w-full h-full object-cover" />
              ) : (
                <span>{initials}</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-extrabold text-white">
                {user?.name || 'Admin User'}
              </div>
              <div className="truncate text-[10px] text-[#9bbcc9] font-medium">
                {user?.email || 'admin@school.test'}
              </div>
            </div>
            <button
              onClick={handleLogout}
              className="p-1.5 sm:p-2 text-[#9bbcc9] hover:text-white hover:bg-red-500/20 hover:text-red-300 rounded-xl transition shrink-0"
              title="Logout"
            >
              <LogoutIcon />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col bg-[#e7eff3]">
        <MaintenanceBanner />

        {/* Top Header Bar */}
        <header className="sticky top-0 z-40 flex h-14 sm:h-16 items-center justify-between border-b border-[#d8e6ed] bg-[#e7eff3]/95 backdrop-blur-md px-3 sm:px-6 lg:px-8 shadow-xs">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <button
              className="text-[#203e4f] hover:text-black lg:hidden p-1"
              onClick={() => setMobileOpen(true)}
            >
              <MenuIcon />
            </button>
            <h1 className="truncate text-base sm:text-xl lg:text-2xl font-black text-[#203e4f] tracking-tight">
              {pageTitle}
            </h1>
            {headerAction && (
              <div className="ml-2 shrink-0">
                {headerAction}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-4">
            {/* Search Pill Input */}
            <div className="relative hidden items-center sm:flex w-40 md:w-56 lg:w-64">
              <input
                type="text"
                placeholder={searchPlaceholder}
                className="w-full bg-white text-xs sm:text-sm text-[#203e4f] placeholder-[#8caab8] px-3.5 py-1.5 sm:py-2 pl-3.5 pr-8 rounded-full border border-[#d2e2eb] focus:outline-none focus:ring-2 focus:ring-[#3b6b82] shadow-sm transition"
              />
              <span className="absolute right-3">
                <SearchIcon />
              </span>
            </div>

            {/* Notification Bell */}
            <div className="relative" ref={notificationsRef}>
              <button
                className="relative p-1.5 sm:p-2 bg-white rounded-full border border-[#d2e2eb] text-[#3b6b82] hover:bg-slate-50 transition shadow-sm"
                onClick={() => setNotificationsOpen((o) => !o)}
              >
                <BellIcon />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white ring-2 ring-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notificationsOpen && (
                <div className="absolute right-0 top-full z-50 mt-3 w-72 sm:w-80 rounded-2xl border border-[#d2e2eb] bg-white p-3.5 sm:p-4 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <span className="text-xs sm:text-sm font-black text-[#203e4f]">Notifications</span>
                    {unreadCount > 0 && (
                      <button type="button" onClick={markAllAsRead} className="text-xs font-semibold text-slate-500 hover:text-slate-900 transition">Mark all read</button>
                    )}
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {safeNotifications.length > 0 ? (
                      safeNotifications.map((n) => (
                        <button
                          type="button"
                          key={n.id}
                          onClick={() => markAsRead(n.id)}
                          className={`w-full rounded-xl p-2.5 sm:p-3 text-left text-xs transition ${n.read ? 'bg-slate-50 text-slate-500' : 'bg-[#203e4f] text-white hover:bg-[#2a4e63]'}`}
                        >
                          <span className="block font-bold">{n.title}</span>
                          <span className={`mt-1 block whitespace-pre-line ${n.read ? 'text-slate-500' : 'text-white/80'}`}>{n.message}</span>
                          <span className={`mt-1.5 block text-[10px] ${n.read ? 'text-slate-400' : 'text-white/50'}`}>{new Date(n.createdAt).toLocaleString()}</span>
                        </button>
                      ))
                    ) : (
                      <p className="py-6 text-center text-xs sm:text-sm text-slate-400">No notifications yet.</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-6 lg:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}
