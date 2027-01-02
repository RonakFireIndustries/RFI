import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Eye, Plus, RefreshCw, XCircle } from 'lucide-react';
import { leaveRequestsService } from '../../services/leaveRequestsService';
import { leaveBalancesService } from '../../services/leaveBalancesService';
import DataTable from '../../components/Shared/DataTable';

export default function MyLeaveRequestsPage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [balances, setBalances] = useState([]);
  const [balancesLoading, setBalancesLoading] = useState(true);
  const [balanceYear, setBalanceYear] = useState(new Date().getFullYear());

  const fetchMyLeaves = async () => {
    setLoading(true);
    try {
      const response = await leaveRequestsService.myList({ per_page: 100 });
      const data = response?.data;
      const list = data?.leave_requests || (data?.data?.leave_requests) || [];
      setItems(list);
    } catch (err) {
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const fetchMyBalances = async (year = balanceYear) => {
    setBalancesLoading(true);
    try {
      const response = await leaveBalancesService.myBalances({ year });
      const data = response?.data?.data || response?.data || {};
      setBalances(data.leave_balances || []);
      if (data.year) setBalanceYear(data.year);
    } catch (err) {
      setBalances([]);
    } finally {
      setBalancesLoading(false);
    }
  };

  useEffect(() => {
    fetchMyLeaves();
    fetchMyBalances(new Date().getFullYear());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCancel = async (id) => {
    if (!confirm('Are you sure you want to cancel this leave request?')) return;
    const comments = prompt('Please provide a reason for cancellation:');
    if (!comments) return;
    try {
      await leaveRequestsService.cancel(id, { comments });
      fetchMyLeaves();
      fetchMyBalances(balanceYear);
    } catch (error) {
      alert('Failed to cancel: ' + (error.response?.data?.message || error.message));
    }
  };

  const activeItems = (items || []).filter((item) => item.status !== 'Cancelled');

  const totals = useMemo(() => {
    return balances.reduce(
      (acc, b) => {
        acc.allocated += Number(b.allocated || 0);
        acc.used += Number(b.used || 0);
        acc.remaining += Number(b.remaining || 0);
        return acc;
      },
      { allocated: 0, used: 0, remaining: 0 }
    );
  }, [balances]);

  const pendingCount = useMemo(
    () => (items || []).filter((i) => i.status === 'Submitted' || i.status === 'Pending').length,
    [items]
  );

  const columns = [
    { header: 'Type', accessorKey: 'leave_type.name' },
    {
      header: 'From',
      accessorKey: 'start_date',
      cell: ({ getValue }) => {
        const v = getValue();
        return v ? new Date(v).toLocaleDateString() : '--';
      }
    },
    {
      header: 'To',
      accessorKey: 'end_date',
      cell: ({ getValue }) => {
        const v = getValue();
        return v ? new Date(v).toLocaleDateString() : '--';
      }
    },
    { header: 'Days', accessorKey: 'total_days' },
    {
      header: 'Status',
      accessorKey: 'status',
      cell: ({ row }) => {
        const s = row.original.status;
        const badgeClass = s === 'Approved' ? 'bg-green-100 text-green-800' :
          s === 'Rejected' ? 'bg-red-100 text-red-800' :
          s === 'Submitted' ? 'bg-blue-100 text-blue-800' :
          'bg-gray-100 text-gray-800';
        return (
          <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${badgeClass}`}>
            {s}
          </span>
        );
      }
    },
    {
      id: 'actions',
      header: 'Actions',
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Link
            to={`/dashboard/my-leaves/${row.original.id}`}
            className="inline-flex items-center rounded-md border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50"
          >
            <Eye className="w-3.5 h-3.5 mr-1" />
            View
          </Link>
          {(row.original.status === 'Submitted' || row.original.status === 'Draft') && (
            <button
              onClick={() => handleCancel(row.original.id)}
              className="inline-flex items-center rounded-md border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50"
            >
              <XCircle className="w-3.5 h-3.5 mr-1" />
              Cancel
            </button>
          )}
        </div>
      )
    }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">My Leaves</h1>
          <p className="text-gray-500 text-sm mt-1">View your leave balance and manage your leave requests.</p>
        </div>
        <Link
          to="/dashboard/my-leaves/new"
          className="inline-flex items-center justify-center sm:w-auto bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors"
        >
          <Plus className="w-4 h-4 mr-2" />
          Apply Leave
        </Link>
      </div>

      {/* Leave balance summary */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 px-5 py-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-lg bg-blue-50 text-blue-600">
              <CalendarDays className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-sm font-bold text-gray-900">My Leave Balance ({balanceYear})</h2>
              <p className="text-xs text-gray-500">
                Balances refresh every year. Unused leaves do not carry forward.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchMyBalances(balanceYear)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-600 hover:text-gray-900 px-2 py-1 rounded-md hover:bg-gray-50"
            title="Refresh balances"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${balancesLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {balancesLoading ? (
          <div className="text-center py-8 text-gray-500 text-sm">Loading balances...</div>
        ) : balances.length === 0 ? (
          <div className="px-5 py-8 text-sm text-gray-500">
            No leave balance found for {balanceYear}. If leave types are configured, balances will appear here automatically.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-5 border-b border-gray-100 bg-gray-50/50">
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Total Allocated</p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{totals.allocated.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Used</p>
                <p className="text-2xl font-bold text-orange-600 mt-1">{totals.used.toFixed(1)}</p>
              </div>
              <div>
                <p className="text-xs text-gray-500 uppercase tracking-wider font-semibold">Remaining</p>
                <p className="text-2xl font-bold text-green-600 mt-1">{totals.remaining.toFixed(1)}</p>
                {pendingCount > 0 && (
                  <p className="text-xs text-amber-600 mt-1">{pendingCount} request(s) awaiting approval</p>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead className="bg-white">
                  <tr className="text-left text-xs uppercase tracking-wider text-gray-500 border-b border-gray-100">
                    <th className="px-5 py-3 font-semibold">Leave Type</th>
                    <th className="px-5 py-3 font-semibold">Allocated</th>
                    <th className="px-5 py-3 font-semibold">Used</th>
                    <th className="px-5 py-3 font-semibold">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {balances.map((b) => {
                    const remaining = Number(b.remaining || 0);
                    const allocated = Number(b.allocated || 0);
                    const used = Number(b.used || 0);
                    const pct = allocated > 0 ? Math.min(100, Math.max(0, (used / allocated) * 100)) : 0;
                    return (
                      <tr key={b.id} className="hover:bg-gray-50/60">
                        <td className="px-5 py-3">
                          <div className="font-medium text-gray-900">{b.leave_type?.name || 'Leave'}</div>
                          <div className="mt-1 h-1.5 w-28 rounded-full bg-gray-100 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${remaining <= 0 ? 'bg-red-400' : remaining <= 2 ? 'bg-amber-400' : 'bg-green-500'}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </td>
                        <td className="px-5 py-3 text-gray-700">{allocated.toFixed(1)}</td>
                        <td className="px-5 py-3 text-orange-600 font-medium">{used.toFixed(1)}</td>
                        <td className={`px-5 py-3 font-semibold ${remaining <= 0 ? 'text-red-600' : 'text-green-600'}`}>
                          {remaining.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-200">
          <h2 className="text-sm font-bold text-gray-900">My Leave Requests</h2>
          <p className="text-xs text-gray-500 mt-0.5">Your submitted and past leave requests.</p>
        </div>
        {loading ? (
          <div className="text-center py-10 text-gray-500">Loading...</div>
        ) : (
          <DataTable
            columns={columns}
            data={activeItems}
            emptyText="No leave requests found."
          />
        )}
      </div>
    </div>
  );
}
