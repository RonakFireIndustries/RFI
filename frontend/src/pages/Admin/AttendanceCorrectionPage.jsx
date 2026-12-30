import { useState, useEffect, useCallback } from 'react';
import { Loader2, Save, Search, RefreshCw, Pencil, X, Clock } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { canCorrectAttendance } from '../../utils/permissions';
import AccessDenied from '../../components/Guards/AccessDenied';
import api from '../../services/api';

const todayStr = () => new Date().toISOString().slice(0, 10);

const toLocalInput = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const toApiDateTime = (value) => {
  if (!value) return null;
  // datetime-local gives "YYYY-MM-DDTHH:mm" (local). Send as "YYYY-MM-DD HH:mm:ss".
  return value.replace('T', ' ') + (value.length === 16 ? ':00' : '');
};

const fmtTime = (value) => {
  if (!value) return '--';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
};

export default function AttendanceCorrectionPage() {
  const user = useAuthStore((s) => s.user);
  const canView = canCorrectAttendance(user);

  const [date, setDate] = useState(todayStr());
  const [employeeId, setEmployeeId] = useState('');
  const [employees, setEmployees] = useState([]);
  const [records, setRecords] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({ check_in: '', check_out: '', status: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!canView) return;
    (async () => {
      try {
        const res = await api.get('/employees', { params: { per_page: 1000 } });
        const list = res.data?.employees?.data || res.data?.employees || res.data || [];
        setEmployees(Array.isArray(list) ? list : []);
      } catch {
        // non-blocking; manual filter still works by id
      }
    })();
  }, [canView]);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const params = { date, per_page: 200 };
      if (employeeId) params.employee_id = employeeId;
      const res = await api.get('/attendances', { params });
      const payload = res.data?.attendances || res.data;
      const list = payload?.data || payload || [];
      setRecords(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load attendance records.');
      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, [canView, date, employeeId]);

  useEffect(() => { load(); }, [load]);

  const startEdit = (rec) => {
    setEditingId(rec.id);
    setNotice('');
    setError('');
    setDraft({
      check_in: toLocalInput(rec.check_in),
      check_out: toLocalInput(rec.check_out),
      status: rec.status || '',
    });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft({ check_in: '', check_out: '', status: '' });
  };

  const save = async (rec) => {
    setSavingId(rec.id);
    setError('');
    setNotice('');
    try {
      const payload = {};
      if (draft.check_in) payload.check_in = toApiDateTime(draft.check_in);
      // Allow clearing checkout by sending null when empty
      payload.check_out = draft.check_out ? toApiDateTime(draft.check_out) : null;
      if (draft.status) payload.status = draft.status;

      await api.put(`/attendances/${rec.id}`, payload);
      setNotice(`Attendance #${rec.id} updated.`);
      setEditingId(null);
      await load();
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to update attendance.');
    } finally {
      setSavingId(null);
    }
  };

  if (!canView) return <AccessDenied />;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-start justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Clock className="w-6 h-6" /> Attendance Correction
          </h1>
          <p className="text-sm text-gray-500 mt-1">Edit check-in / check-out times for attendance records. IT access only.</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-2 px-3 py-2 text-sm border rounded-lg hover:bg-gray-50" disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </button>
      </div>

      <div className="bg-white border border-gray-200 rounded-lg p-4 mb-4 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs font-semibold text-gray-600 mb-1">Date</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="border rounded-lg px-3 py-2 text-sm" />
        </div>
        <div className="min-w-[260px]">
          <label className="block text-xs font-semibold text-gray-600 mb-1">Employee (optional)</label>
          <select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)} className="border rounded-lg px-3 py-2 text-sm w-full">
            <option value="">All employees</option>
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>{emp.full_name || emp.name} {emp.emp_id ? `(${emp.emp_id})` : ''}</option>
            ))}
          </select>
        </div>
        <button onClick={load} className="inline-flex items-center gap-2 px-4 py-2 text-sm bg-primary text-white rounded-lg hover:bg-primary/90">
          <Search className="w-4 h-4" /> Load
        </button>
      </div>

      {error && <div className="mb-4 p-3 rounded-lg bg-red-50 text-red-700 text-sm border border-red-200">{error}</div>}
      {notice && <div className="mb-4 p-3 rounded-lg bg-green-50 text-green-700 text-sm border border-green-200">{notice}</div>}

      <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="text-left p-3 font-semibold text-gray-700">ID</th>
                <th className="text-left p-3 font-semibold text-gray-700">Employee</th>
                <th className="text-left p-3 font-semibold text-gray-700">Date</th>
                <th className="text-left p-3 font-semibold text-gray-700">Check In</th>
                <th className="text-left p-3 font-semibold text-gray-700">Check Out</th>
                <th className="text-left p-3 font-semibold text-gray-700">Status</th>
                <th className="text-left p-3 font-semibold text-gray-700">Site</th>
                <th className="text-right p-3 font-semibold text-gray-700">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {loading ? (
                <tr><td colSpan="8" className="p-8 text-center text-gray-500"><Loader2 className="w-4 h-4 animate-spin inline mr-2" />Loading...</td></tr>
              ) : records.length === 0 ? (
                <tr><td colSpan="8" className="p-8 text-center text-gray-500">No attendance records for this filter.</td></tr>
              ) : records.map((rec) => {
                const isEditing = editingId === rec.id;
                const empName = rec.employee?.full_name || rec.employee?.name || `#${rec.employee_id}`;
                return (
                  <tr key={rec.id} className={isEditing ? 'bg-amber-50/40' : 'hover:bg-gray-50'}>
                    <td className="p-3 text-gray-500">{rec.id}</td>
                    <td className="p-3 font-medium text-gray-900">{empName}</td>
                    <td className="p-3 text-gray-700">{rec.date ? String(rec.date).slice(0, 10) : '--'}</td>
                    <td className="p-3">
                      {isEditing ? (
                        <input type="datetime-local" value={draft.check_in} onChange={(e) => setDraft((d) => ({ ...d, check_in: e.target.value }))} className="border rounded px-2 py-1 text-sm w-[210px]" />
                      ) : (
                        <span className="text-gray-800">{fmtTime(rec.check_in)}</span>
                      )}
                    </td>
                    <td className="p-3">
                      {isEditing ? (
                        <input type="datetime-local" value={draft.check_out} onChange={(e) => setDraft((d) => ({ ...d, check_out: e.target.value }))} className="border rounded px-2 py-1 text-sm w-[210px]" />
                      ) : (
                        <span className="text-gray-800">{fmtTime(rec.check_out)}</span>
                      )}
                    </td>
                    <td className="p-3">
                      {isEditing ? (
                        <select value={draft.status} onChange={(e) => setDraft((d) => ({ ...d, status: e.target.value }))} className="border rounded px-2 py-1 text-sm">
                          <option value="">(unchanged)</option>
                          {['Present', 'Late', 'Absent', 'On Leave', 'Half Day', 'Weekly Off', 'Work From Home'].map((s) => (
                            <option key={s} value={s}>{s}</option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-gray-700">{rec.status || '--'}</span>
                      )}
                    </td>
                    <td className="p-3 text-gray-600">{rec.site?.name || '--'}</td>
                    <td className="p-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center gap-2">
                          <button onClick={() => save(rec)} disabled={savingId === rec.id} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">
                            {savingId === rec.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save
                          </button>
                          <button onClick={cancelEdit} disabled={savingId === rec.id} className="inline-flex items-center gap-1 px-3 py-1.5 rounded border hover:bg-gray-50">
                            <X className="w-3.5 h-3.5" /> Cancel
                          </button>
                        </div>
                      ) : (
                        <button onClick={() => startEdit(rec)} className="inline-flex items-center gap-1 px-3 py-1.5 rounded border hover:bg-gray-50">
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-gray-400 mt-3">Tip: clearing check-out and saving will remove the check-out time. Check-in/out are saved as local date-time.</p>
    </div>
  );
}
