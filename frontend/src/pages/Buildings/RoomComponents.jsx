import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, Building2, Layers, Package, Calculator, Plus, Download, ArrowRight, Copy, Search, Filter, ChevronDown, XCircle } from 'lucide-react';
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
  { key: '1bhk', label: '1 BHK (1 Bedroom + Living + Kitchen)' },
  { key: '2bhk', label: '2 BHK (2 Bedrooms + Living + Kitchen)' },
  { key: '3bhk', label: '3 BHK (3 Bedrooms + Living + Kitchen)' },
  { key: '1rk', label: '1 RK (1 Room + Kitchen)' },
  { key: 'custom', label: 'Custom Rooms' },
];

const defaultTemplateState = {
  template: '1bhk',
  bedroomCount: 1,
  customRoomNames: [],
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
  const canManageComponents = isSuperAdmin || can(permissions, 'buildings.update') || can(permissions, 'room-components.update') || can(permissions, 'rooms.create') || can(permissions, 'rooms.edit');
  const canVerifyComponents = isSiteWorker || canManageComponents || can(permissions, 'room-components.verify');

  const showManageForms = canManageComponents;

  const [buildings, setBuildings] = useState([]);
  const [buildingId, setBuildingId] = useState('');
  const selectedBuilding = buildings.find((building) => String(building.id) === String(buildingId));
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
  const [copySourceFloorId, setCopySourceFloorId] = useState('');
  const [copyTargetFloorIds, setCopyTargetFloorIds] = useState([]);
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
  const [showComponentModal, setShowComponentModal] = useState(false);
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
      } finally {
        setLoading(false);
      }
    };
    loadInitial();
  }, []);

  // Derived: floors from flats
  const floors = useMemo(() => {
    const floorMap = new Map();
    (flats || []).forEach(f => {
      const floorKey = f.floor_id || 'Ground';
      if (!floorMap.has(floorKey)) floorMap.set(floorKey, { name: f.floor?.name || `Floor #${floorKey}`, flats: [] });
      floorMap.get(floorKey).flats.push(f);
    });
    return Array.from(floorMap.values());
  }, [flats]);

  // Filtered flats based on floor + search
  const filteredFlats = useMemo(() => {
    if (!filters.floor && !filters.flat) return flats || [];
    return (flats || []).filter(f => {
      const floorMatch = !filters.floor || (f.floor_id && String(f.floor_id) === String(filters.floor));
      const flatMatch = !filters.flat || (f.name && f.name.toLowerCase().includes(filters.flat.toLowerCase()));
      return floorMatch && flatMatch;
    });
  }, [flats, filters]);

  // Rooms for selected flats
  const selectedFlatRoomIds = useMemo(() => {
    if (!selectedFlatIds.length) return [];
    return (rooms || [])
      .filter(r => selectedFlatIds.some(sf => sf === (r.flat_id || '')))
      .map(r => r.id);
  }, [selectedFlatIds, rooms]);

  // Rooms without components
  const roomsWithoutComponentsList = useMemo(() => {
    const roomIdsWithComponents = new Set(components.map((c) => c.room_id).filter(Boolean));
    return (rooms || []).filter((r) => !roomIdsWithComponents.has(r.id));
  }, [components, rooms]);

  // Stats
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

  // Handle building change - reset everything
  const onBuildingChange = (e) => {
    const newBuildingId = e.target.value;
    setBuildingId(newBuildingId);
    setFlats([]);
    setRooms([]);
    setComponents([]);
    setSelectedFlatIds([]);
    setRoomTemplate(defaultTemplateState);
    setFlatPattern('');
    setCopySourceFloorId('');
    setCopyTargetFloorIds([]);
    setCopyIncludeComponents(true);
    setLastBulkAction(null);
    setFocusedRoomId('');
    setCollapsedGroups({});
    setSelectedPresetId('');
    setNewPresetName('');
    setError('');
    setMessage('');
  };

  // Load flats for selected building
  useEffect(() => {
    if (!buildingId) return;
    setLoading(true);
    setError('');
    setMessage('');
    buildingDetailService.getFlats(buildingId).then((res) => {
      const data = res.data || res || {};
      setFlats(Array.isArray(data) ? data : (data?.flats ?? data?.rooms ?? []));
      setLoading(false);
    }).catch((e) => {
      setError(e?.response?.data?.message || 'Failed to load floors/flats.');
      setLoading(false);
    });
  }, [buildingId]);

  // Load rooms for selected flats
  useEffect(() => {
    if (!selectedFlatIds.length || !buildingId) return;
    setLoading(true);
    setError('');
    buildingDetailService.getRoomsForFlats(buildingId, selectedFlatIds).then((res) => {
      const data = res.data || res || {};
      setRooms(Array.isArray(data) ? data : (data?.rooms ?? data ?? []));
      setLoading(false);
    }).catch((e) => {
      setError(e?.response?.data?.message || 'Failed to load rooms.');
      setLoading(false);
    });
  }, [buildingId, selectedFlatIds]);

  // Load components for selected rooms
  useEffect(() => {
    if (!selectedFlatIds.length || !buildingId) return;
    setLoading(true);
    setError('');
    buildingDetailService.getComponentsForFlats(buildingId, selectedFlatIds).then((res) => {
      const data = res.data || res || [];
      setComponents(Array.isArray(data) ? data : []);
      setLoading(false);
    }).catch((e) => {
      setError(e?.response?.data?.message || 'Failed to load components.');
      setLoading(false);
    });
  }, [buildingId, selectedFlatIds]);

  // Copy components from a source floor to target floors
  const handleCopyFromFloor = async () => {
    if (!copySourceFloorId || copyTargetFloorIds.length === 0) {
      setError('Select source floor and target floors.'); return;
    }
    setCopyingRooms(true);
    setError('');
    setMessage('');
    try {
      const res = await buildingDetailService.copyRoomsFromFloor(buildingId, {
        source_floor_id: Number(copySourceFloorId),
        target_floor_ids: copyTargetFloorIds,
        include_components: copyIncludeComponents,
      });
      setLastBulkAction(res?.created_ids ? { type: 'rooms', ids: res.created_ids, mergedCount: 0 } : null);
      setMessage(res?.message || 'Rooms copied.');
      setLoading(false);
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to copy rooms from floor.');
      setLoading(false);
    } finally {
      setCopyingRooms(false);
    }
  };

  // Select all flats in building
  const selectAllFlats = () => {
    setSelectedFlatIds((flats || []).map(f => f.id));
  };

  // Clear flat selection
  const clearAllFlats = () => {
    setSelectedFlatIds([]);
  };

  // Toggle flat selection
  const toggleFlatSelection = (flatId) => {
    setSelectedFlatIds((selectedFlatIds.includes(flatId))
      ? selectedFlatIds.filter(id => id !== flatId)
      : [...selectedFlatIds, flatId]);
  };

  // Select flats by floor
  const selectFlatsByFloor = (floorId) => {
    setSelectedFlatIds((flats || [])
      .filter(f => String(f.floor_id) === String(floorId))
      .map(f => f.id));
  };

  // Reset component form and close modal
  const resetComponentFormAndClose = () => {
    setComponentForm(emptyComponentForm);
    setShowComponentModal(false);
    setEditingComponentId(null);
    setComponentTargetRoomIds([]);
    setBulkComponentMode(false);
  };

  // Load building data after operations
  const loadBuildingData = async (bid) => {
    setBuildingId(bid);
    setFlats([]);
    setRooms([]);
    setComponents([]);
    setSelectedFlatIds([]);
    setLastBulkAction(null);
    setFocusedRoomId('');
    setCollapsedGroups({});
    setSelectedPresetId('');
    setNewPresetName('');
    setError('');
    setMessage('');
    // refresh flats
    if (bid) {
      useEffect(() => { /* re-fetch */ }, [bid]);
    }
  };

  // --- Room Template Operations ---

  // Apply template to create rooms
  const applyTemplate = async () => {
    if (!buildingId) return;
    setError('');
    setMessage('');
    try {
      const { template, bedroomCount, customRoomNames } = roomTemplate;
      let names = [];
      if (template === 'custom') {
        names = (customRoomNames || []).filter(n => n.trim()).slice(0, 20);
      } else if (template === '1bhk' || template === '2bhk' || template === '3bhk') {
        // 1bhk = 1 bedroom, 2bhk = 2 bedrooms, 3bhk = 3 bedrooms
        // Plus living and kitchen are always added
        const bedroomNames = [];
        for (let i = 1; i <= bedroomCount; i++) {
          bedroomNames.push(`Bedroom ${i}`);
        }
        // Living and kitchen
        names = [...bedroomNames, 'Living Room', 'Kitchen'];
      } else if (template === '1rk') {
        names = ['Bedroom', 'Living Room', 'Kitchen'];
      }
      const res = await buildingDetailService.createRoomsBulk(buildingId, {
        flat_ids: selectedFlatIds.map((id) => Number(id)),
        rooms: names.map((name) => ({ name })),
      });
      const created = res?.created_count ?? 0;
      const skipped = res?.skipped_count ?? 0;
      const createdIds = Array.isArray(res?.created_ids) ? res.created_ids : [];
      setLastBulkAction(createdIds.length ? { type: 'rooms', ids: createdIds, mergedCount: 0 } : null);
      setMessage(`Rooms created: ${created}. Skipped duplicates: ${skipped}.${createdIds.length ? ' You can undo this bulk create.' : ''}`);
      resetTemplate();
      await loadBuildingData(buildingId);
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to create rooms.');
    }
  };

  const resetTemplate = () => {
    setRoomTemplate(defaultTemplateState);
    setNewPresetName('');
  };

  // Save preset from focused room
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

  const persistPresets = (next) => {
    setPresets(next);
    try { localStorage.setItem('roomComponents.presets', JSON.stringify(next)); } catch {}
  };

  const deletePreset = () => {
    const preset = presets.find((p) => p.id === selectedPresetId);
    if (!preset) return;
    persistPresets(presets.filter((p) => p.id !== preset.id));
    setSelectedPresetId('');
    setMessage(`Preset "${preset.name}" deleted.`);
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

  // Undo last bulk action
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

  // --- Product search / room flow ---

  // Search products
  const searchProducts = async (query) => {
    if (!query || query.trim().length < 2) {
      setProducts([]);
      return;
    }
    try {
      const res = await productsService.search({ query: query.trim(), per_page: 20 });
      setProducts(Array.isArray(res.data) ? res.data : (res?.data ?? []));
    } catch (e) {
      setProducts([]);
    }
  };

  // Component modal handlers
  const onEditComponent = (row) => {
    setEditingComponentId(row.id);
    setShowComponentModal(true);
    setBulkComponentMode(false);
    setComponentForm({
      room_id: String(row.room_id || ''),
      product_id: String(row.product_id || ''),
      quantity: String(row.quantity ?? ''),
      unit_id: String(row.unit_id ?? ''),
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

  // PDF export
  const downloadPdf = async () => {
    if (!buildingId) return;
    setError(''); setMessage(''); setLoading(true);
    try {
      const res = await buildingDetailService.downloadPdf(buildingId, {
        scope: exportScope,
        scope_id: exportScopeId || undefined,
      });
      // Trigger download
      const blob = new Blob([res], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Room-Components-${buildingId || 'all'}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
      setMessage('PDF download started.');
    } catch (e) {
      setError(e?.response?.data?.message || 'Failed to generate PDF.');
    } finally {
      setLoading(false);
    }
  };

  const getVerifyDraft = (row) => {
    const saved = verifyDrafts[row.id];
    return {
      actual_quantity: saved?.actual_quantity ?? (row.actual_quantity ?? ''),
      verification_remark: saved?.verification_remark ?? (row.verification_remark ?? ''),
    };
  };

  const setVerifyDraft = (rowId, values) => {
    setVerifyDrafts((prev) => ({ ...prev, [rowId]: values }));
  };

  const filteredComponents = useMemo(() => {
    let result = components || [];
    if (filters.floor) result = result.filter((r) => {
      const flat = r.room?.flat;
      return flat && flat.floor && String(flat.floor.name) === String(filters.floor);
    });
    if (filters.flat) result = result.filter((r) => {
      const flat = r.room?.flat;
      return flat && String(flat.name).toLowerCase().includes(String(filters.flat).toLowerCase());
    });
    if (filters.room) result = result.filter((r) => String(r.room_id) === String(filters.room));
    if (filters.product) result = result.filter((r) => r.product_id && String(r.product_id) === String(filters.product));
    if (filters.onlyIncomplete) result = result.filter((r) => r.quantity === null || r.quantity === '' || Number(r.quantity) <= 0);
    if (filters.onlyMissingComponents) result = result.filter((r) => !r.room_id);
    return result;
  }, [components, filters]);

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

  // --- Render UI ---

  return (
    <div className="space-y-4">
      {/* Compact top toolbar */}
      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-foreground flex items-center gap-2">
                <Package className="w-5 h-5 text-primary" /> Room Components
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Select a building, choose floors/flats, apply room templates, and add components.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {showManageForms && buildingId && (
                <Button type="button" onClick={() => setShowComponentModal(true)}>
                  <Plus className="w-4 h-4 mr-2" /> Add Component
                </Button>
              )}
              <Button type="button" variant="outline" onClick={downloadPdf} disabled={!buildingId || loading}>
                <Download className="w-4 h-4 mr-2" /> PDF
              </Button>
            </div>
          </div>

          {/* Building selector + key stats in one row */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-4">
              <Label htmlFor="building" className="text-xs">Building</Label>
              <select
                id="building"
                className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={buildingId}
                onChange={(e) => onBuildingChange(e)}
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
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-sm">
                  <div className="rounded border px-2 py-1.5 bg-muted/20"><div className="text-[11px] text-muted-foreground">Flats covered</div><div className="font-semibold">{stats.flatsCovered}</div></div>
                  <div className="rounded border px-2 py-1.5 bg-muted/20"><div className="text-[11px] text-muted-foreground">Rooms</div><div className="font-semibold">{stats.roomsCount}</div></div>
                  <div className="rounded border px-2 py-1.5 bg-muted/20"><div className="text-[11px] text-muted-foreground">Components</div><div className="font-semibold">{stats.componentsCount}</div></div>
                  <div className="rounded border px-2 py-1.5 bg-muted/20"><div className="text-[11px] text-muted-foreground">No components</div><div className="font-semibold">{stats.roomsWithoutComponents}</div></div>
                  <div className="rounded border px-2 py-1.5 bg-muted/20"><div className="text-[11px] text-muted-foreground">Incomplete qty</div><div className="font-semibold">{stats.incompleteQty}</div></div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Select a building to start.</p>
              )}
            </div>
          </div>

          {selectedBuilding && <p className="text-xs text-muted-foreground">{selectedBuilding.address || selectedBuilding.area || 'No address'}{selectedBuilding.city ? `, ${selectedBuilding.city}` : ''}</p>}

        </CardContent>
      </Card>

      {error && <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {message && <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}

      {buildingId ? (
        <>        
          {/* Floor-wise flat selection */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Layers className="w-4 h-4" /> Flats & Floors
                </CardTitle>
                <Button type="button" variant="ghost" size="sm" onClick={() => setShowFilters((v)=>!v)} className="text-xs">
                  <Filter className="w-3 h-3" /> Filters
                </Button>
              </div>
              {showFilters && (
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 text-sm">
                    <div className="rounded border p-2 bg-muted/20">
                      <div className="text-muted-foreground text-xs">Floor</div>
                      <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" onChange={(e)=>setFilters((p)=>({...p, floor: e.target.value}))}>
                        <option value="">-- All Floors --</option>
                        {floors.map((f)=>(
                          <option key={f.name} value={f.name}>{f.name}</option>
                        ))}
                      </select>
                    </div>
                    <div className="rounded border p-2 bg-muted/20">
                      <div className="text-muted-foreground text-xs">Flat Search</div>
                      <Input type="text" className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Search flat name" onChange={(e)=>setFilters((p)=>({...p, flat: e.target}))} />
                    </div>
                    <div className="rounded border p-2 bg-muted/20">
                      <div className="text-muted-foreground text-xs">Only Incomplete</div>
                      <Label className="flex items-center gap-2 text-sm px-2"><input type="checkbox" checked={filters.onlyIncomplete} onChange={(e)=>setFilters((p)=>({...p, onlyIncomplete: e.target.checked}))} />Only incomplete qty</Label>
                    </div>
                    <div className="rounded border p-2 bg-muted/20">
                      <div className="text-muted-foreground text-xs">Only Missing Components</div>
                      <Label className="flex items-center gap-2 text-sm px-2"><input type="checkbox" checked={filters.onlyMissingComponents} onChange={(e)=>setFilters((p)=>({...p, onlyMissingComponents: e.target.checked}))} />Only missing components</Label>
                    </div>
                  </div>
                  <div className="text-xs text-muted-foreground mt-2">Select flats by floor or search above. Hold Ctrl (Cmd) to select multiple.</div>
                </CardContent>
              )}
            </CardHeader>
            {showFilters ? <CardContent /> : null}
            <CardContent className="space-y-3">
              {floors.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {floors.map((floor) => (
                    <div key={floor.name} className="border rounded p-3 hover:bg-muted/30 cursor-pointer {selectedFlatIds.some(sf => (flats||[]).some(f=>String(f.id)===String(sf))) && 'bg-primary/10 text-primary' || ''}">
                      <div className="font-medium">{floor.name}</div>
                      <div className="text-xs text-muted-foreground">{floor.flats.length} flats</div>
                      <Label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={selectedFlatIds.some(sf => { const s = String(sf); const f = (flats||[]).find(f => String(f.id)===s); return ((f&&f.id) ? (floor.flats||[]).map(x=>String(x.id)).includes(String(f.id)) : false); })} onChange={() => toggleFlatSelectionByFloor(floor.name)} /> Select all
                      </Label>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No floors found. Add flats in the building first.</p>
              )}
              <div className="mt-2">
                <Button type="button" variant="outline" size="sm" onClick={selectAllFlats}>Select all flats</Button>
                <Button type="button" variant="outline" size="sm" onClick={clearAllFlats}>Clear selection</Button>
              </div>
              <div className="text-xs text-muted-foreground">
                {selectedFlatIds.length} of {(flats||[]).length} flats selected
              </div>
            </CardContent>
          </Card>

          {/* Rooms section - with template presets */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Layers className="w-4 h-4" /> Rooms ({rooms.length})
                </CardTitle>
                {!editingRoomId && <Button type="button" variant="ghost" size="sm" onClick={() => setShowSetup((v)=>!v)}>{showSetup ? 'Hide' : 'Show'}</Button>}
              </div>
              {!editingRoomId && <p className="text-xs text-muted-foreground">Select templates, bedroom count, or add custom rooms.</p>}
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                {/* Template selector */}
                <div>
                  <Label>Template</Label>
                  <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" onChange={(e)=>setRoomTemplate((p)=>({...p, template: e.target.value, bedroomCount: e.target.value=== '3bhk'? 3 : e.target.value=== '2bhk'? 2 : e.target.value=== '1bhk'? 1 : e.target.value=== '1rk'? 1 : p.bedroomCount}))}>
                    <option value="">-- Select --</option>
                    {ROOM_TEMPLATES.map((t)=>(
                      <option key={t.key} value={t.key}>{t.label}</option>
                    ))}
                  </select>
                </div>
                {/* Bedroom count for bhk templates */}
                {roomTemplate.template?.startsWith('1') || roomTemplate.template?.startsWith('2') || roomTemplate.template?.startsWith('3') ? (
                  <div>
                    <Label>Bedrooms</Label>
                    <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" onChange={(e)=>setRoomTemplate((p)=>({...p, bedroomCount: Number(e.target.value)}))}>
                      <option value="1">1</option>
                      <option value="2">2</option>
                      <option value="3">3</option>
                      <option value="4">4</option>
                      <option value="5">5</option>
                    </select>
                  </div>
                ) : null}
                {/* Custom room names */}
                {roomTemplate.template === 'custom' ? (
                  <div>
                    <Label>Room Names</Label>
                    <Input value={roomTemplate.customRoomNames.join(', ')} onChange={(e)=>setRoomTemplate((p)=>({...p, customRoomNames: e.target.value.split(',').map(n=>n.trim()).filter(n=>n)}))} placeholder="Comma-separated room names" />
                    <div className="text-xs text-muted-foreground">Max 20 rooms</div>
                  </div>
                ) : null}
                {/* Other rooms field */}
                {roomTemplate.template !== 'custom' ? (
                  <div>
                    <Label>Other Rooms</Label>
                    <Input value={roomTemplate.otherRooms.join(', ')} onChange={(e)=>setRoomTemplate((p)=>({...p, otherRooms: e.target.value.split(',').map(n=>n.trim()).filter(n=>n)}))} placeholder="e.g. Store Room, Pooja Room" />
                  </div>
                ) : null}
              </div>

              {/* Apply template button */}
              {showManageForms && buildingId && selectedFlatIds.length > 0 ? (
                <Button type="button" onClick={applyTemplate} disabled={savingRoom || selectedFlatIds.length === 0}>
                  {savingRoom ? 'Saving...' : 'Apply Template'}
                </Button>
              ) : null}

              {/* Copy from floor section */}
              {showManageForms && buildingId && selectedFlatIds.length > 0 && floors.length > 0 ? (
                <div className="mt-3 p-3 bg-muted/20 rounded border">
                  <Label>Copy From Floor</Label>
                  <select className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" onChange={(e)=>setCopySourceFloorId(e.target.value)}>
                    <option value="">-- Select source floor --</option>
                    {floors.map((f)=>(
                      <option key={f.name} value={f.name}>{f.name}</option>
                    ))}
                  </select>
                  <select multiple className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" onChange={(e)=>setCopyTargetFloorIds(Array.from(e.target.selectedOptions).map(o=>o.value))}>
                    <option value="">Target floors</option>
                    {floors.map((f)=>(
                      <option key={f.name} value={f.name}>{f.name}</option>
                    ))}
                  </select>
                  <Label className="mt-2 flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={copyIncludeComponents} onChange={(e)=>setCopyIncludeComponents(e.target.checked)} /> Include components
                  </Label>
                  <Button type="button" variant="outline" size="sm" onClick={handleCopyFromFloor} disabled={copyCopyingRooms || !copySourceFloorId || copyTargetFloorIds.length === 0}>
                    {copyingRooms ? 'Copying...' : 'Copy'}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* Components table */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Calculator className="w-4 h-4" /> Components ({components.length})
                </CardTitle>
                {showTools && (
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" size="sm" onClick={applyPreset}>Apply preset</Button>
                    <Button type="button" variant="ghost" size="sm" onClick={deletePreset}>Delete</Button>
                  </div>
                )}
                {!showTools && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowTools((v)=>!v)}>Tools</Button>
                )}
              </div>
            </CardHeader>

            {viewMode === 'room' && focusedRoomId && (
              <div className="mb-3 flex flex-wrap gap-2 items-center">
                <Label className="mb-0">Focused room</Label>
                <select className="rounded-md border border-input bg-background px-3 py-2 text-sm min-w-[260px]" value={focusedRoomId} onChange={(e)=>setFocusedRoomId(e.target.value)}>
                  <option value="">-- Select room --</option>
                  {rooms.map((r)=>(
                    <option key={r.id} value={r.id}>{roomLabel(r)}</option>
                  ))}
                </select>
                <span className="text-xs text-muted-foreground">Room-first view shows only the selected room's components.</span>
              </div>
            )}

            <CardContent>
              {components.length === 0 ? (
                <div className="px-3 py-4 text-center text-muted-foreground">
                  No components found. Add rooms first, then add products.
                </div>
              ) : (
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
                        <tr><td colSpan={11} className="px-3 py-8 text-center text-muted-foreground">No components for current view/filters.</td></tr>
                      ) : groupedComponents.flatMap((group) => {
                        const collapsed = !!collapsedGroups[group.key];
                        const header = (
                          <tr key={`g-${group.key}`} className="border-t bg-muted/30">
                            <td colSpan={11} className="px-3 py-2">
                              <button type="button" className="font-medium hover:underline" onClick={() => setCollapsedGroups((p) => ({ ...p, [group.key]: !p[group.key] }))}>
                                {collapsed ? '▶' : '▼'} {group.label} <span className="text-muted-foreground font-normal">({group.rows.length} items)</span>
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
              )}
            </CardContent>
          </Card>

        </>)
       : (
        <div className="py-12 text-center text-muted-foreground">
          Select a building from the dropdown to get started.
        </div>
      )}
    </div>
  );
}

/* Helper functions */

const roomLabel = (room) => room ? `${room.name} (${room.flat?.name || 'Flat'})` : '-';

const flatLabel = (flat) => flat ? `${flat.name || flat.flat_number || 'Flat'} ${flat.floor?.name ? `– ${flat.floor.name}` : ''}` : '-';