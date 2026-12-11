// Trip Pocket — Page 2: Dashboard (Profile, Stats, Wishlist, Upcoming Trip Popup, Favorite Memories & Lightbox)

import {
  state,
  computeTravelStats,
  getUpcomingTrip,
  sortStops,
  addWishlistItem,
  deleteWishlistItem,
  updateUserProfile
} from './store.js';
import {
  escapeHtml,
  formatDateRange,
  formatThaiDate,
  daysUntil,
  refreshIcons,
  compressImageToDataURL,
  generateAvatarPlaceholder,
  alertSuccess,
  alertError,
  confirmDelete,
  showToast
} from './utils.js';
import {
  buildGoogleMapsDirectionUrl,
  buildGoogleMapsPlaceUrl,
  estimateRouteSegment
} from './maps.js';
import { resolveMediaSrc } from './media-db.js';

let navCallbacks = {
  openTripEditor: () => {},
  createTripFromWishlist: () => {},
  goToView: () => {}
};

// Lightbox state
let lightboxMedia = [];
let lightboxIndex = 0;
let lightboxMeta = null;

export function initDashboard(callbacks) {
  navCallbacks = { ...navCallbacks, ...callbacks };

  // Avatar upload directly from Dashboard
  const avatarInput = document.getElementById('dashboard-avatar-input');
  document.getElementById('dashboard-avatar-btn')?.addEventListener('click', () => {
    avatarInput?.click();
  });

  avatarInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataURL(file, 360, 0.84);
      await updateUserProfile({ avatar: dataUrl });
      renderDashboard();
      if (typeof navCallbacks.refreshHeaderProfile === 'function') {
        navCallbacks.refreshHeaderProfile();
      }
      showToast('อัปเดตรูปโปรไฟล์เรียบร้อยแล้ว!');
    } catch (err) {
      alertError('อัปโหลดรูปไม่สำเร็จ', err.message);
    } finally {
      avatarInput.value = '';
    }
  });

  // Wishlist add form
  document.getElementById('wishlist-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const placeEl = document.getElementById('wishlist-place-input');
    const countryEl = document.getElementById('wishlist-country-input');
    const place = placeEl.value.trim();
    const country = countryEl.value.trim();
    if (!place) {
      showToast('กรุณากรอกชื่อสถานที่ที่อยากไป', 'warning');
      placeEl.focus();
      return;
    }
    await addWishlistItem({ place, country });
    placeEl.value = '';
    countryEl.value = '';
    renderWishlist();
    showToast('เพิ่มสถานที่ที่อยากไปแล้ว!');
  });

  // Upcoming Trip Modal close controls
  const closeTripPopup = () => document.getElementById('upcoming-trip-modal')?.classList.add('hidden');
  document.getElementById('close-upcoming-modal')?.addEventListener('click', closeTripPopup);
  document.getElementById('upcoming-trip-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'upcoming-trip-modal') closeTripPopup();
  });

  // Lightbox controls
  const closeLightbox = () => {
    const modal = document.getElementById('media-lightbox-modal');
    const stage = document.getElementById('lightbox-stage');
    if (stage) stage.innerHTML = '';
    modal?.classList.add('hidden');
  };
  document.getElementById('close-lightbox')?.addEventListener('click', closeLightbox);
  document.getElementById('media-lightbox-modal')?.addEventListener('click', (e) => {
    if (e.target.id === 'media-lightbox-modal') closeLightbox();
  });
  document.getElementById('lightbox-prev')?.addEventListener('click', () => {
    if (lightboxMedia.length < 2) return;
    lightboxIndex = (lightboxIndex - 1 + lightboxMedia.length) % lightboxMedia.length;
    renderLightboxFrame();
  });
  document.getElementById('lightbox-next')?.addEventListener('click', () => {
    if (lightboxMedia.length < 2) return;
    lightboxIndex = (lightboxIndex + 1) % lightboxMedia.length;
    renderLightboxFrame();
  });
}

