import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, Building2, Layers, Package, Calculator, Plus } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import api from '@/services/api';
import { buildingService } from '@/services/buildingService';
import { buildingDetailService } from '@/services/buildingDetailService';
import { productsService } from '@/services/productsService';

const emptyRoomForm = { flat_id: '', name: '', notes: '' };
const emptyComponentForm = { room_id: '', product_id: '', quantity: '', unit_id: '', notes: '' };

const fmtQty = (value) => {
  const n = Number(value ?? 0);
  if (Number.isNaN(n)) return '0';
  return n % 1 === 0 ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
};

export default function RoomComponents() {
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
  const resetComponentForm = () => {
    setComponentForm(emptyComponentForm);
    setEditingComponentId(null);
  };

  const onRoomSubmit = async (e) => {
    e.preventDefault();
    if (!buildingId) return;
    setSavingRoom(true);
    setError('');
    setMessage('');
    try {
      if (editingRoomId) {
        await buildingDetailService.updateRoom(buildingId, editingRoomId, roomForm);
        setMessage('Room updated.');
      } else {
        await buildingDetailService.createRoom(buildingId, roomForm);
        setMessage('Room created.');
      }
      resetRoomForm();
      await loadBuildingData(buildingId);
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Failed to save room.');
    } finally {
      setSavingRoom(false);
    }
  };

  const onEditRoom = (room) => {
    setEditingRoomId(room.id);
    setRoomForm({ flat_id: room.flat_id || '', name: room.name || '', notes: room.notes || '' });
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

  const onProductChange = (productId) => {
    const product = products.find((p) => String(p.id) === String(productId));
    setComponentForm((prev) => ({
      ...prev,
      product_id: productId,
      unit_id: prev.unit_id || (product?.unit_id ? String(product.unit_id) : ''),
    }));
  };

  const onComponentSubmit = async (e) => {
    e.preventDefault();
    if (!buildingId) return;
    setSavingComponent(true);
    setError('');
    setMessage('');
    try {
      const payload = {
        room_id: Number(componentForm.room_id),
        product_id: Number(componentForm.product_id),
        quantity: Number(componentForm.quantity || 0),
        unit_id: componentForm.unit_id ? Number(componentForm.unit_id) : null,
        notes: componentForm.notes || null,
      };
      if (editingComponentId) {
        await buildingDetailService.updateRoomProduct(buildingId, editingComponentId, payload);
        setMessage('Component updated.');
      } else {
        await buildingDetailService.createRoomProduct(buildingId, payload);
        setMessage('Component saved. If the same room + product + unit existed, quantity was merged.');
      }
      resetComponentForm();
      await loadBuildingData(buildingId);
    } catch (e2) {
      setError(e2?.response?.data?.message || 'Failed to save component.');
    } finally {
      setSavingComponent(false);
    }
  };

  const onEditComponent = (row) => {
    setEditingComponentId(row.id);
    setComponentForm({
      room_id: row.room_id || '',
      product_id: row.product_id || '',
      quantity: row.quantity ?? '',
      unit_id: row.unit_id || '',
      notes: row.notes || '',
    });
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

  const selectedRoom = rooms.find((r) => String(r.id) === String(componentForm.room_id));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Package className="w-6 h-6 text-primary" /> Room Components
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Create rooms inside flats and track how much product/component is used in each room.
        </p>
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
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2"><Layers className="w-4 h-4" /> {editingRoomId ? 'Edit Room' : 'Add Room'}</CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={onRoomSubmit} className="space-y-4">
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
                    {flats.length === 0 && (
                      <p className="text-xs text-amber-600 mt-1">No flats found for this building. Add flats in the building first.</p>
                    )}
                  </div>
                  <div>
                    <Label htmlFor="room_name">Room Name *</Label>
                    <Input
                      id="room_name"
                      value={roomForm.name}
                      onChange={(e) => setRoomForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="e.g. Living Room, Bedroom, Kitchen"
                      required
                    />
                  </div>
                  <div>
                    <Label htmlFor="room_notes">Notes</Label>
                    <Input
                      id="room_notes"
                      value={roomForm.notes}
                      onChange={(e) => setRoomForm((p) => ({ ...p, notes: e.target.value }))}
                      placeholder="Optional notes"
                    />
                  </div>
                  <div className="flex gap-2">
                    <Button type="submit" disabled={savingRoom || !roomForm.flat_id}>
                      {savingRoom ? 'Saving...' : editingRoomId ? 'Update Room' : 'Add Room'}
                    </Button>
                    {editingRoomId && <Button type="button" variant="outline" onClick={resetRoomForm}>Cancel</Button>}
                  </div>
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
                    <Label htmlFor="room_id">Room *</Label>
                    <select
                      id="room_id"
                      className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={componentForm.room_id}
                      onChange={(e) => setComponentForm((p) => ({ ...p, room_id: e.target.value }))}
                      required
                    >
                      <option value="">-- Select room --</option>
                      {rooms.map((r) => (
                        <option key={r.id} value={r.id}>{roomLabel(r)}</option>
                      ))}
                    </select>
                    {rooms.length === 0 && <p className="text-xs text-amber-600 mt-1">Create a room first.</p>}
                  </div>
                  <div>
                    <Label htmlFor="product_id">Product / Component *</Label>
                    <select
                      id="product_id"
                      className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                      value={componentForm.product_id}
                      onChange={(e) => onProductChange(e.target.value)}
                      required
                    >
                      <option value="">-- Select product --</option>
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>
                      ))}
                    </select>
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
                        onChange={(e) => setComponentForm((p) => ({ ...p, unit_id: e.target.value }))}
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
                    <Button type="submit" disabled={savingComponent || !componentForm.room_id || !componentForm.product_id}>
                      {savingComponent ? 'Saving...' : editingComponentId ? 'Update Component' : 'Add Component'}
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

          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2"><Package className="w-4 h-4" /> Components Used in Rooms ({components.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-auto border rounded-md">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="text-left px-3 py-2 font-medium">Room</th>
                      <th className="text-left px-3 py-2 font-medium">Flat / Floor</th>
                      <th className="text-left px-3 py-2 font-medium">Product</th>
                      <th className="text-right px-3 py-2 font-medium">Quantity</th>
                      <th className="text-left px-3 py-2 font-medium">Unit</th>
                      <th className="text-left px-3 py-2 font-medium">Notes</th>
                      <th className="text-right px-3 py-2 font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {components.length === 0 ? (
                      <tr><td colSpan={7} className="px-3 py-8 text-center text-muted-foreground">No components added yet.</td></tr>
                    ) : components.map((row) => (
                      <tr key={row.id} className="border-t align-top">
                        <td className="px-3 py-2 font-medium">{row.room?.name || '-'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{flatLabel(row.room?.flat)}</td>
                        <td className="px-3 py-2">
                          {row.product?.name || '-'}
                          {row.product?.sku ? <span className="text-muted-foreground text-xs"> ({row.product.sku})</span> : null}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{fmtQty(row.quantity)}</td>
                        <td className="px-3 py-2">{row.unit?.name || row.product?.unit?.name || '-'}</td>
                        <td className="px-3 py-2 text-muted-foreground">{row.notes || '-'}</td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex gap-2">
                            <button type="button" className="text-blue-600 hover:underline" onClick={() => onEditComponent(row)} title="Edit"><Pencil className="w-4 h-4" /></button>
                            <button type="button" className="text-red-600 hover:underline" onClick={() => onDeleteComponent(row)} title="Delete"><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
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
