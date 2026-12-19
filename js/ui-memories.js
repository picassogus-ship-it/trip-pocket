// Trip Pocket — Page 4: Travel Memories & Journal (1-5 Stars, Google Drive Auto-Folder 2026+, Photo/Video Preview & World Map)

import { state, saveMemory, deleteMemory } from './store.js';
import {
  uid,
  escapeHtml,
  formatThaiDate,
  todayISO,
  buildDriveFolderPath,
  formatFileSize,
  refreshIcons,
  alertSuccess,
  alertError,
  confirmDelete,
  showToast,
  showLoading,
  closeLoading
} from './utils.js';
import {
  isDriveConfigured,
  getCloudConfig,
  uploadFileToGoogleDrive
} from './cloud.js';
import { saveMediaBlob, deleteMediaBlob, resolveMediaSrc } from './media-db.js';
import {
  parseGoogleMapsLink,
  parseOrExpandGoogleMapsLink,
  openMapPicker,
  renderWorldMemoriesMap
} from './maps.js';
import { bindLocationDropdowns } from './locations.js';
import { openMemoryLightbox } from './ui-dashboard.js';

let memCallbacks = {
  onDataChanged: () => {}
};

let currentMode = 'gallery'; // 'gallery' | 'map'
let editingMemoryId = null;
let selectedRating = 5;
let selectedFavorite = false;
let existingMedia = []; // Already saved media items on edit
let pendingFiles = []; // New File objects awaiting upload/save
let memLocationApi = null;

