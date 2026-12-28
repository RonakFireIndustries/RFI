import { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Edit2, Save, X, Plus, Trash2, MapPin, Building2, Flame, Users, Calendar, FileText, Download, ExternalLink, Bell, Target, ChevronDown as ChevronDownIcon, ChevronUp, Package, Loader2, Upload } from 'lucide-react';
import { useBuildingStore } from '../../store/buildingStore';
import { buildingDetailService } from '../../services/buildingDetailService';
import { salesDocumentService } from '../../services/salesDocumentService';
import api from '../../services/api';
import Money from '../../components/Shared/Money';
import { format } from 'date-fns';
import { formatBytes, uploadErrorMessage, findOversizeFile, MAX_UPLOAD_BYTES, DWG_DRAWING_CATEGORIES, isDwgFile } from '../../utils/fileUpload';
import ActivityLogTimeline from '../../components/Activity/ActivityLogTimeline';

const TABS = ['Overview', 'Wings', 'Site Visits', 'Follow-ups', 'Opportunities', 'Invoices', 'Fire Systems', 'Contacts', 'AMCs', 'Documents', 'Activity'];
const FIRE_SYSTEM_TYPES = ['Fire Fighting', 'Fire Alarm', 'Fire Sprinkler', 'Fire Hydrant', 'Fire Extinguisher', 'Emergency Lighting', 'Smoke Detector', 'Stack Parking', 'Stilt Parking', 'Others'];
const FIRE_SYSTEM_MAIN_TYPES = [
  'Downcomer System',
  'Sprinkler System',
  'Drencher System',
  'Hydrant System',
  'Fire Extinguisher',
  'Fire Alarm',
  'CCTV',
  'Biometric',
  'Stack Parking',
  'Stilt Parking',
  'Others',
];
const FIRE_SYSTEM_SUB_TYPES = {
  'Fire Alarm': ['Conventional', 'Public Addressable', 'Semi Addressable'],
  'CCTV': ['IP Camera', 'Analog Camera'],
};
const CONTACT_CATEGORIES = ['society', 'chairman', 'secretary', 'treasurer', 'security', 'developer', 'architect', 'pmc', 'other'];
const CONTACT_CATEGORY_LABELS = {
  society: 'Society',
  chairman: 'Chairman',
  secretary: 'Secretary',
  treasurer: 'Treasurer',
  security: 'Security',
  developer: 'Developer',
  architect: 'Architect',
  pmc: 'PMC',
  other: 'Other',
};
const DOC_CATEGORIES = ['Fire NOC', 'Building Plan', 'NOC Certificate', 'AMC Agreement', 'PMC Document', 'Quotation', 'Invoice', 'Site Photo', 'Other', ...DWG_DRAWING_CATEGORIES];
const AMC_DOCUMENT_TYPES = [
  { key: 'form_a', label: 'Form A' },
  { key: 'form_b', label: 'Form B' },
  { key: 'amc_letter', label: 'AMC Letter' },
];

