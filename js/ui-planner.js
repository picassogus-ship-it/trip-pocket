// Trip Pocket — Page 3: Trip Planner (Trips List, Hotels + Direct Map, Day/Time Itinerary, Auto Route Optimizer, Dependent Country/Province Dropdowns & Packing Checklist)

import {
  state,
  saveTrip,
  deleteTrip,
  saveMemory,
  sortStops,
  getActiveHomeOrigin,
  getHotelForDate
} from './store.js';
import {
  uid,
  escapeHtml,
  formatDateRange,
  formatThaiDate,
  todayISO,
  computeStayDuration,
  getStopNoteItems,
  buildDriveFolderPath,
  refreshIcons,
  alertSuccess,
  alertError,
  confirmDelete,
  confirmAction,
  showToast
} from './utils.js';
import {
  attachAppleTimePicker,
  setAppleTimeValue
} from './time-picker.js';
import {
  parseGoogleMapsLink,
  parseOrExpandGoogleMapsLink,
  buildGoogleMapsDirectionUrl,
  estimateRouteSegment,
  optimizeStopsByDistance,
  formatDistance,
  openMapPicker
} from './maps.js';
import { bindLocationDropdowns } from './locations.js';
import { getCloudConfig } from './cloud.js';
import { openUpcomingTripPopup } from './ui-dashboard.js';

let plannerCallbacks = {
  onDataChanged: () => {}
};

// Active draft trip being edited
let draftTrip = null;
let editingStopId = null;
let quickEditContext = null; // { trip, onSaved } when editing a stop directly from Dashboard route popup
let editingHotelIdx = null;
let hotelsExpanded = false;
const expandedPlannerDays = new Set();
let addStopNoteItems = [];
let editStopNoteItems = [];
let stopLocationApi = null;
let editStopLocationApi = null;

const CATEGORY_MAP = {
  attraction: { label: 'ที่เที่ยว', icon: 'landmark', color: 'bg-sky-100 text-sky-700' },
  food: { label: 'ร้านอาหาร', icon: 'utensils', color: 'bg-amber-100 text-amber-700' },
  cafe: { label: 'คาเฟ่', icon: 'coffee', color: 'bg-orange-100 text-orange-700' },
  shopping: { label: 'ช้อปปิ้ง', icon: 'shopping-bag', color: 'bg-pink-100 text-pink-700' },
  transport: { label: 'การเดินทาง', icon: 'train-front', color: 'bg-indigo-100 text-indigo-700' }
};

