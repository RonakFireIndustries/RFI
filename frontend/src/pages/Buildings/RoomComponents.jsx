import { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Layers,
  Package,
  Calculator,
  Plus,
  Download,
  Copy,
  Search,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Trash2,
  Check,
  X,
} from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { buildingService } from '@/services/buildingService';
import { buildingDetailService } from '@/services/buildingDetailService';
import { productsService } from '@/services/productsService';
import { unitService } from '@/services/unitService';
import ProductSearchField from '@/components/Shared/ProductSearchField';
import { useAuthStore } from '@/store/authStore';
import { can, isSuperAdmin as isSuperAdminUser } from '@/utils/permissions';

const ROOM_TEMPLATES = [
  { key: '1bhk', label: '1 BHK (1 Bedroom + Living Room + Kitchen)', names: ['Bedroom', 'Living Room', 'Kitchen'] },
  { key: '2bhk', label: '2 BHK (2 Bedrooms + Living Room + Kitchen)', names: ['Bedroom 1', 'Bedroom 2', 'Living Room', 'Kitchen'] },
  { key: '3bhk', label: '3 BHK (3 Bedrooms + Living Room + Kitchen)', names: ['Bedroom 1', 'Bedroom 2', 'Bedroom 3', 'Living Room', 'Kitchen'] },
  { key: '1rk', label: '1 RK (Room + Kitchen)', names: ['Room', 'Kitchen'] },
  { key: 'custom', label: 'Custom (enter room names manually)', names: [] },
];

const PAGE_SIZE = 6;

const fmtQty = (value) => {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
};

const flatDisplayName = (flat) => {
  if (!flat) return 'Flat';
  return flat.name || flat.flat_number || `Flat #${flat.id}`;
};

const flatLabelWithFloor = (flat) => {
  if (!flat) return 'Unassigned Flat';
  const wing = flat.wing?.name ? `${flat.wing.name} - ` : '';
  const floor = flat.floor?.name || 'Unassigned Floor';
  return `${wing}${floor} / ${flatDisplayName(flat)}`;
};

const wingNameOf = (flatOrRoom) => flatOrRoom?.wing?.name || flatOrRoom?.flat?.wing?.name || '';

const floorNameOf = (flat) => {
  const wing = flat?.wing?.name;
  const floor = flat?.floor?.name || 'Unassigned Floor';
  return wing ? `${wing} - ${floor}` : floor;
};

const flatFloorIdOf = (flat) => {
  const wingId = flat?.wing_id ?? flat?.wing?.id ?? 'none';
  const floorId = flat?.floor_id ?? flat?.floor?.id ?? 'none';
  return `${wingId}|${floorId}`;
};

const flatNumberKey = (flat) => {
  const raw = String(flat?.flat_number || flat?.name || `flat-${flat?.id ?? ''}`).trim();
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 2) return digits.slice(-2);
  return raw.toLowerCase();
};

const roomFloorKey = (room) => {
  const wingId = room?.flat?.wing_id ?? room?.wing_id ?? room?.wing?.id ?? 'none';
  const floorId = room?.flat?.floor_id ?? room?.floor_id ?? room?.floor?.id ?? 'none';
  return `${wingId}|${floorId}`;
};
const roomFloorLabel = (room) => {
  const wing = room?.flat?.wing?.name || room?.wing?.name;
  const floor = room?.flat?.floor?.name || room?.floor?.name || 'Unassigned Floor';
  return wing ? `${wing} - ${floor}` : floor;
};

