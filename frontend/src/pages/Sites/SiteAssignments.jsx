import { useEffect, useMemo, useState } from 'react';
import { MapPin, UserPlus, Users, Trash2, ShieldAlert, Search, Building2 } from 'lucide-react';
import { useSiteStore } from '../../store/siteStore';
import { useEmployeeStore } from '../../store/employeeStore';
import { employeeSiteService } from '../../services/employeeSiteService';
import { useSubmitGuard } from '../../hooks/useSubmitGuard';

const ROLE_OPTIONS = ['Project Manager', 'Supervisor', 'Engineer', 'Foreman', 'General Staff'];

export default function SiteAssignments() {
  const { items: sites, fetchItems: fetchSites, loading: sitesLoading } = useSiteStore();
  const { employees, fetchEmployees, loading: employeesLoading } = useEmployeeStore();
  const { submitting, guard } = useSubmitGuard();

  const [selectedSiteId, setSelectedSiteId] = useState('');
  const [assigned, setAssigned] = useState([]);
  const [assignedLoading, setAssignedLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState([]);
  const [role, setRole] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    fetchSites({ per_page: 200, status: 'Active' });
    fetchEmployees({ per_page: 500 });
  }, []);

  const selectedSite = useMemo(
    () => (sites || []).find((s) => String(s.id) === String(selectedSiteId)) || null,
    [sites, selectedSiteId]
  );

  const loadAssigned = async (siteId) => {
    if (!siteId) {
      setAssigned([]);
      return;
    }
    setAssignedLoading(true);
    setError('');
    try {
      const data = await employeeSiteService.getSiteEmployees(siteId);
      setAssigned(Array.isArray(data) ? data : []);
    } catch (e) {
      console.error(e);
      setError('Failed to load assigned employees for this site.');
      setAssigned([]);
    } finally {
      setAssignedLoading(false);
    }
  };

  useEffect(() => {
    loadAssigned(selectedSiteId);
    setSelectedEmployeeIds([]);
    setSuccess('');
    setError('');
  }, [selectedSiteId]);

  const assignedIds = useMemo(() => new Set((assigned || []).map((a) => String(a.id))), [assigned]);

  const availableEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (employees || []).filter((emp) => {
      if (assignedIds.has(String(emp.id))) return false;
      if (!q) return true;
      const name = String(emp.full_name || emp.name || `${emp.first_name || ''} ${emp.last_name || ''}`).toLowerCase();
      const code = String(emp.emp_id || emp.employee_code || emp.code || '').toLowerCase();
      return name.includes(q) || code.includes(q);
    });
  }, [employees, assignedIds, search]);

  const toggleEmployee = (id) => {
    setSelectedEmployeeIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleAssign = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!selectedSiteId) {
      setError('Select a site first.');
      return;
    }
    if (selectedEmployeeIds.length === 0) {
      setError('Select at least one employee to assign.');
      return;
    }

    await guard(async () => {
      try {
        const results = await Promise.allSettled(
          selectedEmployeeIds.map((empId) =>
            employeeSiteService.assign(empId, {
              site_id: Number(selectedSiteId),
              role: role || null,
              remarks: remarks || null,
            })
          )
        );

        const failed = results.filter((r) => r.status === 'rejected');
        const succeeded = results.length - failed.length;

        if (succeeded > 0) {
          setSuccess(`${succeeded} employee${succeeded === 1 ? '' : 's'} assigned to ${selectedSite?.name || 'site'}${role ? ` as ${role}` : ''}.`);
          setSelectedEmployeeIds([]);
          setRemarks('');
          await loadAssigned(selectedSiteId);
        }

        if (failed.length > 0) {
          const firstMsg = failed[0]?.reason?.response?.data?.message || 'Some assignments failed.';
          setError(`${failed.length} assignment${failed.length === 1 ? '' : 's'} failed. ${firstMsg}`);
        }
      } catch (err) {
        console.error(err);
        setError(err?.response?.data?.message || 'Failed to assign employees.');
      }
    });
  };

  const handleRemove = async (employee) => {
    if (!selectedSiteId) return;
    const name = employee.full_name || employee.name || `${employee.first_name || ''} ${employee.last_name || ''}`.trim() || 'this employee';
    const ok = window.confirm(`Remove ${name} from ${selectedSite?.name || 'this site'}?`);
    if (!ok) return;

    setError('');
    setSuccess('');
    try {
      await employeeSiteService.remove(employee.id, selectedSiteId, 'Removed from Site Assignments page');
      setSuccess(`${name} removed from ${selectedSite?.name || 'site'}.`);
      await loadAssigned(selectedSiteId);
    } catch (err) {
      console.error(err);
      setError(err?.response?.data?.message || 'Failed to remove employee from site.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <UserPlus className="w-6 h-6 text-blue-600" />
            Site Assignments
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Assign employees to a site. Intended for project managers and supervisors.
          </p>
        </div>
      </div>

      {(error || success) && (
        <div className={`rounded-lg px-4 py-3 text-sm flex items-start gap-2 ${error ? 'bg-red-50 text-red-700 border border-red-200' : 'bg-green-50 text-green-700 border border-green-200'}`}>
          {error && <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0" />}
          <span>{error || success}</span>
        </div>
      )}

      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5">
        <label className="block text-xs font-bold text-gray-700 uppercase mb-2">Select Site</label>
        <div className="relative max-w-xl">
          <Building2 className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <select
            value={selectedSiteId}
            onChange={(e) => setSelectedSiteId(e.target.value)}
            className="w-full pl-9 pr-3 py-2.5 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
          >
            <option value="">{sitesLoading ? 'Loading sites...' : 'Choose a site...'}</option>
            {(sites || []).map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}{site.code ? ` (${site.code})` : ''}
              </option>
            ))}
          </select>
        </div>
        {selectedSite && (
          <div className="mt-3 text-xs text-gray-500 flex items-center gap-2">
            <MapPin className="w-3.5 h-3.5" />
            <span>{[selectedSite.city, selectedSite.state].filter(Boolean).join(', ') || 'No location details'}</span>
            <span className="text-gray-300">|</span>
            <span>Status: {selectedSite.status || 'N/A'}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-200 bg-gray-50 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Assigned Employees</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                {selectedSite ? `${assigned.length} employee${assigned.length === 1 ? '' : 's'} assigned` : 'Select a site to view assignments'}
              </p>
            </div>
            <Users className="w-5 h-5 text-gray-400" />
          </div>

          <div className="p-5">
            {!selectedSiteId ? (
              <div className="text-center py-10 text-sm text-gray-500">
                <MapPin className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                Pick a site to see its assigned employees.
              </div>
            ) : assignedLoading ? (
              <div className="text-center py-10 text-sm text-gray-500">Loading assignments...</div>
            ) : assigned.length === 0 ? (
              <div className="text-center py-10 text-sm text-gray-500">
                <Users className="w-8 h-8 mx-auto text-gray-300 mb-2" />
                No employees assigned to this site yet.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-gray-150 text-xs font-bold text-gray-500 uppercase tracking-wider">
                      <th className="py-2 pr-3">Employee</th>
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">Role</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {assigned.map((emp) => (
                      <tr key={emp.id} className="hover:bg-gray-50/50">
                        <td className="py-3 pr-3 font-medium text-gray-800">
                          {emp.full_name || emp.name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Unknown'}
                        </td>
                        <td className="py-3 pr-3 text-gray-600">
                          {emp.emp_id || emp.employee_code || emp.code || '-'}
                        </td>
                        <td className="py-3 pr-3">
                          <span className="inline-flex px-2 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-semibold">
                            {emp.pivot?.role || emp.role || 'General Staff'}
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleRemove(emp)}
                            className="inline-flex items-center text-xs font-semibold text-red-600 hover:text-red-800 border border-red-200 hover:border-red-300 px-2.5 py-1 rounded bg-red-50/30"
                            title="Remove from site"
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

        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-200 bg-gray-50">
            <h2 className="text-sm font-semibold text-gray-800 uppercase tracking-wider">Assign Employees</h2>
            <p className="text-xs text-gray-500 mt-0.5">Choose employees and assign them to the selected site.</p>
          </div>

          <form onSubmit={handleAssign} className="p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Role on Site</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white"
                >
                  <option value="">Select role (optional)</option>
                  {ROLE_OPTIONS.map((r) => (
                    <option key={r} value={r}>{r}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Remarks</label>
                <input
                  type="text"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Optional note"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Find Employees</label>
              <div className="relative">
                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by name or code..."
                  className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="border border-gray-200 rounded-lg max-h-72 overflow-y-auto divide-y divide-gray-100">
              {employeesLoading ? (
                <div className="p-4 text-sm text-gray-500 text-center">Loading employees...</div>
              ) : availableEmployees.length === 0 ? (
                <div className="p-4 text-sm text-gray-500 text-center">
                  {search ? 'No matching employees found.' : 'No available employees to assign.'}
                </div>
              ) : (
                availableEmployees.map((emp) => {
                  const checked = selectedEmployeeIds.includes(emp.id);
                  const name = emp.full_name || emp.name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Unnamed';
                  return (
                    <label key={emp.id} className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-gray-50 ${checked ? 'bg-blue-50/40' : ''}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEmployee(emp.id)}
                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <div className="min-w-0">
                        <div className="text-sm font-medium text-gray-800 truncate">{name}</div>
                        <div className="text-xs text-gray-500">
                          {emp.emp_id || emp.employee_code || emp.code || 'No code'}
                          {emp.designation?.name ? ` · ${emp.designation.name}` : ''}
                        </div>
                      </div>
                    </label>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-gray-100">
              <span className="text-xs text-gray-500">
                {selectedEmployeeIds.length} selected
              </span>
              <button
                type="submit"
                disabled={submitting || !selectedSiteId || selectedEmployeeIds.length === 0}
                className="inline-flex items-center px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold hover:bg-primary/90 disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors"
              >
                <UserPlus className="w-4 h-4 mr-2" />
                {submitting ? 'Assigning...' : 'Assign to Site'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
