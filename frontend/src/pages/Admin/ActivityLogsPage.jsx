import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { History, Loader2, Search, RefreshCw, ChevronDown, ChevronRight, ChevronLeft, X } from 'lucide-react';
import { format } from 'date-fns';
import { useAuthStore } from '../../store/authStore';
import { isSuperAdmin } from '../../utils/permissions';
import AccessDenied from '../../components/Guards/AccessDenied';
import ActivityLogDiff from '../../components/Activity/ActivityLogDiff';
import activityLogService, { ACTION_LABELS, ACTION_STYLES, shortEntity } from '../../services/activityLogService';

const emptyFilters = {
  q: '',
  action: '',
  loggable_type: '',
  loggable_id: '',
  user_id: '',
  from: '',
  to: '',
};

export default function ActivityLogsPage() {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const [searchParams, setSearchParams] = useSearchParams();

  const [filters, setFilters] = useState(() => ({
    ...emptyFilters,
    loggable_type: searchParams.get('loggable_type') || '',
    loggable_id: searchParams.get('loggable_id') || '',
    user_id: searchParams.get('user_id') || '',
  }));
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, per_page: 25, current_page: 1, last_page: 1 });
  const [options, setOptions] = useState({ actions: [], entity_types: [] });
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState({});
  const [error, setError] = useState('');

  const canView = isSuperAdmin(user, permissions);

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    setError('');
    try {
      const result = await activityLogService.list({ ...filters, page, per_page: 25 });
      setLogs(Array.isArray(result.logs) ? result.logs : []);
      setPagination(result.pagination || {});
      if (result.filters) setOptions(result.filters);
    } catch (err) {
      setError(err?.response?.data?.message || 'Unable to load activity logs.');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [canView, filters, page]);

  useEffect(() => {
    if (!canView) return undefined;
    const timer = setTimeout(load, filters.q ? 300 : 0);
    return () => clearTimeout(timer);
  }, [canView, load, filters.q]);

  const updateFilter = (key, value) => {
    setFilters((p) => ({ ...p, [key]: value }));
    setPage(1);
  };

  const clearFilters = () => {
    setFilters(emptyFilters);
    setPage(1);
    setSearchParams({});
  };

  if (!canView) {
    return <AccessDenied title="Activity Logs" hint="Activity logs are restricted to administrators." />;
  }

  const hasFilters = Object.values(filters).some((v) => v !== '');
  const dateText = (value) => (value ? format(new Date(value), 'dd MMM yyyy, HH:mm:ss') : '—');

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <History className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Activity Logs</h1>
            <p className="text-sm text-muted-foreground">
              Automatic record of every change across the application, including field-level updates.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium border border-input rounded-lg hover:bg-muted transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-border bg-card p-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search description, user, value..."
            value={filters.q}
            onChange={(e) => updateFilter('q', e.target.value)}
            className="w-full rounded-lg border border-input bg-background pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <select
          value={filters.action}
          onChange={(e) => updateFilter('action', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="">All actions</option>
          {options.actions.map((action) => (
            <option key={action} value={action}>{ACTION_LABELS[action] || action}</option>
          ))}
        </select>
        <select
          value={filters.loggable_type}
          onChange={(e) => updateFilter('loggable_type', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        >
          <option value="">All record types</option>
          {options.entity_types.map((type) => (
            <option key={type} value={type}>{shortEntity(type)}</option>
          ))}
        </select>
        <input
          type="number"
          min="1"
          placeholder="Record ID"
          value={filters.loggable_id}
          onChange={(e) => updateFilter('loggable_id', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <input
          type="number"
          min="1"
          placeholder="User ID"
          value={filters.user_id}
          onChange={(e) => updateFilter('user_id', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <input
          type="date"
          value={filters.from}
          onChange={(e) => updateFilter('from', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        />
        <input
          type="date"
          value={filters.to}
          onChange={(e) => updateFilter('to', e.target.value)}
          className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-input px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="w-4 h-4" /> Clear filters
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{error}</div>
      )}

      {/* Logs */}
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {loading && logs.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading activity logs...
          </div>
        ) : logs.length === 0 ? (
          <p className="py-12 text-center text-sm text-muted-foreground">No activity logs match the current filters.</p>
        ) : (
          <div className="divide-y divide-border/70">
            {logs.map((log) => {
              const isOpen = Boolean(expanded[log.id]);
              return (
                <div key={log.id}>
                  <button
                    type="button"
                    onClick={() => setExpanded((p) => ({ ...p, [log.id]: !p[log.id] }))}
                    className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-muted/40 transition-colors"
                  >
                    {isOpen ? (
                      <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                    <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-12 gap-2 items-center">
                      <div className="md:col-span-2 text-xs text-muted-foreground" title={dateText(log.created_at)}>
                        {dateText(log.created_at)}
                      </div>
                      <div className="md:col-span-2">
                        <span className={`inline-block rounded px-2 py-0.5 text-[11px] font-medium ${ACTION_STYLES[log.action] || 'bg-muted text-muted-foreground'}`}>
                          {ACTION_LABELS[log.action] || log.action}
                        </span>
                      </div>
                      <div className="md:col-span-2 truncate text-xs font-medium text-foreground">
                        {shortEntity(log.loggable_type)} #{log.loggable_id}
                      </div>
                      <div className="md:col-span-3 truncate text-sm text-foreground" title={log.description || ''}>
                        {log.description || '—'}
                      </div>
                      <div className="md:col-span-3 truncate text-xs text-muted-foreground">
                        {log.user?.name || 'System'}
                        {log.ip_address ? ` · ${log.ip_address}` : ''}
                      </div>
                    </div>
                  </button>
                  {isOpen && (
                    <div className="border-t border-border/50 bg-muted/20 px-10 py-3 space-y-2">
                      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
                        <span>Entity: <span className="font-mono text-foreground">{log.loggable_type} #{log.loggable_id}</span></span>
                        {log.request_method && <span>Request: <span className="font-mono text-foreground">{log.request_method} {log.request_path}</span></span>}
                        {log.ip_address && <span>IP: <span className="font-mono text-foreground">{log.ip_address}</span></span>}
                        {log.user?.email && <span>User: <span className="text-foreground">{log.user.name} ({log.user.email})</span></span>}
                      </div>
                      <ActivityLogDiff oldValues={log.old_values} newValues={log.new_values} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Pagination */}
      {(pagination.last_page || 0) > 1 && (
        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            Showing {logs.length} of {pagination.total} log(s) · page {pagination.current_page} of {pagination.last_page}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="inline-flex items-center gap-1 rounded border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Previous
            </button>
            <button
              type="button"
              disabled={page >= (pagination.last_page || 1)}
              onClick={() => setPage((p) => p + 1)}
              className="inline-flex items-center gap-1 rounded border border-input px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-40"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