export function initPlanner(callbacks) {
  plannerCallbacks = { ...plannerCallbacks, ...callbacks };

  // Bind dependent Country -> Province dropdowns for Add Stop form
  stopLocationApi = bindLocationDropdowns({
    countrySelectId: 'stop-country-select',
    countryCustomId: 'stop-country-custom',
    provinceSelectId: 'stop-province-select',
    provinceCustomId: 'stop-province-custom'
  });

  // Bind dependent Country -> Province dropdowns for Edit Stop Popup Modal
  editStopLocationApi = bindLocationDropdowns({
    countrySelectId: 'edit-stop-country-select',
    countryCustomId: 'edit-stop-country-custom',
    provinceSelectId: 'edit-stop-province-select',
    provinceCustomId: 'edit-stop-province-custom'
  });

  // Create new trip button
  document.getElementById('planner-new-trip-btn')?.addEventListener('click', () => {
    openTripEditor(null);
  });

  // Back to trips list button
  document.getElementById('planner-back-list-btn')?.addEventListener('click', () => {
    draftTrip = null;
    editingStopId = null;
    renderPlanner();
  });

  // Save trip buttons (both top and bottom)
  document.getElementById('planner-save-trip-btn')?.addEventListener('click', handleSaveTrip);
  document.getElementById('planner-save-trip-btn-bottom')?.addEventListener('click', handleSaveTrip);

  // Bind Apple-style non-looping Time Pickers (00-23 / 00-59)
  attachAppleTimePicker('stop-time', {
    label: 'เวลาเดินทางมาถึง',
    placeholder: '09:00',
    allowEmpty: false,
    defaultHour: 9,
    defaultMinute: 0
  });
  attachAppleTimePicker('stop-depart-time', {
    label: 'เวลาออกเดินทาง',
    placeholder: 'ไม่ระบุ',
    allowEmpty: true,
    defaultHour: 10,
    defaultMinute: 0
  });
  attachAppleTimePicker('edit-stop-time', {
    label: 'เวลาเดินทางมาถึง',
    placeholder: '09:00',
    allowEmpty: false,
    defaultHour: 9,
    defaultMinute: 0
  });
  attachAppleTimePicker('edit-stop-depart-time', {
    label: 'เวลาออกเดินทาง',
    placeholder: 'ไม่ระบุ',
    allowEmpty: true,
    defaultHour: 10,
    defaultMinute: 0
  });

  // Toggle collapse/expand for Hotels section
  document.getElementById('planner-hotels-toggle-btn')?.addEventListener('click', () => {
    hotelsExpanded = !hotelsExpanded;
    updateHotelsCollapseUI();
  });

  // Add hotel button -> opens Hotel Popup Modal
  document.getElementById('planner-add-hotel-btn')?.addEventListener('click', () => {
    if (!draftTrip) return;
    openHotelModal(null);
  });

  // Hotel Popup Modal controls
  const closeHotelModal = () => {
    editingHotelIdx = null;
    document.getElementById('hotel-modal')?.classList.add('hidden');
  };
  document.getElementById('close-hotel-modal')?.addEventListener('click', closeHotelModal);
  document.getElementById('cancel-hotel-modal')?.addEventListener('click', closeHotelModal);
  document.getElementById('hotel-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'hotel-modal') closeHotelModal();
  });
  document.getElementById('hotel-modal-form')?.addEventListener('submit', handleSaveHotelModal);

  // Live Google Maps link analyzer inside Hotel Popup Modal
  const hotelModalMapInput = document.getElementById('hotel-modal-map-url');
  let hotelModalLinkTimer = null;
  hotelModalMapInput?.addEventListener('input', () => {
    analyzeHotelModalLinkUI(false);
    clearTimeout(hotelModalLinkTimer);
    hotelModalLinkTimer = setTimeout(() => analyzeHotelModalLinkUI(true), 320);
  });
  hotelModalMapInput?.addEventListener('change', () => analyzeHotelModalLinkUI(true));
  hotelModalMapInput?.addEventListener('blur', () => analyzeHotelModalLinkUI(true));

  // "ค้นหาบนแผนที่" button inside Hotel Popup Modal
  document.getElementById('hotel-modal-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('hotel-modal-lat');
    const lngEl = document.getElementById('hotel-modal-lng');
    const nameEl = document.getElementById('hotel-modal-name');
    openMapPicker({
      lat: latEl?.value ? parseFloat(latEl.value) : null,
      lng: lngEl?.value ? parseFloat(lngEl.value) : null,
      initialQuery: nameEl?.value.trim() || '',
      title: 'ค้นหาโรงแรมบนแผนที่ (Google Maps)',
      onConfirm: ({ lat, lng, mapUrl, placeName }) => {
        if (latEl) latEl.value = lat;
        if (lngEl) lngEl.value = lng;
        if (mapUrl && hotelModalMapInput) hotelModalMapInput.value = mapUrl;
        if (placeName && nameEl) nameEl.value = placeName;
        const badge = document.getElementById('hotel-modal-coord-status');
        if (badge) {
          badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ ปักหมุดโรงแรมแล้ว (${lat.toFixed(4)}, ${lng.toFixed(4)})${placeName ? ` • ${escapeHtml(placeName)}` : ''}</span>`;
        }
      }
    });
  });

  // Bullet Notes List controls (Add Stop form)
  const addNoteFromAddForm = () => {
    const inp = document.getElementById('stop-note-input');
    const val = inp?.value.trim() || '';
    if (!val) return;
    addStopNoteItems.push(val);
    inp.value = '';
    renderNoteItemsBuilder('stop-notes-list', addStopNoteItems);
    inp.focus();
  };
  document.getElementById('stop-note-add-btn')?.addEventListener('click', addNoteFromAddForm);
  document.getElementById('stop-note-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addNoteFromAddForm();
    }
  });

  // Bullet Notes List controls (Edit Stop Popup Modal)
  const addNoteFromEditModal = () => {
    const inp = document.getElementById('edit-stop-note-input');
    const val = inp?.value.trim() || '';
    if (!val) return;
    editStopNoteItems.push(val);
    inp.value = '';
    renderNoteItemsBuilder('edit-stop-notes-list', editStopNoteItems);
    inp.focus();
  };
  document.getElementById('edit-stop-note-add-btn')?.addEventListener('click', addNoteFromEditModal);
  document.getElementById('edit-stop-note-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addNoteFromEditModal();
    }
  });

  // Add new stop form submit (strictly for adding new stops)
  document.getElementById('planner-add-stop-form')?.addEventListener('submit', handleAddStop);

  // Edit Stop Popup Modal controls
  const closeEditStopModal = () => {
    editingStopId = null;
    quickEditContext = null;
    document.getElementById('stop-edit-modal')?.classList.add('hidden');
  };
  document.getElementById('close-edit-stop-modal')?.addEventListener('click', closeEditStopModal);
  document.getElementById('cancel-edit-stop-modal')?.addEventListener('click', closeEditStopModal);
  document.getElementById('stop-edit-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'stop-edit-modal') closeEditStopModal();
  });
  document.getElementById('edit-stop-form')?.addEventListener('submit', handleSaveEditedStop);

  // Live Google Maps link analyzer inside Edit Stop Popup Modal
  const editStopMapInput = document.getElementById('edit-stop-map-url');
  let editStopLinkTimer = null;
  editStopMapInput?.addEventListener('input', () => {
    analyzeEditModalLinkUI(false);
    clearTimeout(editStopLinkTimer);
    editStopLinkTimer = setTimeout(() => analyzeEditModalLinkUI(true), 320);
  });
  editStopMapInput?.addEventListener('change', () => analyzeEditModalLinkUI(true));
  editStopMapInput?.addEventListener('blur', () => analyzeEditModalLinkUI(true));

  // "ค้นหาบนแผนที่" button inside Edit Stop Popup Modal
  document.getElementById('edit-stop-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('edit-stop-lat');
    const lngEl = document.getElementById('edit-stop-lng');
    const nameEl = document.getElementById('edit-stop-name');
    const loc = editStopLocationApi ? editStopLocationApi.getValues() : { country: '', province: '' };
    const initialQuery = [nameEl?.value.trim(), loc.province].filter(Boolean).join(' ');
    openMapPicker({
      lat: latEl.value ? parseFloat(latEl.value) : null,
      lng: lngEl.value ? parseFloat(lngEl.value) : null,
      initialQuery,
      title: 'ค้นหาบนแผนที่ (Google Maps)',
      onConfirm: ({ lat, lng, mapUrl, placeName }) => {
        latEl.value = lat;
        lngEl.value = lng;
        if (mapUrl && editStopMapInput) editStopMapInput.value = mapUrl;
        if (placeName && nameEl) nameEl.value = placeName;
        const badge = document.getElementById('edit-stop-coord-status');
        if (badge) {
          badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ เลือกบนแผนที่แล้ว (${lat.toFixed(4)}, ${lng.toFixed(4)})${placeName ? ` • อัปเดตชื่อ "${escapeHtml(placeName)}" แล้ว` : ''}</span>`;
        }
      }
    });
  });

  // 1-Click Route Optimizer Toggle (Nearest -> Farthest <-> Restore Original)
  document.getElementById('planner-optimize-route-btn')?.addEventListener('click', handleToggleOptimizeRoute);

  // Live Google Maps link analyzer on Stop input (debounced on input so iOS Safari keyboard paste resolves immediately!)
  const stopMapInput = document.getElementById('stop-map-url');
  let stopLinkTimer = null;
  stopMapInput?.addEventListener('input', () => {
    analyzeStopLinkUI(false);
    clearTimeout(stopLinkTimer);
    stopLinkTimer = setTimeout(() => analyzeStopLinkUI(true), 320);
  });
  stopMapInput?.addEventListener('change', () => analyzeStopLinkUI(true));
  stopMapInput?.addEventListener('blur', () => analyzeStopLinkUI(true));

  // In-App "ค้นหาบนแผนที่" button for Stop
  document.getElementById('stop-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('stop-lat');
    const lngEl = document.getElementById('stop-lng');
    const nameEl = document.getElementById('stop-name');
    const loc = stopLocationApi ? stopLocationApi.getValues() : { country: '', province: '' };
    const initialQuery = [nameEl?.value.trim(), loc.province].filter(Boolean).join(' ');
    openMapPicker({
      lat: latEl.value ? parseFloat(latEl.value) : null,
      lng: lngEl.value ? parseFloat(lngEl.value) : null,
      initialQuery,
      title: 'ค้นหาบนแผนที่ (Google Maps)',
      onConfirm: ({ lat, lng, mapUrl, placeName }) => {
        latEl.value = lat;
        lngEl.value = lng;
        if (mapUrl) stopMapInput.value = mapUrl;
        if (placeName) {
          nameEl.value = placeName;
        }
        const badge = document.getElementById('stop-coord-status');
        if (badge) {
          badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ เลือกบนแผนที่แล้ว (${lat.toFixed(4)}, ${lng.toFixed(4)})${placeName ? ` • กรอกชื่อ "${escapeHtml(placeName)}" ให้อัตโนมัติ` : ''}</span>`;
        }
      }
    });
  });

  // Add checklist item
  document.getElementById('planner-checklist-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!draftTrip) return;
    const input = document.getElementById('planner-checklist-input');
    const text = input.value.trim();
    if (!text) return;
    draftTrip.checklist.push({ id: uid('ck'), text, done: false });
    input.value = '';
    renderDraftChecklist();
  });
}

let stopAnalyzeSeq = 0;

async function analyzeStopLinkUI(allowRemoteResolve) {
  const input = document.getElementById('stop-map-url');
  const latEl = document.getElementById('stop-lat');
  const lngEl = document.getElementById('stop-lng');
  const nameEl = document.getElementById('stop-name');
  const badge = document.getElementById('stop-coord-status');
  if (!input || !badge) return;

  const url = input.value.trim();
  if (!url) {
    latEl.value = '';
    lngEl.value = '';
    badge.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Maps เพื่อกรอกชื่อและพิกัดอัตโนมัติ หรือกดปุ่ม "ค้นหาบนแผนที่"</span>`;
    return;
  }

  const seq = ++stopAnalyzeSeq;
  let parsed = parseGoogleMapsLink(url);

  if (parsed.placeHint && nameEl) {
    nameEl.value = parsed.placeHint;
  }

  const needsRemote =
    parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

  if (needsRemote && allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังดึงชื่อสถานที่และพิกัดจาก Google Maps...</span>`;
    const expanded = await parseOrExpandGoogleMapsLink(url);
    if (seq !== stopAnalyzeSeq) return;
    parsed = expanded;
  } else if (needsRemote && !allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังอ่านลิ้งก์ Google Maps...</span>`;
    return;
  }

  if (parsed.placeHint && nameEl) {
    nameEl.value = parsed.placeHint;
  }

  if (parsed.lat !== null && parsed.lng !== null) {
    latEl.value = parsed.lat;
    lngEl.value = parsed.lng;
    badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ พบพิกัด (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})${parsed.placeHint ? ` • กรอกชื่อ "${escapeHtml(parsed.placeHint)}" ให้อัตโนมัติแล้ว` : ''}</span>`;
  } else {
    badge.innerHTML = `<span class="text-amber-600">ยังไม่พบพิกัดจากลิ้งก์นี้ — กดปุ่ม "ค้นหาบนแผนที่" ด้านข้างเพื่อเลือกจุดบน Google Map ได้เลยครับ</span>`;
  }
}

let editModalAnalyzeSeq = 0;

async function analyzeEditModalLinkUI(allowRemoteResolve) {
  const input = document.getElementById('edit-stop-map-url');
  const latEl = document.getElementById('edit-stop-lat');
  const lngEl = document.getElementById('edit-stop-lng');
  const nameEl = document.getElementById('edit-stop-name');
  const badge = document.getElementById('edit-stop-coord-status');
  if (!input || !badge) return;

  const url = input.value.trim();
  if (!url) {
    latEl.value = '';
    lngEl.value = '';
    badge.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Maps เพื่ออัปเดตชื่อและพิกัดอัตโนมัติ หรือกดปุ่ม "ค้นหาบนแผนที่"</span>`;
    return;
  }

  const seq = ++editModalAnalyzeSeq;
  let parsed = parseGoogleMapsLink(url);

  if (parsed.placeHint && nameEl) {
    nameEl.value = parsed.placeHint;
  }

  const needsRemote =
    parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

  if (needsRemote && allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังดึงชื่อสถานที่และพิกัดจาก Google Maps...</span>`;
    const expanded = await parseOrExpandGoogleMapsLink(url);
    if (seq !== editModalAnalyzeSeq) return;
    parsed = expanded;
  } else if (needsRemote && !allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังอ่านลิ้งก์ Google Maps...</span>`;
    return;
  }

  if (parsed.placeHint && nameEl) {
    nameEl.value = parsed.placeHint;
  }

  if (parsed.lat !== null && parsed.lng !== null) {
    latEl.value = parsed.lat;
    lngEl.value = parsed.lng;
    badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ พบพิกัด (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})${parsed.placeHint ? ` • อัปเดตชื่อ "${escapeHtml(parsed.placeHint)}" แล้ว` : ''}</span>`;
  } else {
    badge.innerHTML = `<span class="text-amber-600">ยังไม่พบพิกัดจากลิ้งก์นี้ — กดปุ่ม "ค้นหาบนแผนที่" ด้านข้างได้เลยครับ</span>`;
  }
}

export function renderPlanner() {
  const listPanel = document.getElementById('planner-list-panel');
  const editorPanel = document.getElementById('planner-editor-panel');
  if (!listPanel || !editorPanel) return;

  if (draftTrip) {
    listPanel.classList.add('hidden');
    editorPanel.classList.remove('hidden');
    populateEditorFields();
  } else {
    editorPanel.classList.add('hidden');
    listPanel.classList.remove('hidden');
    renderTripsList();
  }
  refreshIcons();
}

export function openTripEditor(tripId = null, prefill = null) {
  editingStopId = null;
  if (tripId) {
    const found = state.trips.find((t) => t.id === tripId);
    if (found) {
      draftTrip = JSON.parse(JSON.stringify(found));
      if (!Array.isArray(draftTrip.hotels)) draftTrip.hotels = [];
      if (!Array.isArray(draftTrip.stops)) draftTrip.stops = [];
      if (!Array.isArray(draftTrip.checklist)) draftTrip.checklist = [];
    }
  } else {
    const start = todayISO();
    draftTrip = {
      id: null,
      title: prefill?.place ? `ทริป ${prefill.place}` : '',
      startDate: start,
      endDate: start,
      status: 'planning',
      budget: '',
      notes: '',
      isRouteOptimized: false,
      originalStopsBackup: null,
      hotels: [],
      stops: prefill?.place
        ? [
            {
              id: uid('st'),
              date: start,
              time: '09:00',
              country: prefill.country || '',
              province: '',
              name: prefill.place,
              category: 'attraction',
              mapUrl: '',
              lat: null,
              lng: null,
              notes: 'เพิ่มจากรายการสถานที่ที่อยากไป'
            }
          ]
        : [],
      checklist: [
        { id: uid('ck'), text: 'บัตรประชาชน / พาสปอร์ต', done: false },
        { id: uid('ck'), text: 'สายชาร์จ + Power Bank', done: false }
      ]
    };
  }
  renderPlanner();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderTripsList() {
  const grid = document.getElementById('planner-trips-grid');
  if (!grid) return;

  if (state.trips.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full glass-card rounded-3xl p-10 text-center">
        <div class="w-16 h-16 mx-auto mb-3 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center">
          <i data-lucide="map" class="w-8 h-8"></i>
        </div>
        <h3 class="text-lg font-semibold text-slate-800">ยังไม่มีแผนการเดินทาง</h3>
        <p class="text-sm text-slate-500 mt-1 mb-5">สร้างทริปใหม่เพื่อระบุวันเดินทาง โรงแรม และสถานที่ท่องเที่ยวพร้อมลิ้งก์ Google Map</p>
        <button type="button" id="empty-create-trip-btn" class="btn-primary px-5 py-2.5 rounded-2xl text-sm font-medium inline-flex items-center gap-2">
          <i data-lucide="plus" class="w-4 h-4"></i> เริ่มสร้างทริปใหม่
        </button>
      </div>
    `;
    document.getElementById('empty-create-trip-btn')?.addEventListener('click', () => openTripEditor(null));
    refreshIcons();
    return;
  }

  const statusBadge = (status) => {
    if (status === 'ready') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700">พร้อมเดินทาง</span>';
    if (status === 'completed') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-200 text-slate-700">เที่ยวเสร็จแล้ว</span>';
    return '<span class="px-2.5 py-0.5 rounded-full text-xs font-medium bg-sky-100 text-sky-700">กำลังวางแผน</span>';
  };

  grid.innerHTML = state.trips
    .map((trip) => {
      const doneCheck = (trip.checklist || []).filter((c) => c.done).length;
      const totalCheck = (trip.checklist || []).length;
      const countries = [...new Set((trip.stops || []).map((s) => s.country).filter(Boolean))];
      return `
        <div class="glass-card glass-card-hover rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-start justify-between gap-2">
              ${statusBadge(trip.status)}
              <span class="text-xs text-slate-500">${escapeHtml(formatDateRange(trip.startDate, trip.endDate))}</span>
            </div>
            <h3 class="text-lg font-bold text-slate-800 mt-2.5">${escapeHtml(trip.title)}</h3>
            <div class="mt-2 flex flex-wrap gap-2 text-xs text-slate-500">
              <span class="inline-flex items-center gap-1"><i data-lucide="map-pin" class="w-3.5 h-3.5 text-sky-500"></i> ${(trip.stops || []).length} สถานที่</span>
              <span class="inline-flex items-center gap-1"><i data-lucide="building-2" class="w-3.5 h-3.5 text-indigo-500"></i> ${(trip.hotels || []).length} โรงแรม</span>
              ${totalCheck > 0 ? `<span class="inline-flex items-center gap-1"><i data-lucide="check-square" class="w-3.5 h-3.5 text-emerald-500"></i> เช็กลิสต์ ${doneCheck}/${totalCheck}</span>` : ''}
            </div>
            ${countries.length ? `<div class="mt-2 text-xs text-sky-700 font-medium">${escapeHtml(countries.join(' • '))}</div>` : ''}
            ${trip.notes ? `<p class="text-xs text-slate-500 mt-2 line-clamp-2">${escapeHtml(trip.notes)}</p>` : ''}
          </div>
          <div class="pt-3 border-t border-slate-200/60 flex flex-wrap items-center gap-2">
            <button type="button" data-trip-route="${trip.id}" class="btn-emerald flex-1 px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center justify-center gap-1.5">
              <i data-lucide="navigation" class="w-3.5 h-3.5"></i> ดูคิวนำทาง
            </button>
            <button type="button" data-trip-edit="${trip.id}" class="btn-glass px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1">
              <i data-lucide="pencil" class="w-3.5 h-3.5"></i> แก้ไข
            </button>
            <button type="button" data-trip-to-mem="${trip.id}" title="ย้ายสถานที่ในทริปนี้ไปบันทึกความทรงจำ" class="btn-glass px-2.5 py-2 rounded-xl text-xs text-amber-600 hover:text-amber-700 inline-flex items-center gap-1">
              <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
            </button>
            <button type="button" data-trip-del="${trip.id}" title="ลบทริป" class="p-2 rounded-xl bg-rose-50 text-rose-500 hover:bg-rose-100 transition">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  grid.querySelectorAll('[data-trip-route]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const trip = state.trips.find((t) => t.id === btn.getAttribute('data-trip-route'));
      if (trip) openUpcomingTripPopup(trip);
    });
  });

  grid.querySelectorAll('[data-trip-edit]').forEach((btn) => {
    btn.addEventListener('click', () => openTripEditor(btn.getAttribute('data-trip-edit')));
  });

  grid.querySelectorAll('[data-trip-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-trip-del');
      const trip = state.trips.find((t) => t.id === id);
      const ok = await confirmDelete('ลบทริปนี้หรือไม่?', `คุณกำลังจะลบ "${trip?.title || ''}" และแผนการเดินทางทั้งหมดในทริปนี้`);
      if (!ok) return;
      await deleteTrip(id);
      renderTripsList();
      plannerCallbacks.onDataChanged();
      alertSuccess('ลบทริปเรียบร้อยแล้ว');
    });
  });

  grid.querySelectorAll('[data-trip-to-mem]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-trip-to-mem');
      const trip = state.trips.find((t) => t.id === id);
      if (!trip || !(trip.stops || []).length) {
        alertError('ยังไม่มีสถานที่ในทริปนี้', 'กรุณาเพิ่มสถานที่ในแพลนก่อนย้ายไปบันทึกความทรงจำ');
        return;
      }
      const ok = await confirmAction(
        'ย้ายไปบันทึกความทรงจำ?',
        `ระบบจะนำสถานที่ทั้ง ${trip.stops.length} แห่งจาก "${trip.title}" ไปสร้างเป็นรายการบันทึกความทรงจำ (5 ดาว) เพื่อให้คุณแนบรูปและวิดีโอได้ทันที`,
        'ย้ายเลย!',
        'question'
      );
      if (!ok) return;

      const cfg = getCloudConfig();
      for (const stop of trip.stops) {
        const folderInfo = buildDriveFolderPath(
          stop.date || trip.startDate,
          stop.country || 'ไม่ระบุประเทศ',
          stop.province || 'ไม่ระบุจังหวัด',
          cfg.driveRootFolder,
          cfg.driveStartYear
        );
        await saveMemory({
          visitDate: stop.date || trip.startDate || todayISO(),
          country: stop.country || 'ไม่ระบุประเทศ',
          province: stop.province || 'ไม่ระบุจังหวัด',
          place: stop.name,
          rating: 5,
          isFavorite: false,
          note: stop.notes || `จากทริป: ${trip.title}`,
          lat: stop.lat ?? null,
          lng: stop.lng ?? null,
          driveFolderPath: folderInfo.fullPath,
          media: []
        });
      }
      trip.status = 'completed';
      await saveTrip(trip);
      plannerCallbacks.onDataChanged();
      renderTripsList();
      alertSuccess('ย้ายเข้าสู่บันทึกความทรงจำแล้ว!', 'คุณสามารถไปเพิ่มรูปภาพ/วิดีโอ และปรับคะแนนดาวได้ที่หน้าบันทึกความทรงจำ');
    });
  });

  refreshIcons();
}

function populateEditorFields() {
  document.getElementById('planner-editor-heading').textContent = draftTrip.id
    ? 'แก้ไขแพลนการท่องเที่ยว'
    : 'สร้างแพลนทริปใหม่';

  document.getElementById('trip-title').value = draftTrip.title || '';
  document.getElementById('trip-start-date').value = draftTrip.startDate || todayISO();
  document.getElementById('trip-end-date').value = draftTrip.endDate || draftTrip.startDate || todayISO();
  document.getElementById('trip-status').value = draftTrip.status || 'planning';
  document.getElementById('trip-budget').value = draftTrip.budget || '';
  document.getElementById('trip-notes').value = draftTrip.notes || '';

  const stopDateEl = document.getElementById('stop-date');
  if (stopDateEl) {
    stopDateEl.value = draftTrip.startDate || todayISO();
  }

  // Default stop country/province to the last stop's location (or ไทย if empty)
  const lastStop = (draftTrip.stops || []).slice(-1)[0];
  if (stopLocationApi) {
    stopLocationApi.setValues(lastStop?.country || 'ไทย', lastStop?.province || '');
  }

  // Default collapsed hotels & days when opening a trip to save vertical space
  hotelsExpanded = false;
  expandedPlannerDays.clear();
  addStopNoteItems = [];
  renderNoteItemsBuilder('stop-notes-list', addStopNoteItems);

  renderDraftHotels();
  renderDraftStops();
  renderDraftChecklist();
  updateOptimizeButtonUI();
  updateSaveButtonsSummary();
}

function renderNoteItemsBuilder(listElId, itemsArr) {
  const container = document.getElementById(listElId);
  if (!container) return;
  if (!itemsArr || itemsArr.length === 0) {
    container.innerHTML = '';
    return;
  }
  container.innerHTML = itemsArr
    .map(
      (txt, idx) => `
      <div class="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-white/85 border border-slate-200/70 text-xs text-slate-700">
        <span class="flex items-center gap-2 min-w-0">
          <span class="w-1.5 h-1.5 rounded-full bg-sky-500 shrink-0"></span>
          <span class="truncate">${escapeHtml(txt)}</span>
        </span>
        <button type="button" data-note-del="${idx}" aria-label="ลบโน้ตนี้" class="p-0.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 transition shrink-0">
          <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-note-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-note-del'));
      itemsArr.splice(idx, 1);
      renderNoteItemsBuilder(listElId, itemsArr);
    });
  });

  refreshIcons();
}

