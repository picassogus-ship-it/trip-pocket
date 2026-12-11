// Trip Pocket — Page 3: Trip Planner (Trips List, Hotels + Direct Map, Day/Time Itinerary, Google Maps Analyzer, Packing Checklist)

import {
  state,
  saveTrip,
  deleteTrip,
  saveMemory,
  sortStops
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
  buildGoogleMapsDirectionUrl,
  buildGoogleMapsPlaceUrl,
  estimateRouteSegment,
  openMapPicker
} from './maps.js';
import { resolveShortMapLinkViaScript, getCloudConfig } from './cloud.js';
import { openUpcomingTripPopup } from './ui-dashboard.js';

let plannerCallbacks = {
  onDataChanged: () => {}
};

// Active draft trip being edited
let draftTrip = null;

const CATEGORY_MAP = {
  attraction: { label: 'ที่เที่ยว', icon: 'landmark', color: 'bg-sky-100 text-sky-700' },
  food: { label: 'ร้านอาหาร', icon: 'utensils', color: 'bg-amber-100 text-amber-700' },
  cafe: { label: 'คาเฟ่', icon: 'coffee', color: 'bg-orange-100 text-orange-700' },
  shopping: { label: 'ช้อปปิ้ง', icon: 'shopping-bag', color: 'bg-pink-100 text-pink-700' },
  transport: { label: 'การเดินทาง', icon: 'train-front', color: 'bg-indigo-100 text-indigo-700' }
};