export function initMemories(callbacks) {
  memCallbacks = { ...memCallbacks, ...callbacks };

  // View toggle: Gallery vs World Map
  document.getElementById('mem-view-gallery-btn')?.addEventListener('click', () => {
    currentMode = 'gallery';
    renderMemories();
  });
  document.getElementById('mem-view-map-btn')?.addEventListener('click', () => {
    currentMode = 'map';
    renderMemories();
  });

  // Open Add Memory modal
  document.getElementById('mem-add-new-btn')?.addEventListener('click', () => {
    openMemoryModal(null);
  });

  // Close Memory modal
  const closeModal = () => {
    clearPendingPreviews();
    document.getElementById('memory-form-modal')?.classList.add('hidden');
  };
  document.getElementById('close-memory-modal')?.addEventListener('click', closeModal);
  document.getElementById('cancel-memory-modal')?.addEventListener('click', closeModal);

  // Filters
  ['mem-filter-search', 'mem-filter-year', 'mem-filter-country', 'mem-filter-fav'].forEach((id) => {
    document.getElementById(id)?.addEventListener('input', renderMemoriesList);
    document.getElementById(id)?.addEventListener('change', renderMemoriesList);
  });

  // Star rating picker
  document.querySelectorAll('#mem-star-picker .star-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedRating = Number(btn.getAttribute('data-star'));
      updateStarPickerUI();
    });
  });

  // Favorite toggle button
  document.getElementById('mem-fav-toggle')?.addEventListener('click', () => {
    selectedFavorite = !selectedFavorite;
    updateFavoriteToggleUI();
  });

  // Bind dependent Country -> Province dropdowns
  memLocationApi = bindLocationDropdowns({
    countrySelectId: 'mem-country-select',
    countryCustomId: 'mem-country-custom',
    provinceSelectId: 'mem-province-select',
    provinceCustomId: 'mem-province-custom',
    onChange: updateDriveFolderPreview
  });

  // Update automatic Google Drive folder path preview as date changes
  document.getElementById('mem-date')?.addEventListener('input', updateDriveFolderPreview);

  // Google Maps link auto-parse inside Memory modal (debounced on input for iOS Safari paste + auto-fills place name!)
  const memMapInput = document.getElementById('mem-map-url');
  let memMapTimer = null;
  let memMapSeq = 0;

  const parseMemMap = async (expandRemote = false) => {
    const val = memMapInput?.value.trim() || '';
    const labelEl = document.getElementById('mem-coord-label');
    const placeEl = document.getElementById('mem-place');
    if (!val) return;

    const seq = ++memMapSeq;
    let parsed = parseGoogleMapsLink(val);
    if (parsed.placeHint && placeEl) {
      placeEl.value = parsed.placeHint;
    }

    const needsRemote =
      parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

    if (needsRemote && expandRemote) {
      if (labelEl) labelEl.textContent = '⏳ กำลังดึงชื่อสถานที่และพิกัดจาก Google Maps...';
      parsed = await parseOrExpandGoogleMapsLink(val);
      if (seq !== memMapSeq) return;
    } else if (needsRemote && !expandRemote) {
      if (labelEl) labelEl.textContent = '⏳ กำลังอ่านลิ้งก์ Google Maps...';
      return;
    }

    if (parsed.placeHint && placeEl) {
      placeEl.value = parsed.placeHint;
    }

    if (parsed.lat != null && parsed.lng != null) {
      document.getElementById('mem-lat').value = parsed.lat;
      document.getElementById('mem-lng').value = parsed.lng;
      if (labelEl) {
        labelEl.textContent =
          `✓ พิกัด: ${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)}${parsed.placeHint ? ` • กรอกชื่อ "${parsed.placeHint}" ให้อัตโนมัติแล้ว` : ''}`;
      }
    } else if (labelEl) {
      labelEl.textContent = 'ยังไม่พบพิกัดจากลิ้งก์นี้ — กดปุ่ม "ค้นหาบนแผนที่" เพื่อเลือกจุดบน Google Map ได้เลยครับ';
    }
  };

  memMapInput?.addEventListener('input', () => {
    parseMemMap(false);
    clearTimeout(memMapTimer);
    memMapTimer = setTimeout(() => parseMemMap(true), 320);
  });
  memMapInput?.addEventListener('change', () => parseMemMap(true));
  memMapInput?.addEventListener('blur', () => parseMemMap(true));

  // In-App "ค้นหาบนแผนที่" button for memory
  document.getElementById('mem-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('mem-lat');
    const lngEl = document.getElementById('mem-lng');
    const placeEl = document.getElementById('mem-place');
    const loc = memLocationApi ? memLocationApi.getValues() : { province: '' };
    openMapPicker({
      lat: latEl.value ? parseFloat(latEl.value) : null,
      lng: lngEl.value ? parseFloat(lngEl.value) : null,
      initialQuery: [placeEl?.value.trim(), loc.province].filter(Boolean).join(' '),
      title: 'ค้นหาบนแผนที่ (Google Maps)',
      onConfirm: ({ lat, lng, mapUrl, placeName }) => {
        latEl.value = lat;
        lngEl.value = lng;
        if (mapUrl && memMapInput) memMapInput.value = mapUrl;
        if (placeName && placeEl) placeEl.value = placeName;
        document.getElementById('mem-coord-label').textContent =
          `✓ เลือกบนแผนที่แล้ว: ${lat.toFixed(4)}, ${lng.toFixed(4)}${placeName ? ` • กรอกชื่อ "${placeName}" ให้อัตโนมัติ` : ''}`;
      }
    });
  });

  // File input change (images + videos)
  document.getElementById('mem-media-input')?.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    files.forEach((file) => {
      const isVideo = file.type.startsWith('video/');
      const isImage = file.type.startsWith('image/');
      if (!isVideo && !isImage) return;
      pendingFiles.push({
        tempId: uid('pf'),
        file,
        type: isVideo ? 'video' : 'image',
        previewUrl: URL.createObjectURL(file)
      });
    });
    e.target.value = '';
    renderMediaUploadPreviews();
  });

  // Form Submit
  document.getElementById('memory-editor-form')?.addEventListener('submit', handleSaveMemory);
}

function clearPendingPreviews() {
  pendingFiles.forEach((pf) => {
    if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
  });
  pendingFiles = [];
}