function updateHotelsCollapseUI() {
  const body = document.getElementById('planner-hotels-body');
  const chev = document.getElementById('planner-hotels-chevron');
  if (body) body.classList.toggle('hidden', !hotelsExpanded);
  if (chev) chev.style.transform = hotelsExpanded ? 'rotate(180deg)' : 'rotate(0deg)';
}

function syncHotelsFromDOM() {
  // Hotels are now edited cleanly via the Hotel Popup Modal directly into draftTrip.hotels.
}

let hotelModalAnalyzeSeq = 0;

async function analyzeHotelModalLinkUI(allowRemoteResolve) {
  const input = document.getElementById('hotel-modal-map-url');
  const latEl = document.getElementById('hotel-modal-lat');
  const lngEl = document.getElementById('hotel-modal-lng');
  const nameEl = document.getElementById('hotel-modal-name');
  const badge = document.getElementById('hotel-modal-coord-status');
  if (!input || !badge) return;

  const url = input.value.trim();
  if (!url) {
    if (latEl) latEl.value = '';
    if (lngEl) lngEl.value = '';
    badge.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Maps หรือกดปุ่ม "ค้นหาบนแผนที่" เพื่อปักหมุดพิกัด</span>`;
    return;
  }

  const seq = ++hotelModalAnalyzeSeq;
  let parsed = parseGoogleMapsLink(url);

  if (parsed.placeHint && nameEl && !nameEl.value.trim()) {
    nameEl.value = parsed.placeHint;
  }

  const needsRemote =
    parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

  if (needsRemote && allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังดึงชื่อโรงแรมและพิกัดจาก Google Maps...</span>`;
    const expanded = await parseOrExpandGoogleMapsLink(url);
    if (seq !== hotelModalAnalyzeSeq) return;
    parsed = expanded;
  } else if (needsRemote && !allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">⏳ กำลังอ่านลิ้งก์ Google Maps...</span>`;
    return;
  }

  if (parsed.placeHint && nameEl && !nameEl.value.trim()) {
    nameEl.value = parsed.placeHint;
  }

  if (parsed.lat !== null && parsed.lng !== null) {
    if (latEl) latEl.value = parsed.lat;
    if (lngEl) lngEl.value = parsed.lng;
    badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ พบพิกัดโรงแรม (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})${parsed.placeHint ? ` • ${escapeHtml(parsed.placeHint)}` : ''}</span>`;
  } else {
    badge.innerHTML = `<span class="text-amber-600">ยังไม่พบพิกัดจากลิ้งก์นี้ — กดปุ่ม "ค้นหาบนแผนที่" เพื่อเลือกจุดบน Google Maps ได้เลยครับ</span>`;
  }
}

function openHotelModal(idx = null) {
  const modal = document.getElementById('hotel-modal');
  if (!modal || !draftTrip) return;

  editingHotelIdx = idx;
  const hotel = idx !== null && draftTrip.hotels[idx] ? draftTrip.hotels[idx] : null;

  const titleEl = document.getElementById('hotel-modal-title');
  if (titleEl) {
    titleEl.textContent = hotel ? 'แก้ไขข้อมูลโรงแรมที่เข้าพัก' : 'เพิ่มโรงแรมที่เข้าพัก';
  }

  const defaultCheckIn =
    hotel?.checkIn ||
    draftTrip.hotels[draftTrip.hotels.length - 1]?.checkOut ||
    document.getElementById('trip-start-date')?.value ||
    todayISO();
  const defaultCheckOut =
    hotel?.checkOut ||
    document.getElementById('trip-end-date')?.value ||
    defaultCheckIn;

  document.getElementById('hotel-modal-name').value = hotel?.name || '';
  document.getElementById('hotel-modal-checkin').value = defaultCheckIn;
  document.getElementById('hotel-modal-checkout').value = defaultCheckOut;
  document.getElementById('hotel-modal-map-url').value = hotel?.mapUrl || '';
  document.getElementById('hotel-modal-lat').value = hotel?.lat ?? '';
  document.getElementById('hotel-modal-lng').value = hotel?.lng ?? '';

  const badge = document.getElementById('hotel-modal-coord-status');
  if (badge) {
    badge.innerHTML =
      hotel?.lat != null && hotel?.lng != null
        ? `<span class="text-emerald-600 font-medium">✓ พิกัดโรงแรม: ${Number(hotel.lat).toFixed(4)}, ${Number(hotel.lng).toFixed(4)}</span>`
        : `<span class="text-slate-400">วางลิ้งก์ Google Maps หรือกดปุ่ม "ค้นหาบนแผนที่" เพื่อปักหมุดพิกัด</span>`;
  }

  modal.classList.remove('hidden');
  refreshIcons();
}

async function handleSaveHotelModal(e) {
  e.preventDefault();
  if (!draftTrip) return;

  const name = document.getElementById('hotel-modal-name').value.trim();
  if (!name) {
    showToast('กรุณากรอกชื่อโรงแรม', 'warning');
    document.getElementById('hotel-modal-name').focus();
    return;
  }

  const checkIn = document.getElementById('hotel-modal-checkin').value || '';
  const checkOut = document.getElementById('hotel-modal-checkout').value || '';
  if (checkIn && checkOut && checkOut < checkIn) {
    alertError('วันเช็กเอาท์อยู่ก่อนวันเช็กอิน', 'กรุณาตรวจสอบวันที่เข้าพักและเช็กเอาท์อีกครั้งครับ');
    return;
  }

  const mapUrl = document.getElementById('hotel-modal-map-url').value.trim();
  const latStr = document.getElementById('hotel-modal-lat').value;
  const lngStr = document.getElementById('hotel-modal-lng').value;

  let lat = latStr !== '' ? parseFloat(latStr) : null;
  let lng = lngStr !== '' ? parseFloat(lngStr) : null;
  if (lat === null && mapUrl) {
    const expanded = await parseOrExpandGoogleMapsLink(mapUrl);
    if (expanded.lat !== null) {
      lat = expanded.lat;
      lng = expanded.lng;
    }
  }

  const nextHotel = {
    id: editingHotelIdx !== null && draftTrip.hotels[editingHotelIdx] ? draftTrip.hotels[editingHotelIdx].id : uid('ht'),
    name,
    checkIn,
    checkOut,
    mapUrl,
    lat,
    lng
  };

  if (editingHotelIdx !== null && draftTrip.hotels[editingHotelIdx]) {
    draftTrip.hotels[editingHotelIdx] = nextHotel;
    showToast('อัปเดตข้อมูลโรงแรมแล้ว!');
  } else {
    draftTrip.hotels.push(nextHotel);
    showToast('เพิ่มโรงแรมเรียบร้อยแล้ว!');
  }

  // Sort hotels chronologically by check-in date for clean display
  draftTrip.hotels.sort((a, b) => (a.checkIn || '9999').localeCompare(b.checkIn || '9999'));

  editingHotelIdx = null;
  document.getElementById('hotel-modal')?.classList.add('hidden');
  renderDraftHotels();
  renderDraftStops();
  updateSaveButtonsSummary();
}

function updateSaveButtonsSummary() {
  if (!draftTrip) return;
  const hCount = (draftTrip.hotels || []).filter((h) => (h.name || '').trim() || (h.mapUrl || '').trim()).length;
  const sCount = (draftTrip.stops || []).length;
  const summary = ` (${hCount} โรงแรม • ${sCount} สถานที่)`;
  const labelTop = document.getElementById('planner-save-summary-top');
  const labelBot = document.getElementById('planner-save-summary-bottom');
  if (labelTop) labelTop.textContent = summary;
  if (labelBot) labelBot.textContent = summary;
}

function updateOptimizeButtonUI() {
  const btn = document.getElementById('planner-optimize-route-btn');
  if (!btn || !draftTrip) return;
  const isOpt = Boolean(draftTrip.isRouteOptimized && Array.isArray(draftTrip.originalStopsBackup));
  if (isOpt) {
    btn.className =
      'px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-md hover:brightness-105 transition';
    btn.innerHTML = `<i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i> กลับไปเรียงตามต้นฉบับเดิม`;
  } else {
    btn.className =
      'px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 bg-gradient-to-r from-indigo-500 to-sky-500 text-white shadow-md hover:brightness-105 transition';
    btn.innerHTML = `<i data-lucide="sparkles" class="w-3.5 h-3.5"></i> จัดเรียงเส้นทางอัตโนมัติ (ใกล้→ไกล)`;
  }
  refreshIcons();
}

function handleToggleOptimizeRoute() {
  if (!draftTrip) return;
  syncHotelsFromDOM();

  // If currently optimized -> restore original order!
  if (draftTrip.isRouteOptimized && Array.isArray(draftTrip.originalStopsBackup)) {
    draftTrip.stops = JSON.parse(JSON.stringify(draftTrip.originalStopsBackup));
    draftTrip.isRouteOptimized = false;
    updateOptimizeButtonUI();
    renderDraftStops();
    showToast('กลับไปเรียงตามลำดับต้นฉบับเดิมแล้ว!', 'info');
    return;
  }

  if ((draftTrip.stops || []).length < 2) {
    alertError('ต้องมีอย่างน้อย 2 สถานที่ในวันเดียวกัน', 'เพิ่มสถานที่พร้อมปักหมุดพิกัดก่อนใช้งานระบบจัดเรียงอัตโนมัติครับ');
    return;
  }

  // Save original order snapshot before optimizing
  draftTrip.originalStopsBackup = JSON.parse(JSON.stringify(draftTrip.stops));

  const homeOrigin = getActiveHomeOrigin();
  const result = optimizeStopsByDistance(draftTrip.stops, draftTrip.hotels, homeOrigin);
  if (result.optimizedDaysCount === 0) {
    draftTrip.originalStopsBackup = null;
    alertError(
      'ยังไม่มีพิกัดเพียงพอสำหรับคำนวณระยะทาง',
      'กรุณาวางลิ้งก์ Google Maps หรือกดปักหมุดสถานที่อย่างน้อย 2 แห่งในวันเดียวกันครับ'
    );
    return;
  }

  draftTrip.stops = result.stops;
  draftTrip.isRouteOptimized = true;
  updateOptimizeButtonUI();
  renderDraftStops();

  const savedMsg =
    result.savedKm >= 0.2
      ? `ลดระยะทางรวมลงได้ประมาณ ${formatDistance(result.savedKm)}!`
      : 'จัดลำดับจากจุดที่ใกล้ที่พักที่สุดไปไกลที่สุดเรียบร้อยแล้ว!';
  const missingNote =
    result.missingCoordsCount > 0
      ? ` (มี ${result.missingCoordsCount} แห่งที่ยังไม่มีพิกัดจึงคงไว้ท้ายวัน)`
      : '';

  showToast(`✨ ${savedMsg}${missingNote} กดปุ่มเดิมอีกครั้งเพื่อกลับไปแบบต้นฉบับ`);
}

function renderDraftHotels() {
  const container = document.getElementById('planner-hotels-list');
  const countBadge = document.getElementById('planner-hotels-count-badge');
  const collapsedHint = document.getElementById('planner-hotels-collapsed-hint');
  if (!container || !draftTrip) return;

  const hotels = draftTrip.hotels || [];
  if (countBadge) countBadge.textContent = `${hotels.length} แห่ง`;
  if (collapsedHint) {
    collapsedHint.textContent =
      hotels.length > 0
        ? hotels.map((h) => h.name || 'โรงแรม').join(' • ')
        : 'แตะเพื่อดูรายการ หรือกดปุ่ม "+ เพิ่มโรงแรม"';
  }
  updateHotelsCollapseUI();

  if (hotels.length === 0) {
    container.innerHTML = `
      <div class="text-center py-4 rounded-2xl bg-white/45 border border-dashed border-slate-300 text-xs text-slate-400">
        ยังไม่ได้เพิ่มโรงแรม กดปุ่ม "+ เพิ่มโรงแรม" ด้านบนเพื่อเพิ่มที่พักพร้อมวันเข้าพักและพิกัด Google Maps
      </div>
    `;
    return;
  }

  container.innerHTML = hotels
    .map(
      (h, idx) => `
      <div class="p-3 rounded-2xl bg-white/80 border border-white flex flex-wrap sm:flex-nowrap items-center justify-between gap-2.5 shadow-sm">
        <div class="min-w-0 flex-1">
          <div class="font-semibold text-sm text-slate-800 truncate">${escapeHtml(h.name || 'โรงแรมที่เข้าพัก')}</div>
          <div class="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
            <span>📅 ${h.checkIn || h.checkOut ? formatDateRange(h.checkIn, h.checkOut) : 'ยังไม่ระบุวันเข้าพัก'}</span>
            ${
              h.lat != null && h.lng != null
                ? `<span class="text-emerald-600 font-medium">• มีพิกัดแล้ว</span>`
                : `<span class="text-amber-500">• ยังไม่มีพิกัด</span>`
            }
          </div>
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <a href="${escapeHtml(buildGoogleMapsDirectionUrl(null, h))}" target="_blank" rel="noopener" title="นำทางไปโรงแรม" class="btn-emerald px-2.5 py-1.5 rounded-xl text-xs inline-flex items-center gap-1">
            <i data-lucide="navigation" class="w-3.5 h-3.5"></i> นำทาง
          </a>
          <button type="button" data-h-edit="${idx}" title="แก้ไขโรงแรม" class="p-1.5 rounded-xl bg-sky-50 text-sky-600 hover:bg-sky-100 transition">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
          </button>
          <button type="button" data-h-del="${idx}" title="ลบโรงแรม" class="p-1.5 rounded-xl bg-rose-50 text-rose-500 hover:bg-rose-100 transition">
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-h-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-h-edit'));
      openHotelModal(idx);
    });
  });

  container.querySelectorAll('[data-h-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const idx = Number(btn.getAttribute('data-h-del'));
      const ok = await confirmDelete('ลบข้อมูลโรงแรมนี้?');
      if (!ok) return;
      draftTrip.hotels.splice(idx, 1);
      renderDraftHotels();
      renderDraftStops();
      updateSaveButtonsSummary();
    });
  });

  refreshIcons();
}