export function initPlanner(callbacks) {
  plannerCallbacks = { ...plannerCallbacks, ...callbacks };

  // Create new trip button
  document.getElementById('planner-new-trip-btn')?.addEventListener('click', () => {
    openTripEditor(null);
  });

  // Back to trips list button
  document.getElementById('planner-back-list-btn')?.addEventListener('click', () => {
    draftTrip = null;
    renderPlanner();
  });

  // Save trip button
  document.getElementById('planner-save-trip-btn')?.addEventListener('click', handleSaveTrip);

  // Add hotel button
  document.getElementById('planner-add-hotel-btn')?.addEventListener('click', () => {
    if (!draftTrip) return;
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
  });

  // Add stop form submit
  document.getElementById('planner-add-stop-form')?.addEventListener('submit', handleAddStop);

  // Live Google Maps link analyzer on Stop input
  const stopMapInput = document.getElementById('stop-map-url');
  stopMapInput?.addEventListener('input', () => analyzeStopLinkUI(false));
  stopMapInput?.addEventListener('blur', () => analyzeStopLinkUI(true));

  // Pin picker for new stop
  document.getElementById('stop-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('stop-lat');
    const lngEl = document.getElementById('stop-lng');
    openMapPicker({
      lat: latEl.value ? parseFloat(latEl.value) : null,
      lng: lngEl.value ? parseFloat(lngEl.value) : null,
      title: 'ปักหมุดพิกัดสถานที่ท่องเที่ยว',
      onConfirm: ({ lat, lng }) => {
        latEl.value = lat;
        lngEl.value = lng;
        const badge = document.getElementById('stop-coord-status');
        if (badge) {
          badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ ปักหมุดแล้ว (${lat.toFixed(4)}, ${lng.toFixed(4)})</span>`;
        }
        if (!stopMapInput.value.trim()) {
          stopMapInput.value = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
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
    badge.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Map เพื่อวิเคราะห์พิกัดอัตโนมัติ</span>`;
    return;
  }

  let parsed = parseGoogleMapsLink(url);

  // If short link (maps.app.goo.gl) and Google Apps Script is connected, resolve full URL
  if (parsed.isShortLink && parsed.lat === null && allowRemoteResolve) {
    badge.innerHTML = `<span class="text-sky-600">กำลังวิเคราะห์ลิ้งก์สั้น Google Map...</span>`;
    const expanded = await resolveShortMapLinkViaScript(url);
    if (expanded) {
      parsed = parseGoogleMapsLink(expanded);
    }
  }

  if (parsed.lat !== null && parsed.lng !== null) {
    latEl.value = parsed.lat;
    lngEl.value = parsed.lng;
    badge.innerHTML = `<span class="text-emerald-600 font-medium">✓ วิเคราะห์พิกัดสำเร็จ (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)}) — พร้อมคำนวณระยะทาง!</span>`;
    if (parsed.placeHint && !nameEl.value.trim()) {
      nameEl.value = parsed.placeHint;
    }
  } else if (parsed.isShortLink) {
    badge.innerHTML = `<span class="text-amber-600">ลิ้งก์สั้น (maps.app.goo.gl) — กดปุ่ม "ปักหมุดแผนที่" เพื่อคำนวณระยะทางแม่นยำขึ้น (ปุ่มนำทางยังคงใช้งานได้ปกติ)</span>`;
  } else {
    badge.innerHTML = `<span class="text-slate-500">เก็บลิ้งก์ไว้แล้ว • กดปุ่ม "ปักหมุดแผนที่" หากต้องการให้คำนวณระยะทาง</span>`;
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
  if (tripId) {
    const found = state.trips.find((t) => t.id === tripId);
    if (found) {
      draftTrip = JSON.parse(JSON.stringify(found));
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

  // Default new stop date to trip start date
  const stopDateEl = document.getElementById('stop-date');
  if (stopDateEl && !stopDateEl.value) {
    stopDateEl.value = draftTrip.startDate || todayISO();
  }

  renderDraftHotels();
  renderDraftStops();
  renderDraftChecklist();
}

function renderDraftHotels() {
  const container = document.getElementById('planner-hotels-list');
  if (!container || !draftTrip) return;

  if (draftTrip.hotels.length === 0) {
    container.innerHTML = `
      <div class="text-center py-4 rounded-2xl bg-white/45 border border-dashed border-slate-300 text-xs text-slate-400">
        ยังไม่ได้เพิ่มโรงแรม กดปุ่ม "+ เพิ่มโรงแรม" เพื่อเก็บข้อมูลที่พักพร้อมนำทาง Google Map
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
            <input type="text" data-h-field="name" value="${escapeHtml(h.name)}" placeholder="เช่น Cross Hotel Osaka" class="glass-input w-full mt-0.5 px-3 py-2 rounded-xl text-sm">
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
          <input type="text" data-h-field="mapUrl" value="${escapeHtml(h.mapUrl || '')}" placeholder="วางลิ้งก์ Google Map ของโรงแรม" class="glass-input flex-1 px-3 py-2 rounded-xl text-xs">
          <div class="flex items-center gap-1.5">
            <button type="button" data-h-pin="${idx}" class="btn-glass px-2.5 py-2 rounded-xl text-xs inline-flex items-center gap-1">
              <i data-lucide="map-pin" class="w-3.5 h-3.5 text-sky-600"></i> ปักหมุด
            </button>
            <a href="${escapeHtml(buildGoogleMapsDirectionUrl(null, h))}" target="_blank" rel="noopener" class="btn-emerald px-2.5 py-2 rounded-xl text-xs inline-flex items-center gap-1">
              <i data-lucide="navigation" class="w-3.5 h-3.5"></i> นำทาง
            </a>
            <button type="button" data-h-del="${idx}" class="p-2 rounded-xl bg-rose-50 text-rose-500 hover:bg-rose-100">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>
        ${h.lat != null && h.lng != null ? `<div class="text-[11px] text-emerald-600">✓ พิกัดโรงแรม: ${Number(h.lat).toFixed(4)}, ${Number(h.lng).toFixed(4)}</div>` : ''}
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-hotel-idx]').forEach((row) => {
    const idx = Number(row.getAttribute('data-hotel-idx'));
    row.querySelectorAll('[data-h-field]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const field = inp.getAttribute('data-h-field');
        draftTrip.hotels[idx][field] = inp.value;
        if (field === 'mapUrl') {
          const parsed = parseGoogleMapsLink(inp.value);
          if (parsed.lat !== null) {
            draftTrip.hotels[idx].lat = parsed.lat;
            draftTrip.hotels[idx].lng = parsed.lng;
          }
        }
      });
    });

    row.querySelector(`[data-h-pin="${idx}"]`)?.addEventListener('click', () => {
      const h = draftTrip.hotels[idx];
      openMapPicker({
        lat: h.lat,
        lng: h.lng,
        title: `ปักหมุดโรงแรม: ${h.name || 'ที่พัก'}`,
        onConfirm: ({ lat, lng }) => {
          h.lat = lat;
          h.lng = lng;
          if (!h.mapUrl) {
            h.mapUrl = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
          }
          renderDraftHotels();
        }
      });
    });

    row.querySelector(`[data-h-del="${idx}"]`)?.addEventListener('click', async () => {
      const ok = await confirmDelete('ลบข้อมูลโรงแรมนี้?');
      if (!ok) return;
      draftTrip.hotels.splice(idx, 1);
      renderDraftHotels();
    });
  });

  refreshIcons();
}

function handleAddStop(e) {
  e.preventDefault();
  if (!draftTrip) return;

  const date = document.getElementById('stop-date').value || document.getElementById('trip-start-date').value || todayISO();
  const time = document.getElementById('stop-time').value || '09:00';
  const country = document.getElementById('stop-country').value.trim();
  const province = document.getElementById('stop-province').value.trim();
  const name = document.getElementById('stop-name').value.trim();
  const category = document.getElementById('stop-category').value || 'attraction';
  const mapUrl = document.getElementById('stop-map-url').value.trim();
  const notes = document.getElementById('stop-notes').value.trim();
  const latStr = document.getElementById('stop-lat').value;
  const lngStr = document.getElementById('stop-lng').value;

  if (!name) {
    showToast('กรุณากรอกชื่อสถานที่ที่จะไป', 'warning');
    document.getElementById('stop-name').focus();
    return;
  }

  let lat = latStr !== '' ? parseFloat(latStr) : null;
  let lng = lngStr !== '' ? parseFloat(lngStr) : null;
  if (lat === null && mapUrl) {
    const parsed = parseGoogleMapsLink(mapUrl);
    lat = parsed.lat;
    lng = parsed.lng;
  }

  draftTrip.stops.push({
    id: uid('st'),
    date,
    time,
    country,
    province,
    name,
    category,
    mapUrl,
    lat,
    lng,
    notes
  });

  draftTrip.stops = sortStops(draftTrip.stops);

  // Reset only place-specific fields (keep date, country, province for fast sequential entry!)
  document.getElementById('stop-name').value = '';
  document.getElementById('stop-map-url').value = '';
  document.getElementById('stop-notes').value = '';
  document.getElementById('stop-lat').value = '';
  document.getElementById('stop-lng').value = '';
  document.getElementById('stop-coord-status').innerHTML =
    `<span class="text-slate-400">วางลิ้งก์ Google Map เพื่อวิเคราะห์พิกัดอัตโนมัติ</span>`;

  renderDraftStops();
  showToast('เพิ่มสถานที่ลงในแพลนแล้ว!');
}

async function renderDraftStops() {
  const container = document.getElementById('planner-stops-list');
  if (!container || !draftTrip) return;

  const stops = sortStops(draftTrip.stops || []);
  draftTrip.stops = stops;

  if (stops.length === 0) {
    container.innerHTML = `
      <div class="text-center py-6 rounded-2xl bg-white/45 border border-dashed border-slate-300 text-xs text-slate-400">
        ยังไม่มีสถานที่ในแผน ใช้ฟอร์มด้านบนเพื่อเพิ่มรายการแบบแยกตามวันและเวลาได้เลย
      </div>
    `;
    return;
  }

  // Group by date
  const grouped = new Map();
  stops.forEach((s) => {
    const k = s.date || 'ยังไม่ระบุวัน';
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(s);
  });

  let html = '';
  const segJobs = [];
  let dayIdx = 0;

  for (const [dateKey, dayStops] of grouped.entries()) {
    dayIdx++;
    html += `
      <div class="mb-4">
        <div class="text-xs font-semibold text-sky-700 mb-2 flex items-center gap-1.5">
          <span class="px-2.5 py-1 rounded-full bg-sky-100/90">วันที่ ${dayIdx} • ${dateKey === 'ยังไม่ระบุวัน' ? dateKey : formatThaiDate(dateKey)}</span>
        </div>
        <div class="space-y-2.5">
    `;

    dayStops.forEach((stop, i) => {
      const cat = CATEGORY_MAP[stop.category] || CATEGORY_MAP.attraction;
      const prevPt = i === 0 ? draftTrip.hotels?.[0] || null : dayStops[i - 1];
      const segId = `edit_seg_${stop.id}`;
      if (prevPt) segJobs.push({ segId, from: prevPt, to: stop });

      html += `
        <div class="p-3.5 rounded-2xl bg-white/80 border border-white shadow-sm">
          ${
            prevPt
              ? `<div id="${segId}" class="text-[11px] text-sky-700 bg-sky-50/80 px-2.5 py-1 rounded-lg mb-2 inline-flex flex-wrap items-center gap-1">
                  <i data-lucide="arrow-right" class="w-3 h-3"></i>
                  <span>จาก ${escapeHtml(prevPt.name || 'ที่พัก')}</span>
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
                  ${escapeHtml([stop.country, stop.province].filter(Boolean).join(' > ') || 'ยังไม่ระบุประเทศ/จังหวัด')}
                  ${stop.lat != null ? `<span class="text-emerald-600 ml-1">• มีพิกัด</span>` : ''}
                </div>
                ${stop.notes ? `<div class="text-xs text-slate-400 mt-0.5">${escapeHtml(stop.notes)}</div>` : ''}
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <a href="${escapeHtml(buildGoogleMapsDirectionUrl(prevPt, stop))}" target="_blank" rel="noopener" title="เปิดนำทาง Google Map" class="p-1.5 rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100">
                <i data-lucide="navigation" class="w-3.5 h-3.5"></i>
              </a>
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

  container.querySelectorAll('[data-stop-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-stop-del');
      const ok = await confirmDelete('ลบสถานที่นี้ออกจากแพลน?');
      if (!ok) return;
      draftTrip.stops = draftTrip.stops.filter((s) => s.id !== id);
      renderDraftStops();
      showToast('ลบสถานที่ออกจากแพลนแล้ว');
    });
  });

  refreshIcons();

  // Fill async route estimations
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

  draftTrip.title = title;
  draftTrip.startDate = startDate;
  draftTrip.endDate = endDate;
  draftTrip.status = status;
  draftTrip.budget = budget;
  draftTrip.notes = notes;
  draftTrip.hotels = (draftTrip.hotels || []).filter((h) => h.name && h.name.trim());

  await saveTrip(draftTrip);
  draftTrip = null;
  renderPlanner();
  plannerCallbacks.onDataChanged();
  alertSuccess('บันทึกแพลนเที่ยวเรียบร้อยแล้ว!', 'ระบบอัปเดตทริปและเส้นทางนำทางบนหน้าหลักให้แล้วครับ');
}