export function renderDashboard() {
  if (!state.user) return;

  // Section 1: Profile
  const avatarImg = document.getElementById('dashboard-avatar-img');
  if (avatarImg) {
    avatarImg.src = state.user.avatar || generateAvatarPlaceholder(state.user.name);
  }
  const nameEl = document.getElementById('dashboard-user-name');
  if (nameEl) nameEl.textContent = state.user.name;
  const phoneEl = document.getElementById('dashboard-user-phone');
  if (phoneEl) phoneEl.textContent = state.user.phone;

  // Section 1: Stats
  const stats = computeTravelStats();
  const setStat = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setStat('stat-countries', stats.countries);
  setStat('stat-provinces', stats.provinces);
  setStat('stat-places', stats.places);
  setStat('stat-visits', stats.totalVisits);

  // Section 1: Wishlist
  renderWishlist();

  // Section 2: Upcoming Trip Alert
  renderUpcomingTripCard();

  // Section 3: Favorite Memories
  renderFavoriteMemories();

  refreshIcons();
}

function renderWishlist() {
  const listEl = document.getElementById('wishlist-list');
  const countEl = document.getElementById('wishlist-count');
  if (!listEl) return;

  if (countEl) countEl.textContent = `${state.wishlist.length} แห่ง`;

  if (state.wishlist.length === 0) {
    listEl.innerHTML = `
      <div class="text-center py-5 text-slate-400 text-xs">
        ยังไม่มีสถานที่ในลิสต์ ลองเพิ่มสถานที่ในฝันดูสิ!
      </div>
    `;
    return;
  }

  listEl.innerHTML = state.wishlist
    .map(
      (item) => `
      <div class="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/70 border border-white/80 hover:bg-white/95 transition">
        <div class="min-w-0 flex items-center gap-2">
          <span class="w-2 h-2 rounded-full bg-gradient-to-r from-sky-400 to-indigo-400 shrink-0"></span>
          <div class="truncate">
            <span class="text-sm font-medium text-slate-700">${escapeHtml(item.place)}</span>
            ${item.country ? `<span class="text-xs text-slate-400 ml-1">(${escapeHtml(item.country)})</span>` : ''}
          </div>
        </div>
        <div class="flex items-center gap-1 shrink-0">
          <button
            type="button"
            data-wish-plan="${item.id}"
            title="นำไปสร้างแพลนเที่ยว"
            class="p-1.5 rounded-lg text-sky-600 hover:bg-sky-50 transition"
          >
            <i data-lucide="calendar-plus" class="w-3.5 h-3.5"></i>
          </button>
          <button
            type="button"
            data-wish-del="${item.id}"
            title="ลบรายการ"
            class="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 transition"
          >
            <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('[data-wish-del]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-wish-del');
      const target = state.wishlist.find((w) => w.id === id);
      const ok = await confirmDelete('ลบสถานที่ที่อยากไป?', `ต้องการลบ "${target?.place || ''}" ออกจากลิสต์ใช่หรือไม่?`);
      if (!ok) return;
      await deleteWishlistItem(id);
      renderWishlist();
      showToast('ลบรายการเรียบร้อยแล้ว');
    });
  });

  listEl.querySelectorAll('[data-wish-plan]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-wish-plan');
      const target = state.wishlist.find((w) => w.id === id);
      if (target) {
        navCallbacks.createTripFromWishlist(target);
      }
    });
  });

  refreshIcons();
}

function renderUpcomingTripCard() {
  const container = document.getElementById('upcoming-trip-card-container');
  if (!container) return;

  const trip = getUpcomingTrip();
  if (!trip) {
    container.innerHTML = `
      <div class="glass-card rounded-3xl p-6 md:p-8 text-center">
        <div class="w-14 h-14 mx-auto mb-3 rounded-2xl bg-sky-100/80 text-sky-500 flex items-center justify-center">
          <i data-lucide="compass" class="w-7 h-7"></i>
        </div>
        <h3 class="text-base font-semibold text-slate-700">ยังไม่มีทริปที่กำลังจะถึง</h3>
        <p class="text-sm text-slate-500 mt-1 mb-4">เริ่มวางแผนทริปต่อไปของคุณ พร้อมระบบคำนวณเส้นทางและนำทาง Google Map</p>
        <button type="button" id="dash-create-first-trip" class="btn-primary px-5 py-2.5 rounded-xl text-sm font-medium inline-flex items-center gap-2">
          <i data-lucide="plus-circle" class="w-4 h-4"></i> สร้างแพลนทริปแรก
        </button>
      </div>
    `;
    document.getElementById('dash-create-first-trip')?.addEventListener('click', () => {
      navCallbacks.openTripEditor(null);
    });
    return;
  }

  const diff = daysUntil(trip.startDate);
  let badgeText = 'กำลังวางแผน';
  let badgeClass = 'bg-sky-100 text-sky-700';
  if (diff !== null) {
    if (diff > 0) {
      badgeText = `อีก ${diff} วันเดินทาง`;
      badgeClass = 'bg-gradient-to-r from-sky-500 to-indigo-500 text-white shadow-sm';
    } else if (diff === 0) {
      badgeText = 'ออกเดินทางวันนี้!';
      badgeClass = 'bg-gradient-to-r from-emerald-500 to-teal-500 text-white shadow-sm';
    } else {
      const endDiff = daysUntil(trip.endDate);
      if (endDiff !== null && endDiff >= 0) {
        badgeText = 'กำลังอยู่ในระหว่างทริป';
        badgeClass = 'bg-emerald-100 text-emerald-700';
      } else {
        badgeText = 'แพลนที่บันทึกไว้ล่าสุด';
        badgeClass = 'bg-amber-100 text-amber-700';
      }
    }
  }

  const countries = [...new Set((trip.stops || []).map((s) => s.country).filter(Boolean))];
  const nextStops = sortStops(trip.stops || []).slice(0, 3);
  const hotelCount = (trip.hotels || []).length;

  container.innerHTML = `
    <div id="upcoming-trip-trigger" class="glass-card glass-card-hover rounded-3xl p-5 md:p-6 cursor-pointer relative overflow-hidden group">
      <div class="absolute -right-10 -top-10 w-44 h-44 rounded-full bg-gradient-to-br from-sky-300/30 to-indigo-300/30 blur-2xl pointer-events-none"></div>
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
        <div class="space-y-2 flex-1 min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-3 py-1 rounded-full text-xs font-medium ${badgeClass}">
              ${escapeHtml(badgeText)}
            </span>
            <span class="px-2.5 py-1 rounded-full text-xs bg-white/75 text-slate-600 border border-white inline-flex items-center gap-1">
              <i data-lucide="calendar" class="w-3.5 h-3.5 text-sky-500"></i>
              ${escapeHtml(formatDateRange(trip.startDate, trip.endDate))}
            </span>
            ${countries.length ? `<span class="px-2.5 py-1 rounded-full text-xs bg-white/75 text-slate-600 border border-white">${escapeHtml(countries.join(', '))}</span>` : ''}
          </div>
          <h3 class="text-xl md:text-2xl font-bold text-slate-800 group-hover:text-sky-700 transition truncate">
            ${escapeHtml(trip.title)}
          </h3>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs md:text-sm text-slate-500">
            <span class="inline-flex items-center gap-1.5">
              <i data-lucide="map-pin" class="w-4 h-4 text-sky-500"></i>
              ${(trip.stops || []).length} สถานที่ในแผน
            </span>
            <span class="inline-flex items-center gap-1.5">
              <i data-lucide="building-2" class="w-4 h-4 text-indigo-500"></i>
              ${hotelCount} โรงแรมที่พัก
            </span>
            ${trip.hotels?.[0] ? `<span class="truncate max-w-[240px] text-slate-600">• ${escapeHtml(trip.hotels[0].name)}</span>` : ''}
          </div>
          ${
            nextStops.length > 0
              ? `<div class="pt-1 flex flex-wrap gap-1.5">
                  ${nextStops
                    .map(
                      (s) =>
                        `<span class="text-xs px-2.5 py-1 rounded-lg bg-sky-50/80 text-sky-700 border border-sky-100">${escapeHtml(s.time || '')} ${escapeHtml(s.name)}</span>`
                    )
                    .join('')}
                  ${(trip.stops || []).length > 3 ? `<span class="text-xs px-2 py-1 text-slate-400">+อีก ${trip.stops.length - 3} แห่ง</span>` : ''}
                </div>`
              : ''
          }
        </div>
        <div class="flex sm:flex-row md:flex-col gap-2 shrink-0">
          <button type="button" id="open-upcoming-popup-btn" class="btn-primary px-4 py-2.5 rounded-2xl text-sm font-medium inline-flex items-center justify-center gap-2">
            <i data-lucide="navigation" class="w-4 h-4"></i>
            ดูเส้นทาง & นำทาง
          </button>
          <button type="button" id="quick-edit-upcoming-btn" class="btn-glass px-4 py-2 rounded-2xl text-xs font-medium inline-flex items-center justify-center gap-1.5">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            แก้ไขแพลนนี้
          </button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('upcoming-trip-trigger')?.addEventListener('click', (e) => {
    if (e.target.closest('#quick-edit-upcoming-btn')) return;
    openUpcomingTripPopup(trip);
  });

  document.getElementById('quick-edit-upcoming-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    navCallbacks.openTripEditor(trip.id);
  });
}