function readStopFromForm() {
  const date = document.getElementById('stop-date').value || document.getElementById('trip-start-date').value || todayISO();
  const time = document.getElementById('stop-time').value || '09:00';
  const departTime = (document.getElementById('stop-depart-time')?.value || '').trim();
  const loc = stopLocationApi ? stopLocationApi.getValues() : { country: '', province: '' };
  const name = document.getElementById('stop-name').value.trim();
  const category = document.getElementById('stop-category').value || 'attraction';
  const mapUrl = document.getElementById('stop-map-url').value.trim();

  // Capture any typed note text not yet clicked with "+ เพิ่มโน้ต"
  const pendingNote = (document.getElementById('stop-note-input')?.value || '').trim();
  const noteItems = [...addStopNoteItems];
  if (pendingNote) noteItems.push(pendingNote);
  const notes = noteItems.join('\n');

  const latStr = document.getElementById('stop-lat').value;
  const lngStr = document.getElementById('stop-lng').value;

  let lat = latStr !== '' ? parseFloat(latStr) : null;
  let lng = lngStr !== '' ? parseFloat(lngStr) : null;
  if (lat === null && mapUrl) {
    const parsed = parseGoogleMapsLink(mapUrl);
    lat = parsed.lat;
    lng = parsed.lng;
  }

  return {
    date,
    time,
    departTime,
    country: loc.country,
    province: loc.province,
    name,
    category,
    mapUrl,
    lat,
    lng,
    noteItems,
    notes
  };
}

