import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useEmployeesStore } from '../../store/employeesStore';
import { useDocumentStore } from '../../store/documentStore';
import { useEmployeeSiteStore } from '../../store/employeeSiteStore';
import { useEmployeeShiftStore } from '../../store/employeeShiftStore';
import { useSiteStore } from '../../store/siteStore';
import { useShiftsStore } from '../../store/shiftStore';
import { useAttendanceStore } from '../../store/attendanceStore';
import { useDailyReportsStore } from '../../store/dailyReportStore';
import { useLeaveBalanceStore } from '../../store/leaveBalanceStore';
import DataTable from '../../components/Shared/DataTable';
import ActivityLogTimeline from '../../components/Activity/ActivityLogTimeline';
import api, { STORAGE_URL } from '../../services/api';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';
import { formatHoursOrDash } from '../../utils/duration';
import EmployeeDocumentsPage from './documents/EmployeeDocumentsPage';
import DocumentHistory from './documents/DocumentHistory';
import { 
  MapPin, Plus, ArrowLeftRight, Trash2, Calendar, User, 
  MessageSquare, FileText, CheckCircle2, AlertCircle, X, ShieldAlert, Clock 
} from 'lucide-react';

const valueAt = (item, path) => path.split('.').reduce((value, key) => value?.[key], item);

const simpleColumns = [
  { header: 'Date', accessorKey: 'date' },
  { header: 'Status/Type', accessorKey: 'status' },
  { header: 'Notes', accessorKey: 'content' },
];

