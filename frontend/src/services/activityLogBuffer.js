const STORAGE_KEY = 'activity-log-buffer';

// Simple client id: persisted across reloads, unique per session.
let clientIdCounter = 0;
const getClientId = () => {
  let cid = localStorage.getItem('activity-log-client-id');
  if (!cid) {
    cid = `cli-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem('activity-log-client-id', cid);
  }
  return cid;
};
const FLUSH_INTERVAL_MS = 30_000;  // 30 seconds
const MAX_QUEUE_SIZE = 50;         // upload immediately at 50 entries
const SKIP_ENDPOINTS = new Set([
  '/login', '/logout', '/activity-logs', '/chat/*', '/notifications/*', '/push-subscriptions',
]);

// Normalise a fetch endpoint against the skip list (trailing slash tolerant).
const shouldSkip = (endpoint) => {
  const normalized = endpoint.replace(/\/+$/, '');
  return Array.from(SKIP_ENDPOINTS).some((pattern) => {
    if (pattern.endsWith('/*')) {
      const prefix = pattern.slice(0, -2);
      return normalized.startsWith(prefix);
    }
    return normalized === pattern;
  });
};

// Compute the minimal payload for a single log entry.
const makeEntry = ({ entity, entityId, action, oldValues, newValues, requestPath, requestMethod }) => ({
  entity,
  entity_id: entityId,
  action,
  old_values: oldValues || [],
  new_values: newValues || [],
  request_path: requestPath || '',
  request_method: requestMethod || 'POST',
  client_id: getClientId(), // per-session idempotent key for this tab/window
});

// Try to retrieve a GET snapshot from localStorage for diffing.
const getSnapshot = (entityType, entityId) => {
  try {
    const snapshots = JSON.parse(localStorage.getItem('activity-log-snapshots') || '{}');
    return snapshots[`${entityType}:${entityId}`] || null;
  } catch {
    return null;
  }
};

// Store a GET response snapshot for later diffing.
const setSnapshot = (entityType, entityId, data) => {
  try {
    const snapshots = JSON.parse(localStorage.getItem('activity-log-snapshots') || '{}');
    snapshots[`${entityType}:${entityId}`] = data;
    localStorage.setItem('activity-log-snapshots', JSON.stringify(snapshots));
  } catch {
    /* persist failure is non-blocking */
  }
};

// Evict oldest entries when localStorage approaches quota.
const evictOldest = () => {
  try {
    const key = STORAGE_KEY;
    const raw = localStorage.getItem(key);
    if (!raw) return;
    const queue = JSON.parse(raw);
    if (queue.length <= MAX_QUEUE_SIZE) return;
    // Keep the newest MAX_QUEUE_SIZE items.
    localStorage.setItem(key, JSON.stringify(queue.slice(-MAX_QUEUE_SIZE)));
  } catch {
    /* ignore */
  }
};

// Flush the entire queue to the server in one bulk POST.
const flush = async () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;

    const queue = JSON.parse(raw);
    if (!queue.length) return;

    // Always evict after a successful flush so storage doesn't grow unboundedly.
    localStorage.removeItem(STORAGE_KEY);

    const formData = new FormData();
    queue.forEach((entry) => formData.append('entries[]', JSON.stringify(entry)));

    const response = await fetch(`${window.location.origin}/api/v1/activity-logs/batch`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Activity-Client-Buffered': '1',
      },
      body: formData,
    });

    if (!response.ok) {
      console.warn('Activity log batch flush failed, re-queueing', await response.text());
      // Re-queue what we can; keep any that failed at the tail.
      const failed = JSON.parse(await response.text());
      localStorage.setItem(STORAGE_KEY, JSON.stringify([...queue, ...(failed || [])]));
      return;
    }

    // Clear the queue after success.
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.error('Activity log flush error', err);
  }
};

// --- Public API ---

export const initBuffer = () => {
  // Ensure a per-user/client buffer exists; keyed by client_id stored at login.
  // If no client_id is stored yet, create a fresh one for this session.
  let buffer = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
  if (!buffer.length) {
    const clientId = getClientId();
    // clientId is already stored by getClientId(); just ensure buffer is ready.
  }
};

export const enqueue = async (operation, payload) => {
  // operation: 'create' | 'update' | 'delete' | 'patch'
  // payload: the form/record data just before the API call

  const clientId = localStorage.getItem('activity-log-client-id') || getClientId();
  let queue = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');

  // Build the entity payload.
  const entity = payload.entity_type || payload.entityType || 'unknown';
  const entityId = payload.entity_id || payload.id;
  const action = operation; // 'created' / 'updated' / 'deleted' / 'restored'

  // --- Diff via cached GET snapshot ---
  const snapshot = getSnapshot(entity, entityId);
  const oldValues = snapshot ? snapshot : undefined;
  const newValues = (payload.new_values || payload.newValues || payload.update || payload.data || {});

  // If this is an update and we have a prior snapshot, the diff is old → new.
  // If this is a create, oldValues is null; if update without snapshot, oldValues = {}.
  const resolvedOld = oldValues !== null && oldValues !== undefined ? oldValues : (action === 'updated' ? {} : null);
  const resolvedNew = Array.isArray(newValues) ? newValues : (newValues || {});

  const entry = makeEntry({
    entity,
    entityId,
    action,
    oldValues: resolvedOld,
    newValues: resolvedNew,
    requestPath: payload.requestPath,
    requestMethod: payload.requestMethod,
    client_id: clientId,
  });

  queue.push(entry);
  localStorage.setItem(STORAGE_KEY, JSON.stringify(queue));

  // Auto-flush triggers
  if (queue.length >= MAX_QUEUE_SIZE) {
    await flush();
  } else {
    // schedule periodic flush
    clearTimeout(window.__activityLogFlushTimeout);
    window.__activityLogFlushTimeout = setTimeout(flush, FLUSH_INTERVAL_MS);
  }

  // Ensure keepalive hooks are registered once
  maybeAttachKeepalive();
};

// Record a GET response so future diffs can compare against it.
export const cacheSnapshot = (entityType, entityId, responseData) => {
  setSnapshot(entityType, entityId, responseData);
};

// Record a GET snapshot when an API GET succeeds (used by service wrappers).
export const onGetSuccess = async (endpoint, responseData) => {
  // Extract entity type and id from the payload / route if possible.
  // Generic fallback: store the whole response keyed by a normalized endpoint.
  if (!endpoint) return;
  const normalized = endpoint.replace(/\/+$/, '');
  // Only cache non-skipped endpoints.
  if (shouldSkip(normalized)) return;
  setSnapshot('unknown', 0, responseData); // will be overridden by per-entity cache in wrappers
};

// Per-entity GET cache wrapper: after a GET, store the response so future
// update/delete diffs can diff against the prior state.
export const cacheGetForEntity = (entityType, entityId, responseData) => {
  setSnapshot(entityType, entityId, responseData);
};

// --- Keepalive / lifecycle helpers ---

const maybeAttachKeepalive = () => {
  // Only attach once per session.
  if (window.__activityLogKeepaliveAttached) return;
  window.__activityLogKeepaliveAttached = true;

  // Tab hide / pagehide (keeps alive during navigation away)
  const keepalive = async () => {
    try {
      await flush();
    } catch (_) {}
  };
  window.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    keepalive();
  });
  window.addEventListener('pagehide', keepalive);

  // Online reconnect — flush any pending queue when back online.
  const onOnline = async () => {
    try {
      await flush();
    } catch (_) {}
  };
  window.addEventListener('online', onOnline);

  // Auth change (login / logout) — clear the buffer on session transition.
  const authStore = typeof window !== 'undefined'
    && window.useAuthStore
      ? window.useAuthStore.getState()
      : null;
  if (authStore?.refreshUser) {
    // We'll clear the buffer when the store watches the token change.
    // For now just re-init on mount.
  }
};

// Auto-initialise on module import (runs once at app startup).
if (typeof window !== 'undefined') {
  initBuffer();
  maybeAttachKeepalive();
}