function resetStopForm(keepLocation = true) {
  document.getElementById('stop-name').value = '';
  document.getElementById('stop-map-url').value = '';
  const noteInput = document.getElementById('stop-note-input');
  if (noteInput) noteInput.value = '';
  addStopNoteItems = [];
  renderNoteItemsBuilder('stop-notes-list', addStopNoteItems);
  setAppleTimeValue('stop-depart-time', '');
  document.getElementById('stop-lat').value = '';
  document.getElementById('stop-lng').value = '';
  document.getElementById('stop-coord-status').innerHTML =
    `<span class="text-slate-400">วางลิ้งก์ Google Maps เพื่อกรอกชื่อและพิกัดอัตโนมัติ หรือกดปุ่ม "ค้นหาบนแผนที่"</span>`;
  if (!keepLocation && stopLocationApi) {
    stopLocationApi.setValues('ไทย', '');
  }
}

async function handleAddStop(e) {
  e.preventDefault();
  if (!draftTrip) return;

  const formStop = readStopFromForm();
  if (!formStop.name) {
    showToast('กรุณากรอกชื่อสถานที่ที่จะไป', 'warning');
    document.getElementById('stop-name').focus();
    return;
  }

  if (formStop.lat === null && formStop.mapUrl) {
    const expanded = await parseOrExpandGoogleMapsLink(formStop.mapUrl);
    if (expanded.lat !== null) {
      formStop.lat = expanded.lat;
      formStop.lng = expanded.lng;
    }
  }

  draftTrip.stops.push({
    id: uid('st'),
    ...formStop
  });
  expandedPlannerDays.add(formStop.date || 'ยังไม่ระบุวัน');
  showToast('เพิ่มสถานที่ลงในแพลนแล้ว!');

  draftTrip.isRouteOptimized = false;
  draftTrip.originalStopsBackup = null;
  draftTrip.stops = sortStops(draftTrip.stops);

  resetStopForm(true);
  updateOptimizeButtonUI();
  renderDraftStops();
  updateSaveButtonsSummary();
}

