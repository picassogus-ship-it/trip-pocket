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
  buildDriveFolderPath,
  refreshIcons,
  alertSuccess,
  alertError,
  confirmDelete,
  confirmAction,
  showToast
} from './utils.js';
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

  // Add hotel button
  document.getElementById('planner-add-hotel-btn')?.addEventListener('click', () => {
    if (!draftTrip) return;
    syncHotelsFromDOM();
    draftTrip.hotels.push({
      id: uid('ht'),
      name: '',
      checkIn: document.getElementById('trip-start-date')?.value || '',
      checkOut: document.getElementById('trip-end-date')?.value || '',
      mapUrl: '',
      lat: null,
      lng: null
    });
    renderDraftHotels();
    updateSaveButtonsSummary();
  });

  // Add new stop form submit (strictly for adding new stops)
  document.getElementById('planner-add-stop-form')?.addEventListener('submit', handleAddStop);

  // Edit Stop Popup Modal controls
  const closeEditStopModal = () => {
    editingStopId = null;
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

  renderDraftHotels();
  renderDraftStops();
  renderDraftChecklist();
  updateOptimizeButtonUI();
  updateSaveButtonsSummary();
}

function syncHotelsFromDOM() {
  const container = document.getElementById('planner-hotels-list');
  if (!container || !draftTrip) return;
  container.querySelectorAll('[data-hotel-idx]').forEach((row) => {
    const idx = Number(row.getAttribute('data-hotel-idx'));
    if (!draftTrip.hotels[idx]) return;
    row.querySelectorAll('[data-h-field]').forEach((inp) => {
      const field = inp.getAttribute('data-h-field');
      draftTrip.hotels[idx][field] = inp.value.trim();
    });
    const mapUrl = draftTrip.hotels[idx].mapUrl;
    if (mapUrl && (draftTrip.hotels[idx].lat == null || draftTrip.hotels[idx].lng == null)) {
      const parsed = parseGoogleMapsLink(mapUrl);
      if (parsed.lat !== null) {
        draftTrip.hotels[idx].lat = parsed.lat;
        draftTrip.hotels[idx].lng = parsed.lng;
      }
      if (!draftTrip.hotels[idx].name && parsed.placeHint) {
        draftTrip.hotels[idx].name = parsed.placeHint;
      }
    }
  });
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
  if (!container || !draftTrip) return;

  if (draftTrip.hotels.length === 0) {
    container.innerHTML = `
      <div class="text-center py-4 rounded-2xl bg-white/45 border border-dashed border-slate-300 text-xs text-slate-400">
        ยังไม่ได้เพิ่มโรงแรม กดปุ่ม "+ เพิ่มโรงแรม" เพื่อเก็บข้อมูลที่พักพร้อมนำทาง Google Map (ใช้เป็นจุดเริ่มจัดเรียงเส้นทางอัตโนมัติด้วย!)
      </div>
    `;
    return;
  }

  container.innerHTML = draftTrip.hotels
    .map(
      (h, idx) => `
      <div class="p-3.5 rounded-2xl bg-white/75 border border-white space-y-2.5 shadow-sm" data-hotel-idx="${idx}">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label class="text-[11px] font-medium text-slate-500">ชื่อโรงแรม / ที่พัก</label>
            <input type="text" data-h-field="name" value="${escapeHtml(h.name)}" placeholder="เช่น รีสอร์ทจันทบุรี, Cross Hotel Osaka" class="glass-input w-full mt-0.5 px-3 py-2 rounded-xl text-sm">
          </div>
          <div class="grid grid-cols-2 gap-2">
            <div>
              <label class="text-[11px] font-medium text-slate-500">เช็กอิน</label>
              <input type="date" data-h-field="checkIn" value="${escapeHtml(h.checkIn || '')}" class="glass-input w-full mt-0.5 px-2.5 py-2 rounded-xl text-xs">
            </div>
            <div>
              <label class="text-[11px] font-medium text-slate-500">เช็กเอาท์</label>
              <input type="date" data-h-field="checkOut" value="${escapeHtml(h.checkOut || '')}" class="glass-input w-full mt-0.5 px-2.5 py-2 rounded-xl text-xs">
            </div>
          </div>
        </div>
        <div class="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center">
          <input type="text" data-h-field="mapUrl" value="${escapeHtml(h.mapUrl || '')}" placeholder="วางลิ้งก์ Google Maps ของโรงแรม (กรอกชื่อและพิกัดอัตโนมัติ)" class="glass-input flex-1 px-3 py-2 rounded-xl text-xs">
          <div class="flex items-center gap-1.5">
            <button type="button" data-h-pin="${idx}" class="btn-glass px-3 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
              <i data-lucide="map-pinned" class="w-3.5 h-3.5 text-sky-600"></i> ค้นหาบนแผนที่
            </button>
            <a data-h-nav="${idx}" href="${escapeHtml(buildGoogleMapsDirectionUrl(null, h))}" target="_blank" rel="noopener" class="btn-emerald px-2.5 py-2 rounded-xl text-xs inline-flex items-center gap-1">
              <i data-lucide="navigation" class="w-3.5 h-3.5"></i> นำทาง
            </a>
            <button type="button" data-h-del="${idx}" class="p-2 rounded-xl bg-rose-50 text-rose-500 hover:bg-rose-100">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
        <div data-h-coord="${idx}" class="text-[11px] ${h.lat != null && h.lng != null ? 'text-emerald-600' : 'text-slate-400'}">
          ${h.lat != null && h.lng != null ? `✓ พิกัดโรงแรม: ${Number(h.lat).toFixed(4)}, ${Number(h.lng).toFixed(4)} (ใช้เป็นจุดเริ่มเส้นทางอัตโนมัติ)` : 'วางลิ้งก์ Google Maps เพื่อกรอกชื่อโรงแรมอัตโนมัติ หรือกดปุ่ม "ค้นหาบนแผนที่"'}
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-hotel-idx]').forEach((row) => {
    const idx = Number(row.getAttribute('data-hotel-idx'));
    let hotelUrlTimer = null;
    let hotelReqSeq = 0;

    row.querySelectorAll('[data-h-field]').forEach((inp) => {
      const syncField = async (expandRemote = false) => {
        const field = inp.getAttribute('data-h-field');
        if (!draftTrip.hotels[idx]) return;
        draftTrip.hotels[idx][field] = inp.value;

        if (field === 'mapUrl') {
          const rawVal = inp.value.trim();
          const coordEl = row.querySelector(`[data-h-coord="${idx}"]`);
          if (!rawVal) {
            draftTrip.hotels[idx].lat = null;
            draftTrip.hotels[idx].lng = null;
            if (coordEl) {
              coordEl.className = 'text-[11px] text-slate-400';
              coordEl.textContent = 'วางลิ้งก์ Google Maps เพื่อกรอกชื่อโรงแรมอัตโนมัติ หรือกดปุ่ม "ค้นหาบนแผนที่"';
            }
            updateSaveButtonsSummary();
            return;
          }

          const seq = ++hotelReqSeq;
          let parsed = parseGoogleMapsLink(rawVal);

          if (parsed.placeHint) {
            draftTrip.hotels[idx].name = parsed.placeHint;
            const nameInp = row.querySelector('[data-h-field="name"]');
            if (nameInp) nameInp.value = parsed.placeHint;
          }

          const needsRemote =
            parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

          if (needsRemote && expandRemote) {
            if (coordEl) {
              coordEl.className = 'text-[11px] text-sky-600';
              coordEl.textContent = '⏳ กำลังดึงชื่อโรงแรมและพิกัดจาก Google Maps...';
            }
            parsed = await parseOrExpandGoogleMapsLink(rawVal);
            if (seq !== hotelReqSeq || !draftTrip.hotels[idx]) return;
          } else if (needsRemote && !expandRemote) {
            if (coordEl) {
              coordEl.className = 'text-[11px] text-sky-600';
              coordEl.textContent = '⏳ กำลังอ่านลิ้งก์ Google Maps...';
            }
            updateSaveButtonsSummary();
            return;
          }

          if (parsed.placeHint) {
            draftTrip.hotels[idx].name = parsed.placeHint;
            const nameInp = row.querySelector('[data-h-field="name"]');
            if (nameInp) nameInp.value = parsed.placeHint;
          }

          if (parsed.lat !== null && parsed.lng !== null) {
            draftTrip.hotels[idx].lat = parsed.lat;
            draftTrip.hotels[idx].lng = parsed.lng;
            if (coordEl) {
              coordEl.className = 'text-[11px] text-emerald-600 font-medium';
              coordEl.textContent = `✓ พบพิกัดโรงแรม (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})${parsed.placeHint ? ` • กรอกชื่อ "${parsed.placeHint}" ให้อัตโนมัติแล้ว` : ''}`;
            }
          } else if (coordEl) {
            coordEl.className = 'text-[11px] text-amber-600';
            coordEl.textContent = 'ยังไม่พบพิกัดจากลิ้งก์นี้ — กดปุ่ม "ค้นหาบนแผนที่" เพื่อเลือกจุดบน Google Map ได้เลยครับ';
          }

          const navLink = row.querySelector(`[data-h-nav="${idx}"]`);
          if (navLink) navLink.href = buildGoogleMapsDirectionUrl(null, draftTrip.hotels[idx]);
        }
        updateSaveButtonsSummary();
      };

      inp.addEventListener('input', () => {
        syncField(false);
        if (inp.getAttribute('data-h-field') === 'mapUrl') {
          clearTimeout(hotelUrlTimer);
          hotelUrlTimer = setTimeout(() => syncField(true), 320);
        }
      });
      inp.addEventListener('change', () => syncField(true));
      inp.addEventListener('blur', () => syncField(true));
    });

    row.querySelector(`[data-h-pin="${idx}"]`)?.addEventListener('click', () => {
      syncHotelsFromDOM();
      const h = draftTrip.hotels[idx];
      openMapPicker({
        lat: h.lat,
        lng: h.lng,
        initialQuery: h.name || '',
        title: `ค้นหาโรงแรมบนแผนที่: ${h.name || 'ที่พัก'}`,
        onConfirm: ({ lat, lng, mapUrl, placeName }) => {
          h.lat = lat;
          h.lng = lng;
          if (mapUrl) h.mapUrl = mapUrl;
          if (placeName) h.name = placeName;
          renderDraftHotels();
          updateSaveButtonsSummary();
        }
      });
    });

    row.querySelector(`[data-h-del="${idx}"]`)?.addEventListener('click', async () => {
      const ok = await confirmDelete('ลบข้อมูลโรงแรมนี้?');
      if (!ok) return;
      syncHotelsFromDOM();
      draftTrip.hotels.splice(idx, 1);
      renderDraftHotels();
      updateSaveButtonsSummary();
    });
  });

  refreshIcons();
}

function readStopFromForm() {
  const date = document.getElementById('stop-date').value || document.getElementById('trip-start-date').value || todayISO();
  const time = document.getElementById('stop-time').value || '09:00';
  const loc = stopLocationApi ? stopLocationApi.getValues() : { country: '', province: '' };
  const name = document.getElementById('stop-name').value.trim();
  const category = document.getElementById('stop-category').value || 'attraction';
  const mapUrl = document.getElementById('stop-map-url').value.trim();
  const notes = document.getElementById('stop-notes').value.trim();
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
    country: loc.country,
    province: loc.province,
    name,
    category,
    mapUrl,
    lat,
    lng,
    notes
  };
}

function resetStopForm(keepLocation = true) {
  document.getElementById('stop-name').value = '';
  document.getElementById('stop-map-url').value = '';
  document.getElementById('stop-notes').value = '';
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
  showToast('เพิ่มสถานที่ลงในแพลนแล้ว!');

  draftTrip.isRouteOptimized = false;
  draftTrip.originalStopsBackup = null;
  draftTrip.stops = sortStops(draftTrip.stops);

  resetStopForm(true);
  updateOptimizeButtonUI();
  renderDraftStops();
  updateSaveButtonsSummary();
}

function openEditStopModal(stop) {
  const modal = document.getElementById('stop-edit-modal');
  if (!modal || !stop) return;
  editingStopId = stop.id;

  document.getElementById('edit-stop-date').value = stop.date || draftTrip?.startDate || todayISO();
  document.getElementById('edit-stop-time').value = stop.time || '09:00';
  if (editStopLocationApi) {
    editStopLocationApi.setValues(stop.country || 'ไทย', stop.province || '');
  }
  document.getElementById('edit-stop-name').value = stop.name || '';
  document.getElementById('edit-stop-category').value = stop.category || 'attraction';
  document.getElementById('edit-stop-map-url').value = stop.mapUrl || '';
  document.getElementById('edit-stop-lat').value = stop.lat ?? '';
  document.getElementById('edit-stop-lng').value = stop.lng ?? '';
  document.getElementById('edit-stop-notes').value = stop.notes || '';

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
  if (!draftTrip || !editingStopId) return;

  const idx = draftTrip.stops.findIndex((s) => s.id === editingStopId);
  if (idx < 0) return;

  const name = document.getElementById('edit-stop-name').value.trim();
  if (!name) {
    showToast('กรุณากรอกชื่อสถานที่', 'warning');
    document.getElementById('edit-stop-name').focus();
    return;
  }

  const date = document.getElementById('edit-stop-date').value || draftTrip.startDate || todayISO();
  const time = document.getElementById('edit-stop-time').value || '09:00';
  const loc = editStopLocationApi ? editStopLocationApi.getValues() : { country: '', province: '' };
  const category = document.getElementById('edit-stop-category').value || 'attraction';
  const mapUrl = document.getElementById('edit-stop-map-url').value.trim();
  const notes = document.getElementById('edit-stop-notes').value.trim();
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

  draftTrip.stops[idx] = {
    ...draftTrip.stops[idx],
    date,
    time,
    country: loc.country,
    province: loc.province,
    name,
    category,
    mapUrl,
    lat,
    lng,
    notes
  };

  editingStopId = null;
  document.getElementById('stop-edit-modal')?.classList.add('hidden');

  draftTrip.isRouteOptimized = false;
  draftTrip.originalStopsBackup = null;
  draftTrip.stops = sortStops(draftTrip.stops);

  updateOptimizeButtonUI();
  renderDraftStops();
  updateSaveButtonsSummary();
  showToast('อัปเดตรายละเอียดสถานที่เรียบร้อยแล้ว!');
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

  let html = '';
  const segJobs = [];
  const homeOrigin = getActiveHomeOrigin();
  let dayIdx = 0;

  if (homeOrigin) {
    html += `
      <div class="mb-3 px-3 py-2 rounded-2xl bg-white/75 border border-white text-xs text-[#1d1d1f] flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <span class="inline-flex items-center gap-1.5">
          <span class="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-semibold text-[10px]">วันแรก</span>
          <span>จุดเริ่มต้นการเดินทาง: <strong>🏠 ${escapeHtml(homeOrigin.name)}</strong></span>
        </span>
        <span class="text-[11px] text-[#6e6e73]">ปรับได้ที่หน้าตั้งค่าโปรไฟล์</span>
      </div>
    `;
  }

  for (const [dateKey, dayStops] of grouped.entries()) {
    dayIdx++;
    const dayHotel = getHotelForDate(draftTrip.hotels, dateKey);
    html += `
      <div class="mb-4">
        <div class="text-xs font-semibold text-sky-700 mb-2 flex items-center gap-2">
          <span class="px-2.5 py-1 rounded-full bg-sky-100/90">วันที่ ${dayIdx} • ${dateKey === 'ยังไม่ระบุวัน' ? dateKey : formatThaiDate(dateKey)}</span>
          ${draftTrip.isRouteOptimized ? `<span class="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[10px]">✨ เรียงระยะทางใกล้→ไกลแล้ว</span>` : ''}
        </div>
        <div class="space-y-2.5">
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
      if (prevPt) segJobs.push({ segId, from: prevPt, to: stop });

      html += `
        <div class="p-3.5 rounded-2xl bg-white/80 border ${editingStopId === stop.id ? 'border-sky-400 ring-2 ring-sky-200' : 'border-white'} shadow-sm">
          ${
            prevPt
              ? `<div id="${segId}" class="text-[11px] text-sky-700 bg-sky-50/80 px-2.5 py-1 rounded-lg mb-2 inline-flex flex-wrap items-center gap-1">
                  <i data-lucide="${prevPt.isHome ? 'home' : 'arrow-right'}" class="w-3 h-3"></i>
                  <span>จาก ${prevPt.isHome ? '🏠 ' : ''}${escapeHtml(prevPt.name || 'ที่พัก')}</span>
                  <span class="seg-est font-medium text-indigo-600">• กำลังคำนวณ...</span>
                </div>`
              : ''
          }
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-start gap-3 min-w-0">
              <div class="px-2.5 py-1.5 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white text-xs font-semibold shrink-0">
                ${escapeHtml(stop.time || '--:--')}
              </div>
              <div class="min-w-0">
                <div class="flex flex-wrap items-center gap-1.5">
                  <span class="font-semibold text-sm text-slate-800">${escapeHtml(stop.name)}</span>
                  <span class="px-2 py-0.5 rounded-full text-[10px] font-medium ${cat.color}">${cat.label}</span>
                </div>
                <div class="text-xs text-slate-500 mt-0.5">
                  ${escapeHtml([stop.country, stop.province].filter(Boolean).join(' › ') || 'ยังไม่ระบุประเทศ/จังหวัด')}
                  ${stop.lat != null ? `<span class="text-emerald-600 ml-1">• มีพิกัด</span>` : `<span class="text-amber-500 ml-1">• ยังไม่มีพิกัด</span>`}
                </div>
                ${stop.notes ? `<div class="text-xs text-slate-400 mt-0.5">${escapeHtml(stop.notes)}</div>` : ''}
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

  container.querySelectorAll('[data-stop-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-stop-edit');
      const stop = draftTrip.stops.find((s) => s.id === id);
      if (stop) openEditStopModal(stop);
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

  for (const job of segJobs) {
    const el = document.getElementById(job.segId)?.querySelector('.seg-est');
    if (!el) continue;
    const res = await estimateRouteSegment(job.from, job.to);
    if (res) {
      el.textContent = `• ${res.distanceText} (${res.durationText})`;
    } else {
      el.textContent = `• ยังไม่มีพิกัดสำหรับคำนวณระยะทาง`;
      el.classList.remove('text-indigo-600');
      el.classList.add('text-slate-400');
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
