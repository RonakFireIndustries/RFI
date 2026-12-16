export const unwrapList = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.data?.data)) return payload.data.data;

  // Common API shape: { success, message, data: { sites: [...], pagination: {...} }, meta }
  if (payload?.data && typeof payload.data === 'object' && !Array.isArray(payload.data)) {
    for (const key of Object.keys(payload.data)) {
      const val = payload.data[key];
      if (Array.isArray(val)) return val;
    }
  }

  if (payload && typeof payload === 'object') {
    const skip = new Set(['meta', 'pagination', 'links', 'errors', 'message', 'success', 'status']);
    for (const key of Object.keys(payload)) {
      if (skip.has(key)) continue;
      const val = payload[key];
      if (Array.isArray(val)) {
        return val;
      }
      if (val && typeof val === 'object' && Array.isArray(val.data)) {
        return val.data;
      }
    }
  }
  return [];
};

export const unwrapItem = (payload) => {
  if (payload?.data && !Array.isArray(payload.data)) {
    const inner = payload.data;
    // If inner is a wrapper like { site: {...} }, unwrap the single resource key.
    if (inner && typeof inner === 'object') {
      const keys = Object.keys(inner);
      if (keys.length === 1 && inner[keys[0]] && typeof inner[keys[0]] === 'object' && !Array.isArray(inner[keys[0]])) {
        return inner[keys[0]];
      }
    }
    return inner;
  }

  if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
    const keys = Object.keys(payload);
    if (keys.length === 1 && typeof payload[keys[0]] === 'object' && !Array.isArray(payload[keys[0]])) {
      return payload[keys[0]];
    }
  }

  return payload;
};

export const normalizeQuery = (params = {}) => {
  const query = new URLSearchParams();

  const finalParams = { per_page: 1000, ...params };

  Object.entries(finalParams).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, value);
    }
  });

  const serialized = query.toString();
  return serialized ? `?${serialized}` : '';
};