export default function BuildingDetail() {
  const { id } = useParams();
  const navigate = useNavigate();

  if (id === 'new') {
    navigate('/dashboard/buildings', { replace: true });
    return null;
  }

  const { selected: building, fetchItem, loading } = useBuildingStore();
  const [activeTab, setActiveTab] = useState('Overview');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({});
  const [saving, setSaving] = useState(false);
  const [statuses, setStatuses] = useState([]);

  // Sub-entity states
  const [wings, setWings] = useState([]);
  const [floors, setFloors] = useState([]);
  const [flats, setFlats] = useState([]);
  const [flatProducts, setFlatProducts] = useState([]);
  const [fireSystems, setFireSystems] = useState([]);
  const [contacts, setContacts] = useState([]);
  const [amcs, setAmcs] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [siteVisits, setSiteVisits] = useState([]);
  const [followUps, setFollowUps] = useState([]);
  const [opportunities, setOpportunities] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [showForm, setShowForm] = useState(null);

  useEffect(() => {
    fetchItem(id);
    loadSubEntities();
    buildingDetailService.getStatuses().then(s => {
      if (Array.isArray(s)) setStatuses(s);
    }).catch(() => { });
  }, [id, fetchItem]);

  // Room product details only exist once the building has been converted to a site.
  useEffect(() => {
    if (building?.converted_at) {
      buildingDetailService.getFlatProducts(id)
        .then((fp) => setFlatProducts(Array.isArray(fp) ? fp : []))
        .catch(() => setFlatProducts([]));
    } else {
      setFlatProducts([]);
    }
  }, [building?.converted_at, id]);

  useEffect(() => {
    if (building) {
      setForm({
        name: building.name || '',
        society_name: building.society_name || '',
        building_type: building.building_type || '',
        address: building.address || '',
        area: building.area || '',
        city: building.city || '',
        state: building.state || '',
        country: building.country || '',
        pincode: building.pincode || '',
        latitude: building.latitude || '',
        longitude: building.longitude || '',
        no_of_floors: building.no_of_floors || '',
        no_of_wings: building.no_of_wings || '',
        no_of_flats: building.no_of_flats || '',
        commercial_shops_available: building.commercial_shops_available || false,
        no_of_staircase: building.no_of_staircase || '',
        no_of_lifts: building.no_of_lifts || '',
        no_of_exits_entry: building.no_of_exits_entry || '',
        fire_safety_available: building.fire_safety_available || false,
        fire_systems: Array.isArray(building.fire_systems_config) ? building.fire_systems_config.map(fs => ({
          id: fs.id,
          system_type: fs.system_type || '',
          sub_type: fs.sub_type || '',
          other_details: fs.other_details || '',
        })) : [],
        under_construction: building.under_construction || false,
        property_owner: building.property_owner || '',
        plot_no: building.plot_no || '',
        developer_name: building.developer_name || '',
        developer_contact: building.developer_contact || '',
        architect_name: building.architect_name || '',
        architect_contact: building.architect_contact || '',
        pmc_consultant_name: building.pmc_consultant_name || '',
        pmc_consultant_contact: building.pmc_consultant_contact || '',
        provisional_noc: building.provisional_noc || false,
        provisional_noc_details: building.provisional_noc_details || '',
        construction_year: building.construction_year || '',
        occupancy_certificate_year: building.occupancy_certificate_year || '',
        fire_noc_status: building.fire_noc_status || 'Unknown',
        basement_levels: building.basement_levels || '',
        terrace_available: building.terrace_available || false,
        refuge_floors: building.refuge_floors || '',
        status: building.status || 'Active',
      });
    }
  }, [building]);

  const loadSubEntities = async () => {
    try {
      const [w, fl, fa, f, c, a, d, sv, fu, op, inv] = await Promise.all([
        buildingDetailService.getWings(id),
        buildingDetailService.getFloors(id),
        buildingDetailService.getFlats(id),
        buildingDetailService.getFireSystems(id),
        buildingDetailService.getContacts(id),
        buildingDetailService.getAmcs(id),
        salesDocumentService.list({ building_id: id }),
        buildingDetailService.getSiteVisits(id),
        buildingDetailService.getFollowUps(id),
        buildingDetailService.getOpportunities(id),
        buildingDetailService.getInvoices(id),
      ]);
      if (Array.isArray(w)) setWings(w);
      if (Array.isArray(fl)) setFloors(fl);
      if (Array.isArray(fa)) setFlats(fa);
      if (Array.isArray(f)) setFireSystems(f);
      if (Array.isArray(c)) setContacts(c);
      if (Array.isArray(a)) setAmcs(a);
      if (Array.isArray(d)) setDocuments(d);
      if (Array.isArray(sv)) setSiteVisits(sv);
      if (Array.isArray(fu)) setFollowUps(fu);
      if (Array.isArray(op)) setOpportunities(op);
      if (Array.isArray(inv)) setInvoices(inv);
      if (building?.converted_at) {
        const fp = await buildingDetailService.getFlatProducts(id).catch(() => []);
        if (Array.isArray(fp)) setFlatProducts(fp);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await useBuildingStore.getState().updateItem(id, form);
      setEditing(false);
      fetchItem(id);
    } catch (err) {
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPDF = async () => {
    try {
      const blob = await api.getBlob(`/reports/building/${id}?format=pdf`);
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `building-report-${id}.pdf`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      a.remove();
    } catch (err) {
      console.error('PDF download failed:', err);
      alert(err?.message || 'Failed to download PDF report.');
    }
  };

  const handleAssignStatus = async (statusId) => {
    try {
      await buildingDetailService.assignStatus(id, statusId);
      fetchItem(id);
    } catch (err) {
      console.error(err);
    }
  };

  const handleRemoveStatus = async (statusId) => {
    try {
      await buildingDetailService.removeStatus(id, statusId);
      fetchItem(id);
    } catch (err) {
      console.error(err);
    }
  };

  if (loading) {
    return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-red-600" /></div>;
  }

  if (!building) {
    return <div className="text-center py-12 text-gray-500">Building not found</div>;
  }

  const isConverted = !!building.converted_at;
  const tabs = isConverted ? [...TABS, 'Products'] : TABS;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/dashboard/buildings')} className="p-2 hover:bg-gray-100 rounded-lg"><ArrowLeft className="w-5 h-5" /></button>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{building.name}</h1>
            <p className="text-sm text-gray-500 flex items-center gap-1"><MapPin className="w-3 h-3" />{building.address || ''} {building.city || ''}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={handleDownloadPDF} className="flex items-center gap-2 px-3 py-2 border rounded-lg text-sm hover:bg-gray-50">
            <Download className="w-4 h-4" /> PDF Report
          </button>
          {editing ? (
            <>
              <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-4 py-2 bg-green-600 text-white rounded-lg text-sm disabled:bg-gray-300 disabled:cursor-not-allowed"><Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save'}</button>
              <button onClick={() => setEditing(false)} disabled={saving} className="flex items-center gap-2 px-4 py-2 border rounded-lg text-sm disabled:opacity-60 disabled:cursor-not-allowed"><X className="w-4 h-4" /> Cancel</button>
            </>
          ) : (
            <button onClick={() => setEditing(true)} className="flex items-center gap-2 px-4 py-2 border rounded-lg text-sm"><Edit2 className="w-4 h-4" /> Edit</button>
          )}
        </div>
      </div>

      {/* Status Badges */}
      <div className="flex items-center gap-2 flex-wrap">
        {(building.statuses || []).map(s => (
          <span key={s.id} className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-sm font-medium text-white" style={{ backgroundColor: s.color }}>
            {s.name}
            {editing && <button onClick={() => handleRemoveStatus(s.id)} className="ml-1 hover:bg-white/20 rounded-full p-0.5"><X className="w-3 h-3" /></button>}
          </span>
        ))}
        {editing && statuses.filter(s => !(building.statuses || []).find(bs => bs.id === s.id)).length > 0 && (
          <select onChange={e => { if (e.target.value) handleAssignStatus(parseInt(e.target.value)); e.target.value = ''; }} className="px-3 py-1 border rounded-full text-sm bg-white">
            <option value="">+ Add Status</option>
            {statuses.filter(s => !(building.statuses || []).find(bs => bs.id === s.id)).map(s => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b overflow-x-auto">
        {tabs.map(tab => (
          <button key={tab} onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-sm font-medium border-b-2 whitespace-nowrap ${activeTab === tab ? 'border-red-600 text-red-600' : 'border-transparent text-gray-500 hover:text-gray-700'}`}>
            {tab}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {activeTab === 'Overview' && (
        <div className="bg-white rounded-lg border p-6">
          {editing ? (
            <div className="space-y-4">
              <h3 className="text-sm font-semibold text-gray-900">Basic Information</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <Field label="Name" value={form.name} onChange={v => setForm({ ...form, name: v })} />
                <Field label="Society Name" value={form.society_name} onChange={v => setForm({ ...form, society_name: v })} />
                <Field label="Building Type" value={form.building_type} onChange={v => setForm({ ...form, building_type: v })} />
                <Field label="Address" value={form.address} onChange={v => setForm({ ...form, address: v })} full />
                <Field label="Area" value={form.area} onChange={v => setForm({ ...form, area: v })} />
                <Field label="City" value={form.city} onChange={v => setForm({ ...form, city: v })} />
                <Field label="State" value={form.state} onChange={v => setForm({ ...form, state: v })} />
                <Field label="Pincode" value={form.pincode} onChange={v => setForm({ ...form, pincode: v })} />
              </div>

              <h3 className="text-sm font-semibold text-gray-900 mt-6">Building Details</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <Field label="Floors" value={form.no_of_floors} onChange={v => setForm({ ...form, no_of_floors: v })} type="number" />
                <Field label="Total Flats" value={form.no_of_flats} onChange={v => setForm({ ...form, no_of_flats: v })} type="number" />
                <Field label="Staircases" value={form.no_of_staircase} onChange={v => setForm({ ...form, no_of_staircase: v })} type="number" />
                <Field label="Lifts" value={form.no_of_lifts} onChange={v => setForm({ ...form, no_of_lifts: v })} type="number" />
                <Field label="Exits" value={form.no_of_exits_entry} onChange={v => setForm({ ...form, no_of_exits_entry: v })} type="number" />
                <Field label="Basement Levels" value={form.basement_levels} onChange={v => setForm({ ...form, basement_levels: v })} type="number" />
                <Field label="Refuge Floors" value={form.refuge_floors} onChange={v => setForm({ ...form, refuge_floors: v })} type="number" />
                <Field label="Construction Year" value={form.construction_year} onChange={v => setForm({ ...form, construction_year: v })} type="number" />
                <Field label="Occupancy Cert. Year" value={form.occupancy_certificate_year} onChange={v => setForm({ ...form, occupancy_certificate_year: v })} type="number" />
                <ToggleField label="Shops Available" checked={form.commercial_shops_available} onChange={v => setForm({ ...form, commercial_shops_available: v })} />
                <ToggleField label="Under Construction" checked={form.under_construction} onChange={v => setForm({ ...form, under_construction: v })} />
                <ToggleField label="Terrace Available" checked={form.terrace_available} onChange={v => setForm({ ...form, terrace_available: v })} />
              </div>

              <h3 className="text-sm font-semibold text-gray-900 mt-6">Fire Safety</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mb-4">
                <ToggleField label="Fire Safety Available" checked={form.fire_safety_available} onChange={v => setForm({ ...form, fire_safety_available: v })} />
                <div>
                  <label className="block text-sm font-medium text-color-white">Fire NOC Status</label>
                  <select value={form.fire_noc_status} onChange={e => setForm({ ...form, fire_noc_status: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm">
                    {['Unknown', 'Applied', 'Approved', 'Expired', 'Rejected'].map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
              </div>
              {form.fire_safety_available && (
                <div className="space-y-3">
                  <div className="text-sm font-medium text-gray-700">Fire Safety Systems</div>
                  {(form.fire_systems || []).map((fs, idx) => {
                    const subtypes = FIRE_SYSTEM_SUB_TYPES[fs.system_type] || [];
                    return (
                      <div key={idx} className="border border-gray-200 rounded-lg p-3 space-y-2 bg-gray-50/60">
                        <div className="flex items-center gap-2">
                          <select
                            value={fs.system_type}
                            onChange={e => {
                              const next = [...form.fire_systems];
                              next[idx] = { ...next[idx], system_type: e.target.value, sub_type: '', other_details: '' };
                              setForm({ ...form, fire_systems: next });
                            }}
                            className="w-full px-3 py-2 border rounded-lg text-sm"
                          >
                            <option value="">Select System</option>
                            {FIRE_SYSTEM_MAIN_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                          </select>
                          <button type="button" onClick={() => setForm({ ...form, fire_systems: form.fire_systems.filter((_, i) => i !== idx) })} className="p-2 text-red-500 hover:bg-red-50 rounded-lg" title="Remove"><X className="w-4 h-4" /></button>
                        </div>
                        {subtypes.length > 0 && (
                          <select
                            value={fs.sub_type}
                            onChange={e => {
                              const next = [...form.fire_systems];
                              next[idx] = { ...next[idx], sub_type: e.target.value };
                              setForm({ ...form, fire_systems: next });
                            }}
                            className="w-full px-3 py-2 border rounded-lg text-sm"
                          >
                            <option value="">Select Sub-type</option>
                            {subtypes.map(st => <option key={st} value={st}>{st}</option>)}
                          </select>
                        )}
                        {fs.system_type === 'Others' && (
                          <input
                            type="text"
                            value={fs.other_details}
                            onChange={e => {
                              const next = [...form.fire_systems];
                              next[idx] = { ...next[idx], other_details: e.target.value };
                              setForm({ ...form, fire_systems: next });
                            }}
                            placeholder="Specify other system details..."
                            className="w-full px-3 py-2 border rounded-lg text-sm"
                          />
                        )}
                      </div>
                    );
                  })}
                  <button type="button" onClick={() => setForm({ ...form, fire_systems: [...form.fire_systems, { system_type: '', sub_type: '', other_details: '' }] })} className="flex items-center gap-1 text-sm text-blue-600 hover:text-blue-800 font-medium"><Plus className="w-4 h-4" /> Add System</button>
                </div>
              )}

              <h3 className="text-sm font-semibold text-gray-900 mt-6">Stakeholders</h3>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <Field label="Property Owner" value={form.property_owner} onChange={v => setForm({ ...form, property_owner: v })} />
                <Field label="Developer Name" value={form.developer_name} onChange={v => setForm({ ...form, developer_name: v })} />
                <Field label="Developer Contact" value={form.developer_contact} onChange={v => setForm({ ...form, developer_contact: v })} />
                <Field label="Architect Name" value={form.architect_name} onChange={v => setForm({ ...form, architect_name: v })} />
                <Field label="Architect Contact" value={form.architect_contact} onChange={v => setForm({ ...form, architect_contact: v })} />
                <Field label="PMC Consultant" value={form.pmc_consultant_name} onChange={v => setForm({ ...form, pmc_consultant_name: v })} />
                <Field label="PMC Contact" value={form.pmc_consultant_contact} onChange={v => setForm({ ...form, pmc_consultant_contact: v })} />
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <Section title="Basic Information">
                <InfoGrid items={[
                  { label: 'Society', value: building.society_name },
                  { label: 'Type', value: building.building_type },
                  { label: 'Area', value: building.area },
                  { label: 'Floors', value: building.no_of_floors },
                  { label: 'Flats', value: building.no_of_flats },
                  { label: 'Construction Year', value: building.construction_year },
                  { label: 'Fire NOC', value: building.fire_noc_status },
                ]} />
              </Section>
              <Section title="Fire Safety">
                <InfoGrid items={[
                  { label: 'Fire Safety', value: building.fire_safety_available ? 'Yes' : 'No' },
                  { label: 'Systems', value: Array.isArray(building.fire_systems_config) && building.fire_systems_config.length > 0
                    ? building.fire_systems_config.map(fs => fs.system_type + (fs.sub_type ? ` - ${fs.sub_type}` : '') + (fs.system_type === 'Others' && fs.other_details ? ` (${fs.other_details})` : '')).join(', ')
                    : null },
                  { label: 'NOC Status', value: building.fire_noc_status },
                ]} />
              </Section>
              <Section title="NOC / Compliance">
                <InfoGrid items={[
                  { label: 'Provisional NOC', value: building.provisional_noc ? 'Yes' : 'No' },
                  { label: 'NOC Details', value: building.provisional_noc_details },
                  { label: 'Fire NOC Status', value: building.fire_noc_status },
                ]} />
                {building.noc_file_path ? (
                  <div className="mt-3">
                    <p className="text-xs text-gray-500">NOC Document</p>
                    <a
                      href={building.noc_file_path}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 mt-1 text-sm text-blue-600 hover:underline"
                    >
                      <FileText className="w-4 h-4" />
                      {building.noc_file_name || 'View NOC document'}
                    </a>
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-gray-500">No NOC file uploaded.</p>
                )}
              </Section>
              <Section title="Stakeholders">
                <InfoGrid items={[
                  { label: 'Developer', value: building.developer_name ? `${building.developer_name}${building.developer_contact ? ` (${building.developer_contact})` : ''}` : null },
                  { label: 'Architect', value: building.architect_name ? `${building.architect_name}${building.architect_contact ? ` (${building.architect_contact})` : ''}` : null },
                  { label: 'PMC', value: building.pmc_consultant_name ? `${building.pmc_consultant_name}${building.pmc_consultant_contact ? ` (${building.pmc_consultant_contact})` : ''}` : null },
                  { label: 'Owner', value: building.property_owner },
                ]} />
              </Section>
            </div>
          )}
        </div>
      )}

      {activeTab === 'Wings' && <WingsTab wings={wings} floors={floors} flats={flats} buildingId={id} reload={loadSubEntities} editing={editing} />}
      {activeTab === 'Site Visits' && <SiteVisitsTab siteVisits={siteVisits} buildingId={id} />}
      {activeTab === 'Follow-ups' && <FollowUpsTab followUps={followUps} buildingId={id} />}
      {activeTab === 'Opportunities' && <OpportunitiesTab opportunities={opportunities} buildingId={id} />}
      {activeTab === 'Invoices' && <InvoicesTab invoices={invoices} />}
      {activeTab === 'Fire Systems' && <FireSystemsTab systems={fireSystems} buildingId={id} reload={loadSubEntities} editing={editing} />}
      {activeTab === 'Contacts' && <ContactsTab contacts={contacts} buildingId={id} reload={loadSubEntities} editing={editing} />}
      {activeTab === 'AMCs' && <AmcsTab amcs={amcs} buildingId={id} reload={loadSubEntities} editing={editing} />}
      {activeTab === 'Documents' && <DocumentsTab documents={documents} buildingId={id} reload={loadSubEntities} />}
      {activeTab === 'Products' && isConverted && <ProductsTab flats={flats} products={flatProducts} buildingId={id} reload={loadSubEntities} />}
      {activeTab === 'Activity' && <ActivityLogTimeline loggableType="App\\Models\\Building" loggableId={id} />}
    </div>
  );
}

function WingsTab({ wings, floors, flats, buildingId, reload, editing }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', floors: '', flats_per_floor: '', flat_configuration: '', total_flats: '' });
  const [editingId, setEditingId] = useState(null);
  const [expandedWing, setExpandedWing] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (editingId) {
        await buildingDetailService.updateWing(buildingId, editingId, form);
      } else {
        await buildingDetailService.createWing(buildingId, form);
      }
      setShowForm(false);
      setEditingId(null);
      setForm({ name: '', floors: '', flats_per_floor: '', flat_configuration: '', total_flats: '' });
      reload();
    } catch (err) { console.error(err); } finally { setSaving(false); }
  };

  const handleEdit = (wing) => {
    setForm({ name: wing.name, floors: wing.floors || '', flats_per_floor: wing.flats_per_floor || '', flat_configuration: wing.flat_configuration || '', total_flats: wing.total_flats || '' });
    setEditingId(wing.id);
    setShowForm(true);
  };

  const getWingFloors = (wingId) => floors.filter(f => f.wing_id === wingId);
  const getFloorFlats = (floorId) => flats.filter(f => f.floor_id === floorId);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Wings ({wings.length})</h2>
        {editing && <button onClick={() => { setShowForm(true); setEditingId(null); }} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> Add Wing</button>}
      </div>
      {showForm && (
        <div className="bg-white border rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-5 gap-3">
            <input placeholder="Name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Floors" type="number" value={form.floors} onChange={e => setForm({ ...form, floors: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Flats/Floor" type="number" value={form.flats_per_floor} onChange={e => setForm({ ...form, flats_per_floor: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Config (e.g. 2BHK)" value={form.flat_configuration} onChange={e => setForm({ ...form, flat_configuration: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Total Flats" type="number" value={form.total_flats} onChange={e => setForm({ ...form, total_flats: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
          </div>
          <div className="flex gap-2">
            <button onClick={handleSave} disabled={saving} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm disabled:bg-gray-300 disabled:cursor-not-allowed">{saving ? 'Saving...' : (editingId ? 'Update' : 'Save')}</button>
            <button onClick={() => { setShowForm(false); setEditingId(null); }} className="px-3 py-1.5 border rounded-lg text-sm">Cancel</button>
          </div>
        </div>
      )}
      <div className="space-y-3">
        {wings.map(wing => {
          const wingFloors = getWingFloors(wing.id);
          const wingFlatCount = flats.filter(f => f.wing_id === wing.id).length;
          const floorCount = wingFloors.length || Number(wing.floors) || 0;
          const totalFlatCount = wingFlatCount || Number(wing.total_flats) || 0;
          const isExpanded = expandedWing === wing.id;
          return (
            <div key={wing.id} className="bg-white rounded-lg border overflow-hidden">
              <div className="flex items-center justify-between px-4 py-3 hover:bg-gray-50 cursor-pointer" onClick={() => setExpandedWing(isExpanded ? null : wing.id)}>
                <div className="flex items-center gap-4">
                  <span className="text-sm font-semibold text-gray-900">{wing.name}</span>
                  <div className="flex gap-3 text-xs text-gray-500">
                    {floorCount > 0 && <span>{floorCount} {floorCount === 1 ? 'floor' : 'floors'}</span>}
                    {totalFlatCount > 0 && <span>{totalFlatCount} {totalFlatCount === 1 ? 'flat' : 'flats'}</span>}
                    {wing.flat_configuration && <span>{wing.flat_configuration}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {editing && <button onClick={(e) => { e.stopPropagation(); handleEdit(wing); }} className="text-blue-600 hover:text-blue-800 text-xs">Edit</button>}
                  {editing && <button onClick={(e) => { e.stopPropagation(); buildingDetailService.removeWing(buildingId, wing.id).then(reload); }} className="text-red-600 hover:text-red-800 text-xs">Delete</button>}
                  {isExpanded ? <ChevronUp className="w-4 h-4 text-gray-400" /> : <ChevronDownIcon className="w-4 h-4 text-gray-400" />}
                </div>
              </div>
              {isExpanded && wingFloors.length > 0 && (
                <div className="border-t bg-gray-50 px-4 py-3 space-y-2">
                  {wingFloors.map((floor, fIdx) => {
                    const floorFlats = getFloorFlats(floor.id);
                    const isDuplicateName = !!floor.name && wingFloors.filter(f => f.name === floor.name).length > 1;
                    const floorLabel = (!floor.name || isDuplicateName)
                      ? `Floor ${floor.floor_number ?? (fIdx + 1)}`
                      : floor.name;
                    return (
                      <div key={floor.id} className="bg-white rounded border p-3">
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-gray-700">{floorLabel}</span>
                            {!isDuplicateName && floor.name && floor.floor_number != null && <span className="text-[10px] text-gray-400">#{floor.floor_number}</span>}
                            {floor.type && <span className="text-[10px] font-medium text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">{floor.type}</span>}
                          </div>
                          <span className="text-[10px] text-gray-400">{floorFlats.length} flats</span>
                        </div>
                        {floorFlats.length > 0 && (
                          <div className="grid grid-cols-4 md:grid-cols-6 gap-1.5">
                            {floorFlats.map(flat => (
                              <div key={flat.id} className="bg-gray-50 rounded px-2 py-1.5 text-center border border-gray-100">
                                <div className="text-[11px] font-bold text-gray-800">{flat.name}</div>
                                <div className="text-[9px] text-gray-500">
                                  {flat.bhk_type && <span>{flat.bhk_type}</span>}
                                  {flat.area && <span> &middot; {flat.area} sqft</span>}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {isExpanded && wingFloors.length === 0 && (
                <div className="border-t bg-gray-50 px-4 py-3 text-xs text-gray-400">No floor details added yet</div>
              )}
            </div>
          );
        })}
        {wings.length === 0 && <p className="text-center text-gray-500 py-8 text-sm bg-white border rounded-lg">No wings configured</p>}
      </div>
    </div>
  );
}

function FireSystemsTab({ systems, buildingId, reload, editing }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ system_type: '', sub_type: '', quantity: '', capacity: '', brand: '', installation_year: '', last_testing_date: '' });
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const payload = { ...form };
      Object.keys(payload).forEach(k => { if (payload[k] === '') delete payload[k]; });
      if (editingId) {
        await buildingDetailService.updateFireSystem(buildingId, editingId, payload);
      } else {
        await buildingDetailService.createFireSystem(buildingId, payload);
      }
      setShowForm(false); setEditingId(null);
      setForm({ system_type: '', sub_type: '', quantity: '', capacity: '', brand: '', installation_year: '', last_testing_date: '' });
      reload();
    } catch (err) { console.error(err); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Fire Systems ({systems.length})</h2>
        {editing && <button onClick={() => { setShowForm(true); setEditingId(null); }} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> Add System</button>}
      </div>
      {showForm && (
        <div className="bg-white border rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-4 gap-3">
            <select value={form.system_type} onChange={e => setForm({ ...form, system_type: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">Type</option>
              {FIRE_SYSTEM_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
            <input placeholder="Sub Type" value={form.sub_type} onChange={e => setForm({ ...form, sub_type: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Quantity" type="number" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Brand" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Capacity" value={form.capacity} onChange={e => setForm({ ...form, capacity: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Installation Year" type="number" value={form.installation_year} onChange={e => setForm({ ...form, installation_year: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Last Tested" type="date" value={form.last_testing_date} onChange={e => setForm({ ...form, last_testing_date: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
          </div>
          <div className="flex gap-2">
            <button onClick={handleSave} disabled={saving} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm disabled:bg-gray-300 disabled:cursor-not-allowed">{saving ? 'Saving...' : (editingId ? 'Update' : 'Save')}</button>
            <button onClick={() => { setShowForm(false); setEditingId(null); }} className="px-3 py-1.5 border rounded-lg text-sm">Cancel</button>
          </div>
        </div>
      )}
      <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
        <table className="w-full text-xs sm:text-sm">
          <thead className="bg-gray-50 border-b"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Type</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Sub Type</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Qty</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Brand</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Capacity</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Installed</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Last Tested</th>
            {editing && <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Actions</th>}
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {systems.map(sys => (
              <tr key={sys.id} className="hover:bg-gray-50">
                <td className="px-4 py-2 text-sm">{sys.system_type}</td>
                <td className="px-4 py-2 text-sm">{sys.sub_type || '-'}</td>
                <td className="px-4 py-2 text-sm">{sys.quantity || '-'}</td>
                <td className="px-4 py-2 text-sm">{sys.brand || '-'}</td>
                <td className="px-4 py-2 text-sm">{sys.capacity || '-'}</td>
                <td className="px-4 py-2 text-sm">{sys.installation_year || '-'}</td>
                <td className="px-4 py-2 text-sm">{sys.last_testing_date ? format(new Date(sys.last_testing_date), 'dd MMM yyyy') : '-'}</td>
                {editing && <td className="px-4 py-2 text-right">
                  <button onClick={() => { setForm({ system_type: sys.system_type, sub_type: sys.sub_type || '', quantity: sys.quantity || '', capacity: sys.capacity || '', brand: sys.brand || '', installation_year: sys.installation_year || '', last_testing_date: sys.last_testing_date || '' }); setEditingId(sys.id); setShowForm(true); }} className="text-blue-600 hover:text-blue-800 text-xs mr-2">Edit</button>
                  <button onClick={async () => { await buildingDetailService.removeFireSystem(buildingId, sys.id); reload(); }} className="text-red-600 hover:text-red-800 text-xs">Delete</button>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
        {systems.length === 0 && <p className="text-center text-gray-500 py-8 text-sm">No fire systems recorded</p>}
      </div>
    </div>
  );
}

function ContactsTab({ contacts, buildingId, reload, editing }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ full_name: '', role: '', role_category: 'society', mobile_number: '', whatsapp_number: '', email: '', notes: '' });
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      if (editingId) {
        await buildingDetailService.updateContact(buildingId, editingId, form);
      } else {
        await buildingDetailService.createContact(buildingId, form);
      }
      setShowForm(false); setEditingId(null);
      setForm({ full_name: '', role: '', role_category: 'society', mobile_number: '', whatsapp_number: '', email: '', notes: '' });
      reload();
    } catch (err) { console.error(err); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Contacts ({contacts.length})</h2>
        {editing && <button onClick={() => { setShowForm(true); setEditingId(null); }} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> Add Contact</button>}
      </div>
      {showForm && (
        <div className="bg-white border rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <input placeholder="Full Name" value={form.full_name} onChange={e => setForm({ ...form, full_name: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Role (e.g. Secretary)" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <select
              value={form.role_category}
              onChange={e => {
                const val = e.target.value;
                setForm(f => ({
                  ...f,
                  role_category: val,
                  role: f.role || (CONTACT_CATEGORY_LABELS[val] && !['society', 'other', 'developer', 'architect', 'pmc'].includes(val) ? CONTACT_CATEGORY_LABELS[val] : f.role),
                }));
              }}
              className="px-3 py-2 border rounded-lg text-sm"
            >
              {CONTACT_CATEGORIES.map(c => <option key={c} value={c}>{CONTACT_CATEGORY_LABELS[c] || c}</option>)}
            </select>
            <input placeholder="Mobile" value={form.mobile_number} onChange={e => setForm({ ...form, mobile_number: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="WhatsApp" value={form.whatsapp_number} onChange={e => setForm({ ...form, whatsapp_number: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
          </div>
          <textarea placeholder="Notes" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full px-3 py-2 border rounded-lg text-sm" />
          <div className="flex gap-2">
            <button onClick={handleSave} disabled={saving} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm disabled:bg-gray-300 disabled:cursor-not-allowed">{saving ? 'Saving...' : (editingId ? 'Update' : 'Save')}</button>
            <button onClick={() => { setShowForm(false); setEditingId(null); }} className="px-3 py-1.5 border rounded-lg text-sm">Cancel</button>
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {contacts.map(contact => (
          <div key={contact.id} className="bg-white border rounded-lg p-4">
            <div className="flex items-start justify-between">
              <div>
                <p className="font-medium text-gray-900">{contact.full_name}</p>
                <p className="text-sm text-gray-500">{contact.role}</p>
                <span className="text-xs bg-gray-100 text-gray-600 px-2 py-0.5 rounded">{CONTACT_CATEGORY_LABELS[contact.role_category] || contact.role_category}</span>
              </div>
              {editing && <div className="flex gap-1">
                <button onClick={() => { setForm({ full_name: contact.full_name, role: contact.role, role_category: contact.role_category, mobile_number: contact.mobile_number || '', whatsapp_number: contact.whatsapp_number || '', email: contact.email || '', notes: contact.notes || '' }); setEditingId(contact.id); setShowForm(true); }} className="text-blue-600 hover:text-blue-800 text-xs">Edit</button>
                <button onClick={async () => { await buildingDetailService.removeContact(buildingId, contact.id); reload(); }} className="text-red-600 hover:text-red-800 text-xs">Del</button>
              </div>}
            </div>
            <div className="mt-3 space-y-1 text-xs text-gray-500">
              {contact.mobile_number && <p>📱 {contact.mobile_number}</p>}
              {contact.whatsapp_number && <p>💬 {contact.whatsapp_number}</p>}
              {contact.email && <p>✉️ {contact.email}</p>}
            </div>
          </div>
        ))}
        {contacts.length === 0 && <p className="text-center text-gray-500 py-8 text-sm col-span-full">No contacts recorded</p>}
      </div>
    </div>
  );
}

const emptyAmcForm = () => ({
  vendor_name: '', contract_number: '', contract_type: '', start_date: '', end_date: '', amount: '',
  frequency: 'Annual', status: 'Active', scope: '', last_service_date: '', next_service_date: '', notes: '',
});

function AmcsTab({ amcs, buildingId, reload, editing }) {
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyAmcForm);
  const [files, setFiles] = useState({});
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState(null);

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setForm(emptyAmcForm());
    setFiles({});
    setError(null);
  };

  const handleSave = async () => {
    if (saving) return;
    const selected = AMC_DOCUMENT_TYPES.filter(({ key }) => files[key]);
    const oversize = findOversizeFile(selected.map(({ key }) => files[key]));
    if (oversize) {
      setError(`"${oversize.name}" is ${formatBytes(oversize.size)} — the limit is ${formatBytes(MAX_UPLOAD_BYTES)} per file.`);
      return;
    }

    setSaving(true);
    setError(null);
    setUploadProgress(0);
    try {
      const payload = { ...form };
      Object.keys(payload).forEach(k => { if (payload[k] === '') delete payload[k]; });
      const saved = editingId
        ? await buildingDetailService.updateAmc(buildingId, editingId, payload)
        : await buildingDetailService.createAmc(buildingId, payload);
      const amcId = saved?.id || editingId;

      for (const { key } of selected) {
        const formData = new FormData();
        formData.append('type', key);
        formData.append('file', files[key]);
        setUploadProgress(0);
        await buildingDetailService.uploadAmcDocument(buildingId, amcId, formData, { onProgress: setUploadProgress });
      }
      closeForm();
      reload();
    } catch (err) {
      console.error(err);
      setError(uploadErrorMessage(err));
      reload();
    } finally {
      setSaving(false);
      setUploadProgress(0);
    }
  };

  const handleEdit = (amc) => {
    setForm({
      vendor_name: amc.vendor_name || '', contract_number: amc.contract_number || '', contract_type: amc.contract_type || '',
      start_date: amc.start_date ? amc.start_date.slice(0, 10) : '', end_date: amc.end_date ? amc.end_date.slice(0, 10) : '',
      amount: amc.amount || '', frequency: amc.frequency || 'Annual', status: amc.status || 'Active',
      scope: amc.scope || '', last_service_date: amc.last_service_date ? amc.last_service_date.slice(0, 10) : '',
      next_service_date: amc.next_service_date ? amc.next_service_date.slice(0, 10) : '', notes: amc.notes || '',
    });
    setFiles({});
    setEditingId(amc.id);
    setError(null);
    setShowForm(true);
  };

  const handleRemoveDocument = async (amcId, type) => {
    setError(null);
    try {
      await buildingDetailService.removeAmcDocument(buildingId, amcId, type);
      reload();
    } catch (err) {
      setError(uploadErrorMessage(err));
    }
  };

  const isExpired = (amc) => amc.end_date && new Date(amc.end_date) < new Date();
  const isExpiringSoon = (amc) => {
    if (!amc.end_date) return false;
    const diff = new Date(amc.end_date) - new Date();
    return diff > 0 && diff < 30 * 24 * 60 * 60 * 1000;
  };

  const currentAmc = editingId ? amcs.find(a => a.id === editingId) : null;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">AMCs ({amcs.length})</h2>
        {editing && <button onClick={() => { setForm(emptyAmcForm()); setFiles({}); setEditingId(null); setError(null); setShowForm(true); }} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> Add AMC</button>}
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {saving && uploadProgress > 0 && (
        <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-green-600 transition-all duration-200" style={{ width: `${uploadProgress}%` }} />
        </div>
      )}
      {showForm && (
        <div className="bg-white border rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            <input placeholder="Vendor Name" value={form.vendor_name} onChange={e => setForm({ ...form, vendor_name: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Contract Number" value={form.contract_number} onChange={e => setForm({ ...form, contract_number: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input placeholder="Contract Type (e.g. Fire System)" value={form.contract_type} onChange={e => setForm({ ...form, contract_type: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <div>
              <label className="block text-xs text-gray-500 mb-1">Start Date</label>
              <input type="date" value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">End Date</label>
              <input type="date" value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <input placeholder="Amount" type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <select value={form.frequency} onChange={e => setForm({ ...form, frequency: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option>Annual</option><option>Semi-Annual</option><option>Quarterly</option><option>Monthly</option>
            </select>
            <select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option>Active</option><option>Expired</option><option>Pending Renewal</option>
            </select>
            <input placeholder="Scope (what's covered)" value={form.scope} onChange={e => setForm({ ...form, scope: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <div>
              <label className="block text-xs text-gray-500 mb-1">Last Service</label>
              <input type="date" value={form.last_service_date} onChange={e => setForm({ ...form, last_service_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Next Service</label>
              <input type="date" value={form.next_service_date} onChange={e => setForm({ ...form, next_service_date: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
          </div>
          <textarea placeholder="Notes" value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} rows={2} className="w-full px-3 py-2 border rounded-lg text-sm" />

          <div className="border-t pt-3 space-y-2">
            <p className="text-xs font-semibold text-gray-600 flex items-center gap-1.5"><Upload className="w-3.5 h-3.5" /> AMC Documents</p>
            {AMC_DOCUMENT_TYPES.map(({ key, label }) => (
              <div key={key} className="grid grid-cols-1 md:grid-cols-3 gap-2 items-center">
                <label className="text-xs font-medium text-gray-700">{label}</label>
                <input
                  type="file"
                  disabled={saving}
                  onChange={(e) => {
                    const file = e.target.files?.[0] || null;
                    setFiles(prev => {
                      const next = { ...prev };
                      if (file) next[key] = file; else delete next[key];
                      return next;
                    });
                    setError(null);
                  }}
                  className="text-xs"
                />
                {currentAmc?.[`${key}_path`] ? (
                  <div className="flex items-center gap-2 text-xs">
                    <a href={buildingDetailService.amcDocumentUrl(buildingId, currentAmc.id, key)} target="_blank" rel="noreferrer" title={currentAmc[`${key}_name`] || label} className="text-blue-600 hover:text-blue-800 truncate max-w-[160px]">
                      <Download className="w-3 h-3 inline mr-1" />{currentAmc[`${key}_name`] || label}
                    </a>
                    <button type="button" disabled={saving} onClick={() => handleRemoveDocument(currentAmc.id, key)} title={`Remove ${label}`} className="text-red-600 hover:text-red-800 disabled:opacity-50">
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ) : <span className="text-[11px] text-gray-400">Not uploaded</span>}
              </div>
            ))}
            <p className="text-[11px] text-gray-400">Up to {formatBytes(MAX_UPLOAD_BYTES)} per file. Selected files are uploaded when you save; choosing a new file replaces the existing one.</p>
          </div>

          <div className="flex gap-2">
            <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 bg-green-600 text-white rounded-lg text-sm disabled:bg-gray-300 disabled:cursor-not-allowed">
              {saving && <Loader2 className="w-3 h-3 animate-spin" />}
              {saving ? (uploadProgress > 0 ? `Uploading ${uploadProgress}%` : 'Saving...') : (editingId ? 'Update' : 'Save')}
            </button>
            <button onClick={closeForm} disabled={saving} className="px-3 py-1.5 border rounded-lg text-sm disabled:opacity-50">Cancel</button>
          </div>
        </div>
      )}
      <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
        <table className="w-full text-xs sm:text-sm">
          <thead className="bg-gray-50 border-b"><tr>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Vendor</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Contract #</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Type</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Period</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Amount</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Frequency</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Status</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Next Service</th>
            <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Documents</th>
            {editing && <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Actions</th>}
          </tr></thead>
          <tbody className="divide-y divide-gray-100">
            {amcs.map(amc => (
              <tr key={amc.id} className={`hover:bg-gray-50 ${isExpired(amc) ? 'bg-red-50' : isExpiringSoon(amc) ? 'bg-amber-50' : ''}`}>
                <td className="px-4 py-2 text-sm font-medium">{amc.vendor_name || '-'}</td>
                <td className="px-4 py-2 text-sm">{amc.contract_number || '-'}</td>
                <td className="px-4 py-2 text-sm">{amc.contract_type || '-'}</td>
                <td className="px-4 py-2 text-sm">{amc.start_date ? format(new Date(amc.start_date), 'dd MMM yy') : '?'} - {amc.end_date ? format(new Date(amc.end_date), 'dd MMM yy') : '?'}</td>
                <td className="px-4 py-2 text-sm"><Money value={amc.amount} decimals={0} masked="-" /></td>
                <td className="px-4 py-2 text-sm">{amc.frequency || '-'}</td>
                <td className="px-4 py-2 text-sm">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${amc.status === 'Active' ? 'bg-green-100 text-green-700' : amc.status === 'Expired' ? 'bg-red-100 text-red-700' : 'bg-yellow-100 text-yellow-700'}`}>{amc.status}</span>
                </td>
                <td className="px-4 py-2 text-sm">{amc.next_service_date ? format(new Date(amc.next_service_date), 'dd MMM yyyy') : '-'}</td>
                <td className="px-4 py-2 text-sm">
                  <div className="flex flex-col gap-1">
                    {AMC_DOCUMENT_TYPES.filter(({ key }) => amc[`${key}_path`]).map(({ key, label }) => (
                      <a key={key} href={buildingDetailService.amcDocumentUrl(buildingId, amc.id, key)} target="_blank" rel="noreferrer" title={amc[`${key}_name`] || label} className="text-blue-600 hover:text-blue-800 text-xs inline-flex items-center gap-1 whitespace-nowrap">
                        <FileText className="w-3 h-3" /> {label}
                      </a>
                    ))}
                    {!AMC_DOCUMENT_TYPES.some(({ key }) => amc[`${key}_path`]) && <span className="text-gray-400">-</span>}
                  </div>
                </td>
                {editing && <td className="px-4 py-2 text-right whitespace-nowrap">
                  <button onClick={() => handleEdit(amc)} className="text-blue-600 hover:text-blue-800 text-xs mr-2">Edit</button>
                  <button onClick={() => handleEdit(amc)} className="text-green-700 hover:text-green-900 text-xs mr-2">Docs</button>
                  <button onClick={async () => { await buildingDetailService.removeAmc(buildingId, amc.id); reload(); }} className="text-red-600 hover:text-red-800 text-xs">Delete</button>
                </td>}
              </tr>
            ))}
          </tbody>
        </table>
        {amcs.length === 0 && <p className="text-center text-gray-500 py-8 text-sm">No AMCs recorded</p>}
      </div>
    </div>
  );
}

function SiteVisitsTab({ siteVisits, buildingId }) {
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Site Visits ({siteVisits.length})</h2>
        <button onClick={() => window.location.href = `/dashboard/site-visits?building_id=${buildingId}`} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> New Visit</button>
      </div>
      {siteVisits.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <Calendar className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No site visits recorded</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
          <table className="w-full min-w-max text-xs sm:text-sm">
            <thead className="bg-gray-50 border-b"><tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Date</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Purpose</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Notes</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Next Follow-up</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Visit By</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {siteVisits.map(sv => (
                <tr key={sv.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2 text-sm">{sv.visit_date ? format(new Date(sv.visit_date), 'dd MMM yyyy') : '-'}</td>
                  <td className="px-4 py-2 text-sm font-medium">{sv.purpose || '-'}</td>
                  <td className="px-4 py-2 text-sm text-gray-500 max-w-xs truncate">{sv.discussion_notes || '-'}</td>
                  <td className="px-4 py-2 text-sm">{sv.next_followup_date ? format(new Date(sv.next_followup_date), 'dd MMM yyyy') : '-'}</td>
                  <td className="px-4 py-2 text-sm">{sv.user?.name || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function FollowUpsTab({ followUps, buildingId }) {
  const handleMarkComplete = async (id) => {
    try {
      await api.post(`/follow-ups/${id}/complete`);
      window.location.reload();
    } catch (err) { console.error(err); }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Follow-ups ({followUps.length})</h2>
        <button onClick={() => window.location.href = `/dashboard/follow-ups?building_id=${buildingId}`} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> New Follow-up</button>
      </div>
      {followUps.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <Bell className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No follow-ups scheduled</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
          <table className="w-full min-w-max text-xs sm:text-sm">
            <thead className="bg-gray-50 border-b"><tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Reminder Date</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Type</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Notes</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Status</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Assigned To</th>
              <th className="px-4 py-2 text-right text-xs font-medium text-gray-500">Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {followUps.map(fu => (
                <tr key={fu.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2 text-sm">{fu.reminder_date ? format(new Date(fu.reminder_date), 'dd MMM yyyy') : '-'}</td>
                  <td className="px-4 py-2 text-sm">{fu.type || '-'}</td>
                  <td className="px-4 py-2 text-sm text-gray-500 max-w-xs truncate">{fu.notes || '-'}</td>
                  <td className="px-4 py-2 text-sm">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${fu.status === 'Completed' ? 'bg-green-100 text-green-700' : fu.status === 'Cancelled' ? 'bg-gray-100 text-gray-600' : 'bg-yellow-100 text-yellow-700'}`}>{fu.status}</span>
                  </td>
                  <td className="px-4 py-2 text-sm">{fu.user?.name || '-'}</td>
                  <td className="px-4 py-2 text-right">
                    {fu.status === 'Pending' && <button onClick={() => handleMarkComplete(fu.id)} className="text-green-600 hover:text-green-800 text-xs">Complete</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function OpportunitiesTab({ opportunities, buildingId }) {
  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Opportunities ({opportunities.length})</h2>
        <button onClick={() => window.location.href = `/dashboard/opportunities?building_id=${buildingId}`} className="flex items-center gap-2 px-3 py-1.5 bg-red-600 text-white rounded-lg text-sm"><Plus className="w-3 h-3" /> New Opportunity</button>
      </div>
      {opportunities.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <Target className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No opportunities found</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {opportunities.map(op => (
            <div key={op.id} className="bg-white border rounded-lg p-4">
              <div className="flex items-start justify-between mb-2">
                <h3 className="text-sm font-semibold text-gray-900">{op.name || `Opportunity #${op.id}`}</h3>
                <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${op.status === 'Active' ? 'bg-green-100 text-green-700' : op.status === 'Won' ? 'bg-blue-100 text-blue-700' : 'bg-gray-100 text-gray-600'}`}>{op.status}</span>
              </div>
              {op.stage && <p className="text-xs text-gray-500 mb-1">Stage: {op.stage}</p>}
              {op.estimated_value && <p className="text-sm font-medium text-gray-900">Value: <Money value={op.estimated_value} decimals={0} /></p>}
              {op.description && <p className="text-xs text-gray-500 mt-2 line-clamp-2">{op.description}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function InvoicesTab({ invoices }) {
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold text-gray-900">Related Invoices ({invoices.length})</h2>
      {invoices.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <FileText className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No invoices linked to this building</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
          <table className="w-full min-w-max text-xs sm:text-sm">
            <thead className="bg-gray-50 border-b"><tr>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Invoice #</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Customer</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Amount</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Status</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Issue Date</th>
              <th className="px-4 py-2 text-left text-xs font-medium text-gray-500">Due Date</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {invoices.map(inv => (
                <tr key={inv.id} className="hover:bg-gray-50">
                  <td className="px-4 py-2 text-sm font-medium">{inv.invoice_number || `INV-${inv.id}`}</td>
                  <td className="px-4 py-2 text-sm">{inv.customer?.name || '-'}</td>
                  <td className="px-4 py-2 text-sm font-medium"><Money value={inv.total_amount || inv.grand_total} decimals={0} /></td>
                  <td className="px-4 py-2 text-sm">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${inv.status === 'Paid' ? 'bg-green-100 text-green-700' : inv.status === 'Sent' ? 'bg-yellow-100 text-yellow-700' : inv.status === 'Overdue' ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-600'}`}>{inv.status}</span>
                  </td>
                  <td className="px-4 py-2 text-sm">{inv.issue_date ? format(new Date(inv.issue_date), 'dd MMM yyyy') : '-'}</td>
                  <td className="px-4 py-2 text-sm">{inv.due_date ? format(new Date(inv.due_date), 'dd MMM yyyy') : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DocumentsTab({ documents, buildingId, reload }) {
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [docFile, setDocFile] = useState(null);
  const [description, setDescription] = useState('');
  const [drawingCategory, setDrawingCategory] = useState('');

  const resetForm = () => {
    setDocFile(null);
    setDescription('');
    setDrawingCategory('');
    setError(null);
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!docFile) { setError('Choose a file first.'); return; }
    const oversize = findOversizeFile([docFile]);
    if (oversize) {
      setError(`"${oversize.name}" is ${formatBytes(oversize.size)} — the limit is ${formatBytes(MAX_UPLOAD_BYTES)} per file.`);
      return;
    }
    const name = description.trim();
    if (!name) { setError('Type what this document is.'); return; }
    const isDwg = isDwgFile(docFile);
    if (isDwg && !drawingCategory) { setError('Select a drawing category for the .dwg file.'); return; }

    setError(null);
    setUploading(true);
    setProgress(0);
    const formData = new FormData();
    formData.append('file', docFile);
    formData.append('building_id', buildingId);
    formData.append('category', isDwg ? drawingCategory : 'Other');
    formData.append('name', name);
    try {
      await salesDocumentService.upload(formData, { onProgress: setProgress });
      setShowForm(false);
      resetForm();
      reload();
    } catch (err) {
      setError(uploadErrorMessage(err));
    } finally {
      setUploading(false);
      setProgress(0);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h2 className="text-lg font-semibold text-gray-900">Documents ({documents.length})</h2>
        <button
          type="button"
          disabled={uploading}
          onClick={() => { setShowForm((prev) => !prev); setError(null); }}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
        >
          {showForm ? <X className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
          {showForm ? 'Close' : 'Add Document'}
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleUpload} className="bg-white border rounded-lg p-4 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">File</label>
              <input
                type="file"
                disabled={uploading}
                onChange={(e) => { setDocFile(e.target.files?.[0] || null); setDrawingCategory(''); setError(null); }}
                className="w-full text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">What is this document?</label>
              <input
                type="text"
                value={description}
                onChange={(e) => { setDescription(e.target.value); setError(null); }}
                placeholder="e.g. Typical floor fire fighting plan"
                disabled={uploading}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
          </div>

          {docFile && isDwgFile(docFile) && (
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Drawing Category <span className="text-red-500">*</span></label>
              <select
                value={drawingCategory}
                onChange={(e) => { setDrawingCategory(e.target.value); setError(null); }}
                disabled={uploading}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-red-500"
              >
                <option value="">Select drawing category</option>
                {DWG_DRAWING_CATEGORIES.map((category) => (
                  <option key={category} value={category}>{category}</option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <p className="text-[11px] text-gray-400">Up to {formatBytes(MAX_UPLOAD_BYTES)} per file. For .dwg files, select a drawing category.</p>
            <div className="flex gap-2">
              <button type="button" onClick={() => { setShowForm(false); resetForm(); }} disabled={uploading} className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm text-gray-600 hover:bg-gray-50 disabled:opacity-50">Cancel</button>
              <button type="submit" disabled={uploading} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm bg-red-600 text-white hover:bg-red-700 disabled:opacity-50">
                {uploading && <Loader2 className="w-3 h-3 animate-spin" />}
                {uploading ? `Uploading ${progress}%` : 'Upload Document'}
              </button>
            </div>
          </div>
        </form>
      )}

      {uploading && (
        <div className="h-1.5 w-full bg-gray-100 rounded-full overflow-hidden">
          <div className="h-full bg-red-600 transition-all duration-200" style={{ width: `${progress}%` }} />
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      {(documents || []).length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <FileText className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No documents uploaded</p>
        </div>
      ) : (
        <div className="bg-white rounded-lg border overflow-x-auto max-w-full">
          <table className="w-full min-w-max text-xs sm:text-sm">
            <thead className="bg-gray-50 border-b"><tr>
              <th className="px-2 py-2 sm:px-4 text-left text-[10px] sm:text-xs font-medium text-gray-500 whitespace-nowrap">Name</th>
              <th className="px-2 py-2 sm:px-4 text-left text-[10px] sm:text-xs font-medium text-gray-500 whitespace-nowrap">Category</th>
              <th className="px-2 py-2 sm:px-4 text-left text-[10px] sm:text-xs font-medium text-gray-500 whitespace-nowrap">Size</th>
              <th className="px-2 py-2 sm:px-4 text-left text-[10px] sm:text-xs font-medium text-gray-500 whitespace-nowrap">Uploaded</th>
              <th className="px-2 py-2 sm:px-4 text-right text-[10px] sm:text-xs font-medium text-gray-500 whitespace-nowrap">Actions</th>
            </tr></thead>
            <tbody className="divide-y divide-gray-100">
              {(documents || []).map(doc => (
                <tr key={doc.id} className="hover:bg-gray-50">
                  <td className="px-2 py-2 sm:px-4 text-xs sm:text-sm font-medium">{doc.name}</td>
                  <td className="px-2 py-2 sm:px-4 text-xs sm:text-sm">{doc.category}</td>
                  <td className="px-2 py-2 sm:px-4 text-xs sm:text-sm whitespace-nowrap">{doc.file_size ? `${(doc.file_size / 1024).toFixed(0)} KB` : '-'}</td>
                  <td className="px-2 py-2 sm:px-4 text-xs sm:text-sm text-gray-500 whitespace-nowrap">{doc.created_at ? format(new Date(doc.created_at), 'dd MMM yyyy') : '-'}</td>
                  <td className="px-2 py-2 sm:px-4 text-right whitespace-nowrap">
                    <a href={salesDocumentService.downloadUrl(doc.id)} className="text-blue-600 hover:text-blue-800 text-[10px] sm:text-xs mr-2"><Download className="w-3 h-3 inline" /> Download</a>
                    <button onClick={async () => { if (confirm('Delete this document?')) { try { await salesDocumentService.remove(doc.id); reload(); } catch (err) { setError(uploadErrorMessage(err)); } } }} className="text-red-600 hover:text-red-800 text-[10px] sm:text-xs"><Trash2 className="w-3 h-3 inline" /> Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function ProductsTab({ flats, products, buildingId, reload }) {
  const [activeFlatId, setActiveFlatId] = useState(null);
  const [form, setForm] = useState({ product_name: '', brand: '', model: '', quantity: '', notes: '' });
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);

  const resetForm = () => {
    setForm({ product_name: '', brand: '', model: '', quantity: '', notes: '' });
    setEditingId(null);
    setActiveFlatId(null);
  };

  const productsFor = (flatId) => products.filter(p => p.flat_id === flatId);

  const handleSave = async () => {
    if (!activeFlatId || !form.product_name.trim()) return;
    setSaving(true);
    const payload = {
      flat_id: activeFlatId,
      product_name: form.product_name.trim(),
      brand: form.brand || null,
      model: form.model || null,
      notes: form.notes || null,
    };
    if (form.quantity !== '' && form.quantity !== null) payload.quantity = parseInt(form.quantity);
    try {
      if (editingId) {
        await buildingDetailService.updateFlatProduct(buildingId, editingId, payload);
      } else {
        await buildingDetailService.createFlatProduct(buildingId, payload);
      }
      resetForm();
      reload();
    } catch (err) {
      console.error(err);
      alert(err.message || 'Failed to save product details.');
    }
    setSaving(false);
  };

  const handleEdit = (product) => {
    setActiveFlatId(product.flat_id);
    setEditingId(product.id);
    setForm({
      product_name: product.product_name || '',
      brand: product.brand || '',
      model: product.model || '',
      quantity: product.quantity ?? '',
      notes: product.notes || '',
    });
  };

  const handleDelete = async (product) => {
    if (!window.confirm('Delete these product details?')) return;
    try {
      await buildingDetailService.removeFlatProduct(buildingId, product.id);
      reload();
    } catch (err) {
      console.error(err);
      alert(err.message || 'Failed to delete product details.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Room Products ({products.length})</h2>
          <p className="text-xs text-gray-500">Product details recorded for each flat/room. Available because this building has been converted to a site.</p>
        </div>
      </div>

      {flats.length === 0 ? (
        <div className="text-center py-12 text-gray-500 bg-white border rounded-lg">
          <Package className="w-12 h-12 mx-auto text-gray-300 mb-3" />
          <p>No flats configured for this building</p>
        </div>
      ) : (
        <div className="space-y-3">
          {flats.map(flat => {
            const flatProducts = productsFor(flat.id);
            const isActive = activeFlatId === flat.id;
            return (
              <div key={flat.id} className="bg-white rounded-lg border overflow-hidden">
                <div className="flex items-center justify-between px-4 py-3 bg-gray-50 border-b">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-gray-900">{flat.name}</span>
                    <div className="flex gap-2 text-[11px] text-gray-500">
                      {flat.wing?.name && <span>{flat.wing.name}</span>}
                      {flat.floor?.name && <span>{flat.floor.name}</span>}
                      {flat.bhk_type && <span>{flat.bhk_type}</span>}
                    </div>
                    <span className="text-[10px] text-gray-400">{flatProducts.length} products</span>
                  </div>
                  <button
                    onClick={() => {
                      if (isActive) {
                        resetForm();
                      } else {
                        setActiveFlatId(flat.id);
                        setEditingId(null);
                        setForm({ product_name: '', brand: '', model: '', quantity: '', notes: '' });
                      }
                    }}
                    className="flex items-center gap-1 text-xs text-red-600 hover:text-red-800 font-medium"
                  >
                    <Plus className="w-3 h-3" /> {isActive ? 'Cancel' : 'Add Product'}
                  </button>
                </div>

                {isActive && (
                  <div className="p-3 border-b bg-white">
                    <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
                      <input placeholder="Product Name *" value={form.product_name} onChange={e => setForm({ ...form, product_name: e.target.value })} className="px-2 py-1.5 border rounded-lg text-xs md:col-span-2" />
                      <input placeholder="Brand" value={form.brand} onChange={e => setForm({ ...form, brand: e.target.value })} className="px-2 py-1.5 border rounded-lg text-xs" />
                      <input placeholder="Model" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} className="px-2 py-1.5 border rounded-lg text-xs" />
                      <input placeholder="Qty" type="number" min="0" value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} className="px-2 py-1.5 border rounded-lg text-xs" />
                    </div>
                    <textarea placeholder="Notes" rows={2} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} className="w-full mt-2 px-2 py-1.5 border rounded-lg text-xs" />
                    <div className="flex gap-2 mt-2">
                      <button onClick={handleSave} disabled={saving || !form.product_name.trim()} className="px-3 py-1.5 bg-green-600 text-white rounded-lg text-xs disabled:bg-gray-300">{saving ? 'Saving...' : (editingId ? 'Update' : 'Save')}</button>
                      <button onClick={resetForm} className="px-3 py-1.5 border rounded-lg text-xs">Cancel</button>
                    </div>
                  </div>
                )}

                {flatProducts.length > 0 && (
                  <div className="overflow-x-auto max-w-full">
                  <table className="w-full min-w-max text-xs">
                    <thead className="border-b"><tr>
                      <th className="px-4 py-1.5 text-left text-[10px] font-medium text-gray-500 uppercase">Product</th>
                      <th className="px-4 py-1.5 text-left text-[10px] font-medium text-gray-500 uppercase">Brand</th>
                      <th className="px-4 py-1.5 text-left text-[10px] font-medium text-gray-500 uppercase">Model</th>
                      <th className="px-4 py-1.5 text-left text-[10px] font-medium text-gray-500 uppercase">Qty</th>
                      <th className="px-4 py-1.5 text-left text-[10px] font-medium text-gray-500 uppercase">Notes</th>
                      <th className="px-4 py-1.5 text-right text-[10px] font-medium text-gray-500 uppercase">Actions</th>
                    </tr></thead>
                    <tbody className="divide-y divide-gray-100">
                      {flatProducts.map(product => (
                        <tr key={product.id} className="hover:bg-gray-50">
                          <td className="px-4 py-2 text-xs font-medium text-gray-900">{product.product_name}</td>
                          <td className="px-4 py-2 text-xs text-gray-600">{product.brand || '-'}</td>
                          <td className="px-4 py-2 text-xs text-gray-600">{product.model || '-'}</td>
                          <td className="px-4 py-2 text-xs text-gray-600">{product.quantity ?? '-'}</td>
                          <td className="px-4 py-2 text-xs text-gray-500 max-w-xs truncate">{product.notes || '-'}</td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">
                            <button onClick={() => handleEdit(product)} className="text-blue-600 hover:text-blue-800 text-xs mr-2">Edit</button>
                            <button onClick={() => handleDelete(product)} className="text-red-600 hover:text-red-800 text-xs">Delete</button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  </div>
                )}
                {flatProducts.length === 0 && !isActive && (
                  <p className="px-4 py-3 text-xs text-gray-400">No products recorded for this room</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Shared components
function Field({ label, value, onChange, type = 'text', full }) {
  return (
    <div className={full ? 'col-span-full' : ''}>
      <label className="block text-sm font-medium text-color-white">{label}</label>
      <input type={type} value={value} onChange={e => onChange(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
    </div>
  );
}

function ToggleField({ label, checked, onChange }) {
  return (
    <div className="flex items-center gap-3">
      <button type="button" onClick={() => onChange(!checked)} className={`relative w-10 h-5 rounded-full transition-colors ${checked ? 'bg-red-600' : 'bg-gray-300'}`}>
        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
      <span className="text-sm text-gray-700">{label}</span>
    </div>
  );
}

function Section({ title, children }) {
  return <div><h3 className="text-sm font-semibold text-gray-900 mb-3">{title}</h3>{children}</div>;
}

function InfoGrid({ items }) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
      {items.filter(i => i.value).map((item, idx) => (
        <div key={idx}><p className="text-xs text-gray-500">{item.label}</p><p className="text-sm text-gray-900 mt-0.5">{item.value}</p></div>
      ))}
    </div>
  );
}
