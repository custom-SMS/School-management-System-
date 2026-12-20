import { useEffect, useRef, useState } from 'react';
import axios from '../api/axios';
import SuperAdminLayout from '../components/SuperAdminLayout';
import GradingStructureCard from '../components/GradingStructureCard';
import { useBranch } from '../hooks/useBranch';
import { toast } from 'react-toastify';
import { useQueryClient } from '@tanstack/react-query';

export default function Settings() {
  const queryClient = useQueryClient();
  const { selectedBranchId } = useBranch();
  const gradingCardRef = useRef(null);
  // --- Existing Logic/States ---
  const [savingAll, setSavingAll] = useState(false);
  const [sessions, setSessions] = useState([]);
  const [unlockingId, setUnlockingId] = useState('');
  const [passMark, setPassMark] = useState(50);
  const [gradeSubmissionOpen, setGradeSubmissionOpen] = useState(false);
  const [togglingSubmission, setTogglingSubmission] = useState(false);
  const [homeroomSubmissionOpen, setHomeroomSubmissionOpen] = useState(false);
  const [togglingHomeroomSubmission, setTogglingHomeroomSubmission] = useState(false);
  const [gradingDirty, setGradingDirty] = useState(false);

  // --- Image 2 Mock States (for premium interactive UI) ---
  const [activeTab, setActiveTab] = useState('Platform Branding'); // Default active tab in screenshot or we can show all / scroll
  const [sessionTimeout, setSessionTimeout] = useState('30');
  const [passwordComplexity, setPasswordComplexity] = useState('Institutional Standard (8+ chars)');
  const [twoFactor, setTwoFactor] = useState(true);
  
  const [gradeAlerts, setGradeAlerts] = useState(true);
  const [receiptSummaries, setReceiptSummaries] = useState(true);
  const [maintenanceBroadcasts, setMaintenanceBroadcasts] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState('');
  
  const [currency, setCurrency] = useState('ETB Ethiopian Birr');
  const [timezone, setTimezone] = useState('(GMT+03:00) East Africa Time - Addis Ababa');
  const [dateFormat, setDateFormat] = useState('DD/MM/YYYY (Day-Month-Year)');
  const [calendarType, setCalendarType] = useState('Ethiopian Calendar (EC)');

  const [institutionNameEn, setInstitutionNameEn] = useState('National Academy of Addis Ababa');
  const [institutionNameAm, setInstitutionNameAm] = useState('ብሔራዊ የአዲስ አበባ አካዳሚ');
  const [brandColor, setBrandColor] = useState('#080845');
  const [headerTitle, setHeaderTitle] = useState('Institutional Excellence Dashboard');
  const [logo, setLogo] = useState(''); // stored URL from upload provider
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const apiOrigin = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api').replace(/\/api\/?$/, '');
  const logoUrl = logo ? (/^https?:\/\//i.test(logo) ? logo : `${apiOrigin}${logo}`) : null;

  const fetchSessions = async () => {
    try {
      const res = await axios.get('/classroom/attendance');
      setSessions(res.data || []);
    } catch (err) {
      console.error(err);
    }
  };

  const fetchSettings = async () => {
    try {
      const res = await axios.get('/settings');
      const s = res.data || {};
      if (s.security) {
        setSessionTimeout(String(s.security.sessionTimeout ?? '30'));
        setPasswordComplexity(s.security.passwordComplexity ?? passwordComplexity);
        setTwoFactor(Boolean(s.security.twoFactor));
      }
      if (s.notifications) {
        setGradeAlerts(Boolean(s.notifications.gradeAlerts));
        setReceiptSummaries(Boolean(s.notifications.receiptSummaries));
        setMaintenanceBroadcasts(Boolean(s.notifications.maintenanceBroadcasts));
        setMaintenanceMessage(s.notifications.maintenanceMessage || '');
      }
      if (s.localization) {
        setCurrency(s.localization.currency ?? currency);
        setTimezone(s.localization.timezone ?? timezone);
        setDateFormat(s.localization.dateFormat ?? dateFormat);
        setCalendarType(s.localization.calendarType ?? calendarType);
      }
      if (s.branding) {
        setInstitutionNameEn(s.branding.institutionNameEn ?? institutionNameEn);
        setInstitutionNameAm(s.branding.institutionNameAm ?? institutionNameAm);
        setBrandColor(s.branding.brandColor ?? brandColor);
        setHeaderTitle(s.branding.headerTitle ?? headerTitle);
        setLogo(s.branding.logo ?? '');
      }
      if (s.grading) {
        setGradeSubmissionOpen(Boolean(s.grading.gradeSubmissionOpen));
        setHomeroomSubmissionOpen(Boolean(s.grading.homeroomSubmissionOpen));
        if (s.grading.passMark !== undefined) setPassMark(s.grading.passMark);
      }
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    fetchSessions();
    fetchSettings();
  }, []);

  const handleUnlock = async (id) => {
    setUnlockingId(id);
    try {
      await axios.patch(`/classroom/attendance/${id}/unlock`);
      toast.success('Attendance session unlocked.');
      fetchSessions();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to unlock session.');
    } finally {
      setUnlockingId('');
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast.error('Logo must be 2MB or smaller.');
      return;
    }
    setUploadingLogo(true);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await axios.post('/uploads', body, { headers: { 'Content-Type': 'multipart/form-data' } });
      setLogo(res.data.url);
      toast.success('Logo uploaded. Remember to save changes.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Logo upload failed.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleSaveChangesAll = async () => {
    const shouldSaveGrading =
      (activeTab === 'Grading' || gradingDirty || gradingCardRef.current?.isDirty?.()) &&
      Boolean(gradingCardRef.current);

    setSavingAll(true);
    try {
      if (shouldSaveGrading) {
        const saved = await gradingCardRef.current.save({ showSuccessToast: false });
        if (!saved) return;
      }
      const effectivePassMark =
        gradingCardRef.current?.isGlobalScope?.()
          ? gradingCardRef.current.getPassMark()
          : Number(passMark === '' ? 50 : passMark);
      await axios.put('/settings', {
        security: {
          sessionTimeout,
          passwordComplexity,
          twoFactor,
        },
        notifications: {
          gradeAlerts,
          receiptSummaries,
          maintenanceBroadcasts,
          maintenanceMessage,
        },
        localization: {
          currency,
          timezone,
          dateFormat,
          calendarType,
        },
        branding: {
          institutionNameEn,
          institutionNameAm,
          brandColor,
          headerTitle,
          logo,
        },
        grading: {
          passMark: effectivePassMark,
          gradeSubmissionOpen,
          homeroomSubmissionOpen,
        },
      });
      // Invalidate the public settings query so the logo appears immediately
      queryClient.invalidateQueries({ queryKey: ['settings', 'public'] });
      toast.success('Settings saved successfully.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save settings.');
    } finally {
      setSavingAll(false);
    }
  };

  const menuItems = [
    { id: 'Security & Access', label: 'Security & Access', icon: '🔒' },
    { id: 'Notifications', label: 'Notifications', icon: '🔔' },
    { id: 'Localization', label: 'Localization', icon: '🌐' },
    { id: 'Platform Branding', label: 'Platform Branding', icon: '🎨' },
    { id: 'Grading', label: 'Grading', icon: '📊' },
  ];

  return (
    <SuperAdminLayout 
      pageTitle="System Settings" 
      headerAction={
        <button
          onClick={handleSaveChangesAll}
          disabled={savingAll}
          className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-bold text-white hover:bg-slate-800 transition disabled:opacity-50"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5">
            <path strokeLinecap="round" strokeLinejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
          </svg>
          {savingAll ? 'Saving…' : 'Save Changes'}
        </button>
      }
    >
      <div className="max-w-[1200px] mx-auto space-y-2">
        <div className="mb-6">
          <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider">System Settings</p>
          <p className="text-sm text-slate-500 mt-1">Configure institutional defaults, security protocols, and platform branding.</p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[250px_1fr] gap-8 items-start">
          
          {/* Tab Navigation Menu */}
          <div className="flex flex-row overflow-x-auto whitespace-nowrap lg:flex-col lg:space-y-1 bg-gray-50 p-2 rounded-xl border border-slate-200/65 gap-1 shrink-0 scrollbar-none">
            {menuItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-3 px-4 py-2.5 text-sm font-semibold rounded-xl transition-all whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'bg-white text-slate-900 shadow-sm border-slate-900 font-bold border-b-2 lg:border-b-0 lg:border-l-4'
                    : 'text-slate-600 border-b-2 lg:border-b-0 lg:border-l-4 border-transparent hover:bg-white/50 hover:text-slate-900'
                }`}
              >
                <span>{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          {/* Form details based on Active Tab */}
          <div className="space-y-6">

            {/* TAB: Security & Access */}
            {activeTab === 'Security & Access' && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <span className="text-xl">🔒</span>
                  <h3 className="text-lg font-bold text-slate-900">Security & Access Control</h3>
                </div>
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Session Timeout (Minutes)</label>
                    <input 
                      type="number" 
                      value={sessionTimeout} 
                      onChange={(e) => setSessionTimeout(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    />
                    <p className="text-xs text-slate-400">Auto-logout for inactive administrative sessions.</p>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Minimum Password Complexity</label>
                    <select 
                      value={passwordComplexity} 
                      onChange={(e) => setPasswordComplexity(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    >
                      <option>Institutional Standard (8+ chars)</option>
                      <option>High Complexity (12+ chars, symbols)</option>
                      <option>Basic (6+ chars)</option>
                    </select>
                  </div>
                </div>

                <div className="bg-slate-50 rounded-2xl p-5 flex items-center justify-between border border-slate-150">
                  <div className="space-y-1">
                    <h4 className="text-sm font-bold text-slate-900">Two-Factor Authentication (2FA)</h4>
                    <p className="text-xs text-slate-500">Mandatory for all users with 'Admin' or 'Finance' roles.</p>
                  </div>
                  <button 
                    onClick={() => setTwoFactor(!twoFactor)} 
                    className={`w-12 h-6 rounded-full p-1 transition-colors duration-200 focus:outline-none ${twoFactor ? 'bg-emerald-500' : 'bg-slate-300'}`}
                  >
                    <div className={`w-4 h-4 bg-white rounded-full shadow-md transform transition-transform duration-200 ${twoFactor ? 'translate-x-6' : 'translate-x-0'}`} />
                  </button>
                </div>
              </div>
            )}

            {/* TAB: Notifications */}
            {activeTab === 'Notifications' && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <span className="text-xl">🔔</span>
                  <h3 className="text-lg font-bold text-slate-900">Institutional Notifications</h3>
                </div>
                <div className="space-y-4">
                  <label className="flex items-start gap-3.5 p-3.5 rounded-xl hover:bg-slate-50 transition cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={gradeAlerts} 
                      onChange={(e) => setGradeAlerts(e.target.checked)}
                      className="mt-1 w-4 h-4 text-slate-950 border-slate-300 rounded focus:ring-slate-950" 
                    />
                    <div>
                      <span className="block text-sm font-bold text-slate-900">Grade Submission Alerts</span>
                      <span className="block text-xs text-slate-500 mt-0.5">Notify department heads when grades are submitted or modified.</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-3.5 p-3.5 rounded-xl hover:bg-slate-50 transition cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={receiptSummaries} 
                      onChange={(e) => setReceiptSummaries(e.target.checked)}
                      className="mt-1 w-4 h-4 text-slate-950 border-slate-300 rounded focus:ring-slate-950" 
                    />
                    <div>
                      <span className="block text-sm font-bold text-slate-900">Financial Receipt Summaries</span>
                      <span className="block text-xs text-slate-500 mt-0.5">Daily automated PDF reports for the treasury office.</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-3.5 p-3.5 rounded-xl hover:bg-slate-50 transition cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={maintenanceBroadcasts} 
                      onChange={(e) => setMaintenanceBroadcasts(e.target.checked)}
                      className="mt-1 w-4 h-4 text-slate-950 border-slate-300 rounded focus:ring-slate-950" 
                    />
                    <div className="flex-1">
                      <span className="block text-sm font-bold text-slate-900">System Maintenance Broadcasts</span>
                      <span className="block text-xs text-slate-500 mt-0.5">Allow global dashboard banners for planned downtime notifications.</span>
                    </div>
                  </label>
                  {maintenanceBroadcasts && (
                    <div className="ml-7 space-y-1.5">
                      <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Broadcast Message</label>
                      <textarea
                        value={maintenanceMessage}
                        onChange={(e) => setMaintenanceMessage(e.target.value)}
                        placeholder="Enter maintenance message to display across all pages..."
                        rows={3}
                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-900 outline-none focus:border-slate-400 focus:bg-white resize-none"
                      />
                      <p className="text-xs text-slate-400">This message will appear as a banner on all pages when maintenance broadcasts are enabled.</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB: Localization */}
            {activeTab === 'Localization' && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <span className="text-xl">🌐</span>
                  <h3 className="text-lg font-bold text-slate-900">Localization & Regional Standards</h3>
                </div>
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Default Currency</label>
                    <input 
                      type="text" 
                      value={currency} 
                      disabled
                      className="w-full rounded-xl border border-slate-200 bg-slate-100/70 px-4 py-3 text-slate-600 outline-none cursor-not-allowed font-medium"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">System Timezone</label>
                    <input 
                      type="text" 
                      value={timezone} 
                      disabled
                      className="w-full rounded-xl border border-slate-200 bg-slate-100/70 px-4 py-3 text-slate-600 outline-none cursor-not-allowed font-medium"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Date Format</label>
                    <select 
                      value={dateFormat} 
                      onChange={(e) => setDateFormat(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    >
                      <option>DD/MM/YYYY (Day-Month-Year)</option>
                      <option>MM/DD/YYYY (Month-Day-Year)</option>
                      <option>YYYY-MM-DD (ISO Format)</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Academic Calendar Type</label>
                    <select 
                      value={calendarType} 
                      onChange={(e) => setCalendarType(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    >
                      <option>Ethiopian Calendar (EC)</option>
                      <option>Gregorian Calendar (GC)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* TAB: Platform Branding */}
            {activeTab === 'Platform Branding' && (
              <div className="bg-white rounded-2xl border border-slate-200/80 p-6 shadow-xs space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
                  <span className="text-xl">🎨</span>
                  <h3 className="text-lg font-bold text-slate-900">Platform Branding</h3>
                </div>
                
                {/* Logo & Preview Grid */}
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Institution Logo</label>
                    <label className="border-2 border-dashed border-slate-200 rounded-2xl p-6 flex flex-col items-center justify-center hover:bg-slate-50 transition cursor-pointer text-center">
                      <input
                        type="file"
                        accept="image/png,image/jpeg"
                        className="hidden"
                        disabled={uploadingLogo}
                        onChange={handleLogoUpload}
                      />
                      <svg className="w-8 h-8 text-slate-400 mb-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="1.5">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 16.5V9.75m0 0l3 3m-3-3l-3 3M6.75 19.5a4.5 4.5 0 01-1.41-8.775 5.25 5.25 0 0110.233-2.33 3 3 0 013.758 3.848A3.752 3.752 0 0118 19.5H6.75z" />
                      </svg>
                      <span className="text-sm font-bold text-slate-900">{uploadingLogo ? 'Uploading…' : 'Click to upload logo'}</span>
                      <span className="text-xs text-slate-500 mt-1">PNG or JPG recommended (Max 2MB)</span>
                    </label>
                    {logo && (
                      <button
                        type="button"
                        onClick={() => setLogo('')}
                        className="text-xs font-bold text-rose-600 hover:text-rose-700 transition"
                      >
                        Remove logo
                      </button>
                    )}
                  </div>

                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Current Preview</label>
                    <div className="bg-slate-100 rounded-2xl p-4 flex items-center justify-center min-h-[140px] border border-slate-200/60">
                      {logoUrl ? (
                        <img src={logoUrl} alt="Institution logo" className="max-h-[100px] max-w-full object-contain" />
                      ) : (
                        <div className="w-16 h-16 rounded-xl flex items-center justify-center shadow-md" style={{ backgroundColor: brandColor }}>
                          <span className="text-white text-xs font-black">LOGO</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Text fields */}
                <div className="grid md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Institution Name (English)</label>
                    <input 
                      type="text" 
                      value={institutionNameEn} 
                      onChange={(e) => setInstitutionNameEn(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Institution Name (Amharic)</label>
                    <input 
                      type="text" 
                      value={institutionNameAm} 
                      onChange={(e) => setInstitutionNameAm(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">Primary Brand Color</label>
                    <div className="flex gap-2.5">
                      <div className="w-12 h-12 rounded-xl border border-slate-200 shadow-inner" style={{ backgroundColor: brandColor }} />
                      <input 
                        type="text" 
                        value={brandColor} 
                        onChange={(e) => setBrandColor(e.target.value)}
                        className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">System Header Title</label>
                    <input 
                      type="text" 
                      value={headerTitle} 
                      onChange={(e) => setHeaderTitle(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-slate-900 outline-none focus:border-slate-400 focus:bg-white"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB: Grading */}
            <div
              aria-hidden={activeTab !== 'Grading'}
              hidden={activeTab !== 'Grading'}
              className={activeTab === 'Grading' ? 'space-y-6' : 'hidden'}
            >
              {[
                {
                  key: 'gradeSubmissionOpen',
                  title: 'Teacher Grade Submission Window',
                  description: 'Controls whether teachers can publish grades to their homeroom teacher or recall published grades. Draft saving remains available at all times.',
                  isOpen: gradeSubmissionOpen,
                  setIsOpen: setGradeSubmissionOpen,
                  toggling: togglingSubmission,
                  setToggling: setTogglingSubmission,
                  openBtn: 'Open Grade Submission',
                  closeBtn: 'Close Grade Submission',
                  openedMsg: 'Grade submission opened for teachers.',
                  closedMsg: 'Grade submission closed for teachers.',
                  errorMsg: 'Failed to update grade submission window.',
                },
                {
                  key: 'homeroomSubmissionOpen',
                  title: 'Homeroom Report Card Submission Window',
                  description: 'Controls whether homeroom teachers can submit report cards to Branch Admin. Reviewing grades and saving conduct remarks remains available at all times.',
                  isOpen: homeroomSubmissionOpen,
                  setIsOpen: setHomeroomSubmissionOpen,
                  toggling: togglingHomeroomSubmission,
                  setToggling: setTogglingHomeroomSubmission,
                  openBtn: 'Open Homeroom Submission',
                  closeBtn: 'Close Homeroom Submission',
                  openedMsg: 'Report card submission opened for homeroom teachers.',
                  closedMsg: 'Report card submission closed for homeroom teachers.',
                  errorMsg: 'Failed to update homeroom submission window.',
                },
              ].map((win) => (
                <div key={win.key} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="flex items-center gap-2.5">
                        <h3 className="text-base font-bold text-slate-900">{win.title}</h3>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            win.isOpen
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20'
                              : 'bg-rose-50 text-rose-700 ring-1 ring-rose-600/20'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${win.isOpen ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                          {win.isOpen ? 'Open' : 'Closed'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{win.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={win.toggling}
                      onClick={async () => {
                        const next = !win.isOpen;
                        win.setToggling(true);
                        try {
                          await axios.put('/settings', { grading: { [win.key]: next } });
                          win.setIsOpen(next);
                          queryClient.invalidateQueries({ queryKey: ['settings', 'public'] });
                          toast.success(next ? win.openedMsg : win.closedMsg);
                        } catch (err) {
                          toast.error(err.response?.data?.message || win.errorMsg);
                        } finally {
                          win.setToggling(false);
                        }
                      }}
                      className={`rounded-xl px-4 py-2.5 text-xs font-bold transition disabled:opacity-50 ${
                        win.isOpen
                          ? 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                          : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-xs'
                      }`}
                    >
                      {win.toggling ? 'Updating…' : win.isOpen ? win.closeBtn : win.openBtn}
                    </button>
                  </div>
                </div>
              ))}

              <GradingStructureCard
                ref={gradingCardRef}
                initialBranchId={selectedBranchId || ''}
                syncGlobalPassMark
                onDirtyChange={setGradingDirty}
                onPassMarkLoaded={setPassMark}
              />
            </div>



      

          </div>

        </div>
      </div>
    </SuperAdminLayout>
  );
}