/**
 * Open the Edit Stop Popup Modal directly from the Dashboard Route Popup
 * so the user can edit a single stop in place with Save/Cancel without leaving the popup!
 */
export function openQuickEditStopModal(trip, stopId, onSaved = () => {}) {
  if (!trip || !stopId) return;
  const stop = (trip.stops || []).find((s) => s.id === stopId);
  if (!stop) return;
  quickEditContext = {
    trip: JSON.parse(JSON.stringify(trip)),
    onSaved
  };
  openEditStopModal(stop, quickEditContext.trip.startDate);
}

function openEditStopModal(stop, fallbackDate = '') {
  const modal = document.getElementById('stop-edit-modal');
  if (!modal || !stop) return;
  editingStopId = stop.id;

  document.getElementById('edit-stop-date').value = stop.date || fallbackDate || draftTrip?.startDate || todayISO();
  setAppleTimeValue('edit-stop-time', stop.time || '09:00');
  setAppleTimeValue('edit-stop-depart-time', stop.departTime || '');
  if (editStopLocationApi) {
    editStopLocationApi.setValues(stop.country || 'ไทย', stop.province || '');
  }
  document.getElementById('edit-stop-name').value = stop.name || '';
  document.getElementById('edit-stop-category').value = stop.category || 'attraction';
  document.getElementById('edit-stop-map-url').value = stop.mapUrl || '';
  document.getElementById('edit-stop-lat').value = stop.lat ?? '';
  document.getElementById('edit-stop-lng').value = stop.lng ?? '';

  editStopNoteItems = [...getStopNoteItems(stop)];
  const editNoteInput = document.getElementById('edit-stop-note-input');
  if (editNoteInput) editNoteInput.value = '';
  renderNoteItemsBuilder('edit-stop-notes-list', editStopNoteItems);

  const badge = document.getElementById('edit-stop-coord-status');
  if (badge) {
    badge.innerHTML =
      stop.lat != null && stop.lng != null
        ? `<span class="text-emerald-600 font-medium">✓ มีพิกัดแล้ว (${Number(stop.lat).toFixed(4)}, ${Number(stop.lng).toFixed(4)})</span>`
        : `<span class="text-slate-400">วางลิ้งก์ Google Maps หรือกดปุ่ม "ค้นหาบนแผนที่"</span>`;
  }

  modal.classList.remove('hidden');
  refreshIcons();
}

async function handleSaveEditedStop(e) {
  e.preventDefault();
  const targetTrip = quickEditContext ? quickEditContext.trip : draftTrip;
  if (!targetTrip || !editingStopId) return;

  const idx = (targetTrip.stops || []).findIndex((s) => s.id === editingStopId);
  if (idx < 0) return;

  const name = document.getElementById('edit-stop-name').value.trim();
  if (!name) {
    showToast('กรุณากรอกชื่อสถานที่', 'warning');
    document.getElementById('edit-stop-name').focus();
    return;
  }

  const date = document.getElementById('edit-stop-date').value || targetTrip.startDate || todayISO();
  const time = document.getElementById('edit-stop-time').value || '09:00';
  const departTime = (document.getElementById('edit-stop-depart-time')?.value || '').trim();
  const loc = editStopLocationApi ? editStopLocationApi.getValues() : { country: '', province: '' };
  const category = document.getElementById('edit-stop-category').value || 'attraction';
  const mapUrl = document.getElementById('edit-stop-map-url').value.trim();

  const pendingNote = (document.getElementById('edit-stop-note-input')?.value || '').trim();
  const noteItems = [...editStopNoteItems];
  if (pendingNote) noteItems.push(pendingNote);
  const notes = noteItems.join('\n');

  const latStr = document.getElementById('edit-stop-lat').value;
  const lngStr = document.getElementById('edit-stop-lng').value;

  let lat = latStr !== '' ? parseFloat(latStr) : null;
  let lng = lngStr !== '' ? parseFloat(lngStr) : null;

  if (lat === null && mapUrl) {
    const expanded = await parseOrExpandGoogleMapsLink(mapUrl);
    if (expanded.lat !== null) {
      lat = expanded.lat;
      lng = expanded.lng;
    }
  }

  targetTrip.stops[idx] = {
    ...targetTrip.stops[idx],
    date,
    time,
    departTime,
    country: loc.country,
    province: loc.province,
    name,
    category,
    mapUrl,
    lat,
    lng,
    noteItems,
    notes
  };

  targetTrip.isRouteOptimized = false;
  targetTrip.originalStopsBackup = null;
  targetTrip.stops = sortStops(targetTrip.stops);

  editingStopId = null;
  document.getElementById('stop-edit-modal')?.classList.add('hidden');

  if (quickEditContext) {
    const onSaved = quickEditContext.onSaved;
    quickEditContext = null;
    const saved = await saveTrip(targetTrip);
    if (draftTrip && draftTrip.id === saved.id) {
      draftTrip = JSON.parse(JSON.stringify(saved));
      renderDraftStops();
    }
    plannerCallbacks.onDataChanged();
    showToast('บันทึกการแก้ไขสถานที่เรียบร้อยแล้ว!');
    if (typeof onSaved === 'function') onSaved(saved);
    return;
  }

  expandedPlannerDays.add(date || 'ยังไม่ระบุวัน');
  updateOptimizeButtonUI();
  renderDraftStops();
  updateSaveButtonsSummary();
  showToast('อัปเดตรายละเอียดสถานที่เรียบร้อยแล้ว!');
}