/**
 * Pop-up showing full upcoming trip route queue sorted by date & time,
 * hotel Direct Google Maps, segment distance & estimated travel time, and Edit Plan button
 */
export async function openUpcomingTripPopup(trip) {
  const modal = document.getElementById('upcoming-trip-modal');
  const titleEl = document.getElementById('upcoming-modal-title');
  const subtitleEl = document.getElementById('upcoming-modal-subtitle');
  const bodyEl = document.getElementById('upcoming-modal-body');
  const editBtn = document.getElementById('upcoming-modal-edit-btn');
  if (!modal || !trip) return;

  titleEl.textContent = trip.title;
  subtitleEl.textContent = `${formatDateRange(trip.startDate, trip.endDate)} • ${(trip.stops || []).length} สถานที่`;

  editBtn.onclick = () => {
    modal.classList.add('hidden');
    navCallbacks.openTripEditor(trip.id);
  };

  const hotels = trip.hotels || [];
  const sortedStops = sortStops(trip.stops || []);

  // Group stops by date
  const groupedByDate = new Map();
  sortedStops.forEach((s) => {
    const key = s.date || 'ยังไม่ระบุวัน';
    if (!groupedByDate.has(key)) groupedByDate.set(key, []);
    groupedByDate.get(key).push(s);
  });

  // Render Hotels section + Itinerary skeleton with async distance placeholders
  let html = '';

  if (hotels.length > 0) {
    html += `
      <div class="mb-5">
        <div class="text-xs font-semibold uppercase tracking-wide text-indigo-600 mb-2 flex items-center gap-1.5">
          <i data-lucide="building-2" class="w-4 h-4"></i> โรงแรมที่เข้าพัก
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${hotels
            .map((h) => {
              const dirUrl = buildGoogleMapsDirectionUrl(null, h);
              return `
                <div class="p-3.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 flex items-center justify-between gap-2">
                  <div class="min-w-0">
                    <div class="font-semibold text-sm text-slate-800 truncate">${escapeHtml(h.name)}</div>
                    <div class="text-xs text-slate-500">${h.checkIn || h.checkOut ? formatDateRange(h.checkIn, h.checkOut) : 'ที่พักหลักของทริป'}</div>
                  </div>
                  <a href="${escapeHtml(dirUrl)}" target="_blank" rel="noopener" class="shrink-0 px-3 py-1.5 rounded-xl bg-white text-indigo-600 border border-indigo-200 hover:bg-indigo-600 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition shadow-sm">
                    <i data-lucide="navigation" class="w-3.5 h-3.5"></i> นำทาง
                  </a>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;
  }

  if (sortedStops.length === 0) {
    html += `
      <div class="text-center py-8 text-slate-400 text-sm">
        ยังไม่มีรายการสถานที่ในทริปนี้ กดปุ่ม "แก้ไขแพลนนี้" เพื่อเพิ่มสถานที่ได้เลย
      </div>
    `;
  } else {
    const primaryHotel = hotels[0] || null;
    const segmentJobs = [];
    let dayNum = 0;

    for (const [dateKey, dayStops] of groupedByDate.entries()) {
      dayNum++;
      const dayLabel = dateKey === 'ยังไม่ระบุวัน' ? dateKey : `วันที่ ${dayNum} • ${formatThaiDate(dateKey)}`;
      html += `
        <div class="mb-5">
          <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-100/80 text-sky-800 text-xs font-semibold mb-3">
            <i data-lucide="calendar-days" class="w-3.5 h-3.5"></i> ${escapeHtml(dayLabel)}
          </div>
          <div class="space-y-3">
      `;

      dayStops.forEach((stop, idx) => {
        // Determine origin point for this leg:
        // First stop of the day -> from hotel (if available), otherwise previous stop
        const originPoint = idx === 0 ? primaryHotel : dayStops[idx - 1];
        const segId = `seg_${dayNum}_${idx}`;
        const directUrl = buildGoogleMapsDirectionUrl(originPoint, stop);
        const placeUrl = buildGoogleMapsPlaceUrl(stop);

        if (originPoint && stop) {
          segmentJobs.push({ segId, from: originPoint, to: stop });
        }

        html += `
          <div class="timeline-connector pl-12 relative">
            <div class="absolute left-0 top-1 w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white font-semibold text-xs flex flex-col items-center justify-center shadow-md">
              <span>${escapeHtml(stop.time || `#${idx + 1}`)}</span>
            </div>
            <div class="p-3.5 rounded-2xl bg-white/85 border border-slate-200/70 shadow-sm hover:border-sky-300 transition">
              ${
                originPoint
                  ? `<div id="${segId}" class="mb-2 px-2.5 py-1.5 rounded-xl bg-sky-50/80 border border-sky-100 text-xs text-sky-800 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <i data-lucide="route" class="w-3.5 h-3.5 text-sky-500 shrink-0"></i>
                      <span>จาก <strong>${escapeHtml(originPoint.name)}</strong> → <strong>${escapeHtml(stop.name)}</strong></span>
                      <span class="seg-metrics text-indigo-600 font-medium">• กำลังคำนวณระยะทาง...</span>
                    </div>`
                  : ''
              }
              <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="font-semibold text-slate-800 text-sm sm:text-base">${escapeHtml(stop.name)}</div>
                  <div class="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                    <span>${escapeHtml([stop.province, stop.country].filter(Boolean).join(', ') || 'ไม่ระบุเมือง')}</span>
                    ${stop.notes ? `<span class="text-slate-400">• ${escapeHtml(stop.notes)}</span>` : ''}
                  </div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <a href="${escapeHtml(directUrl)}" target="_blank" rel="noopener" class="btn-emerald px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
                    <i data-lucide="navigation-2" class="w-3.5 h-3.5"></i> นำทาง Google Map
                  </a>
                  <a href="${escapeHtml(placeUrl)}" target="_blank" rel="noopener" title="เปิดหมุดสถานที่" class="p-1.5 rounded-xl bg-slate-100 hover:bg-sky-100 text-slate-600 hover:text-sky-700 transition">
                    <i data-lucide="external-link" class="w-3.5 h-3.5"></i>
                  </a>
                </div>
              </div>
            </div>
          </div>
        `;
      });

      html += `</div></div>`;
    }

    bodyEl.innerHTML = html;
    modal.classList.remove('hidden');
    refreshIcons();

    // Compute travel distance & duration for each segment asynchronously
    for (const job of segmentJobs) {
      const segEl = document.getElementById(job.segId);
      const metricsEl = segEl?.querySelector('.seg-metrics');
      if (!metricsEl) continue;

      const result = await estimateRouteSegment(job.from, job.to);
      if (result) {
        metricsEl.textContent = `• ระยะทาง ${result.distanceText} • ใช้เวลาประมาณ ${result.durationText}`;
      } else {
        metricsEl.textContent = `• ใส่ลิ้งก์ Google Map ที่มีพิกัดเพื่อคำนวณระยะทางอัตโนมัติ`;
        metricsEl.classList.remove('text-indigo-600');
        metricsEl.classList.add('text-slate-400');
      }
    }
    return;
  }

  bodyEl.innerHTML = html;
  modal.classList.remove('hidden');
  refreshIcons();
}

// ==========================================
// Section 3: Favorite Memories & Media Preview
// ==========================================
async function renderFavoriteMemories() {
  const grid = document.getElementById('favorite-memories-grid');
  if (!grid) return;

  const favorites = state.memories
    .filter((m) => m.isFavorite)
    .sort((a, b) => (b.visitDate || '').localeCompare(a.visitDate || ''));

  const listToShow = favorites.length > 0 ? favorites.slice(0, 6) : state.memories.slice(0, 3);

  if (listToShow.length === 0) {
    grid.innerHTML = `
      <div class="col-span-full glass-card rounded-3xl p-8 text-center">
        <div class="w-12 h-12 mx-auto mb-3 rounded-2xl bg-rose-100/80 text-rose-500 flex items-center justify-center">
          <i data-lucide="heart" class="w-6 h-6"></i>
        </div>
        <p class="text-sm font-medium text-slate-700">ยังไม่มีความทรงจำที่บันทึกไว้</p>
        <p class="text-xs text-slate-500 mt-1 mb-4">บันทึกสถานที่ที่เคยไปพร้อมอัปโหลดรูปและวิดีโอ แล้วกดหัวใจเพื่อแสดงในหน้านี้</p>
        <button type="button" id="dash-add-first-memory" class="btn-primary px-4 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
          <i data-lucide="camera" class="w-4 h-4"></i> บันทึกความทรงจำแรก
        </button>
      </div>
    `;
    document.getElementById('dash-add-first-memory')?.addEventListener('click', () => {
      navCallbacks.goToView('memories');
    });
    return;
  }

  // Resolve cover media URLs
  const cardsHtml = await Promise.all(
    listToShow.map(async (mem) => {
      const firstMedia = mem.media?.[0] || null;
      const src = firstMedia ? await resolveMediaSrc(firstMedia) : '';
      const mediaCount = (mem.media || []).length;
      const isVideo = firstMedia?.type === 'video';
      const starsHtml = Array.from({ length: 5 }, (_, i) =>
        `<span class="${i < mem.rating ? 'text-amber-400' : 'text-slate-200'}">★</span>`
      ).join('');

      return `
        <div data-fav-mem="${mem.id}" class="glass-card glass-card-hover rounded-3xl overflow-hidden cursor-pointer flex flex-col group">
          <div class="relative h-44 bg-gradient-to-br from-sky-100 via-indigo-100 to-rose-100 overflow-hidden">
            ${
              src
                ? isVideo
                  ? `<video src="${escapeHtml(src)}" class="w-full h-full object-cover" muted playsinline preload="metadata"></video>
                     <div class="absolute inset-0 bg-slate-900/20 flex items-center justify-center">
                       <span class="w-12 h-12 rounded-full bg-white/85 text-sky-600 flex items-center justify-center shadow-lg">
                         <i data-lucide="play" class="w-5 h-5 fill-current"></i>
                       </span>
                     </div>`
                  : `<img src="${escapeHtml(src)}" alt="${escapeHtml(mem.place)}" class="w-full h-full object-cover group-hover:scale-105 transition duration-500">`
                : `<div class="w-full h-full flex flex-col items-center justify-center text-slate-400">
                     <i data-lucide="image" class="w-8 h-8 mb-1 opacity-60"></i>
                     <span class="text-xs">ไม่มีรูปภาพ</span>
                   </div>`
            }
            <div class="absolute top-3 left-3 flex items-center gap-1.5">
              ${
                mem.isFavorite
                  ? `<span class="px-2.5 py-1 rounded-full bg-white/85 backdrop-blur text-rose-500 text-xs font-medium inline-flex items-center gap-1 shadow-sm">
                      <i data-lucide="heart" class="w-3 h-3 fill-current"></i> ชื่นชอบ
                    </span>`
                  : ''
              }
            </div>
            ${
              mediaCount > 0
                ? `<span class="absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-full bg-slate-900/55 backdrop-blur text-white text-xs inline-flex items-center gap-1">
                    <i data-lucide="${isVideo ? 'video' : 'images'}" class="w-3 h-3"></i> ${mediaCount} ไฟล์
                  </span>`
                : ''
            }
          </div>
          <div class="p-4 flex-1 flex flex-col justify-between">
            <div>
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs text-sky-600 font-medium truncate">${escapeHtml(mem.country)} • ${escapeHtml(mem.province)}</span>
                <span class="text-sm leading-none tracking-tight shrink-0">${starsHtml}</span>
              </div>
              <h4 class="font-semibold text-slate-800 text-base mt-1 line-clamp-1">${escapeHtml(mem.place)}</h4>
              ${mem.note ? `<p class="text-xs text-slate-500 mt-1 line-clamp-2">${escapeHtml(mem.note)}</p>` : ''}
            </div>
            <div class="mt-3 pt-2.5 border-t border-slate-200/60 flex items-center justify-between text-xs text-slate-400">
              <span>${formatThaiDate(mem.visitDate)}</span>
              <span class="text-sky-600 font-medium inline-flex items-center gap-1">
                พรีวิว <i data-lucide="eye" class="w-3.5 h-3.5"></i>
              </span>
            </div>
          </div>
        </div>
      `;
    })
  );

  grid.innerHTML = cardsHtml.join('');

  grid.querySelectorAll('[data-fav-mem]').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-fav-mem');
      const mem = state.memories.find((m) => m.id === id);
      if (mem) openMemoryLightbox(mem);
    });
  });

  refreshIcons();
}

export async function openMemoryLightbox(memory, startIndex = 0) {
  const modal = document.getElementById('media-lightbox-modal');
  if (!modal || !memory) return;

  lightboxMeta = memory;
  lightboxMedia = [];
  for (const item of memory.media || []) {
    const src = await resolveMediaSrc(item);
    if (src) {
      lightboxMedia.push({ ...item, resolvedSrc: src });
    }
  }
  lightboxIndex = Math.min(startIndex, Math.max(0, lightboxMedia.length - 1));

  document.getElementById('lightbox-title').textContent = memory.place;
  document.getElementById('lightbox-subtitle').textContent =
    `${memory.province}, ${memory.country} • ${formatThaiDate(memory.visitDate)} • ${'★'.repeat(memory.rating || 5)}`;
  document.getElementById('lightbox-note').textContent = memory.note || '';

  const driveEl = document.getElementById('lightbox-drive-badge');
  if (driveEl) {
    if (memory.driveFolderPath) {
      driveEl.textContent = `📁 Google Drive: ${memory.driveFolderPath}`;
      driveEl.classList.remove('hidden');
    } else {
      driveEl.classList.add('hidden');
    }
  }

  renderLightboxFrame();
  modal.classList.remove('hidden');
  refreshIcons();
}

function renderLightboxFrame() {
  const stage = document.getElementById('lightbox-stage');
  const counter = document.getElementById('lightbox-counter');
  const prevBtn = document.getElementById('lightbox-prev');
  const nextBtn = document.getElementById('lightbox-next');
  if (!stage) return;

  if (lightboxMedia.length === 0) {
    stage.innerHTML = `
      <div class="py-12 text-center text-slate-400">
        <i data-lucide="image-off" class="w-12 h-12 mx-auto mb-2 opacity-60"></i>
        <p class="text-sm">ความทรงจำนี้ยังไม่มีรูปภาพหรือวิดีโอแนบไว้</p>
      </div>
    `;
    if (counter) counter.textContent = '0 / 0';
    prevBtn?.classList.add('hidden');
    nextBtn?.classList.add('hidden');
    refreshIcons();
    return;
  }

  const current = lightboxMedia[lightboxIndex];
  if (current.type === 'video') {
    stage.innerHTML = `
      <video src="${escapeHtml(current.resolvedSrc)}" controls autoplay playsinline class="max-h-[58vh] w-auto max-w-full mx-auto rounded-2xl shadow-lg bg-black"></video>
    `;
  } else {
    stage.innerHTML = `
      <img src="${escapeHtml(current.resolvedSrc)}" alt="${escapeHtml(current.name || lightboxMeta?.place || '')}" class="max-h-[58vh] w-auto max-w-full mx-auto rounded-2xl shadow-lg object-contain">
    `;
  }

  if (counter) {
    counter.textContent = `${lightboxIndex + 1} / ${lightboxMedia.length}${current.source === 'gdrive' ? ' • ☁️ Google Drive' : ''}`;
  }

  const showNav = lightboxMedia.length > 1;
  prevBtn?.classList.toggle('hidden', !showNav);
  nextBtn?.classList.toggle('hidden', !showNav);
}
