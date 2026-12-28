import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Search } from 'lucide-react';
import api from '../../services/api';

const DEFAULT_GROUP_NAMES = {
  supplier: ['Sundry Creditors', 'Sundry Creditor'],
  customer: ['Sundry Debtors', 'Sundry Debtor'],
};

function resolveDefaultGroup(accountGroups, partyType) {
  if (!Array.isArray(accountGroups)) return null;
  const byParty = accountGroups.find((g) => g.is_party_group && g.party_type === partyType);
  if (byParty) return byParty;
  const names = DEFAULT_GROUP_NAMES[partyType] || [];
  return accountGroups.find((g) => names.some((n) => g.name?.toLowerCase() === n.toLowerCase())) || null;
}

export default function PartyLedgerSelect({
  ledgers = [],
  value,
  onChange,
  partyType,
  accountGroups = [],
  onCreated,
  placeholder = 'Select...',
  disabled = false,
  inputClassName = 'w-full border border-gray-200 rounded-lg p-3 bg-gray-50 focus:bg-white focus:ring-2 focus:ring-ring focus:border-transparent transition-all',
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0, width: 0 });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const inputRef = useRef(null);
  const ref = useRef(null);
  const blurTimeout = useRef(null);

  const selected = useMemo(
    () => ledgers.find((l) => String(l.id) === String(value)),
    [ledgers, value]
  );

  useEffect(() => {
    if (selected) {
      setQuery(selected.name || '');
    } else if (!open) {
      setQuery('');
    }
  }, [selected, value]);

  const close = useCallback(() => {
    setOpen(false);
    setCreateError('');
    // restore selected label if user typed something non-committed
    if (selected) setQuery(selected.name || '');
    else setQuery('');
  }, [selected]);

  useEffect(() => {
    const handleClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) close();
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [close]);

  const updatePosition = () => {
    if (inputRef.current) {
      const rect = inputRef.current.getBoundingClientRect();
      setPos({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ledgers;
    return ledgers.filter((l) =>
      l.name?.toLowerCase().includes(q) ||
      l.email?.toLowerCase().includes(q) ||
      l.phone?.toLowerCase().includes(q) ||
      l.gst_number?.toLowerCase().includes(q)
    );
  }, [ledgers, query]);

  const exactMatch = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return ledgers.some((l) => l.name?.toLowerCase() === q);
  }, [ledgers, query]);

  const canCreate = !exactMatch && query.trim().length > 0 && !disabled;

  const commitValue = useCallback((ledger) => {
    if (blurTimeout.current) { clearTimeout(blurTimeout.current); blurTimeout.current = null; }
    onChange(ledger.id);
    setQuery(ledger.name || '');
    setOpen(false);
    setCreateError('');
  }, [onChange]);

  const handleCreate = async () => {
    const name = query.trim();
    if (!name || creating) return;
    const group = resolveDefaultGroup(accountGroups, partyType);
    if (!group) {
      setCreateError(`No default ${partyType === 'supplier' ? 'Sundry Creditors' : 'Sundry Debtors'} group found. Create the ledger in Chart of Accounts first.`);
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      const res = await api.post('/ledgers', {
        name,
        group_id: group.id,
        party_type: partyType,
        status: 'active',
      });
      const created = res.data?.data || res.data;
      if (!created?.id) {
        setCreateError(`${partyType} was created but could not be selected. Please refresh and try again.`);
        return;
      }
      if (onCreated) onCreated(created);
      onChange(created.id);
      setQuery(created.name || name);
      setOpen(false);
    } catch (err) {
      const msg = err.response?.status === 403
        ? `You do not have permission to create ${partyType}s (ledgers.create). Ask an admin to grant it.`
        : err.response?.data?.errors?.name?.[0]
        || err.response?.data?.message
        || `Failed to create ${partyType}.`;
      setCreateError(msg);
    } finally {
      setCreating(false);
    }
  };

  const handleBlur = () => {
    blurTimeout.current = setTimeout(() => {
      // If typed text exactly matches one ledger, select it.
      const q = query.trim().toLowerCase();
      if (!q) {
        onChange('');
        setQuery('');
        setOpen(false);
        return;
      }
      const match = ledgers.find((l) => l.name?.toLowerCase() === q);
      if (match) {
        commitValue(match);
        return;
      }
      // If single filtered result and query is a partial match, don't auto-select (avoid surprise).
      // Just restore previous selection label.
      if (selected) setQuery(selected.name || '');
      else setQuery('');
      setOpen(false);
    }, 200);
  };

  useEffect(() => {
    return () => { if (blurTimeout.current) clearTimeout(blurTimeout.current); };
  }, []);

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          disabled={disabled}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); updatePosition(); setCreateError(''); if (!e.target.value) onChange(''); }}
          onFocus={() => { setOpen(true); updatePosition(); }}
          onClick={() => updatePosition()}
          onBlur={handleBlur}
          placeholder={placeholder}
          className={`${inputClassName} pl-9`}
          autoComplete="off"
        />
      </div>
      {open && createPortal(
        <div
          style={{ position: 'fixed', top: pos.top, left: pos.left, width: Math.max(pos.width, 320) }}
          className="z-[9999] bg-white border border-gray-200 rounded-lg shadow-lg max-h-64 overflow-y-auto"
        >
          {filtered.length === 0 && !canCreate ? (
            <div className="px-3 py-2 text-sm text-gray-400">No {partyType}s found.</div>
          ) : (
            filtered.map((l) => (
              <div
                key={l.id}
                onMouseDown={() => commitValue(l)}
                className={`px-3 py-2 text-sm cursor-pointer hover:bg-blue-50 ${
                  String(l.id) === String(value) ? 'bg-blue-50 font-semibold text-blue-700' : 'text-gray-900'
                }`}
              >
                <div className="font-medium">{l.name}</div>
                {(l.phone || l.gst_number) && (
                  <div className="text-xs text-gray-500">{[l.phone, l.gst_number].filter(Boolean).join(' · ')}</div>
                )}
              </div>
            ))
          )}
          {canCreate && (
            <div
              onMouseDown={(e) => { e.preventDefault(); handleCreate(); }}
              className={`px-3 py-2 text-sm cursor-pointer border-t border-gray-100 flex items-center gap-2 ${
                creating ? 'text-gray-400' : 'text-primary hover:bg-primary/5'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>{creating ? 'Creating...' : `Create "${query.trim()}" as new ${partyType}`}</span>
            </div>
          )}
          {createError && (
            <div className="px-3 py-2 text-xs text-red-600 border-t border-gray-100 bg-red-50">{createError}</div>
          )}
        </div>,
        document.body
      )}
    </div>
  );
}