async function computeSegmentJobs(jobs) {
  for (const job of jobs) {
    const el = document.getElementById(job.segId)?.querySelector('.seg-est');
    if (!el || el.dataset.loaded === '1') continue;
    el.dataset.loaded = '1';
    const res = await estimateRouteSegment(job.from, job.to);
    if (res) {
      el.innerHTML = `
        <span class="route-pill-dist">📍 ${escapeHtml(res.distanceText)}</span>
        <span class="route-pill-dur">⏱️ ${escapeHtml(res.durationText)}</span>
      `;
    } else {
      el.innerHTML = `<span class="text-slate-400 text-[11px]">• ยังไม่มีพิกัดคำนวณระยะทาง</span>`;
    }
  }
}

async function renderDraftStops() {
  const container = document.getElementById('planner-stops-list');
  if (!container || !draftTrip) return;

  const stops = sortStops(draftTrip.stops || []);
  draftTrip.stops = stops;

  if (stops.length === 0) {
    container.innerHTML = `
      <div class="text-center py-6 rounded-2xl bg-white/45 border border-dashed border-slate-300 text-xs text-slate-400">
        ยังไม่มีสถานที่ในแผน กรอกข้อมูลด้านบนแล้วกด "+ เพิ่มลงแผนเที่ยว" (หรือกด "บันทึกแพลนทริป" ได้เลย)
      </div>
    `;
    return;
  }

  const grouped = new Map();
  stops.forEach((s) => {
    const k = s.date || 'ยังไม่ระบุวัน';
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(s);
  });

  const allDayKeys = Array.from(grouped.keys());
  const allExpanded = allDayKeys.length > 0 && allDayKeys.every((k) => expandedPlannerDays.has(k));

  let html = '';
  const segJobsByDay = new Map();
  const homeOrigin = getActiveHomeOrigin();
  let dayIdx = 0;

  if (homeOrigin) {
    html += `
      <div class="mb-3 px-3 py-2 rounded-2xl bg-white/75 border border-white text-xs text-[#1d1d1f] flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <span class="inline-flex items-center gap-1.5 break-words">
          <span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-semibold text-[10px] shrink-0">วันแรก</span>
          <span>จุดเริ่มต้นการเดินทาง: <strong>🏠 ${escapeHtml(homeOrigin.name)}</strong></span>
        </span>
        <span class="text-[11px] text-[#6e6e73]">ปรับได้ที่หน้าตั้งค่าโปรไฟล์</span>
      </div>
    `;
  }

  // Day-by-day summary toolbar (Expand All / Collapse All)
  html += `
    <div class="mb-2.5 flex items-center justify-between gap-2">
      <span class="text-xs font-medium text-slate-500">แตะเลือกวันเพื่อดูรายการ (${allDayKeys.length} วัน • ${stops.length} สถานที่)</span>
      <button type="button" id="planner-toggle-all-days-btn" class="px-3 py-1 rounded-full bg-white/80 hover:bg-white border border-slate-200/80 text-[11px] font-medium text-sky-700 transition shrink-0">
        ${allExpanded ? 'พับเก็บทั้งหมด' : 'กางดูทั้งหมด'}
      </button>
    </div>
  `;

  for (const [dateKey, dayStops] of grouped.entries()) {
    dayIdx++;
    const dayHotel = getHotelForDate(draftTrip.hotels, dateKey);
    const dayStartLabel =
      dayIdx === 1 && homeOrigin
        ? `🏠 ${homeOrigin.name}`
        : dayHotel
          ? `🏨 ${dayHotel.name}`
          : '';
    const isOpen = expandedPlannerDays.has(dateKey);
    const dayJobs = [];
    segJobsByDay.set(dateKey, dayJobs);

    html += `
      <div class="mb-2.5">
        <button type="button" data-planner-day-toggle="${escapeHtml(dateKey)}" class="day-accordion-header ${isOpen ? 'is-open' : ''} w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-2 text-left">
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="px-2.5 py-0.5 rounded-full bg-sky-100/90 text-sky-800 text-xs font-semibold">วันที่ ${dayIdx} • ${dateKey === 'ยังไม่ระบุวัน' ? dateKey : formatThaiDate(dateKey)}</span>
              <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">${dayStops.length} สถานที่</span>
              ${draftTrip.isRouteOptimized ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px]">✨ เรียงใกล้→ไกล</span>` : ''}
            </div>
            ${dayStartLabel ? `<div class="text-[11px] text-slate-500 mt-1 break-words leading-snug">เริ่มจาก: ${escapeHtml(dayStartLabel)}</div>` : ''}
          </div>
          <i data-lucide="chevron-down" class="w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}"></i>
        </button>

        <div data-planner-day-panel="${escapeHtml(dateKey)}" class="${isOpen ? '' : 'hidden'} mt-2 space-y-2.5 pl-1">
    `;

    dayStops.forEach((stop, i) => {
      const cat = CATEGORY_MAP[stop.category] || CATEGORY_MAP.attraction;
      const prevPt =
        i === 0
          ? dayIdx === 1 && homeOrigin
            ? homeOrigin
            : dayHotel
          : dayStops[i - 1];
      const segId = `edit_seg_${stop.id}`;
      if (prevPt) dayJobs.push({ segId, from: prevPt, to: stop });
      const noteList = getStopNoteItems(stop);
      const stay = computeStayDuration(stop.time, stop.departTime);

      html += `
        <div class="p-3.5 rounded-2xl bg-white/85 border ${editingStopId === stop.id ? 'border-sky-400 ring-2 ring-sky-200' : 'border-white'} shadow-sm">
          ${
            prevPt
              ? `<div id="${segId}" class="mb-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600">
                  <span class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-xl bg-slate-100/90 text-slate-700 font-medium break-words leading-snug">
                    <i data-lucide="${prevPt.isHome ? 'home' : 'arrow-right'}" class="w-3 h-3 text-sky-500 shrink-0"></i>
                    <span>${prevPt.isHome ? '🏠 ' : ''}${escapeHtml(prevPt.name || 'ที่พัก')}</span>
                  </span>
                  <span class="seg-est inline-flex flex-wrap items-center gap-1 text-slate-400">กำลังคำนวณ...</span>
                </div>`
              : ''
          }
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-2.5 min-w-0 flex-1">
              <div class="flex flex-col items-stretch gap-1 shrink-0 min-w-[62px]">
                <div class="px-2 py-1 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white text-center shadow-sm">
                  <div class="text-[9px] leading-none opacity-85">ถึง</div>
                  <div class="text-xs font-semibold tabular-nums leading-tight mt-0.5">${escapeHtml(stop.time || '--:--')}</div>
                </div>
                ${
                  stop.departTime
                    ? `<div class="px-2 py-1 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-800 text-center">
                        <div class="text-[9px] leading-none text-amber-600">ออก</div>
                        <div class="text-xs font-semibold tabular-nums leading-tight mt-0.5">${escapeHtml(stop.departTime)}</div>
                      </div>`
                    : ''
                }
              </div>
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-semibold text-sm text-slate-800 break-words leading-snug">${escapeHtml(stop.name)}</span>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${cat.color}">${cat.label}</span>
                </div>
                ${
                  stay
                    ? `<div class="mt-1">
                        <span class="route-pill-stay">⏳ ${escapeHtml(stay.rangeText)} (${escapeHtml(stay.durationText)})</span>
                      </div>`
                    : ''
                }
                <div class="text-xs text-slate-500 mt-0.5 break-words">
                  ${escapeHtml([stop.country, stop.province].filter(Boolean).join(' › ') || 'ยังไม่ระบุประเทศ/จังหวัด')}
                  ${stop.lat != null ? `<span class="text-emerald-600 ml-1">• มีพิกัด</span>` : `<span class="text-amber-500 ml-1">• ยังไม่มีพิกัด</span>`}
                </div>
                ${
                  noteList.length > 0
                    ? `<ul class="mt-1.5 space-y-0.5 text-xs text-slate-500">
                        ${noteList
                          .map(
                            (n) => `<li class="flex items-start gap-1.5"><span class="w-1 h-1 rounded-full bg-slate-400 mt-1.5 shrink-0"></span><span class="break-words">${escapeHtml(n)}</span></li>`
                          )
                          .join('')}
                      </ul>`
                    : ''
                }
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <a href="${escapeHtml(buildGoogleMapsDirectionUrl(prevPt, stop))}" target="_blank" rel="noopener" title="เปิดนำทาง Google Map" class="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100">
                <i data-lucide="navigation" class="w-3.5 h-3.5"></i>
              </a>
              <button type="button" data-stop-edit="${stop.id}" title="แก้ไขสถานที่นี้" class="p-1.5 rounded-lg bg-sky-50 text-sky-600 hover:bg-sky-100">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" data-stop-del="${stop.id}" title="ลบสถานที่" class="p-1.5 rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-100">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        </div>
      `;
    });

    html += `</div></div>`;
  }

  container.innerHTML = html;

  // Bind Expand All / Collapse All toggle
  container.querySelector('#planner-toggle-all-days-btn')?.addEventListener('click', () => {
    if (allExpanded) {
      expandedPlannerDays.clear();
    } else {
      allDayKeys.forEach((k) => expandedPlannerDays.add(k));
    }
    renderDraftStops();
  });

  // Bind Day Accordion toggles (compute route distances lazily when opened)
  container.querySelectorAll('[data-planner-day-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const dk = btn.getAttribute('data-planner-day-toggle');
      const panel = container.querySelector(`[data-planner-day-panel="${CSS.escape(dk)}"]`);
      const icon = btn.querySelector('[data-lucide="chevron-down"], svg');
      const willOpen = !expandedPlannerDays.has(dk);
      if (willOpen) {
        expandedPlannerDays.add(dk);
        btn.classList.add('is-open');
        panel?.classList.remove('hidden');
        icon?.classList.add('rotate-180');
        const jobs = segJobsByDay.get(dk) || [];
        computeSegmentJobs(jobs);
      } else {
        expandedPlannerDays.delete(dk);
        btn.classList.remove('is-open');
        panel?.classList.add('hidden');
        icon?.classList.remove('rotate-180');
      }
      // Update expand/collapse all button label
      const toggleAllBtn = container.querySelector('#planner-toggle-all-days-btn');
      if (toggleAllBtn) {
        const nowAllOpen = allDayKeys.every((k) => expandedPlannerDays.has(k));
        toggleAllBtn.textContent = nowAllOpen ? 'พับเก็บทั้งหมด' : 'กางดูทั้งหมด';
      }
    });
  });

  container.querySelectorAll('[data-stop-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-stop-edit');
      const stop = draftTrip.stops.find((s) => s.id === id);
      if (stop) {
        quickEditContext = null;
        openEditStopModal(stop);
      }
    });
  });

  container.querySelectorAll('[data-stop-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-stop-del');
      const ok = await confirmDelete('ลบสถานที่นี้ออกจากแพลน?');
      if (!ok) return;
      draftTrip.stops = draftTrip.stops.filter((s) => s.id !== id);
      if (editingStopId === id) {
        editingStopId = null;
        document.getElementById('stop-edit-modal')?.classList.add('hidden');
      }
      draftTrip.isRouteOptimized = false;
      draftTrip.originalStopsBackup = null;
      updateOptimizeButtonUI();
      renderDraftStops();
      updateSaveButtonsSummary();
      showToast('ลบสถานที่ออกจากแพลนแล้ว');
    });
  });

  refreshIcons();

  // Compute route distances for currently expanded days
  for (const dk of expandedPlannerDays) {
    const jobs = segJobsByDay.get(dk);
    if (jobs && jobs.length > 0) {
      computeSegmentJobs(jobs);
    }
  }
}

function renderDraftChecklist() {
  const listEl = document.getElementById('planner-checklist-items');
  const barEl = document.getElementById('planner-checklist-bar');
  const pctEl = document.getElementById('planner-checklist-pct');
  if (!listEl || !draftTrip) return;

  const items = draftTrip.checklist || [];
  const doneCount = items.filter((i) => i.done).length;
  const pct = items.length ? Math.round((doneCount / items.length) * 100) : 0;

  if (barEl) barEl.style.width = `${pct}%`;
  if (pctEl) pctEl.textContent = `${doneCount}/${items.length} (${pct}%)`;

  if (items.length === 0) {
    listEl.innerHTML = `<div class="text-xs text-slate-400 text-center py-3">ยังไม่มีรายการเตรียมของ</div>`;
    return;
  }

  listEl.innerHTML = items
    .map(
      (item, idx) => `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/70 border border-white">
        <label class="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0">
          <input type="checkbox" data-ck-toggle="${idx}" ${item.done ? 'checked' : ''} class="w-4 h-4 rounded accent-sky-500">
          <span class="text-sm ${item.done ? 'line-through text-slate-400' : 'text-slate-700'} truncate">${escapeHtml(item.text)}</span>
        </label>
        <button type="button" data-ck-del="${idx}" class="p-1 text-slate-400 hover:text-rose-500">
          <i data-lucide="x" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('[data-ck-toggle]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const idx = Number(cb.getAttribute('data-ck-toggle'));
      draftTrip.checklist[idx].done = cb.checked;
      renderDraftChecklist();
    });
  });

  listEl.querySelectorAll('[data-ck-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-ck-del'));
      draftTrip.checklist.splice(idx, 1);
      renderDraftChecklist();
    });
  });

  refreshIcons();
}