export function renderMemories() {
  populateFilterDropdowns();
  populatePlaceSuggestions();

  const galleryBtn = document.getElementById('mem-view-gallery-btn');
  const mapBtn = document.getElementById('mem-view-map-btn');
  const galleryPanel = document.getElementById('mem-gallery-panel');
  const mapPanel = document.getElementById('mem-map-panel');

  if (currentMode === 'map') {
    galleryBtn?.classList.remove('bg-white', 'text-sky-600', 'shadow-sm');
    galleryBtn?.classList.add('text-slate-500');
    mapBtn?.classList.add('bg-white', 'text-sky-600', 'shadow-sm');
    mapBtn?.classList.remove('text-slate-500');
    galleryPanel?.classList.add('hidden');
    mapPanel?.classList.remove('hidden');
    setTimeout(() => renderWorldMemoriesMap('world-memories-map', state.memories), 80);
  } else {
    mapBtn?.classList.remove('bg-white', 'text-sky-600', 'shadow-sm');
    mapBtn?.classList.add('text-slate-500');
    galleryBtn?.classList.add('bg-white', 'text-sky-600', 'shadow-sm');
    galleryBtn?.classList.remove('text-slate-500');
    mapPanel?.classList.add('hidden');
    galleryPanel?.classList.remove('hidden');
    renderMemoriesList();
  }

  refreshIcons();
}

function populateFilterDropdowns() {
  const yearSelect = document.getElementById('mem-filter-year');
  const countrySelect = document.getElementById('mem-filter-country');
  if (!yearSelect || !countrySelect) return;

  const curYear = yearSelect.value;
  const curCountry = countrySelect.value;

  const years = [...new Set(state.memories.map((m) => (m.visitDate || '').slice(0, 4)).filter(Boolean))]
    .sort((a, b) => b.localeCompare(a));
  if (!years.includes('2026')) years.push('2026');
  years.sort((a, b) => b.localeCompare(a));

  yearSelect.innerHTML = `<option value="">ทุกปี</option>` +
    years.map((y) => `<option value="${escapeHtml(y)}">ปี ${escapeHtml(y)}</option>`).join('');
  yearSelect.value = curYear;

  const countries = [...new Set(state.memories.map((m) => m.country).filter(Boolean))].sort();
  countrySelect.innerHTML = `<option value="">ทุกประเทศ</option>` +
    countries.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  countrySelect.value = curCountry;
}

function populatePlaceSuggestions() {
  const datalist = document.getElementById('visited-places-datalist');
  if (!datalist) return;
  const places = [...new Set(state.memories.map((m) => m.place).filter(Boolean))];
  datalist.innerHTML = places.map((p) => `<option value="${escapeHtml(p)}"></option>`).join('');
}

