import api from './api';
import { normalizeQuery, unwrapItem, unwrapList } from './resourceHelpers';

export const buildingDetailService = {
  getWings: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/wings`)).data),
  createWing: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/wings`, payload)).data),
  updateWing: async (buildingId, wingId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/wings/${wingId}`, payload)).data),
  removeWing: async (buildingId, wingId) => api.delete(`/buildings/${buildingId}/wings/${wingId}`),

  getFloors: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/floors`)).data),
  createFloor: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/floors`, payload)).data),
  updateFloor: async (buildingId, floorId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/floors/${floorId}`, payload)).data),
  removeFloor: async (buildingId, floorId) => api.delete(`/buildings/${buildingId}/floors/${floorId}`),

  getFlats: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/flats`)).data),
  createFlat: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/flats`, payload)).data),
  updateFlat: async (buildingId, flatId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/flats/${flatId}`, payload)).data),
  removeFlat: async (buildingId, flatId) => api.delete(`/buildings/${buildingId}/flats/${flatId}`),

  getFlatProducts: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/flat-products`)).data),
  createFlatProduct: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/flat-products`, payload)).data),
  updateFlatProduct: async (buildingId, productId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/flat-products/${productId}`, payload)).data),
  removeFlatProduct: async (buildingId, productId) => api.delete(`/buildings/${buildingId}/flat-products/${productId}`),

  getFireSystems: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/fire-systems`)).data),
  createFireSystem: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/fire-systems`, payload)).data),
  updateFireSystem: async (buildingId, systemId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/fire-systems/${systemId}`, payload)).data),
  removeFireSystem: async (buildingId, systemId) => api.delete(`/buildings/${buildingId}/fire-systems/${systemId}`),

  getContacts: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/contacts`)).data),
  createContact: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/contacts`, payload)).data),
  updateContact: async (buildingId, contactId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/contacts/${contactId}`, payload)).data),
  removeContact: async (buildingId, contactId) => api.delete(`/buildings/${buildingId}/contacts/${contactId}`),

  getAmcs: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/amcs`)).data),
  createAmc: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/amcs`, payload)).data),
  updateAmc: async (buildingId, amcId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/amcs/${amcId}`, payload)).data),
  removeAmc: async (buildingId, amcId) => api.delete(`/buildings/${buildingId}/amcs/${amcId}`),
  uploadAmcDocument: async (buildingId, amcId, formData, options) => unwrapItem((await api.upload(`/buildings/${buildingId}/amcs/${amcId}/documents`, formData, options)).data),
  removeAmcDocument: async (buildingId, amcId, type) => unwrapItem((await api.delete(`/buildings/${buildingId}/amcs/${amcId}/documents/${type}`)).data),
  amcDocumentUrl: (buildingId, amcId, type) => `/api/v1/buildings/${buildingId}/amcs/${amcId}/documents/${type}/download`,

  getStatuses: async () => unwrapList((await api.get('/building-statuses')).data),
  assignStatus: async (buildingId, statusId) => unwrapItem((await api.post(`/buildings/${buildingId}/statuses`, { building_status_id: statusId })).data),
  removeStatus: async (buildingId, statusId) => api.delete(`/buildings/${buildingId}/statuses/${statusId}`),

  getSiteVisits: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/site-visits`)).data),
  getFollowUps: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/follow-ups`)).data),
  getOpportunities: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/opportunities`)).data),
  getInvoices: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/invoices`)).data),

  // Rooms & room components (all buildings)
  getRooms: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/rooms`)).data),
  createRoom: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/rooms`, payload)).data),
  createRoomsBulk: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/rooms/bulk`, payload)).data),
  copyRoomsToFlats: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/rooms/copy`, payload)).data),
  updateRoom: async (buildingId, roomId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/rooms/${roomId}`, payload)).data),
  removeRoom: async (buildingId, roomId) => api.delete(`/buildings/${buildingId}/rooms/${roomId}`),

  getRoomProducts: async (buildingId) => unwrapList((await api.get(`/buildings/${buildingId}/room-products`)).data),
  createRoomProduct: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/room-products`, payload)).data),
  createRoomProductsBulk: async (buildingId, payload) => unwrapItem((await api.post(`/buildings/${buildingId}/room-products/bulk`, payload)).data),
  updateRoomProduct: async (buildingId, roomProductId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/room-products/${roomProductId}`, payload)).data),
  verifyRoomProduct: async (buildingId, roomProductId, payload) => unwrapItem((await api.put(`/buildings/${buildingId}/room-products/${roomProductId}/verify`, payload)).data),
  removeRoomProduct: async (buildingId, roomProductId) => api.delete(`/buildings/${buildingId}/room-products/${roomProductId}`),
  getRoomComponentsSummary: async (buildingId) => unwrapItem((await api.get(`/buildings/${buildingId}/room-components-summary`)).data),
};