export default function EmployeeDetail() {
  const { id } = useParams();
  const { selected, loading: employeeLoading, fetchItem, clearSelected } = useEmployeesStore();
  const { documents } = useDocumentStore();
  const { items: attendances, fetchItems: fetchAttendances, loading: attendancesLoading } = useAttendanceStore();
  
  // Site Store & Employee Site Store
  const { 
    assignments, 
    history: siteHistory, 
    loading: sitesLoading, 
    fetchAssignments, 
    fetchHistory, 
    bulkAssignEmployees,
    transferEmployee, 
    removeEmployee 
  } = useEmployeeSiteStore();

  const {
    assignment: shiftAssignment,
    history: shiftHistory,
    loading: shiftsLoading,
    fetchAssignment: fetchShiftAssignment,
    fetchHistory: fetchShiftHistory,
    assignShift,
    changeShift,
    removeShift
  } = useEmployeeShiftStore();

  const { items: allSites, fetchItems: fetchAllSites } = useSiteStore();
  const { items: allShifts, fetchItems: fetchAllShifts } = useShiftsStore();
  const { items: dailyReports, fetchItems: fetchDailyReports, loading: dailyReportsLoading } = useDailyReportsStore();
  const {
    items: leaveBalances,
    fetchItems: fetchLeaveBalances,
    loading: leaveBalancesLoading,
    error: leaveBalancesError,
  } = useLeaveBalanceStore();

  const [activeTab, setActiveTab] = useState('profile');
  const { submitting, guard } = useSubmitGuard();

  // Load the balances only when the Leave tab is opened: the endpoint is
  // permission gated (leave.balance.view) and per-employee.
  useEffect(() => {
    if (activeTab === 'leave') {
      fetchLeaveBalances({ employee_id: id, per_page: 100 });
    }
  }, [activeTab, id, fetchLeaveBalances]);

  // Modals for site allocation
  const [isAssignModalOpen, setIsAssignModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [isRemoveModalOpen, setIsRemoveModalOpen] = useState(false);

  // Modals for shift allocation
  const [isAssignShiftModalOpen, setIsAssignShiftModalOpen] = useState(false);
  const [isChangeShiftModalOpen, setIsChangeShiftModalOpen] = useState(false);
  const [isRemoveShiftModalOpen, setIsRemoveShiftModalOpen] = useState(false);

  // Form states
  const [selectedSiteIds, setSelectedSiteIds] = useState([]);
  const [selectedNewSiteId, setSelectedNewSiteId] = useState('');
  const [selectedCurrentSiteId, setSelectedCurrentSiteId] = useState('');
  const [role, setRole] = useState('');
  const [remarks, setRemarks] = useState('');
  const [errors, setErrors] = useState({});

  // Shift form states
  const [selectedShiftId, setSelectedShiftId] = useState('');
  const [selectedNewShiftId, setSelectedNewShiftId] = useState('');
  const [selectedCurrentShiftId, setSelectedCurrentShiftId] = useState('');
  const [shiftRemarks, setShiftRemarks] = useState('');

  // Aadhaar verification
  const [aadhaarInput, setAadhaarInput] = useState('');
  const [aadhaarZipFile, setAadhaarZipFile] = useState(null);
  const [aadhaarShareCode, setAadhaarShareCode] = useState('');
  const [aadhaarVerifying, setAadhaarVerifying] = useState(false);
  const [aadhaarVerifyResult, setAadhaarVerifyResult] = useState(null);

  const handleVerifyAadhaar = async () => {
    const number = (aadhaarInput || selected?.aadhaar_number || '').trim();
    const provider = (window.__env?.AADHAAR_VERIFICATION_PROVIDER || 'offline').toString().toLowerCase();

    if (provider === 'offline') {
      if (!aadhaarZipFile) {
        setAadhaarVerifyResult({ type: 'error', message: 'Upload the UIDAI Offline e-KYC ZIP/XML file.' });
        return;
      }
      if (!/^\d{4}$/.test(aadhaarShareCode)) {
        setAadhaarVerifyResult({ type: 'error', message: 'Enter a valid 4-digit Share Code.' });
        return;
      }
    } else {
      if (!number) {
        setAadhaarVerifyResult({ type: 'error', message: 'Enter an Aadhaar number to verify.' });
        return;
      }
    }

    setAadhaarVerifying(true);
    setAadhaarVerifyResult(null);
    try {
      const formData = new FormData();
      if (provider === 'offline') {
        formData.append('aadhaar_ekyc_zip', aadhaarZipFile);
        formData.append('aadhaar_share_code', aadhaarShareCode);
        if (number) formData.append('aadhaar_number', number);
      } else {
        formData.append('aadhaar_number', number);
      }
      const res = await api.post(`/employees/${selected.id}/verify-aadhaar`, formData);
      const data = res.data?.data;
      setAadhaarInput('');
      setAadhaarZipFile(null);
      setAadhaarShareCode('');
      setAadhaarVerifyResult({
        type: 'success',
        message: res.data?.message || 'Aadhaar verified successfully.',
        masked: data?.masked_aadhaar ?? (data?.employee?.aadhaar_number
          ? `XXXXXXXX${String(data.employee.aadhaar_number).slice(-4)}`
          : null),
        name: data?.name,
        dob: data?.dob,
        gender: data?.gender,
        address: data?.address,
        provider: data?.provider,
        lastFour: data?.last_four,
      });
      await fetchItem(id);
    } catch (err) {
      const msg = err.response?.data?.message || 'Aadhaar verification failed.';
      setAadhaarVerifyResult({ type: 'error', message: msg });
    } finally {
      setAadhaarVerifying(false);
    }
  };

  useEffect(() => {
    fetchItem(id);
    fetchAssignments(id);
    fetchHistory(id);
    fetchShiftAssignment(id);
    fetchShiftHistory(id);
    fetchAllSites({ status: 'Active', per_page: 100 });
    fetchAllShifts();
    fetchAttendances({ employee_id: id });
    fetchDailyReports({ employee_id: id });
    return () => clearSelected();
  }, [clearSelected, fetchItem, id, fetchAssignments, fetchHistory, fetchShiftAssignment, fetchShiftHistory, fetchAllSites, fetchAllShifts, fetchAttendances, fetchDailyReports]);

  if (employeeLoading || !selected) {
    return <div className="rounded-lg border border-gray-200 bg-white p-8 text-center text-sm text-gray-500">Loading detail...</div>;
  }

  const leaveBalanceTotals = (leaveBalances || []).reduce(
    (acc, b) => ({
      allocated: acc.allocated + parseFloat(b.allocated || 0),
      used: acc.used + parseFloat(b.used || 0),
      remaining: acc.remaining + parseFloat(b.remaining || 0),
    }),
    { allocated: 0, used: 0, remaining: 0 }
  );

  const sections = [
    { title: 'Leaves', path: 'leaves', emptyText: 'No leave records.', columns: [{ header: 'Type', accessorKey: 'type' }, { header: 'Status', accessorKey: 'status' }] },
    { title: 'Payroll', path: 'payroll', emptyText: 'No payroll records.', columns: [{ header: 'Month', accessorKey: 'month' }, { header: 'Net Pay', accessorKey: 'net_pay' }, { header: 'Status', accessorKey: 'status' }] },
  ];

  const profileSections = [
    {
      title: 'Basic Information',
      fields: [
        { label: 'Employee ID', path: 'emp_id' },
        { label: 'Full Name', path: 'full_name' },
        { label: 'Email', render: (employee) => employee.user?.email || '-' },
        { label: 'Date of Birth', path: 'dob' },
        { label: 'Gender', path: 'gender' },
        { label: 'Marital Status', path: 'marital_status' },
        { label: 'Blood Group', path: 'blood_group' },
        { label: 'Contact Number', path: 'contact_number' },
        { label: 'Alternative Number', path: 'personal_number' },
        { label: 'Emergency Contact', path: 'emergency_contact' },
        { label: 'Address', path: 'address' },
      ]
    },
    {
      title: 'Employment Details',
      fields: [
        { label: 'Department', render: (employee) => employee.department?.name || '-' },
        { label: 'Designation', render: (employee) => employee.designation?.name || '-' },
        { label: 'Employment Type', path: 'employment_type' },
        { label: 'Reporting Manager', render: (employee) => employee.manager?.full_name || '-' },
        { label: 'Joining Date', path: 'joining_date' },
        { label: 'Interview Date', path: 'interview_date' },
        { label: 'Probation End Date', path: 'probation_end_date' },
      ]
    },
    {
      title: 'Status & Compliance',
      fields: [
        { label: 'Government ID Type', path: 'government_id_type' },
        { label: 'Highest Qualification', path: 'qualification' },
        { label: 'Employment Bond?', render: (e) => e.employment_bond_status ? 'Yes' : 'No' },
        { label: 'Previously Terminated?', render: (e) => e.previous_termination_status ? 'Yes' : 'No' },
        { label: 'Legal Proceedings?', render: (e) => e.legal_proceedings_status ? 'Yes' : 'No' },
      ]
    },
    {
      title: 'Bank Details (Salary Credit)',
      fields: [
        { label: 'Account Holder Name', path: 'account_holder_name' },
        { label: 'Bank Name', path: 'bank_name' },
        { label: 'Branch', path: 'bank_branch' },
        { label: 'IFSC Code', path: 'bank_ifsc' },
        { label: 'Account Number', path: 'bank_account_number' },
      ]
    },
    {
      title: 'PF & ESIC Details',
      fields: [
        { label: 'PF Account Number', path: 'pf_number' },
        { label: 'UAN', path: 'uan' },
        { label: 'ESIC Number', path: 'esic_number' },
      ]
    },
    {
      title: 'Uploaded Documents',
      fields: [
        { label: 'Profile Photo', render: (e) => e.photo_path ? <a href={`${STORAGE_URL}/${e.photo_path}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-semibold flex items-center gap-1">View Photo</a> : '-' },
        { label: 'Resume', render: (e) => e.resume_path ? <a href={`${STORAGE_URL}/${e.resume_path}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-semibold flex items-center gap-1">View Resume</a> : '-' },
        { label: 'Aadhaar Number', render: (e) => e.aadhaar_number ? `XXXXXXXX${String(e.aadhaar_number).slice(-4)}` : '-' },
        { label: 'Aadhaar Verification', render: (e) => e.aadhaar_verified_at ? <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-xs font-semibold text-green-700"><CheckCircle2 className="h-3.5 w-3.5" /> Verified</span> : (e.aadhaar_number ? <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700"><AlertCircle className="h-3.5 w-3.5" /> Not verified</span> : '-') },
        { label: 'Aadhaar Card', render: (e) => e.aadhaar_path ? <a href={`${STORAGE_URL}/${e.aadhaar_path}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-semibold flex items-center gap-1">View Aadhaar</a> : '-' },
        { label: 'PAN Card', render: (e) => e.pan_path ? <a href={`${STORAGE_URL}/${e.pan_path}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-semibold flex items-center gap-1">View PAN</a> : '-' },
        { label: 'Offer Letter', render: (e) => e.offer_letter_path ? <a href={`${STORAGE_URL}/${e.offer_letter_path}`} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline font-semibold flex items-center gap-1">View Offer Letter</a> : '-' },
      ]
    }
  ];

  const title = selected.full_name || selected.user?.name || `Employee #${selected.id}`;

  const assignedSiteIds = new Set((assignments || []).map((assignment) => Number(assignment.site_id)));
  const availableSites = (allSites || []).filter(
    (site) => site.status === 'Active' && !assignedSiteIds.has(Number(site.id))
  );

  // Action Handlers
  const toggleSiteSelection = (siteId) => {
    setSelectedSiteIds((current) => (
      current.includes(siteId)
        ? current.filter((id) => id !== siteId)
        : [...current, siteId]
    ));
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    setErrors({});
    if (selectedSiteIds.length === 0) {
      setErrors({ site_ids: 'Please select at least one site' });
      return;
    }

    return guard(async () => {
    try {
      await bulkAssignEmployees(selected.id, {
        site_ids: selectedSiteIds,
        role,
        remarks
      });
      setIsAssignModalOpen(false);
      // Reset form
      setSelectedSiteIds([]);
      setRole('');
      setRemarks('');
    } catch (err) {
      setErrors({ general: err.message || 'Failed to assign sites.' });
    }
    });
  };

  const handleTransfer = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!selectedNewSiteId) {
      setErrors({ new_site_id: 'Please select a new site' });
      return;
    }

    return guard(async () => {
    try {
      await transferEmployee(selected.id, {
        current_site_id: parseInt(selectedCurrentSiteId),
        new_site_id: parseInt(selectedNewSiteId),
        role,
        remarks
      });
      setIsTransferModalOpen(false);
      // Reset form
      setSelectedNewSiteId('');
      setRole('');
      setRemarks('');
    } catch (err) {
      setErrors({ general: err.message || 'Failed to transfer employee.' });
    }
    });
  };

  const handleRemove = async (e) => {
    e.preventDefault();
    setErrors({});
    return guard(async () => {
    try {
      await removeEmployee(selected.id, parseInt(selectedCurrentSiteId), remarks);
      setIsRemoveModalOpen(false);
      setRemarks('');
    } catch (err) {
      setErrors({ general: err.message || 'Failed to remove assignment.' });
    }
    });
  };

  const openTransferModal = (currentSiteId) => {
    setSelectedCurrentSiteId(currentSiteId);
    setSelectedNewSiteId('');
    setRole('');
    setRemarks('');
    setErrors({});
    setIsTransferModalOpen(true);
  };

  const openRemoveModal = (currentSiteId) => {
    setSelectedCurrentSiteId(currentSiteId);
    setRemarks('');
    setErrors({});
    setIsRemoveModalOpen(true);
  };

  // Shift handlers
  const handleAssignShift = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!selectedShiftId) {
      setErrors({ shift_id: 'Please select a shift' });
      return;
    }
    return guard(async () => {
      try {
        await assignShift(selected.id, { shift_id: parseInt(selectedShiftId), remarks: shiftRemarks });
        setIsAssignShiftModalOpen(false);
        setSelectedShiftId('');
        setShiftRemarks('');
      } catch (err) {
        setErrors({ general: err.message || 'Failed to assign shift.' });
      }
    });
  };

  const handleChangeShift = async (e) => {
    e.preventDefault();
    setErrors({});
    if (!selectedNewShiftId) {
      setErrors({ new_shift_id: 'Please select a new shift' });
      return;
    }
    return guard(async () => {
      try {
        await changeShift(selected.id, { new_shift_id: parseInt(selectedNewShiftId), remarks: shiftRemarks });
        setIsChangeShiftModalOpen(false);
        setSelectedNewShiftId('');
        setShiftRemarks('');
      } catch (err) {
        setErrors({ general: err.message || 'Failed to change shift.' });
      }
    });
  };

  const handleRemoveShift = async (e) => {
    e.preventDefault();
    setErrors({});
    const shiftIdToRemove = shiftAssignment?.shift_id || selectedCurrentShiftId;
    if (!shiftIdToRemove) {
      setErrors({ general: 'No shift assignment found.' });
      return;
    }
    return guard(async () => {
      try {
        await removeShift(selected.id, shiftIdToRemove, shiftRemarks);
        setIsRemoveShiftModalOpen(false);
        setShiftRemarks('');
        setSelectedCurrentShiftId('');
      } catch (err) {
        setErrors({ general: err.message || 'Failed to remove shift.' });
      }
    });
  };

  const openChangeShiftModal = (currentShiftId) => {
    setSelectedCurrentShiftId(currentShiftId);
    setSelectedNewShiftId('');
    setShiftRemarks('');
    setErrors({});
    setIsChangeShiftModalOpen(true);
  };

  const openRemoveShiftModal = (currentShiftId) => {
    setSelectedCurrentShiftId(currentShiftId);
    setShiftRemarks('');
    setErrors({});
    setIsRemoveShiftModalOpen(true);
  };

  return (
    <div className="space-y-5 pb-10">
      <div>
        <Link to="/dashboard/employees" className="text-sm font-medium text-primary hover:underline">Back to list</Link>
        <h1 className="mt-2 text-2xl font-bold text-gray-900">{title}</h1>
      </div>

      <div className="border-b border-gray-200">
        <nav className="-mb-px flex space-x-8">
          <button
            onClick={() => setActiveTab('profile')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'profile' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Profile Overview
          </button>
          <button
            onClick={() => setActiveTab('sites')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'sites' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Site Allocation & History
          </button>
          <button
            onClick={() => setActiveTab('shifts')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'shifts' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Shift Allocation & History
          </button>
          <button
            onClick={() => setActiveTab('documents')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'documents' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Other Documents
          </button>
          <button
            onClick={() => setActiveTab('attendance')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'attendance' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Attendance
          </button>
          <button
            onClick={() => setActiveTab('history')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'history' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Document History
          </button>
          <button
            onClick={() => setActiveTab('daily_reports')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'daily_reports' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Daily Reports
          </button>
          <button
            onClick={() => setActiveTab('leave')}
            className={`whitespace-nowrap pb-4 px-1 border-b-2 font-medium text-sm ${activeTab === 'leave' ? 'border-primary/30 text-primary' : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}
          >
            Leave
          </button>
        </nav>
      </div>

      {activeTab === 'profile' && (
        <div className="space-y-6">
          {profileSections.map((section) => (
            <div key={section.title} className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
              <div className="border-b border-gray-200 bg-gray-50 px-5 py-3">
                <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">{section.title}</h3>
              </div>
              <div className="grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-3">
                {section.fields.map((field) => (
                  <div key={field.label}>
                    <div className="text-xs font-medium text-gray-500">{field.label}</div>
                    <div className="mt-1 text-sm font-medium text-gray-900">{field.render ? field.render(selected) : (valueAt(selected, field.path) || '-')}</div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Aadhaar Verification</h3>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-gray-600">
                Verify the employee&apos;s Aadhaar via UIDAI Offline e-KYC. Download the share-code-protected Offline e-KYC ZIP from
                <a href="https://myaadhaar.uidai.gov.in/" target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">myaadhaar.uidai.gov.in</a>, then upload it with the 4-digit Share Code.
              </p>
              <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
                <div className="flex flex-col gap-1">
                  <label className="block text-xs font-medium text-gray-500">Offline e-KYC File</label>
                  <input
                    type="file"
                    accept=".zip,.xml"
                    onChange={(e) => setAadhaarZipFile(e.target.files?.[0] ?? null)}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="block text-xs font-medium text-gray-500">Share Code (4 digits)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={aadhaarShareCode}
                    onChange={(e) => setAadhaarShareCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="####"
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="block text-xs font-medium text-gray-500">Aadhaar Number (optional)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    value={aadhaarInput}
                    onChange={(e) => setAadhaarInput(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder={selected?.aadhaar_number ? `Current: XXXXXXXX${String(selected.aadhaar_number).slice(-4)}` : 'Enter 12-digit Aadhaar'}
                    className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={handleVerifyAadhaar}
                    disabled={aadhaarVerifying}
                    className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:bg-gray-300"
                  >
                    {aadhaarVerifying ? 'Verifying...' : 'Verify Aadhaar'}
                  </button>
                </div>
              </div>
              {aadhaarVerifyResult && (
                <div className={`rounded-md px-3 py-2 text-sm ${aadhaarVerifyResult.type === 'success' ? 'bg-green-50 text-green-700 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
                  <div className="flex items-center gap-2">
                    {aadhaarVerifyResult.type === 'success' ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
                    <span>{aadhaarVerifyResult.message}</span>
                  </div>
                  {aadhaarVerifyResult.masked && (
                    <div className="mt-1 text-xs">Masked Aadhaar: {aadhaarVerifyResult.masked}</div>
                  )}
                  {aadhaarVerifyResult.name && (
                    <div className="mt-1 text-xs font-semibold">Name from UIDAI: {aadhaarVerifyResult.name}</div>
                  )}
                  {aadhaarVerifyResult.dob && (
                    <div className="mt-1 text-xs">DOB: {aadhaarVerifyResult.dob}</div>
                  )}
                  {aadhaarVerifyResult.gender && (
                    <div className="mt-1 text-xs">Gender: {aadhaarVerifyResult.gender}</div>
                  )}
                  {aadhaarVerifyResult.address && (
                    <div className="mt-1 text-xs">Address: {aadhaarVerifyResult.address}</div>
                  )}
                  {aadhaarVerifyResult.provider && (
                    <div className="mt-1 text-xs text-gray-500">Verified via: {aadhaarVerifyResult.provider}</div>
                  )}
                </div>
              )}
              <p className="text-xs text-gray-500">
                The ZIP/XML signature is verified locally against pinned UIDAI public certificates. No paid KYC provider is required.
              </p>
            </div>
          </div>

          {sections.map((section) => {
            const rows = valueAt(selected, section.path) || [];
            if (rows.length === 0) return null;
            return (
              <section key={section.title} className="space-y-3">
                <h2 className="text-lg font-semibold text-gray-900">{section.title}</h2>
                <DataTable columns={section.columns} data={Array.isArray(rows) ? rows : []} emptyText={section.emptyText} />
              </section>
            );
          })}
        </div>
      )}

      {/* Sites tab with interactive assignment and history timeline */}
      {activeTab === 'sites' && (
        <div className="space-y-6">
          {/* Current Assignments Card */}
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Current Site Allocation</h3>
              <button 
                onClick={() => {
                  setSelectedSiteIds([]);
                  setRole('');
                  setRemarks('');
                  setErrors({});
                  setIsAssignModalOpen(true);
                }}
                className="flex items-center text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Assign Sites
              </button>
            </div>
            
            <div className="p-5">
              {sitesLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading assignments...</div>
              ) : assignments?.length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <MapPin className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No active site assignments for this employee.
                </div>
              ) : (
                <div className="overflow-x-auto max-w-full">
                  <table className="w-full text-left border-collapse min-w-max text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-gray-150 text-[10px] sm:text-xs font-bold text-gray-500 uppercase tracking-wider bg-gray-50/50">
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Site Name</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Code</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Role</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Assigned At</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-sm">
                      {assignments.map((assignment) => (
                        <tr key={assignment.id} className="hover:bg-gray-50/50">
                          <td className="py-3.5 px-4 font-semibold text-gray-800">
                            {assignment.site?.name || 'Unknown Site'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="text-xs font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded">
                              {assignment.site?.code || 'N/A'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-medium text-gray-600">
                            {assignment.role || 'General Staff'}
                          </td>
                          <td className="py-3.5 px-4 text-gray-500">
                            {assignment.assigned_at ? new Date(assignment.assigned_at).toLocaleDateString() : 'N/A'}
                          </td>
                          <td className="py-3.5 px-4 text-right flex justify-end gap-2">
                            <button
                              onClick={() => openTransferModal(assignment.site_id)}
                              className="flex items-center text-xs font-semibold text-blue-600 hover:text-blue-800 border border-blue-200 hover:border-blue-300 px-2.5 py-1 rounded bg-blue-50/30"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5 mr-1" />
                              Transfer
                            </button>
                            <button
                              onClick={() => openRemoveModal(assignment.site_id)}
                              className="flex items-center text-xs font-semibold text-red-600 hover:text-red-800 border border-red-200 hover:border-red-300 px-2.5 py-1 rounded bg-red-50/30"
                            >
                              <Trash2 className="w-3.5 h-3.5 mr-1" />
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Allocation & Transfer History Card */}
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Allocation & Transfer History Log</h3>
            </div>
            
            <div className="p-5">
              {sitesLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading history...</div>
              ) : siteHistory?.length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <Calendar className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No historical logs found.
                </div>
              ) : (
                <div className="relative border-l border-gray-200 ml-3 space-y-6 py-2">
                  {siteHistory.map((log) => {
                    const hasPrev = !!log.previous_site;
                    const hasNew = !!log.new_site;
                    let typeColor = 'bg-blue-500';
                    let typeText = 'Assigned';

                    if (hasPrev && hasNew) {
                      typeColor = 'bg-amber-500';
                      typeText = 'Transferred';
                    } else if (hasPrev && !hasNew) {
                      typeColor = 'bg-red-500';
                      typeText = 'Removed';
                    }

                    return (
                      <div key={log.id} className="relative pl-6">
                        {/* Dot indicator */}
                        <div className={`absolute -left-1.5 top-1.5 w-3 h-3 rounded-full ${typeColor} ring-4 ring-white`}></div>
                        
                        <div className="bg-gray-50/50 border border-gray-100 rounded-xl p-4">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 mb-2">
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white ${typeColor}`}>
                              {typeText}
                            </span>
                            <span className="text-xs text-gray-500 font-medium">
                              {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                            </span>
                          </div>

                          <div className="text-sm text-gray-700 font-medium space-y-1">
                            {typeText === 'Assigned' && (
                              <p>Assigned to <span className="font-bold text-gray-900">{log.new_site?.name}</span></p>
                            )}
                            {typeText === 'Transferred' && (
                              <p>Transferred from <span className="font-bold text-gray-900">{log.previous_site?.name}</span> to <span className="font-bold text-gray-900">{log.new_site?.name}</span></p>
                            )}
                            {typeText === 'Removed' && (
                              <p>Removed from <span className="font-bold text-gray-900">{log.previous_site?.name}</span></p>
                            )}
                          </div>

                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-gray-100/60 pt-3 text-gray-500">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-gray-400" />
                              <span>Action by: {log.assigned_by?.name || 'System'}</span>
                            </div>
                            <div className="flex items-start gap-1.5">
                              <MessageSquare className="w-3.5 h-3.5 text-gray-400 mt-0.5" />
                              <span>Remarks: {log.remarks || 'No remarks provided'}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Shifts tab with interactive assignment and history timeline */}
      {activeTab === 'shifts' && (
        <div className="space-y-6">
          {/* Current Shift Assignment Card */}
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Current Shift Allocation</h3>
              <button 
                onClick={() => {
                  setSelectedShiftId('');
                  setShiftRemarks('');
                  setErrors({});
                  setIsAssignShiftModalOpen(true);
                }}
                className="flex items-center text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                {shiftAssignment ? 'Change Shift' : 'Assign Shift'}
              </button>
            </div>
            
            <div className="p-5">
              {shiftsLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading assignment...</div>
              ) : !shiftAssignment ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <Clock className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No active shift assignment for this employee.
                </div>
              ) : (
                <div className="overflow-x-auto max-w-full">
                  <table className="w-full text-left border-collapse min-w-max text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-gray-150 text-[10px] sm:text-xs font-bold text-gray-500 uppercase tracking-wider bg-gray-50/50">
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Shift Name</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Start Time</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">End Time</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Grace Period</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Status</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 whitespace-nowrap">Assigned At</th>
                        <th className="py-2 px-2 sm:py-3 sm:px-4 text-right whitespace-nowrap">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 text-xs sm:text-sm">
                      <tr className="hover:bg-gray-50/50">
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 font-semibold text-gray-800">
                          {shiftAssignment.shift?.name || 'Unknown Shift'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 font-medium text-gray-600 whitespace-nowrap">
                          {shiftAssignment.shift?.start_time || '-'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 font-medium text-gray-600 whitespace-nowrap">
                          {shiftAssignment.shift?.end_time || '-'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 font-medium text-gray-600 whitespace-nowrap">
                          {shiftAssignment.shift?.grace_period !== undefined ? `${shiftAssignment.shift.grace_period} mins` : '-'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 font-medium text-gray-600 whitespace-nowrap">
                          {shiftAssignment.shift?.status || '-'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 text-gray-500 whitespace-nowrap">
                          {shiftAssignment.assigned_at ? new Date(shiftAssignment.assigned_at).toLocaleDateString() : 'N/A'}
                        </td>
                        <td className="py-2.5 px-2 sm:py-3.5 sm:px-4 text-right flex justify-end gap-1 sm:gap-2">
                          <button
                            onClick={() => openChangeShiftModal(shiftAssignment.shift_id)}
                            className="flex items-center text-[10px] sm:text-xs font-semibold text-blue-600 hover:text-blue-800 border border-blue-200 hover:border-blue-300 px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded bg-blue-50/30 whitespace-nowrap"
                          >
                            <ArrowLeftRight className="w-3 h-3 sm:w-3.5 sm:h-3.5 mr-0.5 sm:mr-1" />
                            Change
                          </button>
                          <button
                            onClick={() => openRemoveShiftModal(shiftAssignment.shift_id)}
                            className="flex items-center text-[10px] sm:text-xs font-semibold text-red-600 hover:text-red-800 border border-red-200 hover:border-red-300 px-1.5 py-0.5 sm:px-2.5 sm:py-1 rounded bg-red-50/30 whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 mr-0.5 sm:mr-1" />
                            Remove
                          </button>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>

          {/* Shift History Card */}
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Shift Assignment History</h3>
            </div>
            
            <div className="p-5">
              {shiftsLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading history...</div>
              ) : shiftHistory?.length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <Calendar className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No historical logs found.
                </div>
              ) : (
                <div className="relative border-l border-gray-200 ml-3 space-y-6 py-2">
                  {shiftHistory.map((log) => {
                    const hasPrev = !!log.previous_shift;
                    const hasNew = !!log.new_shift;
                    let typeColor = 'bg-blue-500';
                    let typeText = 'Assigned';

                    if (hasPrev && hasNew) {
                      typeColor = 'bg-amber-500';
                      typeText = 'Changed';
                    } else if (hasPrev && !hasNew) {
                      typeColor = 'bg-red-500';
                      typeText = 'Removed';
                    }

                    return (
                      <div key={log.id} className="relative pl-6">
                        <div className={`absolute -left-1.5 top-1.5 w-3 h-3 rounded-full ${typeColor} ring-4 ring-white`}></div>
                        <div className="bg-gray-50/50 border border-gray-100 rounded-xl p-4">
                          <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2 mb-2">
                            <span className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold text-white ${typeColor}`}>
                              {typeText}
                            </span>
                            <span className="text-xs text-gray-500 font-medium">
                              {log.created_at ? new Date(log.created_at).toLocaleString() : ''}
                            </span>
                          </div>
                          <div className="text-sm text-gray-700 font-medium space-y-1">
                            {typeText === 'Assigned' && (
                              <p>Assigned to <span className="font-bold text-gray-900">{log.new_shift?.name}</span></p>
                            )}
                            {typeText === 'Changed' && (
                              <p>Changed from <span className="font-bold text-gray-900">{log.previous_shift?.name}</span> to <span className="font-bold text-gray-900">{log.new_shift?.name}</span></p>
                            )}
                            {typeText === 'Removed' && (
                              <p>Removed from <span className="font-bold text-gray-900">{log.previous_shift?.name}</span></p>
                            )}
                          </div>
                          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-t border-gray-100/60 pt-3 text-gray-500">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-gray-400" />
                              <span>Action by: {log.assigned_by?.name || 'System'}</span>
                            </div>
                            <div className="flex items-start gap-1.5">
                              <MessageSquare className="w-3.5 h-3.5 text-gray-400 mt-0.5" />
                              <span>Remarks: {log.remarks || 'No remarks provided'}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'documents' && (
        <EmployeeDocumentsPage employeeId={id} />
      )}

      {activeTab === 'history' && (
        <DocumentHistory documents={documents} />
      )}

      {activeTab === 'attendance' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Attendance Records</h3>
            </div>
            <div className="p-5">
              {attendancesLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading attendance...</div>
              ) : attendances?.length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <Calendar className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No attendance records found.
                </div>
              ) : (
                <DataTable 
                  columns={[
                    { header: 'Date', accessorKey: 'date', cell: ({ getValue }) => {
                      const val = getValue();
                      if (!val) return '-';
                      const d = new Date(val);
                      const dd = String(d.getDate()).padStart(2, '0');
                      const mm = String(d.getMonth() + 1).padStart(2, '0');
                      const yy = String(d.getFullYear()).slice(-2);
                      return `${dd}/${mm}/${yy}`;
                    }},
                    { header: 'Check In', accessorKey: 'check_in', cell: ({ getValue }) => {
                      const val = getValue();
                      if (!val) return '-';
                      const d = new Date(val);
                      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                    }},
                    { header: 'Check Out', accessorKey: 'check_out', cell: ({ getValue, row }) => {
                      const val = getValue();
                      if (!val) return '-';
                      const d = new Date(val);
                      const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
                      return row?.original?.is_auto_checkout ? `${time} (auto)` : time;
                    }},
                    { header: 'Working Hours', accessorKey: 'working_hours', cell: ({ getValue }) => {
                      const val = getValue();
                      if (val == null) return '-';
                      const h = Math.floor(Number(val));
                      const m = Math.round((Number(val) - h) * 60);
                      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                    }},
                    { header: 'Overtime', accessorKey: 'overtime_hours', cell: ({ getValue }) => {
                      const val = getValue();
                      if (val == null) return '-';
                      const h = Math.floor(Number(val));
                      const m = Math.round((Number(val) - h) * 60);
                      return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
                    }},
                    { header: 'Status', cell: ({ row }) => {
                      const rec = row.original || {};
                      const mins = Number(rec.late_minutes);
                      const isEarly = mins < 0;
                      const raw = rec.status || '-';
                      if (isEarly) return `Early (${Math.abs(mins).toFixed(2).replace(/\.00$/, '')}m)`;
                      if (rec.is_late && mins > 0) return `Late (${mins.toFixed(2).replace(/\.00$/, '')}m)`;
                      return raw;
                    }},
                    { header: 'Site', cell: ({ row }) => row.original.site?.name || '-' }
                  ]} 
                  data={attendances} 
                  emptyText="No attendance records." 
                />
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'daily_reports' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Daily Progress Reports</h3>
              <Link 
                to={`/dashboard/daily-reports/new`}
                className="flex items-center text-xs font-bold bg-primary text-white px-3 py-1.5 rounded-lg hover:bg-primary/90 transition-colors"
              >
                <Plus className="w-3.5 h-3.5 mr-1" />
                Add Report
              </Link>
            </div>
            <div className="p-5">
              {dailyReportsLoading ? (
                <div className="text-center py-4 text-sm text-gray-500">Loading reports...</div>
              ) : dailyReports?.length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <FileText className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No daily progress reports found.
                </div>
              ) : (
                <DataTable 
                  columns={[
                    { header: 'Date', accessorKey: 'date' },
                    { header: 'Hours', accessorKey: 'hours_worked', cell: ({ row }) => formatHoursOrDash(row.original.hours_worked) },
                    { header: 'Site', accessorKey: 'site.name', cell: ({ row }) => row.original.site?.name || '-' },
                    { header: 'Status', accessorKey: 'status' },
                    { 
                      id: 'actions', 
                      header: 'Actions', 
                      cell: ({row}) => (
                        <Link 
                          to={`/dashboard/daily-reports/${row.original.id}`}
                          className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                        >
                          View
                        </Link>
                      )
                    }
                  ]} 
                  data={dailyReports} 
                  emptyText="No daily reports." 
                />
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'leave' && (
        <div className="space-y-6">
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Leave Balances</h3>
              <Link 
                to="/dashboard/leave-management/balances"
                className="text-blue-600 hover:text-blue-800 text-sm font-medium"
              >
                View Full Leave Balances
              </Link>
            </div>
            <div className="p-5">
              {leaveBalancesLoading ? (
                <div className="text-center py-6 text-sm text-gray-500">Loading leave balances...</div>
              ) : leaveBalancesError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  {leaveBalancesError}
                </div>
              ) : (leaveBalances || []).length === 0 ? (
                <div className="text-center py-8 text-sm text-gray-500">
                  <Calendar className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                  No leave balances found for this employee yet.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                    <div className="bg-gray-50 rounded-lg border border-gray-200 p-4">
                      <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Total Allocated</p>
                      <p className="text-2xl font-bold text-gray-900 mt-1">{leaveBalanceTotals.allocated.toFixed(1)}</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg border border-gray-200 p-4">
                      <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Used</p>
                      <p className="text-2xl font-bold text-orange-600 mt-1">{leaveBalanceTotals.used.toFixed(1)}</p>
                    </div>
                    <div className="bg-gray-50 rounded-lg border border-gray-200 p-4">
                      <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Remaining</p>
                      <p className="text-2xl font-bold text-green-600 mt-1">{leaveBalanceTotals.remaining.toFixed(1)}</p>
                    </div>
                  </div>
                  <DataTable
                    columns={[
                      { header: 'Leave Type', accessorKey: 'leave_type.name', cell: ({ row }) => row.original.leave_type?.name || '-' },
                      { header: 'Year', accessorKey: 'year' },
                      { header: 'Allocated', accessorKey: 'allocated', cell: ({ getValue }) => <span className="font-medium">{getValue() ?? '-'}</span> },
                      { header: 'Used', accessorKey: 'used', cell: ({ getValue }) => <span className="font-medium text-orange-600">{getValue() ?? '-'}</span> },
                      { header: 'Remaining', accessorKey: 'remaining', cell: ({ getValue }) => <span className="font-semibold text-green-600">{getValue() ?? '-'}</span> },
                      { header: 'Carry Fwd', accessorKey: 'carry_forward', cell: ({ getValue }) => getValue() ?? '-' },
                      { header: 'Expired', accessorKey: 'expired', cell: ({ getValue }) => <span className="text-red-500">{getValue() ?? '-'}</span> },
                    ]}
                    data={leaveBalances}
                    emptyText="No leave balances found."
                  />
                </>
              )}
            </div>
          </div>
          
          <div className="rounded-lg border border-gray-200 bg-white overflow-hidden shadow-sm">
            <div className="border-b border-gray-200 bg-gray-50 px-5 py-3 flex justify-between items-center">
              <h3 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Leave Requests</h3>
            </div>
            <div className="p-5">
              <Link 
                to="/dashboard/leave-management/requests"
                className="text-blue-600 hover:text-blue-800 text-sm font-medium"
              >
                View Leave Requests
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Modal - Assign Employee to Site */}
      {isAssignModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">Assign Sites</h2>
              <button onClick={() => setIsAssignModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleAssign} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700 uppercase">Select Sites *</label>
                  <span className="text-[11px] text-gray-400">{selectedSiteIds.length} selected</span>
                </div>
                <div className="max-h-56 overflow-y-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
                  {availableSites.length === 0 ? (
                    <p className="p-3 text-xs text-gray-500">
                      This employee is already assigned to every active site.
                    </p>
                  ) : availableSites.map((site) => (
                    <label
                      key={site.id}
                      className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50"
                    >
                      <input
                        type="checkbox"
                        checked={selectedSiteIds.includes(site.id)}
                        onChange={() => toggleSiteSelection(site.id)}
                        className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary"
                      />
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-gray-800 truncate">{site.name}</span>
                        <span className="block text-xs text-gray-500">
                          {site.code || 'No Code'}{site.city ? ` · ${site.city}` : ''}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                {errors.site_ids && <p className="text-red-500 text-xs mt-1">{errors.site_ids}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Role / Designation at Site</label>
                <input 
                  type="text" 
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g. Supervisor, Site Engineer, Worker"
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks</label>
                <textarea 
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason or notes for the assignment..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                ></textarea>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button 
                  type="button" 
                  onClick={() => setIsAssignModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={submitting}
                  className="px-4 py-2 bg-primary text-white rounded-lg text-xs hover:bg-primary/90 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Saving...' : 'Assign Selected'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal - Transfer Employee */}
      {isTransferModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">Transfer Employee</h2>
              <button onClick={() => setIsTransferModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleTransfer} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">New Site *</label>
                <select
                  value={selectedNewSiteId}
                  onChange={(e) => setSelectedNewSiteId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                >
                  <option value="">Select new active site...</option>
                  {allSites?.filter(s => s.status === 'Active' && s.id !== parseInt(selectedCurrentSiteId)).map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.code || 'No Code'})</option>
                  ))}
                </select>
                {errors.new_site_id && <p className="text-red-500 text-xs mt-1">{errors.new_site_id}</p>}
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Role / Designation at New Site</label>
                <input 
                  type="text" 
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  placeholder="e.g. Supervisor, Site Engineer, Worker"
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks / Reason *</label>
                <textarea 
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason for site transfer..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                ></textarea>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button 
                  type="button" 
                  onClick={() => setIsTransferModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={submitting}
                  className="px-4 py-2 bg-primary text-white rounded-lg text-xs hover:bg-primary/90 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Saving...' : 'Confirm Transfer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Shift Modals */}
      {isAssignShiftModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">{shiftAssignment ? 'Change Shift' : 'Assign Shift'}</h2>
              <button onClick={() => setIsAssignShiftModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAssignShift} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Select Shift *</label>
                <select
                  value={selectedShiftId}
                  onChange={(e) => setSelectedShiftId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                >
                  <option value="">Choose a shift...</option>
                  {allShifts?.filter(s => s.status === 'Active').map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.start_time} - {s.end_time})</option>
                  ))}
                </select>
                {errors.shift_id && <p className="text-red-500 text-xs mt-1">{errors.shift_id}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks</label>
                <textarea 
                  value={shiftRemarks}
                  onChange={(e) => setShiftRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason or notes..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                ></textarea>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button type="button" onClick={() => setIsAssignShiftModalOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50">Cancel</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 bg-primary text-white rounded-lg text-xs hover:bg-primary/90 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed">
                  {submitting ? 'Saving...' : (shiftAssignment ? 'Change Shift' : 'Assign Shift')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isChangeShiftModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">Change Shift</h2>
              <button onClick={() => setIsChangeShiftModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangeShift} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">New Shift *</label>
                <select
                  value={selectedNewShiftId}
                  onChange={(e) => setSelectedNewShiftId(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                >
                  <option value="">Select new shift...</option>
                  {allShifts?.filter(s => s.status === 'Active' && s.id !== parseInt(selectedCurrentShiftId)).map(s => (
                    <option key={s.id} value={s.id}>{s.name} ({s.start_time} - {s.end_time})</option>
                  ))}
                </select>
                {errors.new_shift_id && <p className="text-red-500 text-xs mt-1">{errors.new_shift_id}</p>}
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks *</label>
                <textarea 
                  value={shiftRemarks}
                  onChange={(e) => setShiftRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason for change..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                ></textarea>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button type="button" onClick={() => setIsChangeShiftModalOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50">Cancel</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 bg-primary text-white rounded-lg text-xs hover:bg-primary/90 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed">
                  {submitting ? 'Saving...' : 'Confirm Change'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isRemoveShiftModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">Remove Shift Assignment</h2>
              <button onClick={() => setIsRemoveShiftModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRemoveShift} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}
              <p className="text-sm text-gray-600">
                Are you sure you want to remove this employee's shift assignment? This will be logged in the history.
              </p>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks / Reason *</label>
                <textarea 
                  value={shiftRemarks}
                  onChange={(e) => setShiftRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason for removal..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                ></textarea>
              </div>
              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button type="button" onClick={() => setIsRemoveShiftModalOpen(false)} className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50">Cancel</button>
                <button type="submit" disabled={submitting} className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs hover:bg-red-700 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed">
                  {submitting ? 'Removing...' : 'Remove Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal - Remove Employee from Site */}
      {isRemoveModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl overflow-hidden">
            <div className="flex justify-between items-center px-6 py-4 border-b border-gray-150">
              <h2 className="text-lg font-bold text-gray-900">Remove from Site</h2>
              <button onClick={() => setIsRemoveModalOpen(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            
            <form onSubmit={handleRemove} className="p-6 space-y-4">
              {errors.general && (
                <div className="bg-red-50 text-red-700 p-3 rounded-lg text-xs flex items-center">
                  <ShieldAlert className="w-4 h-4 mr-2" />
                  {errors.general}
                </div>
              )}

              <p className="text-sm text-gray-600">
                Are you sure you want to remove this employee from the site assignment? This will log this removal in their history.
              </p>

              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks / Reason *</label>
                <textarea 
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  rows="3"
                  placeholder="Reason for removal..."
                  className="w-full px-3 py-2 border border-gray-250 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                ></textarea>
              </div>

              <div className="flex justify-end gap-3 pt-4 border-t border-gray-150">
                <button 
                  type="button" 
                  onClick={() => setIsRemoveModalOpen(false)}
                  className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg text-xs hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button 
                  type="submit" 
                  disabled={submitting}
                  className="px-4 py-2 bg-red-600 text-white rounded-lg text-xs hover:bg-red-700 font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed"
                >
                  {submitting ? 'Removing...' : 'Remove Assignment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <ActivityLogTimeline loggableType="App\\Models\\Employee" loggableId={id} />
    </div>
  );
}
