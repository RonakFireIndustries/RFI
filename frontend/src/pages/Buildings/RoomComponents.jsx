import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, Building2, Layers, Package, Calculator, Plus, Download } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '@/services/api';
import { buildingService } from '@/services/buildingService';
import { buildingDetailService } from '@/services/buildingDetailService';
import { productsService } from '@/services/productsService';
import ProductSearchField from '@/components/Shared/ProductSearchField';
import { useAuthStore } from '@/store/authStore';
import { can, isSuperAdmin as isSuperAdminUser } from '@/utils/permissions';

const emptyRoomForm = { flat_id: '', name: '', notes: '' };
const emptyComponentForm = { room_id: '', product_id: '', quantity: '', unit_id: '', notes: '' };
const ROOM_TEMPLATES = [
  { key: 'hall', label: 'Hall' },
  { key: 'kitchen', label: 'Kitchen' },
  { key: 'storeRoom', label: 'Store Room' },
];
const defaultTemplateState = {
  hall: false,
  kitchen: false,
  storeRoom: false,
  bedroomCount: 0,
  otherRooms: [''],
};

const fmtQty = (value) => {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
};

export default function RoomComponents() {
  const { user, roles, permissions } = useAuthStore();
  const isSuperAdmin = isSuperAdminUser(user);
  const isSiteWorker = (roles || []).some((r) => ['Fitter', 'Welder', 'Electrician', 'Helper'].includes(r));
  const canManageComponents = isSuperAdmin || can(permissions, 'buildings.update') || can(permissions, 'room-components.update') || can(permissions, 'room-components.create');
  const canVerifyComponents = isSiteWorker || canManageComponents || can(permissions, 'room-components.verify');
  const showManageForms = canManageComponents;

  const [buildings, setBuildings] = useState([]);
  const [buildingId, setBuildingId] = useState('');
  const [flats, setFlats] = useState([]);
  const [rooms, setRooms] = useState([]);
  const [components, setComponents] = useState([]);
  const [summary, setSummary] = useState({ floor_totals: [], building_totals: [] });
  const [products, setProducts] = useState([]);
  const [units, setUnits] = useState([]);
  const [loading, setLoading] = useState(false);
  const [savingRoom, setSavingRoom] = useState(false);
  const [savingComponent, setSavingComponent] = useState(false);
  const [roomForm, setRoomForm] = useState(emptyRoomForm);
  const [componentForm, setComponentForm] = useState(emptyComponentForm);
  const [editingRoomId, setEditingRoomId] = useState(null);
  const [editingComponentId, setEditingComponentId] = useState(null);
  const [verifyDrafts, setVerifyDrafts] = useState({});
  const [savingVerifyId, setSavingVerifyId] = useState(null);
  const [selectedFlatIds, setSelectedFlatIds] = useState([]);
  const [roomTemplate, setRoomTemplate] = useState(defaultTemplateState);
  const [flatPattern, setFlatPattern] = useState('');
  const [copySourceFlatId, setCopySourceFlatId] = useState('');
  const [copyTargetFlatIds, setCopyTargetFlatIds] = useState([]);
  const [copyIncludeComponents, setCopyIncludeComponents] = useState(true);
  const [copyingRooms, setCopyingRooms] = useState(false);
  const [componentTargetRoomIds, setComponentTargetRoomIds] = useState([]);
  const [bulkComponentMode, setBulkComponentMode] = useState(false);
  const [filters, setFilters] = useState({ floor: '', flat: '', room: '', product: '', onlyIncomplete: false, onlyMissingComponents: false });
  const [editingQtyId, setEditingQtyId] = useState(null);
  const [editingQtyValue, setEditingQtyValue] = useState('');
  const [exportScope, setExportScope] = useState('all'); // all | selectedFloor | selectedFlat
  const [exportScopeId, setExportScopeId] = useState('');
  const [viewMode, setViewMode] = useState('table'); // table | room
  const [focusedRoomId, setFocusedRoomId] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [presets, setPresets] = useState(() => {
    try { return JSON.parse(localStorage.getItem('roomComponents.presets') || '[]'); } catch { return []; }
  });
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [newPresetName, setNewPresetName] = useState('');
  const [lastBulkAction, setLastBulkAction] = useState(null); // {type, ids, mergedCount}
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    const loadInitial = async () => {
      try {
        const [b, p, u] = await Promise.all([
          buildingService.list({ per_page: 500 }),
          productsService.list({ per_page: 500 }),
          api.get('/units').then((r) => r.data?.data ?? r.data?.units ?? r.data ?? []),
        ]);
        setBuildings(Array.isArray(b) ? b : (b?.data ?? []));
        setProducts(Array.isArray(p) ? p : (p?.data ?? []));
        setUnits(Array.isArray(u) ? u : (u?.data ?? []));
      } catch (e) {
        setError(e?.response?.data?.message || 'Failed to load initial data.');
      }
    };
    loadInitial();
  }, []);

  const selectedBuilding = useMemo(
    () => buildings.find((b) => String(b.id) === String(buildingId)),
    [buildings, buildingId]
  );

  const loadBuildingData = async (id) => {
    if (!id) {
      setFlats([]);
      setRooms([]);
      setComponents([]);
      setSummary({ floor_totals: [], building_totals: [] });
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [f, r, c, s] = await Promise.all([
        buildingDetailService.getFlats(id),
        buildingDetailService.getRooms(id),
        buildingDetailService.getRoomProducts(id),
        buildingDetailService.getRoomComponentsSummary(id),
      ]);
      setFlats(Array.isArray(f) ? f : []);
      setRooms(Array.isArray(r) ? r : []);
      setComponents(Array.isArray(c) ? c : []);
      setSummary(
        s && typeof s === 'object'
          ? { floor_totals: s.floor_totals || [], building_totals: s.building_totals || [] }
          : { floor_totals: [], building_totals: [] }
      );
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to load building data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadBuildingData(buildingId);
  }, [buildingId]);

  const flatLabel = (flat) => {
    if (!flat) return '-';
    const wing = flat.wing?.name ? `${flat.wing.name} / ` : '';
    const floor = flat.floor?.name ? `${flat.floor.name} / ` : '';
    return `${wing}${floor}${flat.name || flat.flat_number || `Flat #${flat.id}`}`;
  };

  const roomLabel = (room) => {
    if (!room) return '-';
    return `${room.name} (${flatLabel(room.flat)})`;
  };

  const resetRoomForm = () => {
    setRoomForm(emptyRoomForm);
    setEditingRoomId(null);
  };
  const resetTemplate = () => {
    setRoomTemplate(defaultTemplateState);
    setSelectedFlatIds([]);
    setFlatPattern('');
  };
  const resetComponentForm = () => {
    setComponentForm(emptyComponentForm);
    setEditingComponentId(null);
  };

  const buildTemplateRooms = () => {
    const names = [];
    if (roomTemplate.hall) names.push('Hall');
    if (roomTemplate.kitchen) names.push('Kitchen');
    const count = Math.max(0, Math.min(20, Number(roomTemplate.bedroomCount || 0)));
    for (let i = 1; i <= count; i += 1) names.push(`Bedroom ${i}`);
    if (roomTemplate.storeRoom) names.push('Store Room');
    (roomTemplate.otherRooms || []).forEach((v) => {
      const name = String(v || '').trim();
      if (name) names.push(name);
    });
    // de-dupe within submission (case-insensitive), preserve first
    const seen = new Set();
    return names.filter((n) => {
      const k = n.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const onRoomSubmit = async (e) => {
    e.preventDefault();
    if (!buildingId) return;
    setError('');
    setMessage('');

    if (editingRoomId) {
      setSavingRoom(true);
      try {
        await buildingDetailService.updateRoom(buildingId, editingRoomId, roomForm);
        setMessage('Room updated.');
        resetRoomForm();
        await loadBuildingData(buildingId);
      } catch (e2) {
        setError(e2?.response?.data?.message || 'Failed to save room.');
      } finally {
        setSavingRoom(false);
      }
      return;
    }

    const roomsToCreate = buildTemplateRooms();
    if (selectedFlatIds.length === 0) {
      setError('Select at least one flat.');
      return;
    }
    if (roomsToCreate.length === 0) {
      setError('Select at least one room template or enter a custom room name.');
      return;
    }

    setSavingRoom(true);
    try {
      const res = await buildingDetailService.createRoomsBulk(buildingId, {
        flat_ids: selectedFlatIds.map((id) => Number(id)),
        rooms: roomsToCreate.map((name) => ({ name })),
      });
      const created = res?.created_count ?? 0;
      const skipped = res?.skipped_count ?? 0;
      const createdIds = Array.isArray(res?.created_ids) ? res.created_ids : [];
      setLastBulkAction(createdIds.length ? { type: 'rooms', ids: createdIds, mergedCount: 0 } : null);
      setMessage(`Rooms created: ${created}. Skipped duplicates: ${skipped}.${createdIds.length ? ' You can undo this bulk create.' : ''}`);
      resetTemplate();
      await loadBuildingData(buildingId);
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Failed to create rooms.');
    } finally {
      setSavingRoom(false);
    }
  };

  const onEditRoom = (room) => {
    setEditingRoomId(room.id);
    setRoomForm({ flat_id: room.flat_id || '', name: room.name || '', notes: room.notes || '' });
  };

  const toggleFlatSelection = (flatId) => {
    setSelectedFlatIds((prev) => (
      prev.includes(flatId) ? prev.filter((id) => id !== flatId) : [...prev, flatId]
    ));
  };

  const selectAllFlats = () => setSelectedFlatIds(flats.map((f) => f.id));
  const clearAllFlats = () => setSelectedFlatIds([]);
  const selectFlatsByPattern = () => {
    const p = flatPattern.trim().toLowerCase();
    if (!p) return;
    const matches = flats.filter((f) => {
      const name = String(f.name || f.flat_number || '').toLowerCase();
      return name.endsWith(p) || name === p;
    }).map((f) => f.id);
    setSelectedFlatIds((prev) => Array.from(new Set([...prev, ...matches])));
  };

  const onDeleteRoom = async (room) => {
    if (!buildingId) return;
    if (!window.confirm(`Delete room "${room.name}"? Its components will also be removed.`)) return;
    setError('');
    setMessage('');
    try {
      await buildingDetailService.removeRoom(buildingId, room.id);
      if (editingRoomId === room.id) resetRoomForm();
      setMessage('Room deleted.');
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to delete room.');
    }
  };

  const onProductSelect = (product) => {
    const lastUnit = localStorage.getItem('roomComponents.lastUnitId') || '';
    setComponentForm((prev) => ({
      ...prev,
      product_id: product?.id ? String(product.id) : '',
      unit_id: prev.unit_id || (product?.unit_id ? String(product.unit_id) : '') || lastUnit,
    }));
    if (product?.id) localStorage.setItem('roomComponents.lastProductId', String(product.id));
  };

  const toggleCopyTargetFlat = (flatId) => {
    setCopyTargetFlatIds((prev) => prev.includes(flatId) ? prev.filter((id) => id !== flatId) : [...prev, flatId]);
  };

  const onCopyRooms = async () => {
    if (!buildingId || !copySourceFlatId || copyTargetFlatIds.length === 0) {
      setError('Select source flat and at least one target flat.');
      return;
    }
    const source = flats.find((f) => String(f.id) === String(copySourceFlatId));
    const targets = copyTargetFlatIds.filter((id) => String(id) !== String(copySourceFlatId));
    if (targets.length === 0) { setError('Select at least one target flat different from source.'); return; }
    const ok = window.confirm(`Copy rooms${copyIncludeComponents ? ' + components' : ''} from "${flatLabel(source)}" to ${targets.length} flat(s)? Duplicates will be skipped/merged.`);
    if (!ok) return;
    setCopyingRooms(true); setError(''); setMessage('');
    try {
      const res = await buildingDetailService.copyRoomsToFlats(buildingId, {
        source_flat_id: Number(copySourceFlatId),
        target_flat_ids: targets.map(Number),
        include_components: copyIncludeComponents,
      });
      setMessage(res?.message || 'Copy completed.');
      setCopyTargetFlatIds([]);
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to copy rooms.');
    } finally {
      setCopyingRooms(false);
    }
  };

  const onComponentSubmit = async (e) => {
    e.preventDefault();
    if (!buildingId) return;
    setSavingComponent(true);
    setError('');
    setMessage('');
    try {
      const payloadBase = {
        product_id: Number(componentForm.product_id),
        quantity: Number(componentForm.quantity || 0),
        unit_id: componentForm.unit_id ? Number(componentForm.unit_id) : null,
        notes: componentForm.notes || null,
      };
      if (componentForm.unit_id) localStorage.setItem('roomComponents.lastUnitId', String(componentForm.unit_id));

      if (editingComponentId) {
        await buildingDetailService.updateRoomProduct(buildingId, editingComponentId, { ...payloadBase, room_id: Number(componentForm.room_id) });
        setMessage('Component updated.');
      } else if (bulkComponentMode) {
        const ids = componentTargetRoomIds.map(Number).filter(Boolean);
        if (ids.length === 0) { setError('Select at least one target room.'); return; }
        const res = await buildingDetailService.createRoomProductsBulk(buildingId, { room_ids: ids, ...payloadBase });
        const createdIds = Array.isArray(res?.created_ids) ? res.created_ids : [];
        setLastBulkAction(createdIds.length ? { type: 'components', ids: createdIds, mergedCount: Number(res?.merged_count || 0) } : null);
        setMessage((res?.message || 'Components added to selected rooms.') + (createdIds.length ? ' Undo available for newly created rows.' : ''));
      } else {
        await buildingDetailService.createRoomProduct(buildingId, { ...payloadBase, room_id: Number(componentForm.room_id) });
        setMessage('Component saved. If the same room + product + unit existed, quantity was merged.');
      }
      resetComponentForm();
      setComponentTargetRoomIds([]);
      await loadBuildingData(buildingId);
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Failed to save component.');
    } finally {
      setSavingComponent(false);
    }
  };

  const onEditComponent = (row) => {
    setEditingComponentId(row.id);
    setBulkComponentMode(false);
    setComponentForm({
      room_id: row.room_id || '',
      product_id: row.product_id || '',
      quantity: row.quantity ?? '',
      unit_id: row.unit_id || '',
      notes: row.notes || '',
    });
  };

  const onInlineQtySave = async (row) => {
    if (!buildingId) return;
    setError(''); setMessage('');
    try {
      const updated = await buildingDetailService.updateRoomProduct(buildingId, row.id, {
        quantity: Number(editingQtyValue || 0),
      });
      setComponents((prev) => prev.map((c) => (c.id === row.id ? { ...c, ...(updated || {}), quantity: updated?.quantity ?? editingQtyValue } : c)));
      setEditingQtyId(null);
      setEditingQtyValue('');
      setMessage('Quantity updated.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to update quantity.');
    }
  };

  const persistPresets = (next) => {
    setPresets(next);
    try { localStorage.setItem('roomComponents.presets', JSON.stringify(next)); } catch {}
  };

  const savePresetFromFocusedRoom = () => {
    const name = newPresetName.trim();
    if (!name) { setError('Enter a preset name.'); return; }
    const roomId = Number(focusedRoomId || componentForm.room_id);
    if (!roomId) { setError('Select a room (or focus a room) to save its components as a preset.'); return; }
    const items = components.filter((c) => Number(c.room_id) === roomId).map((c) => ({
      product_id: c.product_id,
      product_name: c.product?.name || '',
      quantity: c.quantity,
      unit_id: c.unit_id ?? null,
      unit_name: c.unit?.name || c.product?.unit?.name || '',
      notes: c.notes || '',
    }));
    if (items.length === 0) { setError('Selected room has no components to save.'); return; }
    const preset = { id: Date.now().toString(), name, items };
    const next = [...presets.filter((p) => p.name.toLowerCase() !== name.toLowerCase()), preset];
    persistPresets(next);
    setSelectedPresetId(preset.id);
    setNewPresetName('');
    setMessage(`Preset "${name}" saved (${items.length} items).`);
  };

  const applyPreset = async () => {
    if (!buildingId) return;
    const preset = presets.find((p) => p.id === selectedPresetId);
    if (!preset) { setError('Select a preset.'); return; }
    const roomIds = bulkComponentMode ? componentTargetRoomIds : (focusedRoomId ? [Number(focusedRoomId)] : (componentForm.room_id ? [Number(componentForm.room_id)] : []));
    if (roomIds.length === 0) { setError('Select a target room (or enable multiple rooms).'); return; }
    setError(''); setMessage('');
    try {
      let created = 0; let merged = 0; const createdIds = [];
      for (const item of preset.items) {
        const res = await buildingDetailService.createRoomProductsBulk(buildingId, {
          room_ids: roomIds.map(Number),
          product_id: Number(item.product_id),
          quantity: Number(item.quantity || 0),
          unit_id: item.unit_id ?? null,
          notes: item.notes || null,
        });
        created += Number(res?.created_count || 0);
        merged += Number(res?.merged_count || 0);
        if (Array.isArray(res?.created_ids)) createdIds.push(...res.created_ids);
      }
      setLastBulkAction(createdIds.length ? { type: 'components', ids: createdIds, mergedCount: merged } : null);
      setMessage(`Preset "${preset.name}" applied. Components created: ${created}, merged: ${merged}.`);
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to apply preset.');
    }
  };

  const deletePreset = () => {
    const preset = presets.find((p) => p.id === selectedPresetId);
    if (!preset) return;
    persistPresets(presets.filter((p) => p.id !== preset.id));
    setSelectedPresetId('');
    setMessage(`Preset "${preset.name}" deleted.`);
  };

  const undoLastBulkAction = async () => {
    if (!buildingId || !lastBulkAction || !Array.isArray(lastBulkAction.ids) || lastBulkAction.ids.length === 0) return;
    const ok = window.confirm(`Undo last ${lastBulkAction.type} bulk action? This will delete ${lastBulkAction.ids.length} created record(s). Merged updates cannot be rolled back.`);
    if (!ok) return;
    setUndoing(true); setError(''); setMessage('');
    try {
      if (lastBulkAction.type === 'rooms') {
        for (const id of lastBulkAction.ids) await buildingDetailService.removeRoom(buildingId, id);
      } else if (lastBulkAction.type === 'components') {
        for (const id of lastBulkAction.ids) await buildingDetailService.removeRoomProduct(buildingId, id);
      }
      setLastBulkAction(null);
      setMessage('Last bulk action undone (created records removed).');
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to undo last bulk action.');
    } finally {
      setUndoing(false);
    }
  };

  const onDeleteComponent = async (row) => {
    if (!buildingId) return;
    if (!window.confirm('Delete this component entry?')) return;
    setError('');
    setMessage('');
    try {
      await buildingDetailService.removeRoomProduct(buildingId, row.id);
      if (editingComponentId === row.id) resetComponentForm();
      setMessage('Component deleted.');
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to delete component.');
    }
  };

  const getVerifyDraft = (row) => ({
    actual_quantity: verifyDrafts[row.id]?.actual_quantity ?? (row.actual_quantity ?? ''),
    verification_remark: verifyDrafts[row.id]?.verification_remark ?? (row.verification_remark ?? ''),
  });

  const setVerifyDraft = (id, patch) => {
    setVerifyDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || {}), ...patch },
    }));
  };

  const onSaveVerification = async (row) => {
    if (!buildingId) return;
    const draft = getVerifyDraft(row);
    setSavingVerifyId(row.id);
    setError('');
    setMessage('');
    try {
      const updated = await buildingDetailService.verifyRoomProduct(buildingId, row.id, {
        actual_quantity: draft.actual_quantity === '' ? null : Number(draft.actual_quantity),
        verification_remark: draft.verification_remark || null,
      });
      setComponents((prev) => prev.map((c) => (c.id === row.id ? { ...c, ...(updated || {}), verifier: updated?.verifier ?? c.verifier } : c)));
      setVerifyDrafts((prev) => {
        const next = { ...prev };
        delete next[row.id];
        return next;
      });
      setMessage('Verification saved.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to save verification.');
    } finally {
      setSavingVerifyId(null);
    }
  };

  const selectedRoom = rooms.find((r) => String(r.id) === String(componentForm.room_id));

  const stats = useMemo(() => {
    const flatIdsWithRooms = new Set(rooms.map((r) => r.flat_id).filter(Boolean));
    const roomIdsWithComponents = new Set(components.map((c) => c.room_id).filter(Boolean));
    const incomplete = components.filter((c) => c.quantity === null || c.quantity === '' || Number(c.quantity) <= 0).length;
    return {
      flatsCovered: flatIdsWithRooms.size,
      roomsCount: rooms.length,
      componentsCount: components.length,
      roomsWithoutComponents: rooms.filter((r) => !roomIdsWithComponents.has(r.id)).length,
      incompleteQty: incomplete,
    };
  }, [rooms, components]);

  const filteredComponents = useMemo(() => {
    return components.filter((row) => {
      const flat = row.room?.flat;
      const floorId = flat?.floor_id ?? row.room?.floor_id;
      if (filters.floor && String(floorId) !== String(filters.floor)) return false;
      if (filters.flat && String(flat?.id) !== String(filters.flat)) return false;
      if (filters.room && String(row.room_id) !== String(filters.room)) return false;
      if (filters.product) {
        const q = filters.product.toLowerCase();
        const hay = `${row.product?.name || ''} ${row.product?.sku || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filters.onlyIncomplete && !(row.quantity === null || row.quantity === '' || Number(row.quantity) <= 0)) return false;
      return true;
    });
  }, [components, filters]);

  const roomsWithoutComponentsList = useMemo(() => {
    const roomIdsWithComponents = new Set(components.map((c) => c.room_id).filter(Boolean));
    return rooms.filter((r) => !roomIdsWithComponents.has(r.id));
  }, [rooms, components]);

  const visibleComponents = useMemo(() => {
    if (viewMode === 'room' && focusedRoomId) return filteredComponents.filter((r) => String(r.room_id) === String(focusedRoomId));
    return filteredComponents;
  }, [filteredComponents, viewMode, focusedRoomId]);

  const groupedComponents = useMemo(() => {
    const map = new Map();
    visibleComponents.forEach((row) => {
      const flat = row.room?.flat;
      const floorLabel = flat?.floor?.name || (row.room?.floor?.name ? row.room.floor.name : 'Unassigned Floor');
      const wing = flat?.wing?.name ? `${flat.wing.name} / ` : '';
      const flatLabelText = `${wing}${floorLabel} / ${flat?.name || flat?.flat_number || `Flat #${flat?.id ?? '-'}`}`;
      const key = String(flat?.id ?? `room-${row.room_id}`);
      if (!map.has(key)) map.set(key, { key, label: flatLabelText, rows: [] });
      map.get(key).rows.push(row);
    });
    return Array.from(map.values());
  }, [visibleComponents]);

  const downloadPdf = () => {
    if (!selectedBuilding) return;

    const pdfRooms = (filters.floor || filters.flat || filters.room) ? rooms.filter((r) => (!filters.floor || String(r.flat?.floor_id) === String(filters.floor)) && (!filters.flat || String(r.flat_id) === String(filters.flat)) && (!filters.room || String(r.id) === String(filters.room))) : rooms;
    const pdfComponents = (filters.floor || filters.flat || filters.room || filters.product || filters.onlyIncomplete) ? filteredComponents : components;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 14;
    const contentWidth = pageWidth - margin * 2;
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

    const flatLabelLocal = (flat) => {
      if (!flat) return 'Unassigned Flat';
      const wing = flat.wing?.name ? `${flat.wing.name} / ` : '';
      const floor = flat.floor?.name ? `${flat.floor.name} / ` : '';
      return `${wing}${floor}${flat.name || flat.flat_number || `Flat #${flat.id}`}`;
    };

    const fmt = (value) => {
      const n = Number(value ?? 0);
      if (Number.isNaN(n)) return '0';
      return n % 1 === 0 ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
    };

    // Page 1: Building info + overall summary + rooms list
    addTitle('Room Components Report', 16);
    if (filters.floor || filters.flat || filters.room || filters.product || filters.onlyIncomplete) addSub('Note: PDF is filtered by current page filters.');
    addSub(`Building: ${selectedBuilding.name || '-'}${selectedBuilding.society_name ? ` (${selectedBuilding.society_name})` : ''}`);
    const addr = [selectedBuilding.address || selectedBuilding.area, selectedBuilding.city, selectedBuilding.state].filter(Boolean).join(', ');
    if (addr) addSub(`Address: ${addr}`);
    addSub(`Generated on: ${new Date().toLocaleString()}`);
    y += 2;

    addTitle('Building Total (Summary)', 12);
    if (summary.building_totals.length === 0) {
      addSub('No totals yet.');
    } else {
      addTable(
        ['Product', 'Total Qty', 'Unit'],
        summary.building_totals.map((item) => [item.product_name || '-', fmt(item.quantity), item.unit_name || '-'])
      );
    }

    addTitle('Rooms List', 12);
    if (pdfRooms.length === 0) {
      addSub('No rooms found.');
    } else {
      addTable(
        ['Room', 'Flat / Floor', 'Notes'],
        pdfRooms.map((room) => [room.name || '-', flatLabelLocal(room.flat), room.notes || '-'])
      );
    }

    // Group components by floor -> flat
    const floorMap = new Map();
    const floorOrder = [];
    const ensureFloor = (floorId, label) => {
      const key = String(floorId ?? 'none');
      if (!floorMap.has(key)) {
        floorMap.set(key, { key, floor_id: floorId ?? null, label: label || 'Unassigned Floor', flats: new Map(), flatOrder: [] });
        floorOrder.push(key);
      }
      return floorMap.get(key);
    };

    // Seed floor order from summary
    (summary.floor_totals || []).forEach((f) => {
      ensureFloor(f.floor_id ?? 'none', f.label || f.floor_name || 'Unassigned Floor');
    });

    // Build flat groups from components
    pdfComponents.forEach((row) => {
      const floorId = row.room?.floor_id ?? row.room?.flat?.floor_id ?? 'none';
      const floorName = row.room?.floor?.name || row.room?.flat?.floor?.name || 'Unassigned Floor';
      const wingName = row.room?.wing?.name || row.room?.flat?.wing?.name;
      const floorLabelText = wingName ? `${wingName} - ${floorName}` : floorName;
      const floor = ensureFloor(floorId, floorLabelText);

      const flat = row.room?.flat;
      const flatId = flat?.id ?? row.room?.flat_id ?? 'none';
      const flatKey = String(flatId);
      if (!floor.flats.has(flatKey)) {
        floor.flats.set(flatKey, { key: flatKey, flat, label: flatLabelLocal(flat), rows: [] });
        floor.flatOrder.push(flatKey);
      }
      floor.flats.get(flatKey).rows.push(row);
    });

    // Also include rooms that have no components? (so flat exists in structure) - skip creating empty pages per rule.
    // Render per floor
    floorOrder.forEach((floorKey) => {
      const floor = floorMap.get(floorKey);
      if (!floor) return;

      const floorSummary = (summary.floor_totals || []).find((f) => String(f.floor_id ?? 'none') === String(floor.floor_id ?? 'none'))
        || (summary.floor_totals || []).find((f) => (f.label || '') === floor.label);

      // Floor summary page/section (starts new floor)
      doc.addPage();
      y = 16;
      addTitle(`${floor.label}`, 14);
      addSub('Floor Summary (all components & totals)');
      if (!floorSummary || !(floorSummary.items || []).length) {
        // compute from components in this floor
        const totals = {};
        floor.flatOrder.forEach((fk) => {
          (floor.flats.get(fk)?.rows || []).forEach((row) => {
            const k = `${row.product_id}|${row.unit_id ?? 'null'}`;
            if (!totals[k]) {
              totals[k] = {
                product_name: row.product?.name || '-',
                unit_name: row.unit?.name || row.product?.unit?.name || '-',
                quantity: 0,
              };
            }
            totals[k].quantity += Number(row.quantity || 0);
          });
        });
        const items = Object.values(totals);
        if (items.length === 0) addSub('No components in this floor.');
        else addTable(['Product', 'Total Qty', 'Unit'], items.map((it) => [it.product_name, fmt(it.quantity), it.unit_name]));
      } else {
        addTable(
          ['Product', 'Total Qty', 'Unit'],
          (floorSummary.items || []).map((item) => [item.product_name || '-', fmt(item.quantity), item.unit_name || '-'])
        );
      }

      // Flat pages (one per flat that has components)
      floor.flatOrder.forEach((flatKey) => {
        const flatGroup = floor.flats.get(flatKey);
        if (!flatGroup) return;
        const rows = flatGroup.rows || [];
        if (rows.length === 0) {
          // No components: fit onto previous page as a small note (no new page)
          ensureSpace(10);
          addSub(`${flatGroup.label}: No components.`, 9);
          return;
        }

        doc.addPage();
        y = 16;
        addTitle(flatGroup.label, 13);
        addSub(`Floor: ${floor.label}`);

        addTable(
          ['Room', 'Product', 'Qty', 'Unit', 'Notes'],
          rows.map((row) => [
            row.room?.name || '-',
            `${row.product?.name || '-'}${row.product?.sku ? ` (${row.product.sku})` : ''}`,
            fmt(row.quantity),
            row.unit?.name || row.product?.unit?.name || '-',
            row.notes || '-',
          ])
        );

        // Flat total (only flat total)
        const flatTotals = {};
        rows.forEach((row) => {
          const k = `${row.product_id}|${row.unit_id ?? 'null'}`;
          if (!flatTotals[k]) {
            flatTotals[k] = {
              product_name: row.product?.name || '-',
              unit_name: row.unit?.name || row.product?.unit?.name || '-',
              quantity: 0,
            };
          }
          flatTotals[k].quantity += Number(row.quantity || 0);
        });
        addTitle('Flat Total', 11);
        addTable(
          ['Product', 'Total Qty', 'Unit'],
          Object.values(flatTotals).map((it) => [it.product_name, fmt(it.quantity), it.unit_name])
        );
      });
    });

    const safeName = (selectedBuilding.name || 'building').replace(/[^a-z0-9-_]+/gi, '_').toLowerCase();
    doc.save(`room-components-${safeName}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <Package className="w-6 h-6 text-primary" /> Room Components
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Create rooms inside flats and track how much product/component is used in each room.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={downloadPdf}
          disabled={!buildingId || loading}
          title={!buildingId ? 'Select a building first' : 'Download PDF summary'}
        >
          <Download className="w-4 h-4 mr-2" />
          Download PDF
        </Button>
      </div>

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {message && <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2"><Building2 className="w-4 h-4" /> Select Building</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="max-w-xl">
            <Label htmlFor="building">Building</Label>
            <select
              id="building"
              className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              value={buildingId}
              onChange={(e) => {
                setBuildingId(e.target.value);
                resetRoomForm();
                resetComponentForm();
                resetTemplate();
                setLastBulkAction(null);
                setFocusedRoomId('');
                setCollapsedGroups({});
              }}
            >
              <option value="">-- Select a building --</option>
              {buildings.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}{b.society_name ? ` (${b.society_name})` : ''}
                </option>
              ))}
            </select>
            {selectedBuilding && (
              <p className="text-xs text-muted-foreground mt-2">
                {selectedBuilding.address || selectedBuilding.area || 'No address'}
                {selectedBuilding.city ? `, ${selectedBuilding.city}` : ''}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {!buildingId ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            Select a building to manage rooms and components.
          </CardContent>
        </Card>
      ) : loading ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">Loading building data...</CardContent>
        </Card>
      ) : (
        <>
          {showManageForms ? (
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Layers className="w-4 h-4" /> {editingRoomId ? 'Edit Room' : 'Add Rooms (Template)'}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={onRoomSubmit} className="space-y-4">
                    {editingRoomId ? (
                      <>
                        <div>
                          <Label htmlFor="flat_id">Flat / Unit *</Label>
                          <select
                            id="flat_id"
                            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            value={roomForm.flat_id}
                            onChange={(e) => setRoomForm((p) => ({ ...p, flat_id: e.target.value }))}
                            required
                          >
                            <option value="">-- Select flat --</option>
                            {flats.map((f) => (
                              <option key={f.id} value={f.id}>{flatLabel(f)}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <Label htmlFor="room_name">Room Name *</Label>
                          <Input id="room_name" value={roomForm.name} onChange={(e) => setRoomForm((p) => ({ ...p, name: e.target.value }))} required />
                        </div>
                        <div>
                          <Label htmlFor="room_notes">Notes</Label>
                          <Input id="room_notes" value={roomForm.notes} onChange={(e) => setRoomForm((p) => ({ ...p, notes: e.target.value }))} placeholder="Optional notes" />
                        </div>
                        <div className="flex gap-2">
                          <Button type="submit" disabled={savingRoom || !roomForm.flat_id}>
                            {savingRoom ? 'Saving...' : 'Update Room'}
                          </Button>
                          <Button type="button" variant="outline" onClick={resetRoomForm}>Cancel</Button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <Label>Apply to Flats *</Label>
                            <span className="text-xs text-muted-foreground">{selectedFlatIds.length} selected</span>
                          </div>
                          <div className="flex flex-wrap gap-2 mb-2">
                            <Button type="button" variant="outline" size="sm" onClick={selectAllFlats}>Select all</Button>
                            <Button type="button" variant="outline" size="sm" onClick={clearAllFlats}>Clear</Button>
                          </div>
                          <div className="flex gap-2 mb-2">
                            <select
                              className="h-8 w-full rounded-md border border-input bg-background px-2 text-sm"
                              defaultValue=""
                              onChange={(e) => {
                                const fid = Number(e.target.value);
                                if (!fid) return;
                                setSelectedFlatIds((prev) => Array.from(new Set([...prev, ...flats.filter((f) => Number(f.floor_id) === fid).map((f) => f.id)])));
                                e.target.value = '';
                              }}
                            >
                              <option value="">Select by floor...</option>
                              {Array.from(new Map(flats.filter((f) => f.floor_id).map((f) => [f.floor_id, f.floor?.name || `Floor #${f.floor_id}`])).entries()).map(([id, name]) => (
                                <option key={id} value={id}>{name}</option>
                              ))}
                            </select>
                          </div>
                          <div className="flex gap-2 mb-2">
                            <Input
                              value={flatPattern}
                              onChange={(e) => setFlatPattern(e.target.value)}
                              placeholder="Flat no. ends with (e.g. 01)"
                              className="h-8"
                            />
                            <Button type="button" variant="outline" size="sm" onClick={selectFlatsByPattern}>Select matching</Button>
                          </div>
                          <div className="max-h-40 overflow-auto border rounded-md p-2 space-y-1 bg-background">
                            {flats.length === 0 ? (
                              <p className="text-xs text-amber-600">No flats found for this building. Add flats in the building first.</p>
                            ) : flats.map((f) => (
                              <label key={f.id} className="flex items-center gap-2 text-sm cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={selectedFlatIds.includes(f.id)}
                                  onChange={() => toggleFlatSelection(f.id)}
                                />
                                <span>{flatLabel(f)}</span>
                              </label>
                            ))}
                          </div>
                          <p className="text-xs text-muted-foreground mt-1">Tip: for 101/201/301, enter <span className="font-medium">01</span> and click ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã¢â‚¬Å“Select matchingÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â.</p>
                        </div>

                        <div className="space-y-2">
                          <Label>Room Templates</Label>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={roomTemplate.hall} onChange={(e) => setRoomTemplate((p) => ({ ...p, hall: e.target.checked }))} />
                            <span>Hall</span>
                          </label>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={roomTemplate.kitchen} onChange={(e) => setRoomTemplate((p) => ({ ...p, kitchen: e.target.checked }))} />
                            <span>Kitchen</span>
                          </label>
                          <div className="flex items-center gap-3 text-sm">
                            <span className="min-w-[70px]">Bedrooms</span>
                            <Input
                              type="number"
                              min="0"
                              max="20"
                              value={roomTemplate.bedroomCount}
                              onChange={(e) => setRoomTemplate((p) => ({ ...p, bedroomCount: e.target.value }))}
                              className="w-24 h-8"
                            />
                            <span className="text-xs text-muted-foreground">Creates Bedroom 1..N</span>
                          </div>
                          <label className="flex items-center gap-2 text-sm">
                            <input type="checkbox" checked={roomTemplate.storeRoom} onChange={(e) => setRoomTemplate((p) => ({ ...p, storeRoom: e.target.checked }))} />
                            <span>Store Room</span>
                          </label>
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <Label>Other Rooms (custom)</Label>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setRoomTemplate((p) => ({ ...p, otherRooms: [...(p.otherRooms || []), ''] }))}
                            >
                              + Add another
                            </Button>
                          </div>
                          {(roomTemplate.otherRooms || ['']).map((val, idx) => (
                            <div key={idx} className="flex gap-2">
                              <Input
                                value={val}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  setRoomTemplate((p) => {
                                    const next = [...(p.otherRooms || [''])];
                                    next[idx] = v;
                                    return { ...p, otherRooms: next };
                                  });
                                }}
                                placeholder="e.g. Pooja Room, Study Room"
                              />
                              {(roomTemplate.otherRooms || []).length > 1 && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setRoomTemplate((p) => {
                                    const next = (p.otherRooms || []).filter((_, i) => i !== idx);
                                    return { ...p, otherRooms: next.length ? next : [''] };
                                  })}
                                >
                                  Remove
                                </Button>
                              )}
                            </div>
                          ))}
                          <p className="text-xs text-muted-foreground">One custom room name per field. Use ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€¦Ã¢â‚¬Å“Add anotherÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â for multiple custom rooms.</p>
                        </div>

                        <p className="text-xs text-muted-foreground">
                          Duplicates are skipped by room name per flat. Existing bedroom numbers are kept; missing bedroom numbers are added.
                        </p>
                        <div className="flex gap-2">
                          <Button type="submit" disabled={savingRoom || flats.length === 0}>
                            {savingRoom ? 'Creating...' : 'Create Rooms'}
                          </Button>
                          <Button type="button" variant="outline" onClick={resetTemplate}>Reset</Button>
                        </div>
                      </>
                    )}
                  </form>

                  <div className="mt-6">
                    <h3 className="text-sm font-semibold mb-2">Rooms ({rooms.length})</h3>
                    <div className="max-h-72 overflow-auto border rounded-md">
                      <table className="w-full text-sm">
                        <thead className="bg-muted/50 sticky top-0">
                          <tr>
                            <th className="text-left px-3 py-2 font-medium">Room</th>
                            <th className="text-left px-3 py-2 font-medium">Flat</th>
                            <th className="text-right px-3 py-2 font-medium">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rooms.length === 0 ? (
                            <tr><td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">No rooms yet.</td></tr>
                          ) : rooms.map((room) => (
                            <tr key={room.id} className="border-t">
                              <td className="px-3 py-2">{room.name}</td>
                              <td className="px-3 py-2 text-muted-foreground">{flatLabel(room.flat)}</td>
                              <td className="px-3 py-2 text-right">
                                <div className="inline-flex gap-2">
                                  <button type="button" className="text-blue-600 hover:underline" onClick={() => onEditRoom(room)} title="Edit"><Pencil className="w-4 h-4" /></button>
                                  <button type="button" className="text-red-600 hover:underline" onClick={() => onDeleteRoom(room)} title="Delete"><Trash2 className="w-4 h-4" /></button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2"><Plus className="w-4 h-4" /> {editingComponentId ? 'Edit Component' : 'Add Component to Room'}</CardTitle>
                </CardHeader>
                <CardContent>
                  <form onSubmit={onComponentSubmit} className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="room_id">{bulkComponentMode ? 'Target Rooms *' : 'Room *'}</Label>
                        {!editingComponentId && (
                          <label className="flex items-center gap-2 text-xs text-muted-foreground">
                            <input type="checkbox" checked={bulkComponentMode} onChange={(e)=>{ setBulkComponentMode(e.target.checked); setComponentTargetRoomIds([]); }} />
                            Apply to multiple rooms
                          </label>
                        )}
                      </div>
                      {!bulkComponentMode ? (
                        <>
                          <select
                            id="room_id"
                            className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                            value={componentForm.room_id}
                            onChange={(e) => setComponentForm((p) => ({ ...p, room_id: e.target.value }))}
                            required={!bulkComponentMode}
                          >
                            <option value="">-- Select room --</option>
                            {rooms.map((r) => (
                              <option key={r.id} value={r.id}>{roomLabel(r)}</option>
                            ))}
                          </select>
                          {rooms.length === 0 && <p className="text-xs text-amber-600 mt-1">Create a room first.</p>}
                        </>
                      ) : (
                        <div className="mt-1 max-h-36 overflow-auto border rounded-md p-2 space-y-1">
                          {rooms.map((r) => (
                            <label key={r.id} className="flex items-center gap-2 text-sm">
                              <input type="checkbox" checked={componentTargetRoomIds.includes(r.id)} onChange={() => setComponentTargetRoomIds((prev)=>prev.includes(r.id)?prev.filter((id)=>id!==r.id):[...prev,r.id])} />
                              <span>{roomLabel(r)}</span>
                            </label>
                          ))}
                          {rooms.length === 0 && <p className="text-xs text-amber-600">Create a room first.</p>}
                        </div>
                      )}
                    </div>
                    <div>
                      <Label>Product / Component *</Label>
                      <div className="mt-1">
                        <ProductSearchField
                          products={products}
                          value={componentForm.product_id}
                          onSelect={onProductSelect}
                          placeholder="Search by name, SKU or dimension..."
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <Label htmlFor="quantity">Quantity *</Label>
                        <Input
                          id="quantity"
                          type="number"
                          min="0"
                          step="0.001"
                          value={componentForm.quantity}
                          onChange={(e) => setComponentForm((p) => ({ ...p, quantity: e.target.value }))}
                          placeholder="0"
                          required
                        />
                      </div>
                      <div>
                        <Label htmlFor="unit_id">Unit</Label>
                        <select
                          id="unit_id"
                          className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                          value={componentForm.unit_id}
                          onChange={(e) => { const v = e.target.value; setComponentForm((p) => ({ ...p, unit_id: v })); if (v) localStorage.setItem('roomComponents.lastUnitId', v); }}
                        >
                          <option value="">-- Unit --</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>{u.name}{u.abbreviation ? ` (${u.abbreviation})` : ''}</option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <Label htmlFor="comp_notes">Notes</Label>
                      <Input
                        id="comp_notes"
                        value={componentForm.notes}
                        onChange={(e) => setComponentForm((p) => ({ ...p, notes: e.target.value }))}
                        placeholder="Optional notes"
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Same room + same product + same unit will be merged automatically (quantity summed).
                    </p>
                    <div className="flex gap-2">
                      <Button type="submit" disabled={savingComponent || !componentForm.product_id || (!bulkComponentMode && !componentForm.room_id) || (bulkComponentMode && componentTargetRoomIds.length === 0)}>
                        {savingComponent ? 'Saving...' : editingComponentId ? 'Update Component' : (bulkComponentMode ? `Add to ${componentTargetRoomIds.length} room(s)` : 'Add Component')}
                      </Button>
                      {editingComponentId && <Button type="button" variant="outline" onClick={resetComponentForm}>Cancel</Button>}
                    </div>
                  </form>
                  {selectedRoom && (
                    <p className="text-xs text-muted-foreground mt-4">
                      Selected room: <span className="font-medium text-foreground">{roomLabel(selectedRoom)}</span>
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><Layers className="w-4 h-4" /> Rooms ({rooms.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="max-h-72 overflow-auto border rounded-md">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50 sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Room</th>
                        <th className="text-left px-3 py-2 font-medium">Flat</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rooms.length === 0 ? (
                        <tr><td colSpan={2} className="px-3 py-6 text-center text-muted-foreground">No rooms yet.</td></tr>
                      ) : rooms.map((room) => (
                        <tr key={room.id} className="border-t">
                          <td className="px-3 py-2">{room.name}</td>
                          <td className="px-3 py-2 text-muted-foreground">{flatLabel(room.flat)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}

          {showManageForms && buildingId && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Copy Rooms / Components to Other Flats</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div>
                    <Label>Source flat (template)</Label>
                    <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={copySourceFlatId} onChange={(e)=>setCopySourceFlatId(e.target.value)}>
                      <option value="">-- Select source flat --</option>
                      {flats.map((f)=><option key={f.id} value={f.id}>{flatLabel(f)}</option>)}
                    </select>
                  </div>
                  <div className="md:col-span-2">
                    <Label>Target flats</Label>
                    <div className="mt-1 max-h-32 overflow-auto border rounded-md p-2 space-y-1">
                      {flats.map((f)=>(
                        <label key={f.id} className="flex items-center gap-2 text-sm">
                          <input type="checkbox" checked={copyTargetFlatIds.includes(f.id)} onChange={()=>toggleCopyTargetFlat(f.id)} disabled={String(f.id)===String(copySourceFlatId)} />
                          <span>{flatLabel(f)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={copyIncludeComponents} onChange={(e)=>setCopyIncludeComponents(e.target.checked)} />Include components (product/qty/unit/notes)</label>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={onCopyRooms} disabled={copyingRooms || !copySourceFlatId || copyTargetFlatIds.length===0}>{copyingRooms ? 'Copying...' : 'Copy to selected flats'}</Button>
                  <Button type="button" variant="ghost" onClick={()=>{setCopySourceFlatId(''); setCopyTargetFlatIds([]);}}>Clear</Button>
                </div>
                <p className="text-xs text-muted-foreground">Duplicates are skipped/merged safely. Useful for same-structure flats (101/201/301).</p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Workflow Tools</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-2 items-center">
                <span className="text-sm font-medium">View:</span>
                <Button type="button" size="sm" variant={viewMode === 'table' ? 'default' : 'outline'} onClick={() => setViewMode('table')}>Table view</Button>
                <Button type="button" size="sm" variant={viewMode === 'room' ? 'default' : 'outline'} onClick={() => setViewMode('room')}>Room-first view</Button>
                {lastBulkAction?.ids?.length > 0 && (
                  <Button type="button" size="sm" variant="outline" onClick={undoLastBulkAction} disabled={undoing}>
                    {undoing ? 'Undoing...' : `Undo last bulk (${lastBulkAction.ids.length})`}
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                <div className="md:col-span-2">
                  <Label>Component preset</Label>
                  <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={selectedPresetId} onChange={(e)=>setSelectedPresetId(e.target.value)}>
                    <option value="">-- Select preset --</option>
                    {presets.map((p)=><option key={p.id} value={p.id}>{p.name} ({p.items?.length || 0} items)</option>)}
                  </select>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={applyPreset} disabled={!selectedPresetId}>Apply preset</Button>
                  <Button type="button" variant="ghost" onClick={deletePreset} disabled={!selectedPresetId}>Delete</Button>
                </div>
                <div />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                <div className="md:col-span-2">
                  <Label>Save preset from room</Label>
                  <div className="flex gap-2 mt-1">
                    <select className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm" value={focusedRoomId} onChange={(e)=>{ const v=e.target.value; setFocusedRoomId(v); if(v && !bulkComponentMode && !editingComponentId) setComponentForm((p)=>({...p, room_id:v})); }}>
                      <option value="">-- Select room --</option>
                      {rooms.map((r)=><option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
                    </select>
                    <Input value={newPresetName} onChange={(e)=>setNewPresetName(e.target.value)} placeholder="Preset name (e.g. Standard Kitchen)" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={savePresetFromFocusedRoom}>Save preset</Button>
                </div>
                <div className="text-xs text-muted-foreground">Applies to selected room / multiple-room mode target. Undo removes newly created rows only (merged qty changes are not rolled back).</div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Overview / Filters</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-sm">
                <div className="rounded border p-2"><div className="text-muted-foreground text-xs">Flats covered</div><div className="font-semibold">{stats.flatsCovered}</div></div>
                <div className="rounded border p-2"><div className="text-muted-foreground text-xs">Rooms</div><div className="font-semibold">{stats.roomsCount}</div></div>
                <div className="rounded border p-2"><div className="text-muted-foreground text-xs">Components</div><div className="font-semibold">{stats.componentsCount}</div></div>
                <div className="rounded border p-2"><div className="text-muted-foreground text-xs">Rooms w/o components</div><div className="font-semibold">{stats.roomsWithoutComponents}</div></div>
                <div className="rounded border p-2"><div className="text-muted-foreground text-xs">Incomplete qty rows</div><div className="font-semibold">{stats.incompleteQty}</div></div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filters.floor} onChange={(e) => setFilters((p) => ({ ...p, floor: e.target.value, flat: '' }))}>
                  <option value="">All floors</option>
                  {Array.from(new Map(flats.filter((f)=>f.floor_id).map((f)=>[String(f.floor_id), f.floor?.name || `Floor #${f.floor_id}`])).entries()).map(([id,name]) => <option key={id} value={id}>{name}</option>)}
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filters.flat} onChange={(e) => setFilters((p) => ({ ...p, flat: e.target.value }))}>
                  <option value="">All flats</option>
                  {flats.filter((f)=>!filters.floor || String(f.floor_id)===String(filters.floor)).map((f) => <option key={f.id} value={f.id}>{flatLabel(f)}</option>)}
                </select>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm" value={filters.room} onChange={(e) => setFilters((p) => ({ ...p, room: e.target.value }))}>
                  <option value="">All rooms</option>
                  {rooms.filter((r)=>!filters.flat || String(r.flat_id)===String(filters.flat)).map((r) => <option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
                </select>
                <Input placeholder="Filter product name/SKU" value={filters.product} onChange={(e) => setFilters((p) => ({ ...p, product: e.target.value }))} />
                <label className="flex items-center gap-2 text-sm px-2"><input type="checkbox" checked={filters.onlyIncomplete} onChange={(e)=>setFilters((p)=>({...p, onlyIncomplete: e.target.checked}))} />Only incomplete qty</label>
              </div>
              {roomsWithoutComponentsList.length > 0 && (
                <p className="text-xs text-amber-700">Rooms without components: {roomsWithoutComponentsList.slice(0,8).map((r)=>`${r.name} (${r.flat?.name || r.flat_id})`).join(', ')}{roomsWithoutComponentsList.length>8 ? ` +${roomsWithoutComponentsList.length-8} more` : ''}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Package className="w-4 h-4" /> Components Used in Rooms ({filteredComponents.length}/{components.length})</CardTitle>
            </CardHeader>
            <CardContent>
              {viewMode === 'room' && (
                <div className="mb-3 flex flex-wrap gap-2 items-center">
                  <Label className="mb-0">Focused room</Label>
                  <select className="rounded-md border border-input bg-background px-3 py-2 text-sm min-w-[260px]" value={focusedRoomId} onChange={(e)=>{ const v=e.target.value; setFocusedRoomId(v); if(v && !bulkComponentMode && !editingComponentId) setComponentForm((p)=>({...p, room_id:v})); }}>
                    <option value="">-- Select room --</option>
                    {rooms.map((r)=><option key={r.id} value={r.id}>{roomLabel(r)}</option>)}
                  </select>
                  <span className="text-xs text-muted-foreground">Room-first view shows only the selected room's components.</span>
                </div>
              )}
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Room</th>
                      <th className="text-left px-3 py-2 font-medium">Flat / Floor</th>
                      <th className="text-left px-3 py-2 font-medium">Product</th>
                      <th className="text-right px-3 py-2 font-medium">Designer Qty</th>
                      <th className="text-left px-3 py-2 font-medium">Unit</th>
                      <th className="text-left px-3 py-2 font-medium">Notes</th>
                      <th className="text-left px-3 py-2 font-medium min-w-[120px]">Actual Qty</th>
                      <th className="text-left px-3 py-2 font-medium min-w-[180px]">Remark</th>
                      <th className="text-left px-3 py-2 font-medium">Verified By</th>
                      <th className="text-left px-3 py-2 font-medium">Verified At</th>
                      <th className="text-right px-3 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleComponents.length === 0 ? (
                      <tr><td colSpan={11} className="px-3 py-8 text-center text-muted-foreground">No components found for current view/filters.</td></tr>
                    ) : groupedComponents.flatMap((group) => {
                      const collapsed = !!collapsedGroups[group.key];
                      const header = (
                        <tr key={`g-${group.key}`} className="border-t bg-muted/30">
                          <td colSpan={11} className="px-3 py-2">
                            <button type="button" className="font-medium hover:underline" onClick={() => setCollapsedGroups((p) => ({ ...p, [group.key]: !p[group.key] }))}>
                              {collapsed ? 'Ã¢â€“Â¶' : 'Ã¢â€“Â¼'} {group.label} <span className="text-muted-foreground font-normal">({group.rows.length} items)</span>
                            </button>
                          </td>
                        </tr>
                      );
                      if (collapsed) return [header];
                      const rows = group.rows.map((row) => {
                        const draft = getVerifyDraft(row);
                        const verifiedName = row.verifier?.name || row.verifier_name || (row.verified_by ? `User #${row.verified_by}` : '-');
                        const verifiedAt = row.verified_at ? new Date(row.verified_at).toLocaleString() : '-';
                        return (
                          <tr key={row.id} className="border-t align-top">
                            <td className="px-3 py-2 font-medium">{row.room?.name || '-'}</td>
                            <td className="px-3 py-2 text-muted-foreground">{flatLabel(row.room?.flat)}</td>
                            <td className="px-3 py-2">
                              {row.product?.name || '-'}
                              {row.product?.sku ? <span className="text-muted-foreground text-xs"> ({row.product.sku})</span> : null}
                            </td>
                            <td className="px-3 py-2 text-right tabular-nums">
                              {canManageComponents && editingQtyId === row.id ? (
                                <div className="flex items-center gap-1 justify-end">
                                  <Input type="number" min="0" step="0.001" value={editingQtyValue} onChange={(e)=>setEditingQtyValue(e.target.value)} className="h-8 w-24" />
                                  <Button type="button" size="sm" variant="outline" className="h-8 px-2" onClick={()=>onInlineQtySave(row)}>Save</Button>
                                  <Button type="button" size="sm" variant="ghost" className="h-8 px-2" onClick={()=>{setEditingQtyId(null); setEditingQtyValue('');}}>X</Button>
                                </div>
                              ) : (
                                <button type="button" className={canManageComponents ? "hover:underline underline-offset-2" : ""} onClick={() => { if (!canManageComponents) return; setEditingQtyId(row.id); setEditingQtyValue(row.quantity ?? ''); }} title={canManageComponents ? "Click to edit qty" : undefined}>
                                  {fmtQty(row.quantity)}
                                </button>
                              )}
                            </td>
                            <td className="px-3 py-2">{row.unit?.name || row.product?.unit?.name || '-'}</td>
                            <td className="px-3 py-2 text-muted-foreground">{row.notes || '-'}</td>
                            <td className="px-3 py-2">
                              {canVerifyComponents ? (
                                <Input type="number" min="0" step="0.001" value={draft.actual_quantity} onChange={(e) => setVerifyDraft(row.id, { ...getVerifyDraft(row), actual_quantity: e.target.value })} placeholder="Actual qty" className="h-8" />
                              ) : (
                                <span className="tabular-nums">{row.actual_quantity == null ? '-' : fmtQty(row.actual_quantity)}</span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              {canVerifyComponents ? (
                                <Input value={draft.verification_remark} onChange={(e) => setVerifyDraft(row.id, { ...getVerifyDraft(row), verification_remark: e.target.value })} placeholder="Remark" className="h-8" />
                              ) : (
                                <span className="text-muted-foreground">{row.verification_remark || '-'}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{row.verified_at ? verifiedName : '-'}</td>
                            <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">{verifiedAt}</td>
                            <td className="px-3 py-2 text-right">
                              <div className="inline-flex gap-2 items-center">
                                {canVerifyComponents && (
                                  <Button type="button" size="sm" variant="outline" className="h-8" disabled={savingVerifyId === row.id} onClick={() => onSaveVerification(row)}>
                                    {savingVerifyId === row.id ? 'Saving...' : 'Save'}
                                  </Button>
                                )}
                                {canManageComponents && (
                                  <>
                                    <button type="button" className="text-blue-600 hover:underline" onClick={() => onEditComponent(row)} title="Edit"><Pencil className="w-4 h-4" /></button>
                                    <button type="button" className="text-red-600 hover:underline" onClick={() => onDeleteComponent(row)} title="Delete"><Trash2 className="w-4 h-4" /></button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      });
                      return [header, ...rows];
                    })}
                  </tbody>
                </table>
              </div>
              {canVerifyComponents && !canManageComponents && (
                <p className="text-xs text-muted-foreground mt-3">Enter actual quantity / remark and click <span className="font-medium">Save</span>. Verified by and time are recorded automatically.</p>
              )}
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><Calculator className="w-4 h-4" /> Floor Totals</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {summary.floor_totals.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No totals yet.</p>
                ) : summary.floor_totals.map((floor) => (
                  <div key={`${floor.floor_id ?? 'none'}-${floor.label}`} className="border rounded-md">
                    <div className="px-3 py-2 bg-muted/40 font-medium text-sm">{floor.label}</div>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-t">
                          <th className="text-left px-3 py-2 font-medium">Product</th>
                          <th className="text-right px-3 py-2 font-medium">Total Qty</th>
                          <th className="text-left px-3 py-2 font-medium">Unit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(floor.items || []).map((item, idx) => (
                          <tr key={`${item.product_id}-${item.unit_id ?? 'null'}-${idx}`} className="border-t">
                            <td className="px-3 py-2">{item.product_name}</td>
                            <td className="px-3 py-2 text-right tabular-nums font-medium">{fmtQty(item.quantity)}</td>
                            <td className="px-3 py-2">{item.unit_name || '-'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><Calculator className="w-4 h-4" /> Building Total</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="overflow-auto border rounded-md">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-left px-3 py-2 font-medium">Product</th>
                        <th className="text-right px-3 py-2 font-medium">Total Qty</th>
                        <th className="text-left px-3 py-2 font-medium">Unit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.building_totals.length === 0 ? (
                        <tr><td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">No totals yet.</td></tr>
                      ) : summary.building_totals.map((item, idx) => (
                        <tr key={`${item.product_id}-${item.unit_id ?? 'null'}-${idx}`} className="border-t">
                          <td className="px-3 py-2">{item.product_name}</td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold">{fmtQty(item.quantity)}</td>
                          <td className="px-3 py-2">{item.unit_name || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

