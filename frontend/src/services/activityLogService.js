import api from './api';

const unwrap = (response, key) => response?.data?.[key] ?? response?.data ?? [];

export const ACTION_LABELS = {
  created: 'Created',
  updated: 'Updated',
  deleted: 'Deleted',
  force_deleted: 'Permanently deleted',
  restored: 'Restored',
};

export const ACTION_STYLES = {
  created: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  updated: 'bg-blue-500/10 text-blue-700 dark:text-blue-300',
  deleted: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  force_deleted: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  restored: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
};

export const shortEntity = (type) => {
  if (!type) return 'Record';
  const parts = String(type).split('\\');
  return parts[parts.length - 1].replace(/([a-z])([A-Z])/g, '$1 $2');
};

export const formatValue = (value) => {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

export const formatField = (key) =>
  String(key || '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');

export const activityLogService = {
  list: async (params = {}) => {
    const response = await api.get('/activity-logs', { params });
    return {
      logs: unwrap(response, 'activity_logs'),
      pagination: response?.data?.pagination || {},
      filters: response?.data?.filters || { actions: [], entity_types: [] },
    };
  },

  get: async (id) => {
    const response = await api.get(`/activity-logs/${id}`);
    return response?.data?.activity_log || null;
  },
};

export default activityLogService;