async function renderMemoriesList() {
  const grid = document.getElementById('memories-grid');
  if (!grid) return;

  const search = (document.getElementById('mem-filter-search')?.value || '').trim().toLowerCase();
  const year = document.getElementById('mem-filter-year')?.value || '';
  const country = document.getElementById('mem-filter-country')?.value || '';
  const favOnly = document.getElementById('mem-filter-fav')?.checked || false;

  // Count how many times each place was visited so we can show a badge like "ไปมาแล้ว 2 ครั้ง"
  const visitCounts = new Map();
  state.memories.forEach((m) => {
    const key = `${(m.country || '').toLowerCase()}::${(m.province || '').toLowerCase()}::${(m.place || '').toLowerCase()}`;
    visitCounts.set(key, (visitCounts.get(key) || 0) + 1);
  });

  const filtered = state.memories
    .filter((m) => {
      if (year && !(m.visitDate || '').startsWith(year)) return false;
      if (country && m.country !== country) return false;
      if (favOnly && !m.isFavorite) return false;
      if (search) {
        const hay = `${m.place} ${m.province} ${m.country} ${m.note || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.visitDate || '').localeCompare(a.visitDate || ''));

  if (filtered.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full glass-card rounded-3xl p-10 text-center">
        <div class="w-14 h-14 mx-auto mb-3 rounded-2xl bg-indigo-100 text-indigo-500 flex items-center justify-center">
          <i data-lucide="camera" class="w-7 h-7"></i>
        </div>
        <h3 class="text-base font-semibold text-slate-700">ยังไม่มีบันทึกความทรงจำที่ตรงกับเงื่อนไข</h3>
        <p class="text-xs text-slate-500 mt-1 mb-4">เพิ่มสถานที่ที่เคยไป ให้คะแนน 1–5 ดาว พร้อมเก็บรูปและวิดีโอลง Google Drive</p>
        <button type="button" id="empty-add-mem-btn" class="btn-primary px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
          <i data-lucide="plus" class="w-4 h-4"></i> บันทึกความทรงจำใหม่
        </button>
      </div>
    `;
    document.getElementById('empty-add-mem-btn')?.addEventListener('click', () => openMemoryModal(null));
    refreshIcons();
    return;
  }

  const cards = await Promise.all(
    filtered.map(async (mem) => {
      const firstMedia = mem.media?.[0] || null;
      const src = firstMedia ? await resolveMediaSrc(firstMedia) : '';
      const isVideo = firstMedia?.type === 'video';
      const visitKey = `${(mem.country || '').toLowerCase()}::${(mem.province || '').toLowerCase()}::${(mem.place || '').toLowerCase()}`;
      const visits = visitCounts.get(visitKey) || 1;
      const stars = Array.from({ length: 5 }, (_, i) =>
        `<span class="${i < mem.rating ? 'text-amber-400' : 'text-slate-200'}">★</span>`
      ).join('');

      return `
        <div class="glass-card glass-card-hover rounded-3xl overflow-hidden flex flex-col">
          <div data-mem-preview="${mem.id}" class="relative h-44 bg-gradient-to-br from-sky-100 via-purple-100 to-amber-50 cursor-pointer overflow-hidden group">
            ${
              src
                ? isVideo
                  ? `<video src="${escapeHtml(src)}" class="w-full h-full object-cover" muted playsinline preload="metadata"></video>
                     <div class="absolute inset-0 bg-slate-900/20 flex items-center justify-center">
                       <span class="w-11 h-11 rounded-full bg-white/85 text-sky-600 flex items-center justify-center shadow">
                         <i data-lucide="play" class="w-5 h-5 fill-current"></i>
                       </span>
                     </div>`
                  : `<img src="${escapeHtml(src)}" alt="${escapeHtml(mem.place)}" class="w-full h-full object-cover group-hover:scale-105 transition duration-500">`
                : `<div class="w-full h-full flex flex-col items-center justify-center text-slate-400">
                     <i data-lucide="map-pin" class="w-8 h-8 mb-1 opacity-50"></i>
                     <span class="text-xs">${escapeHtml(mem.country)}</span>
                   </div>`
            }
            <div class="absolute top-3 left-3 flex flex-wrap gap-1.5">
              ${visits > 1 ? `<span class="px-2 py-0.5 rounded-full bg-indigo-600/85 text-white text-[10px] font-medium backdrop-blur">ไปซ้ำ ${visits} ครั้ง</span>` : ''}
              ${mem.isFavorite ? `<span class="px-2 py-0.5 rounded-full bg-white/90 text-rose-500 text-[10px] font-medium backdrop-blur">❤️ ชื่นชอบ</span>` : ''}
            </div>
            ${
              (mem.media || []).length > 0
                ? `<span class="absolute bottom-2.5 right-2.5 px-2.5 py-0.5 rounded-full bg-slate-900/55 text-white text-[11px] backdrop-blur">${mem.media.length} ไฟล์</span>`
                : ''
            }
          </div>
          <div class="p-4 flex-1 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-medium text-sky-600 truncate">${escapeHtml(mem.country)} › ${escapeHtml(mem.province)}</span>
                <span class="text-sm shrink-0">${stars}</span>
              </div>
              <h4 class="font-bold text-slate-800 text-base mt-1">${escapeHtml(mem.place)}</h4>
              ${mem.note ? `<p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHtml(mem.note)}</p>` : ''}
              ${
                mem.driveFolderPath
                  ? `<div class="mt-2 text-[10px] text-slate-400 truncate" title="${escapeHtml(mem.driveFolderPath)}">📁 ${escapeHtml(mem.driveFolderPath)}</div>`
                  : ''
              }
            </div>
            <div class="mt-3 pt-2.5 border-t border-slate-200/60 flex items-center justify-between gap-2">
              <span class="text-xs text-slate-400">${formatThaiDate(mem.visitDate)}</span>
              <div class="flex items-center gap-1">
                <button type="button" data-mem-preview="${mem.id}" title="พรีวิวภาพ/วิดีโอ" class="p-1.5 rounded-lg bg-sky-50 text-sky-600 hover:bg-sky-100">
                  <i data-lucide="eye" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" data-mem-edit="${mem.id}" title="แก้ไข" class="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200">
                  <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
                </button>
                <button type="button" data-mem-del="${mem.id}" title="ลบ" class="p-1.5 rounded-lg bg-rose-50 text-rose-500 hover:bg-rose-100">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    })
  );

  grid.innerHTML = cards.join('');

  grid.querySelectorAll('[data-mem-preview]').forEach((el) => {
    el.addEventListener('click', () => {
      const mem = state.memories.find((m) => m.id === el.getAttribute('data-mem-preview'));
      if (mem) openMemoryLightbox(mem);
    });
  });

  grid.querySelectorAll('[data-mem-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mem = state.memories.find((m) => m.id === btn.getAttribute('data-mem-edit'));
      if (mem) openMemoryModal(mem);
    });
  });

  grid.querySelectorAll('[data-mem-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-mem-del');
      const mem = state.memories.find((m) => m.id === id);
      const ok = await confirmDelete('ลบบันทึกความทรงจำนี้?', `ต้องการลบความทรงจำที่ "${mem?.place || ''}" ใช่หรือไม่?`);
      if (!ok) return;
      for (const item of mem?.media || []) {
        if (item.blobId) await deleteMediaBlob(item.blobId);
      }
      await deleteMemory(id);
      renderMemories();
      memCallbacks.onDataChanged();
      alertSuccess('ลบบันทึกความทรงจำแล้ว');
    });
  });

  refreshIcons();
}

export function openMemoryModal(memory = null) {
  const modal = document.getElementById('memory-form-modal');
  if (!modal) return;

  clearPendingPreviews();
  editingMemoryId = memory ? memory.id : null;
  selectedRating = memory ? memory.rating : 5;
  selectedFavorite = memory ? Boolean(memory.isFavorite) : false;
  existingMedia = memory ? JSON.parse(JSON.stringify(memory.media || [])) : [];

  document.getElementById('memory-modal-heading').textContent = memory
    ? 'แก้ไขบันทึกความทรงจำ'
    : 'บันทึกความทรงจำการท่องเที่ยว';

  document.getElementById('mem-date').value = memory?.visitDate || todayISO();
  if (memLocationApi) {
    memLocationApi.setValues(memory?.country || 'ไทย', memory?.province || '');
  }
  document.getElementById('mem-place').value = memory?.place || '';
  document.getElementById('mem-note').value = memory?.note || '';
  document.getElementById('mem-map-url').value = '';
  document.getElementById('mem-lat').value = memory?.lat ?? '';
  document.getElementById('mem-lng').value = memory?.lng ?? '';
  document.getElementById('mem-coord-label').textContent =
    memory?.lat != null && memory?.lng != null
      ? `✓ พิกัด: ${Number(memory.lat).toFixed(4)}, ${Number(memory.lng).toFixed(4)}`
      : 'วางลิ้งก์ Google Map หรือปักหมุดเพื่อให้แสดงบนแผนที่โลก (ไม่บังคับ)';

  updateStarPickerUI();
  updateFavoriteToggleUI();
  updateDriveFolderPreview();
  renderMediaUploadPreviews();

  modal.classList.remove('hidden');
  refreshIcons();
}

function updateStarPickerUI() {
  document.querySelectorAll('#mem-star-picker .star-btn').forEach((btn) => {
    const val = Number(btn.getAttribute('data-star'));
    btn.classList.toggle('text-amber-400', val <= selectedRating);
    btn.classList.toggle('text-slate-300', val > selectedRating);
  });
  const label = document.getElementById('mem-rating-text');
  if (label) label.textContent = `${selectedRating} / 5 ดาว`;
}

function updateFavoriteToggleUI() {
  const btn = document.getElementById('mem-fav-toggle');
  if (!btn) return;
  if (selectedFavorite) {
    btn.className =
      'px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 bg-rose-500 text-white shadow-sm transition';
    btn.innerHTML = `<i data-lucide="heart" class="w-4 h-4 fill-current"></i> เป็นความทรงจำที่ชื่นชอบ`;
  } else {
    btn.className =
      'px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 bg-white/80 text-slate-600 border border-slate-200 hover:border-rose-300 hover:text-rose-500 transition';
    btn.innerHTML = `<i data-lucide="heart" class="w-4 h-4"></i> กดเพื่อติดหัวใจ (โชว์หน้าหลัก)`;
  }
  refreshIcons();
}

function updateDriveFolderPreview() {
  const el = document.getElementById('mem-drive-folder-preview');
  if (!el) return;
  const cfg = getCloudConfig();
  const date = document.getElementById('mem-date')?.value || todayISO();
  const loc = memLocationApi ? memLocationApi.getValues() : { country: '', province: '' };
  const country = loc.country || 'Country';
  const province = loc.province || 'Province';
  const pathInfo = buildDriveFolderPath(date, country, province, cfg.driveRootFolder, cfg.driveStartYear);
  const driveStatus = isDriveConfigured()
    ? `<span class="text-emerald-600 font-medium">☁️ เชื่อมต่อ Google Drive แล้ว</span>`
    : `<span class="text-amber-600">💾 โหมดในเครื่อง (ตั้งค่า Google Drive ได้ที่หน้าตั้งค่า)</span>`;

  el.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-1">
      <span class="font-medium text-slate-700">📁 โฟลเดอร์จัดเก็บอัตโนมัติ:</span>
      ${driveStatus}
    </div>
    <div class="text-sky-700 font-mono text-[11px] mt-0.5 break-all">${escapeHtml(pathInfo.fullPath)} / Photos & Videos</div>
  `;
}

async function renderMediaUploadPreviews() {
  const container = document.getElementById('mem-media-preview-grid');
  if (!container) return;

  const existingHtml = await Promise.all(
    existingMedia.map(async (item, idx) => {
      const src = await resolveMediaSrc(item);
      return `
        <div class="relative rounded-2xl overflow-hidden bg-slate-100 aspect-square border border-white shadow-sm">
          ${
            item.type === 'video'
              ? `<video src="${escapeHtml(src)}" class="w-full h-full object-cover" muted></video>
                 <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-black/60 text-white text-[9px]">VIDEO</span>`
              : `<img src="${escapeHtml(src)}" class="w-full h-full object-cover">`
          }
          <button type="button" data-rm-existing="${idx}" class="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-500/90 text-white flex items-center justify-center text-xs shadow">×</button>
        </div>
      `;
    })
  );

  const pendingHtml = pendingFiles.map(
    (pf, idx) => `
      <div class="relative rounded-2xl overflow-hidden bg-sky-50 aspect-square border-2 border-sky-300 shadow-sm">
        ${
          pf.type === 'video'
            ? `<video src="${escapeHtml(pf.previewUrl)}" class="w-full h-full object-cover" muted></video>
               <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-sky-600 text-white text-[9px]">NEW VIDEO</span>`
            : `<img src="${escapeHtml(pf.previewUrl)}" class="w-full h-full object-cover">
               <span class="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-sky-600 text-white text-[9px]">${formatFileSize(pf.file.size)}</span>`
        }
        <button type="button" data-rm-pending="${idx}" class="absolute top-1 right-1 w-6 h-6 rounded-full bg-rose-500/90 text-white flex items-center justify-center text-xs shadow">×</button>
      </div>
    `
  );

  container.innerHTML = [...existingHtml, ...pendingHtml].join('');

  container.querySelectorAll('[data-rm-existing]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-rm-existing'));
      existingMedia.splice(idx, 1);
      renderMediaUploadPreviews();
    });
  });

  container.querySelectorAll('[data-rm-pending]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-rm-pending'));
      const removed = pendingFiles.splice(idx, 1)[0];
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      renderMediaUploadPreviews();
    });
  });
}

async function handleSaveMemory(e) {
  e.preventDefault();

  const visitDate = document.getElementById('mem-date').value || todayISO();
  const loc = memLocationApi ? memLocationApi.getValues() : { country: '', province: '' };
  const country = loc.country;
  const province = loc.province;
  const place = document.getElementById('mem-place').value.trim();
  const note = document.getElementById('mem-note').value.trim();
  const latStr = document.getElementById('mem-lat').value;
  const lngStr = document.getElementById('mem-lng').value;

  if (!country || !province || !place) {
    alertError('กรุณากรอกข้อมูลให้ครบ', 'ระบุประเทศ, จังหวัด/เมือง และชื่อสถานที่ที่ไปมาครับ');
    return;
  }

  const cfg = getCloudConfig();
  const folderInfo = buildDriveFolderPath(visitDate, country, province, cfg.driveRootFolder, cfg.driveStartYear);
  const uploadedMedia = [...existingMedia];

  if (pendingFiles.length > 0) {
    const driveReady = isDriveConfigured();
    showLoading(
      driveReady ? 'กำลังอัปโหลดไฟล์ลง Google Drive...' : 'กำลังจัดเก็บรูปภาพและวิดีโอ...',
      `โฟลเดอร์: ${folderInfo.fullPath} (${pendingFiles.length} ไฟล์)`
    );

    let driveWarnings = [];
    for (let i = 0; i < pendingFiles.length; i++) {
      const pf = pendingFiles[i];
      if (driveReady) {
        try {
          const res = await uploadFileToGoogleDrive(pf.file, {
            visitDate,
            country,
            province,
            place
          });
          uploadedMedia.push({
            id: uid('md'),
            type: pf.type,
            name: pf.file.name,
            url: res.directUrl || res.viewUrl,
            driveViewUrl: res.viewUrl,
            driveFileId: res.fileId,
            driveFolderPath: res.folderPath || folderInfo.fullPath,
            source: 'gdrive'
          });
          continue;
        } catch (err) {
          driveWarnings.push(`${pf.file.name}: ${err.message}`);
        }
      }
      // Save locally in IndexedDB (works seamlessly offline & as fallback)
      const blobId = uid('blob');
      await saveMediaBlob(blobId, pf.file, { name: pf.file.name, mimeType: pf.file.type });
      uploadedMedia.push({
        id: uid('md'),
        blobId,
        type: pf.type,
        name: pf.file.name,
        url: `idb://${blobId}`,
        source: 'local'
      });
    }

    closeLoading();
    if (driveWarnings.length > 0) {
      showToast('บางไฟล์อัปโหลดขึ้น Drive ไม่สำเร็จ ระบบจึงสำรองไว้ในเครื่องให้แล้ว', 'warning');
    }
  }

  const existing = editingMemoryId ? state.memories.find((m) => m.id === editingMemoryId) : null;
  await saveMemory({
    id: editingMemoryId || undefined,
    visitDate,
    country,
    province,
    place,
    rating: selectedRating,
    isFavorite: selectedFavorite,
    note,
    lat: latStr !== '' ? parseFloat(latStr) : null,
    lng: lngStr !== '' ? parseFloat(lngStr) : null,
    driveFolderPath: folderInfo.fullPath,
    media: uploadedMedia,
    createdAt: existing?.createdAt
  });

  clearPendingPreviews();
  document.getElementById('memory-form-modal')?.classList.add('hidden');
  renderMemories();
  memCallbacks.onDataChanged();

  alertSuccess(
    'บันทึกความทรงจำเรียบร้อยแล้ว!',
    `จัดหมวดหมู่ไว้ที่โฟลเดอร์ ${folderInfo.fullPath} และอัปเดตสถิติการท่องเที่ยวให้แล้วครับ`
  );
}