export default function RoomComponents() {
  const { user, roles, permissions } = useAuthStore();
  const isSuperAdmin = isSuperAdminUser(user);
  const isSiteWorker = (roles || []).some((r) => ['Fitter', 'Welder', 'Electrician', 'Helper'].includes(r));
  const authCtx = { user, permissions };
  const canManage = isSuperAdmin
    || can(authCtx, 'buildings.update')
    || can(authCtx, 'room-components.update')
    || can(authCtx, 'rooms.create');
  const canVerify = isSiteWorker || canManage || can(authCtx, 'room-components.verify');

  // Core data
  const [buildings, setBuildings] = useState([]);
  const [buildingId, setBuildingId] = useState('');
  const [flats, setFlats] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [components, setComponents] = useState([]);
  const [products, setProducts] = useState([]);
  const [units, setUnits] = useState([]);

  // Step 1 - floor & flat selection
  const [selectedFloorIds, setSelectedFloorIds] = useState([]);
  const [selectedFlatIds, setSelectedFlatIds] = useState([]);
  const [flatSearch, setFlatSearch] = useState('');

  // Step 2 - room templates
  const [templateKey, setTemplateKey] = useState('1bhk');
  const [customRoomNames, setCustomRoomNames] = useState([]);
  const [customRoomInput, setCustomRoomInput] = useState('');

  // Step 3 - copy from floor
  const [copySourceFloorKey, setCopySourceFloorKey] = useState('');
  const [copying, setCopying] = useState(false);

  // Step 4 - room / floor search + product entry
  const [roomSearch, setRoomSearch] = useState('');
  const [floorFilter, setFloorFilter] = useState('');
  const [roomPage, setRoomPage] = useState(1);
  const [activeRoomId, setActiveRoomId] = useState('');
  const [entryProductId, setEntryProductId] = useState(null);
  const [entryUnitId, setEntryUnitId] = useState('');
  const [entryQuantity, setEntryQuantity] = useState('1');
  const [entryNotes, setEntryNotes] = useState('');
  const [savingComponent, setSavingComponent] = useState(false);
  const [editingQtyId, setEditingQtyId] = useState(null);
  const [editingQtyValue, setEditingQtyValue] = useState('');

  // Verification drafts
  const [verifyDrafts, setVerifyDrafts] = useState({});

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const selectedBuilding = useMemo(
    () => buildings.find((b) => String(b.id) === String(buildingId)) || null,
    [buildings, buildingId]
  );

  // Initial load: buildings, products, units
  useEffect(() => {
    let cancelled = false;
    const loadInitial = async () => {
      try {
        const [b, p, u] = await Promise.all([
          buildingService.list(),
          productsService.list({ per_page: 1000 }),
          unitService.list({ per_page: 1000 }),
        ]);
        if (cancelled) return;
        setBuildings(b || []);
        setProducts(p || []);
        setUnits(u || []);
      } catch (e) {
        if (!cancelled) setError(e?.response?.data?.message || 'Failed to load initial data.');
      }
    };
    loadInitial();
    return () => { cancelled = true; };
  }, []);

  const refreshBuildingData = async (bid, keepSelection = true) => {
    if (!bid) return;
    const [flatsRes, roomsRes, compsRes] = await Promise.all([
      buildingDetailService.getFlats(bid),
      buildingDetailService.getRooms(bid),
      buildingDetailService.getRoomProducts(bid),
    ]);
    setFlats(flatsRes || []);
    setRooms(roomsRes || []);
    setComponents(compsRes || []);
    if (!keepSelection) {
      setSelectedFloorIds([]);
      setSelectedFlatIds([]);
      setActiveRoomId('');
    }
  };

  useEffect(() => {
    if (!buildingId) return;
    let cancelled = false;
    const loadBuilding = async () => {
      try {
        await refreshBuildingData(buildingId, false);
      } catch (e) {
        if (!cancelled) setError(e?.response?.data?.message || 'Failed to load building data.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadBuilding();
    return () => { cancelled = true; };
  }, [buildingId]);

  const onBuildingChange = (e) => {
    setBuildingId(e.target.value);
    setLoading(Boolean(e.target.value));
    setFlats([]);
    setRooms([]);
    setComponents([]);
    setSelectedFloorIds([]);
    setSelectedFlatIds([]);
    setFlatSearch('');
    setTemplateKey('1bhk');
    setCustomRoomNames([]);
    setCustomRoomInput('');
    setCopySourceFloorKey('');
    setRoomSearch('');
    setFloorFilter('');
    setRoomPage(1);
    setActiveRoomId('');
    setEntryProductId(null);
    setEntryUnitId('');
    setEntryQuantity('1');
    setEntryNotes('');
    setVerifyDrafts({});
    setError('');
    setMessage('');
  };

  // Group flats by floor
  const floorGroups = useMemo(() => {
    const map = new Map();
    (flats || []).forEach((flat) => {
      const key = String(flatFloorIdOf(flat));
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: floorNameOf(flat),
          flats: [],
        });
      }
      map.get(key).flats.push(flat);
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [flats]);

  const selectedFlatSet = useMemo(() => new Set(selectedFlatIds.map(String)), [selectedFlatIds]);
  const selectedFloorSet = useMemo(() => new Set(selectedFloorIds.map(String)), [selectedFloorIds]);

  // Flat number groups for floor-wise quick selection (101, 201, 301...)
  const flatNumberGroups = useMemo(() => {
    const map = new Map();
    (flats || []).forEach((flat) => {
      const key = flatNumberKey(flat);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(flat);
    });
    return Array.from(map.entries())
      .map(([key, group]) => ({
        key,
        flats: group,
        label: group.map(flatDisplayName).join(', '),
      }))
      .filter((g) => g.flats.length > 1)
      .sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));
  }, [flats]);

  const toggleFloor = (key) => {
    const k = String(key);
    const alreadySelected = selectedFloorSet.has(k);
    setSelectedFloorIds((prev) => (prev.map(String).includes(k)
      ? prev.filter((id) => String(id) !== k)
      : [...prev, k]));
    if (alreadySelected) {
      if (String(floorFilter) === k) setFloorFilter('');
    } else {
      setFloorFilter(k);
      const firstRoom = (rooms || []).find((r) => String(roomFloorKey(r)) === k);
      if (firstRoom) setActiveRoomId(String(firstRoom.id));
    }
  };

  const toggleFlat = (id) => {
    const k = String(id);
    setSelectedFlatIds((prev) => (prev.map(String).includes(k)
      ? prev.filter((x) => String(x) !== k)
      : [...prev, k]));
    if (!selectedFlatSet.has(k)) {
      const flat = (flats || []).find((f) => String(f.id) === k);
      if (flat) setFloorFilter(String(flatFloorIdOf(flat)));
      const firstRoom = (rooms || []).find((r) => String(r.flat_id) === k);
      if (firstRoom) setActiveRoomId(String(firstRoom.id));
    }
  };

  const selectAllFlatsOfFloor = (floorKey) => {
    const group = floorGroups.find((g) => g.key === String(floorKey));
    if (!group) return;
    const ids = group.flats.map((f) => String(f.id));
    const allSelected = ids.every((id) => selectedFlatSet.has(id));
    setSelectedFlatIds((prev) => {
      const current = prev.map(String);
      if (allSelected) return current.filter((id) => !ids.includes(id));
      return Array.from(new Set([...current, ...ids]));
    });
  };

  const selectFlatNumberGroup = (group) => {
    const ids = group.flats.map((f) => String(f.id));
    const allSelected = ids.every((id) => selectedFlatSet.has(id));
    setSelectedFlatIds((prev) => {
      const current = prev.map(String);
      if (allSelected) return current.filter((id) => !ids.includes(id));
      return Array.from(new Set([...current, ...ids]));
    });
  };

  const visibleFloorGroups = useMemo(() => {
    const q = flatSearch.trim().toLowerCase();
    if (!q) return floorGroups;
    return floorGroups
      .map((g) => ({
        ...g,
        flats: g.flats.filter((f) =>
          flatDisplayName(f).toLowerCase().includes(q)
          || String(f.flat_number || '').toLowerCase().includes(q)
          || g.name.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.flats.length > 0);
  }, [floorGroups, flatSearch]);

  const selectedFlats = useMemo(
    () => (flats || []).filter((f) => selectedFlatSet.has(String(f.id))),
    [flats, selectedFlatSet]
  );

  // Rooms scoped to selected flats (fallback to all building rooms for navigation/search)
  const scopedRooms = useMemo(() => {
    if (selectedFlatIds.length === 0) return rooms || [];
    return (rooms || []).filter((r) => selectedFlatSet.has(String(r.flat_id)));
  }, [rooms, selectedFlatIds, selectedFlatSet]);

  const roomSearchResults = useMemo(() => {
    const q = roomSearch.trim().toLowerCase();
    return (scopedRooms || []).filter((r) => {
      if (floorFilter && String(roomFloorKey(r)) !== String(floorFilter)) return false;
      if (!q) return true;
      const hay = [
        r.name,
        roomFloorLabel(r),
        flatDisplayName(r.flat),
        r.flat?.flat_number,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [scopedRooms, roomSearch, floorFilter]);

  const totalRoomPages = Math.max(1, Math.ceil(roomSearchResults.length / PAGE_SIZE));
  const safeRoomPage = Math.min(roomPage, totalRoomPages);
  const pagedRooms = roomSearchResults.slice((safeRoomPage - 1) * PAGE_SIZE, safeRoomPage * PAGE_SIZE);

  // Use the selected room when it is still in the current search results;
  // otherwise default to the first visible room so the entry form stays usable.
  const effectiveActiveRoomId = useMemo(() => {
    if (activeRoomId && roomSearchResults.some((r) => String(r.id) === String(activeRoomId))) {
      return String(activeRoomId);
    }
    return roomSearchResults[0] ? String(roomSearchResults[0].id) : '';
  }, [activeRoomId, roomSearchResults]);

  const activeRoom = useMemo(
    () => (rooms || []).find((r) => String(r.id) === String(effectiveActiveRoomId)) || null,
    [rooms, effectiveActiveRoomId]
  );

  const activeRoomComponents = useMemo(
    () => (components || []).filter((c) => String(c.room_id) === String(effectiveActiveRoomId)),
    [components, effectiveActiveRoomId]
  );

  const roomsOfFloor = useMemo(() => {
    if (!activeRoom) return [];
    const key = String(roomFloorKey(activeRoom));
    return roomSearchResults.filter((r) => String(roomFloorKey(r)) === key);
  }, [activeRoom, roomSearchResults]);

  const nextRoomOnSameFloor = useMemo(() => {
    if (!activeRoom || roomsOfFloor.length < 2) return null;
    const idx = roomsOfFloor.findIndex((r) => String(r.id) === String(activeRoom.id));
    if (idx < 0) return null;
    return roomsOfFloor[idx + 1] || roomsOfFloor[0];
  }, [activeRoom, roomsOfFloor]);

  const selectedProduct = useMemo(
    () => (products || []).find((p) => String(p.id) === String(entryProductId)) || null,
    [products, entryProductId]
  );

  const defaultUnitId = selectedProduct?.unit_id ?? selectedProduct?.unit?.id ?? null;
  const effectiveUnitId = entryUnitId !== '' ? entryUnitId : (defaultUnitId ?? '');

  // Reload helper
  const reload = async () => {
    if (!buildingId) return;
    await refreshBuildingData(buildingId, true);
  };

  // Step 2: Apply room template to all selected flats (duplicates skipped server-side)
  const applyRoomTemplate = async () => {
    if (!canManage) return;
    if (!buildingId) { setError('Select a building first.'); return; }
    if (selectedFlatIds.length === 0) { setError('Select at least one floor/flat first.'); return; }
    const tpl = ROOM_TEMPLATES.find((t) => t.key === templateKey) || ROOM_TEMPLATES[0];
    const names = tpl.key === 'custom'
      ? customRoomNames.map((n) => n.trim()).filter(Boolean)
      : tpl.names;
    if (names.length === 0) { setError('Add at least one custom room name.'); return; }

    setLoading(true);
    setError('');
    setMessage('');
    try {
      const res = await buildingDetailService.createRoomsBulk(buildingId, {
        flat_ids: selectedFlatIds.map((id) => Number(id)),
        rooms: names.map((name) => ({ name })),
      });
      await reload();
      setMessage(res?.message || `Rooms applied to ${selectedFlatIds.length} flat(s).`);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to create rooms.');
    } finally {
      setLoading(false);
    }
  };

  const addCustomRoomName = () => {
    const name = customRoomInput.trim();
    if (!name) return;
    if (customRoomNames.some((n) => n.toLowerCase() === name.toLowerCase())) return;
    setCustomRoomNames((prev) => [...prev, name]);
    setCustomRoomInput('');
  };

  const removeRoom = async (room) => {
    if (!canManage || !buildingId) return;
    if (!window.confirm(`Delete room "${room.name}" and all its components?`)) return;
    setError('');
    setMessage('');
    try {
      await buildingDetailService.removeRoom(buildingId, room.id);
      if (String(activeRoomId) === String(room.id)) setActiveRoomId('');
      await reload();
      setMessage('Room deleted.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to delete room.');
    }
  };

  // Step 3: Dynamic Copy From Floor (rooms + components)
  const floorsWithRooms = useMemo(() => {
    const map = new Map();
    (rooms || []).forEach((r) => {
      const key = String(roomFloorKey(r));
      if (!map.has(key)) {
        map.set(key, { key, name: roomFloorLabel(r) });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [rooms]);

  const handleCopyFromFloor = async () => {
    if (!canManage || !buildingId) return;
    if (!copySourceFloorKey) { setError('Select a source floor to copy from.'); return; }
    const targets = selectedFlats.filter((f) => String(flatFloorIdOf(f)) !== String(copySourceFloorKey));
    if (targets.length === 0) {
      setError('Select flats on a different floor as copy target.');
      return;
    }
    const sourceFlats = (flats || []).filter((f) => String(flatFloorIdOf(f)) === String(copySourceFloorKey));
    const sourceFlatsWithRooms = sourceFlats.filter((f) =>
      (rooms || []).some((r) => String(r.flat_id) === String(f.id))
    );
    if (sourceFlatsWithRooms.length === 0) {
      setError('Selected source floor has no rooms to copy.');
      return;
    }

    setCopying(true);
    setError('');
    setMessage('');
    let totalCreated = 0;
    let totalSkipped = 0;
    let totalCompCreated = 0;
    let totalCompMerged = 0;

    try {
      for (const targetFlat of targets) {
        const sourceFlat = sourceFlatsWithRooms.find((f) => flatNumberKey(f) === flatNumberKey(targetFlat))
          || sourceFlatsWithRooms[0];
        const res = await buildingDetailService.copyRoomsToFlats(buildingId, {
          source_flat_id: Number(sourceFlat.id),
          target_flat_ids: [Number(targetFlat.id)],
          include_components: true,
        });
        totalCreated += Number(res?.rooms_created || 0);
        totalSkipped += Number(res?.rooms_skipped || 0);
        totalCompCreated += Number(res?.components_created || 0);
        totalCompMerged += Number(res?.components_merged || 0);
      }
      await reload();
      setMessage(`Copy complete. Rooms created: ${totalCreated}, skipped: ${totalSkipped}; components created: ${totalCompCreated}, merged: ${totalCompMerged}.`);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to copy rooms/components.');
    } finally {
      setCopying(false);
    }
  };

  // Step 4: Save component and optionally advance to next room on same floor
  const saveComponent = async (advance = false) => {
    if (!canManage) return;
    if (!activeRoom) { setError('Select a room first.'); return; }
    if (!entryProductId) { setError('Select a product first.'); return; }
    if (entryQuantity === '' || Number(entryQuantity) < 0) { setError('Enter a valid quantity.'); return; }

    setSavingComponent(true);
    setError('');
    setMessage('');
    try {
      await buildingDetailService.createRoomProduct(buildingId, {
        room_id: Number(activeRoom.id),
        product_id: Number(entryProductId),
        quantity: Number(entryQuantity),
        unit_id: effectiveUnitId ? Number(effectiveUnitId) : null,
        notes: entryNotes || null,
      });
      await reload();
      setEntryProductId(null);
      setEntryUnitId('');
      setEntryQuantity('1');
      setEntryNotes('');
      if (advance && nextRoomOnSameFloor) {
        setActiveRoomId(String(nextRoomOnSameFloor.id));
        setMessage('Saved. Moved to the next room on this floor.');
      } else if (advance) {
        setMessage('Saved. This is the last room on this floor.');
      } else {
        setMessage('Component saved.');
      }
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to save component.');
    } finally {
      setSavingComponent(false);
    }
  };

  const saveInlineQty = async (row) => {
    if (!canManage || !buildingId) return;
    setError('');
    setMessage('');
    try {
      const updated = await buildingDetailService.updateRoomProduct(buildingId, row.id, {
        quantity: Number(editingQtyValue || 0),
      });
      setComponents((prev) => prev.map((c) => (
        String(c.id) === String(row.id) ? { ...c, ...(updated || {}), quantity: updated?.quantity ?? editingQtyValue } : c
      )));
      setEditingQtyId(null);
      setEditingQtyValue('');
      setMessage('Quantity updated.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to update quantity.');
    }
  };

  const removeComponent = async (row) => {
    if (!canManage || !buildingId) return;
    if (!window.confirm('Remove this component from the room?')) return;
    setError('');
    setMessage('');
    try {
      await buildingDetailService.removeRoomProduct(buildingId, row.id);
      await reload();
      setMessage('Component removed.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to remove component.');
    }
  };

  const getVerifyDraft = (row) => ({
    actual_quantity: verifyDrafts[row.id]?.actual_quantity ?? row.actual_quantity ?? '',
    verification_remark: verifyDrafts[row.id]?.verification_remark ?? row.verification_remark ?? '',
  });

  const setVerifyDraft = (rowId, values) => {
    setVerifyDrafts((prev) => ({ ...prev, [rowId]: { ...getVerifyDraft({ id: rowId }), ...values } }));
  };

  const saveVerification = async (row) => {
    if (!canVerify || !buildingId) return;
    const draft = getVerifyDraft(row);
    setError('');
    setMessage('');
    try {
      const updated = await buildingDetailService.verifyRoomProduct(buildingId, row.id, {
        actual_quantity: draft.actual_quantity === '' ? null : Number(draft.actual_quantity),
        verification_remark: draft.verification_remark || null,
      });
      setComponents((prev) => prev.map((c) => (String(c.id) === String(row.id) ? { ...c, ...(updated || {}) } : c)));
      setMessage('Verification saved.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to save verification.');
    }
  };

  // Totals + grouped view
  const visibleRows = useMemo(() => {
    return (components || []).filter((row) => {
      const floorKey = String(roomFloorKey(row.room));
      if (floorFilter && floorKey !== String(floorFilter)) return false;
      const q = roomSearch.trim().toLowerCase();
      if (!q) return true;
      const hay = [
        row.room?.name,
        roomFloorLabel(row.room),
        flatDisplayName(row.room?.flat),
        row.product?.name,
        row.product?.sku,
      ].filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [components, floorFilter, roomSearch]);

  const groupByFloorAndFlat = (rows) => {
    const map = new Map();
    (rows || []).forEach((row) => {
      const floorKey = String(roomFloorKey(row.room));
      const floorLabel = roomFloorLabel(row.room);
      const flatId = String(row.room?.flat_id ?? 'none');
      if (!map.has(floorKey)) map.set(floorKey, { key: floorKey, label: floorLabel, flats: new Map() });
      const floor = map.get(floorKey);
      if (!floor.flats.has(flatId)) {
        floor.flats.set(flatId, {
          key: flatId,
          label: flatDisplayName(row.room?.flat),
          rows: [],
        });
      }
      floor.flats.get(flatId).rows.push(row);
    });
    return Array.from(map.values()).map((f) => ({
      ...f,
      flats: Array.from(f.flats.values()),
    }));
  };

  const groupedRows = useMemo(() => groupByFloorAndFlat(visibleRows), [visibleRows]);

  const sumTotals = (rows) => {
    const map = new Map();
    (rows || []).forEach((row) => {
      const key = `${row.product_id}|${row.unit_id ?? 'null'}`;
      if (!map.has(key)) {
        map.set(key, {
          product_name: row.product?.name || '-',
          unit_name: row.unit?.name || row.product?.unit?.name || '-',
          quantity: 0,
        });
      }
      map.get(key).quantity += Number(row.quantity || 0);
    });
    return Array.from(map.values());
  };

  // PDF export (client-side, selected building)
  const downloadPdf = () => {
    if (!selectedBuilding) return;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const margin = 14;
    let y = 16;

    const ensureSpace = (needed = 20) => {
      const pageHeight = doc.internal.pageSize.getHeight();
      if (y + needed > pageHeight - 14) {
        doc.addPage();
        y = 16;
      }
    };
    const addTitle = (text, size = 14) => {
      ensureSpace(10);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(size);
      doc.text(text, margin, y);
      y += 7;
    };
    const addSub = (text, size = 10) => {
      ensureSpace(8);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(size);
      doc.text(text, margin, y);
      y += 5;
    };
    const addTable = (head, body) => {
      autoTable(doc, {
        startY: y,
        head: [head],
        body,
        margin: { left: margin, right: margin },
        styles: { fontSize: 9, cellPadding: 2, overflow: 'linebreak' },
        headStyles: { fillColor: [240, 240, 240], textColor: [20, 20, 20], fontStyle: 'bold' },
        theme: 'grid',
      });
      y = (doc.lastAutoTable?.finalY || y) + 8;
    };
    const flatLabelPdf = (flat) => {
      if (!flat) return 'Unassigned Flat';
      const wing = flat.wing?.name ? `${flat.wing.name} / ` : '';
      return `${wing}${floorNameOf(flat)} / ${flatDisplayName(flat)}`;
    };

    // Page 1: building info + rooms list + building total
    addTitle('Room Components Report', 16);
    addSub(`Building: ${selectedBuilding.name || '-'}${selectedBuilding.society_name ? ` (${selectedBuilding.society_name})` : ''}`);
    const addr = [selectedBuilding.address, selectedBuilding.city, selectedBuilding.state].filter(Boolean).join(', ');
    if (addr) addSub(`Address: ${addr}`);
    addSub(`Generated on: ${new Date().toLocaleString()}`);
    y += 2;

    addTitle('Rooms List', 12);
    if ((rooms || []).length === 0) addSub('No rooms found.');
    else addTable(
      ['Room', 'Flat / Floor'],
      rooms.map((r) => [r.name || '-', flatLabelPdf(r.flat)])
    );

    addTitle('Building Total', 12);
    const buildingTotals = sumTotals(components);
    if (buildingTotals.length === 0) addSub('No components yet.');
    else addTable(['Product', 'Total Qty', 'Unit'], buildingTotals.map((it) => [it.product_name, fmtQty(it.quantity), it.unit_name]));

    // Per floor heading + floor total table, then one page per flat with components
    groupByFloorAndFlat(components).forEach((floor) => {
      const floorRows = floor.flats.reduce((acc, fl) => acc.concat(fl.rows), []);
      if (floorRows.length === 0) return;
      doc.addPage();
      y = 16;
      addTitle(floor.label, 14);
      addSub('Floor Total');
      const totals = sumTotals(floorRows);
      if (totals.length === 0) addSub('No components in this floor.');
      else addTable(['Product', 'Total Qty', 'Unit'], totals.map((it) => [it.product_name, fmtQty(it.quantity), it.unit_name]));

      floor.flats.forEach((flatGroup) => {
        if (flatGroup.rows.length === 0) return; // flats with no components do not occupy a page
        doc.addPage();
        y = 16;
        addTitle(flatGroup.label, 13);
        addSub(`Floor: ${floor.label}`);
        addTable(
          ['Room', 'Product', 'Qty', 'Unit', 'Notes'],
          flatGroup.rows.map((row) => [
            row.room?.name || '-',
            `${row.product?.name || '-'}${row.product?.sku ? ` (${row.product.sku})` : ''}`,
            fmtQty(row.quantity),
            row.unit?.name || row.product?.unit?.name || '-',
            row.notes || '-',
          ])
        );
        addTitle('Flat Total', 11);
        const flatTotals = sumTotals(flatGroup.rows);
        addTable(
          ['Product', 'Total Qty', 'Unit'],
          flatTotals.map((it) => [it.product_name, fmtQty(it.quantity), it.unit_name])
        );
      });
    });

    doc.save(`Room-Components-${selectedBuilding.name || buildingId}.pdf`);
  };

  return (
    <div className="space-y-4">
      {/* Header + building selector */}
      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
                <Package className="w-5 h-5 text-primary" /> Room Components
              </h1>
              <p className="text-xs text-muted-foreground">
                Building → Floor &amp; Flat → Room Template → Per-room products.
              </p>
            </div>
            <Button type="button" variant="outline" onClick={downloadPdf} disabled={!buildingId || loading}>
              <Download className="w-4 h-4 mr-2" /> Download PDF
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <Label htmlFor="rc-building">Building</Label>
              <select
                id="rc-building"
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={buildingId}
                onChange={onBuildingChange}
              >
                <option value="">-- Select a building --</option>
                {buildings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}{b.society_name ? ` (${b.society_name})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="md:col-span-8">
              {buildingId ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
                  <div className="rounded border px-3 py-1.5 bg-muted/20">
                    <div className="text-[11px] text-muted-foreground">Selected flats</div>
                    <div className="font-semibold">{selectedFlatIds.length}</div>
                  </div>
                  <div className="rounded border px-3 py-1.5 bg-muted/20">
                    <div className="text-[11px] text-muted-foreground">Rooms</div>
                    <div className="font-semibold">{scopedRooms.length}</div>
                  </div>
                  <div className="rounded border px-3 py-1.5 bg-muted/20">
                    <div className="text-[11px] text-muted-foreground">Components</div>
                    <div className="font-semibold">{visibleRows.length}</div>
                  </div>
                  <div className="rounded border px-3 py-1.5 bg-muted/20">
                    <div className="text-[11px] text-muted-foreground">Building Total Qty</div>
                    <div className="font-semibold">{fmtQty(sumTotals(components).reduce((s, i) => s + Number(i.quantity || 0), 0))}</div>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Select a building to begin.</p>
              )}
            </div>
          </div>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {message && <p className="text-sm text-green-700">{message}</p>}
          {loading && <p className="text-xs text-muted-foreground">Loading...</p>}
        </CardContent>
      </Card>

      {buildingId ? (
        <>
          {/* Step 1: Floor & Flat Selection */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Building2 className="w-4 h-4" /> 1. Select Floor &amp; Flats
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Search floor or flat..."
                    value={flatSearch}
                    onChange={(e) => setFlatSearch(e.target.value)}
                  />
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setSelectedFlatIds([])}>
                  Clear flats
                </Button>
              </div>

              {visibleFloorGroups.length === 0 ? (
                <p className="text-sm text-muted-foreground">No floors/flats found for this building.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {visibleFloorGroups.map((group) => {
                    const floorActive = selectedFloorSet.has(group.key);
                    const allFlatsSelected = group.flats.length > 0
                      && group.flats.every((f) => selectedFlatSet.has(String(f.id)));
                    return (
                      <div key={group.key} className={`rounded-md border p-3 space-y-2 ${floorActive ? 'border-primary bg-primary/5' : ''}`}>
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-2 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={floorActive}
                              onChange={() => toggleFloor(group.key)}
                            />
                            {group.name}
                          </label>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-xs h-7"
                            onClick={() => selectAllFlatsOfFloor(group.key)}
                          >
                            {allFlatsSelected ? 'Deselect all' : 'Select all'}
                          </Button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {group.flats.map((flat) => {
                            const checked = selectedFlatSet.has(String(flat.id));
                            return (
                              <button
                                key={flat.id}
                                type="button"
                                onClick={() => {
                                  toggleFlat(flat.id);
                                  if (!selectedFloorSet.has(group.key)) toggleFloor(group.key);
                                }}
                                className={`rounded-md border px-2.5 py-1 text-xs ${checked ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'}`}
                              >
                                {flatDisplayName(flat)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {flatNumberGroups.length > 0 && (
                <div className="border rounded-md p-3 bg-muted/10">
                  <p className="text-xs font-medium mb-2">Floor-wise flat numbers (e.g. 101, 201, 301):</p>
                  <div className="flex flex-wrap gap-1.5">
                    {flatNumberGroups.map((group) => {
                      const allChecked = group.flats.every((f) => selectedFlatSet.has(String(f.id)));
                      return (
                        <button
                          key={group.key}
                          type="button"
                          title={group.label}
                          onClick={() => selectFlatNumberGroup(group)}
                          className={`rounded-md border px-2.5 py-1 text-xs ${allChecked ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted'}`}
                        >
                          {group.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {selectedFlats.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  Selected: {selectedFlats.length} flat(s) — {selectedFlats.map((f) => flatLabelWithFloor(f)).join(', ')}
                </p>
              )}
            </CardContent>
          </Card>

          {canManage && (
            <>
              {/* Step 2: Room Templates */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Layers className="w-4 h-4" /> 2. Add Rooms (Templates)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <Label>Template</Label>
                      <select
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        value={templateKey}
                        onChange={(e) => setTemplateKey(e.target.value)}
                      >
                        {ROOM_TEMPLATES.map((t) => (
                          <option key={t.key} value={t.key}>{t.label}</option>
                        ))}
                      </select>
                    </div>
                    {templateKey === 'custom' && (
                      <div className="md:col-span-5">
                        <Label>Custom room names</Label>
                        <div className="mt-1 flex gap-2">
                          <Input
                            placeholder="e.g. Store Room"
                            value={customRoomInput}
                            onChange={(e) => setCustomRoomInput(e.target.value)}
                            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustomRoomName(); } }}
                          />
                          <Button type="button" variant="outline" onClick={addCustomRoomName}>
                            <Plus className="w-4 h-4" />
                          </Button>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {customRoomNames.map((name) => (
                            <span key={name} className="inline-flex items-center gap-1 rounded-md border bg-muted/30 px-2 py-0.5 text-xs">
                              {name}
                              <button type="button" onClick={() => setCustomRoomNames((prev) => prev.filter((n) => n !== name))}>
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="md:col-span-2">
                      <Button
                        type="button"
                        className="w-full"
                        onClick={applyRoomTemplate}
                        disabled={loading || selectedFlatIds.length === 0}
                      >
                        Apply to flats
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Rooms are created for all selected flats at once. Existing rooms with the same name are skipped.
                  </p>
                  {scopedRooms.length > 0 && (
                    <div className="border rounded-md p-3">
                      <p className="text-xs font-medium mb-2">Rooms for selected flats ({scopedRooms.length}):</p>
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                        {scopedRooms.map((r) => (
                          <span key={r.id} className="inline-flex items-center gap-1 rounded border bg-muted/20 px-2 py-0.5 text-xs">
                            {r.name} <span className="text-muted-foreground">({roomFloorLabel(r)} / {flatDisplayName(r.flat)})</span>
                            <button type="button" title="Delete room" onClick={() => removeRoom(r)} className="text-red-500">
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Step 3: Dynamic Copy From Floor */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Copy className="w-4 h-4" /> 3. Copy From Floor (Dynamic)
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-5">
                      <Label>Copy from which floor?</Label>
                      <select
                        className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        value={copySourceFloorKey}
                        onChange={(e) => setCopySourceFloorKey(e.target.value)}
                      >
                        <option value="">-- Select any floor --</option>
                        {floorsWithRooms.map((f) => (
                          <option key={f.key} value={f.key}>{f.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-4 text-xs text-muted-foreground">
                      Target: selected flats on other floors ({selectedFlats.filter((f) => String(flatFloorIdOf(f)) !== String(copySourceFloorKey)).length})
                    </div>
                    <div className="md:col-span-3">
                      <Button
                        type="button"
                        className="w-full"
                        variant="outline"
                        onClick={handleCopyFromFloor}
                        disabled={copying || !copySourceFloorKey || selectedFlatIds.length === 0}
                      >
                        {copying ? 'Copying...' : 'Copy Rooms + Components'}
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Copies rooms and their product quantities from the chosen source floor to the matching flat numbers on your selected target floors. Existing rooms are skipped.
                  </p>
                </CardContent>
              </Card>
            </>
          )}

          {/* Step 4: Room/Floor Search + Component Entry */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Calculator className="w-4 h-4" /> 4. Add Components (Search / Pagination / Next Room)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-2">
                <div className="relative md:col-span-5">
                  <Search className="w-4 h-4 absolute left-3 top-2.5 text-muted-foreground" />
                  <Input
                    className="pl-9"
                    placeholder="Search room, flat or floor..."
                    value={roomSearch}
                    onChange={(e) => { setRoomSearch(e.target.value); setRoomPage(1); }}
                  />
                </div>
                <div className="md:col-span-4">
                  <select
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    value={floorFilter}
                    onChange={(e) => {
                      const value = e.target.value;
                      setFloorFilter(value);
                      setRoomPage(1);
                      if (value) {
                        const first = (scopedRooms || []).find((r) => String(roomFloorKey(r)) === String(value));
                        if (first) setActiveRoomId(String(first.id));
                      }
                    }}
                  >
                    <option value="">-- All floors --</option>
                    {floorGroups.map((g) => (
                      <option key={g.key} value={g.key}>{g.name}</option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-3 flex items-center justify-end gap-2 text-xs text-muted-foreground">
                  Page {safeRoomPage} / {totalRoomPages}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeRoomPage <= 1}
                    onClick={() => setRoomPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="w-4 h-4" /> Prev
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={safeRoomPage >= totalRoomPages}
                    onClick={() => setRoomPage((p) => Math.min(totalRoomPages, p + 1))}
                  >
                    Next <ChevronRight className="w-4 h-4" />
                  </Button>
                </div>
              </div>

              {pagedRooms.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No rooms found. Select flats and apply a room template above first.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {pagedRooms.map((room) => {
                    const count = (components || []).filter((c) => String(c.room_id) === String(room.id)).length;
                    const active = String(effectiveActiveRoomId) === String(room.id);
                    return (
                      <button
                        key={room.id}
                        type="button"
                        onClick={() => setActiveRoomId(String(room.id))}
                        className={`text-left rounded-md border p-2.5 text-sm ${active ? 'border-primary bg-primary/5' : 'hover:bg-muted/30'}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium">{room.name}</span>
                          <span className="text-[11px] text-muted-foreground">{count} items</span>
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {roomFloorLabel(room)} / {flatDisplayName(room.flat)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeRoom && (
                <div className="border rounded-md p-3 bg-muted/10 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-medium text-sm">
                        Adding components for: {activeRoom.name}
                        <span className="text-xs text-muted-foreground font-normal">
                          {' '}({roomFloorLabel(activeRoom)} / {flatDisplayName(activeRoom.flat)})
                        </span>
                      </p>
                      <p className="text-xs text-muted-foreground">
                        Room {roomsOfFloor.findIndex((r) => String(r.id) === String(activeRoom.id)) + 1} of {roomsOfFloor.length} on this floor
                      </p>
                    </div>
                    {nextRoomOnSameFloor && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setActiveRoomId(String(nextRoomOnSameFloor.id))}
                      >
                        Next: {nextRoomOnSameFloor.name} <ArrowRight className="w-3 h-3 ml-1" />
                      </Button>
                    )}
                  </div>

                  {canManage ? (
                    <>
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2 items-end">
                        <div className="md:col-span-6">
                          <Label>Product (search)</Label>
                          <ProductSearchField
                            products={products}
                            value={entryProductId}
                            onSelect={(p) => {
                              setEntryProductId(p?.id ?? null);
                              const nextUnitId = p?.unit_id ?? p?.unit?.id ?? '';
                              setEntryUnitId(nextUnitId === '' || nextUnitId === null ? '' : String(nextUnitId));
                            }}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <Label>Quantity</Label>
                          <Input
                            type="number"
                            min="0"
                            step="0.001"
                            value={entryQuantity}
                            onChange={(e) => setEntryQuantity(e.target.value)}
                          />
                        </div>
                        <div className="md:col-span-2">
                          <Label>Unit</Label>
                          <select
                            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            value={String(effectiveUnitId ?? '')}
                            onChange={(e) => setEntryUnitId(e.target.value)}
                          >
                            <option value="">-- Unit --</option>
                            {units.map((u) => (
                              <option key={u.id} value={String(u.id)}>{u.name}{u.short_code ? ` (${u.short_code})` : ''}</option>
                            ))}
                          </select>
                        </div>
                        <div className="md:col-span-2">
                          <Label>Notes</Label>
                          <Input
                            placeholder="Optional"
                            value={entryNotes}
                            onChange={(e) => setEntryNotes(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" onClick={() => saveComponent(false)} disabled={savingComponent || !entryProductId}>
                          <Check className="w-4 h-4 mr-1" /> Save
                        </Button>
                        <Button type="button" variant="outline" onClick={() => saveComponent(true)} disabled={savingComponent || !entryProductId}>
                          Save &amp; Next Room <ArrowRight className="w-4 h-4 ml-1" />
                        </Button>
                      </div>
                    </>
                  ) : null}

                  {activeRoomComponents.length > 0 && (
                    <div className="overflow-auto border rounded-md bg-background">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/50">
                          <tr>
                            <th className="text-left px-3 py-2">Product</th>
                            <th className="text-right px-3 py-2">Qty</th>
                            <th className="text-left px-3 py-2">Unit</th>
                            {canManage && <th className="px-3 py-2" />}
                          </tr>
                        </thead>
                        <tbody>
                          {activeRoomComponents.map((row) => (
                            <tr key={row.id} className="border-t">
                              <td className="px-3 py-2">{row.product?.name || '-'}</td>
                              <td className="px-3 py-2 text-right tabular-nums">
                                {canManage && editingQtyId === row.id ? (
                                  <div className="flex items-center gap-1 justify-end">
                                    <Input
                                      type="number"
                                      min="0"
                                      step="0.001"
                                      className="h-8 w-24"
                                      value={editingQtyValue}
                                      onChange={(e) => setEditingQtyValue(e.target.value)}
                                    />
                                    <Button type="button" size="sm" onClick={() => saveInlineQty(row)}>Save</Button>
                                  </div>
                                ) : fmtQty(row.quantity)}
                              </td>
                              <td className="px-3 py-2">{row.unit?.name || row.product?.unit?.name || '-'}</td>
                              {canManage && (
                                <td className="px-3 py-2 text-right">
                                  {editingQtyId === row.id ? (
                                    <Button type="button" variant="ghost" size="sm" onClick={() => setEditingQtyId(null)}>Cancel</Button>
                                  ) : (
                                    <div className="flex gap-1 justify-end">
                                      <Button type="button" variant="ghost" size="sm" onClick={() => { setEditingQtyId(row.id); setEditingQtyValue(String(row.quantity ?? '')); }}>Edit</Button>
                                      <Button type="button" variant="ghost" size="sm" onClick={() => removeComponent(row)}>
                                        <Trash2 className="w-3 h-3" />
                                      </Button>
                                    </div>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Saved Components + Floor/Building Totals + Verification */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Calculator className="w-4 h-4" /> Saved Components &amp; Verification
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {groupedRows.length === 0 ? (
                <p className="text-sm text-muted-foreground">No components found for the current search/floor.</p>
              ) : (
                groupedRows.map((floor) => {
                  const floorRows = floor.flats.reduce((acc, fl) => acc.concat(fl.rows), []);
                  const floorTotals = sumTotals(floorRows);
                  return (
                    <div key={floor.key} className="space-y-2 border rounded-md p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="font-semibold text-sm">{floor.label}</h3>
                        <span className="text-xs text-muted-foreground">
                          Floor total: {floorTotals.map((t) => `${t.product_name} ${fmtQty(t.quantity)} ${t.unit_name}`).join(' | ')}
                        </span>
                      </div>
                      {floor.flats.map((flatGroup) => (
                        <div key={flatGroup.key} className="space-y-1">
                          <p className="text-xs font-medium text-muted-foreground">{flatGroup.label}</p>
                          <div className="overflow-auto border rounded">
                            <table className="w-full text-sm">
                              <thead className="bg-muted/50">
                                <tr>
                                  <th className="text-left px-3 py-2">Room</th>
                                  <th className="text-left px-3 py-2">Product</th>
                                  <th className="text-right px-3 py-2">Qty</th>
                                  <th className="text-left px-3 py-2">Unit</th>
                                  {canVerify && (
                                    <>
                                      <th className="text-right px-3 py-2">Actual Qty</th>
                                      <th className="text-left px-3 py-2">Remark</th>
                                      <th className="text-left px-3 py-2">Verified</th>
                                      <th className="px-3 py-2" />
                                    </>
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                {flatGroup.rows.map((row) => {
                                  const draft = getVerifyDraft(row);
                                  return (
                                    <tr key={row.id} className="border-t align-top">
                                      <td className="px-3 py-2 font-medium">{row.room?.name || '-'}</td>
                                      <td className="px-3 py-2">{row.product?.name || '-'}</td>
                                      <td className="px-3 py-2 text-right tabular-nums">{fmtQty(row.quantity)}</td>
                                      <td className="px-3 py-2">{row.unit?.name || row.product?.unit?.name || '-'}</td>
                                      {canVerify && (
                                        <>
                                          <td className="px-3 py-2 text-right">
                                            <Input
                                              type="number"
                                              min="0"
                                              step="0.001"
                                              className="h-8 w-24"
                                              value={draft.actual_quantity}
                                              onChange={(e) => setVerifyDraft(row.id, { actual_quantity: e.target.value })}
                                            />
                                          </td>
                                          <td className="px-3 py-2">
                                            <Input
                                              className="h-8 w-40"
                                              placeholder="Remark"
                                              value={draft.verification_remark}
                                              onChange={(e) => setVerifyDraft(row.id, { verification_remark: e.target.value })}
                                            />
                                          </td>
                                          <td className="px-3 py-2 text-xs text-muted-foreground">
                                            {row.verifier?.name || row.verifier_name || (row.verified_by ? `User #${row.verified_by}` : '-')}
                                            {row.verified_at ? ` / ${new Date(row.verified_at).toLocaleString()}` : ''}
                                          </td>
                                          <td className="px-3 py-2">
                                            <Button type="button" size="sm" variant="outline" onClick={() => saveVerification(row)}>
                                              Save
                                            </Button>
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  );
                })
              )}

              <div className="border rounded-md p-3 bg-muted/10">
                <p className="text-xs font-semibold mb-1">Building Total</p>
                {sumTotals(components).length === 0 ? (
                  <p className="text-xs text-muted-foreground">No totals yet.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {sumTotals(components).map((t) => (
                      <span key={`${t.product_name}-${t.unit_name}`} className="rounded border bg-background px-2 py-1">
                        {t.product_name}: <strong>{fmtQty(t.quantity)} {t.unit_name}</strong>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </>
      ) : (
        <div className="py-12 text-center text-muted-foreground">
          Select a building from the dropdown to get started.
        </div>
      )}
    </div>
  );
}
