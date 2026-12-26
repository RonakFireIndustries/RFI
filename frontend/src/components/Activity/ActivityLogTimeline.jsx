import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { History, Loader2, RefreshCw, ExternalLink, ChevronDown, ChevronRight } from 'lucide-react';
import { format, formatDistanceToNow } from 'date-fns';
import { useAuthStore } from '../../store/authStore';
import { isSuperAdmin } from '../../utils/permissions';
import activityLogService, { ACTION_LABELS, ACTION_STYLES, shortEntity } from '../../services/activityLogService';
import ActivityLogDiff from './ActivityLogDiff';

export default function ActivityLogTimeline({ loggableType, loggableId, limit = 30 }) {
  const user = useAuthStore((s) => s.user);
  const permissions = useAuthStore((s) => s.permissions);
  const canView = isSuperAdmin(user, permissions);

  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState({});

  const load = useCallback(async () => {
    if (!canView || !loggableType || !loggableId) return;
    setLoading(true);
    try {
      const result = await activityLogService.list({
        loggable_type: loggableType,
        loggable_id: loggableId,
        per_page: limit,
      });
      setLogs(Array.isArray(result.logs) ? result.logs : []);
    } catch (err) {
      console.error('Failed to load activity timeline', err);
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [canView, loggableType, loggableId, limit]);

  useEffect(() => { load(); }, [load]);

  if (!canView || !loggableType || !loggableId) return null;

  const allLogsUrl = `/dashboard/activity-logs?loggable_type=${encodeURIComponent(loggableType)}&loggable_id=${encodeURIComponent(loggableId)}`;

  return (
    <div className="rounded-lg border border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-semibold text-foreground">Activity History</h3>
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{logs.length}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={load}
            title="Refresh activity"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <Link
            to={allLogsUrl}
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10"
          >
            All logs <ExternalLink className="h-3 w-3" />
          </Link>
        </div>
      </div>

      {loading && logs.length === 0 ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading activity...
        </div>
      ) : logs.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">No activity recorded for this {shortEntity(loggableType).toLowerCase()} yet.</p>
      ) : (
        <div className="divide-y divide-border/70">
          {logs.map((log) => {
            const isOpen = Boolean(expanded[log.id]);
            return (
              <div key={log.id} className="px-4 py-3">
                <button
                  type="button"
                  onClick={() => setExpanded((p) => ({ ...p, [log.id]: !p[log.id] }))}
                  className="flex w-full items-start gap-2 text-left"
                >
                  {isOpen ? (
                    <ChevronDown className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${ACTION_STYLES[log.action] || 'bg-muted text-muted-foreground'}`}>
                        {ACTION_LABELS[log.action] || log.action}
                      </span>
                      <span className="truncate text-sm font-medium text-foreground">{log.description || shortEntity(log.loggable_type)}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      <span>{log.user?.name || 'System'}</span>
                      <span title={log.created_at ? format(new Date(log.created_at), 'PPpp') : ''}>
                        {log.created_at ? formatDistanceToNow(new Date(log.created_at), { addSuffix: true }) : ''}
                      </span>
                      {log.request_method && <span className="font-mono">{log.request_method} {log.request_path}</span>}
                    </div>
                  </div>
                </button>
                {isOpen && (
                  <div className="mt-2 pl-6">
                    <ActivityLogDiff oldValues={log.old_values} newValues={log.new_values} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