async function handleSaveTrip() {
  if (!draftTrip) return;

  // 1. Sync latest Hotel inputs directly from DOM so nothing typed/pasted is ever missed!
  syncHotelsFromDOM();

  // 2. Auto-capture any pending new stop typed in the Add Stop form even if the user didn't click "+ เพิ่มลงแผนเที่ยว" first!
  const pendingStop = readStopFromForm();
  if (pendingStop.name) {
    if (pendingStop.lat === null && pendingStop.mapUrl) {
      const expanded = await parseOrExpandGoogleMapsLink(pendingStop.mapUrl);
      if (expanded.lat !== null) {
        pendingStop.lat = expanded.lat;
        pendingStop.lng = expanded.lng;
      }
    }
    draftTrip.stops.push({ id: uid('st'), ...pendingStop });
    resetStopForm(true);
  }

  // 3. Auto-capture any pending checklist item typed without pressing Enter
  const pendingCk = document.getElementById('planner-checklist-input')?.value.trim();
  if (pendingCk) {
    draftTrip.checklist.push({ id: uid('ck'), text: pendingCk, done: false });
    document.getElementById('planner-checklist-input').value = '';
  }

  const title = document.getElementById('trip-title').value.trim();
  const startDate = document.getElementById('trip-start-date').value;
  const endDate = document.getElementById('trip-end-date').value || startDate;
  const status = document.getElementById('trip-status').value;
  const budget = document.getElementById('trip-budget').value.trim();
  const notes = document.getElementById('trip-notes').value.trim();

  if (!title) {
    alertError('กรุณากรอกชื่อทริป', 'ระบุชื่อทริปหลักก่อนบันทึกแผนการเดินทางครับ');
    document.getElementById('trip-title').focus();
    return;
  }

  // Keep any hotel that has a name OR a Google Maps URL
  const cleanedHotels = (draftTrip.hotels || [])
    .filter((h) => (h.name && h.name.trim()) || (h.mapUrl && h.mapUrl.trim()))
    .map((h) => ({
      ...h,
      name: (h.name || '').trim() || 'โรงแรมที่เข้าพัก'
    }));

  draftTrip.title = title;
  draftTrip.startDate = startDate;
  draftTrip.endDate = endDate;
  draftTrip.status = status;
  draftTrip.budget = budget;
  draftTrip.notes = notes;
  draftTrip.hotels = cleanedHotels;
  draftTrip.stops = sortStops(draftTrip.stops || []);

  const saved = await saveTrip(draftTrip);
  draftTrip = null;
  editingStopId = null;
  renderPlanner();
  plannerCallbacks.onDataChanged();

  alertSuccess(
    'บันทึกแพลนเที่ยวเรียบร้อยแล้ว!',
    `บันทึก "${saved.title}" (${saved.hotels.length} โรงแรม • ${saved.stops.length} สถานที่) และอัปเดตหน้าหลักให้แล้วครับ`
  );
}
