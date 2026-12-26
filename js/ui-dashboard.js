// Trip Pocket — Page 2: Dashboard (Profile, Stats, Wishlist, Upcoming Trip Popup, Favorite Memories & Lightbox)

import {
  state,
  computeTravelStats,
  getUpcomingTrip,
  getActiveHomeOrigin,
  getHotelForDate,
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
  computeStayDuration,
  getStopNoteItems,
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
  openQuickEditStop: () => {},
  createTripFromWishlist: () => {},
  goToView: () => {}
};

// Day-accordion state inside Upcoming Trip Popup
const expandedPopupDays = new Set();
let activePopupTripId = null;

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
      <div class="hero-spotlight rounded-[2rem] p-7 md:p-9 text-center flex flex-col items-center justify-center min-h-[240px]">
        <div class="w-14 h-14 mb-3 rounded-2xl bg-white/90 text-slate-700 shadow-sm border border-white flex items-center justify-center">
          <i data-lucide="compass" class="w-7 h-7"></i>
        </div>
        <h3 class="text-lg font-semibold text-[#1d1d1f]">ยังไม่มีทริปที่กำลังจะถึง</h3>
        <p class="text-sm text-[#6e6e73] mt-1 mb-5 max-w-md">เริ่มวางแผนทริปต่อไปของคุณ พร้อมระบบคำนวณระยะทาง จัดเรียงเส้นทางอัตโนมัติ และนำทาง Google Maps</p>
        <button type="button" id="dash-create-first-trip" class="btn-apple-dark px-6 py-2.5 rounded-full text-sm font-medium inline-flex items-center gap-2">
          <i data-lucide="plus" class="w-4 h-4"></i> สร้างแพลนทริปแรก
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
  let badgeDot = 'bg-sky-500';
  if (diff !== null) {
    if (diff > 0) {
      badgeText = `อีก ${diff} วันเดินทาง`;
      badgeDot = 'bg-amber-500';
    } else if (diff === 0) {
      badgeText = 'ออกเดินทางวันนี้!';
      badgeDot = 'bg-emerald-500';
    } else {
      const endDiff = daysUntil(trip.endDate);
      if (endDiff !== null && endDiff >= 0) {
        badgeText = 'กำลังอยู่ในระหว่างทริป';
        badgeDot = 'bg-emerald-500';
      } else {
        badgeText = 'แพลนล่าสุด';
        badgeDot = 'bg-slate-400';
      }
    }
  }

  const countries = [...new Set((trip.stops || []).map((s) => s.country).filter(Boolean))];
  const provinces = [...new Set((trip.stops || []).map((s) => s.province).filter(Boolean))];
  const nextStops = sortStops(trip.stops || []).slice(0, 4);
  const hotelCount = (trip.hotels || []).length;

  container.innerHTML = `
    <div id="upcoming-trip-trigger" class="hero-spotlight glass-card-hover rounded-[2rem] p-6 sm:p-7 cursor-pointer relative overflow-hidden group min-h-[255px] flex flex-col justify-between gap-5">
      <div class="absolute -right-12 -top-12 w-56 h-56 rounded-full bg-white/60 blur-3xl pointer-events-none"></div>

      <!-- Top Pills Row (Spatial Hero Tag Style) -->
      <div class="flex flex-wrap items-center justify-between gap-2 relative z-10">
        <div class="flex flex-wrap items-center gap-2">
          <span class="px-3.5 py-1.5 rounded-full text-xs font-semibold bg-[#1d1d1f] text-white shadow-sm inline-flex items-center gap-2">
            <span class="w-2 h-2 rounded-full ${badgeDot}"></span>
            ${escapeHtml(badgeText)}
          </span>
          <span class="px-3 py-1.5 rounded-full text-xs font-medium bg-white/80 text-[#1d1d1f] border border-white/90 shadow-sm inline-flex items-center gap-1.5">
            <i data-lucide="calendar" class="w-3.5 h-3.5 text-[#0071e3]"></i>
            ${escapeHtml(formatDateRange(trip.startDate, trip.endDate))}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          ${countries.map((c) => `<span class="px-3 py-1 rounded-full text-[11px] font-medium bg-white/70 text-[#515154] border border-white">${escapeHtml(c)}</span>`).join('')}
          ${provinces.slice(0, 2).map((p) => `<span class="px-3 py-1 rounded-full text-[11px] font-medium bg-white/70 text-[#515154] border border-white">${escapeHtml(p)}</span>`).join('')}
        </div>
      </div>

      <!-- Center Hero Title & Details -->
      <div class="space-y-2.5 relative z-10">
        <div class="text-[11px] font-semibold uppercase tracking-wider text-[#6e6e73]">ทริปล่าสุดที่กำลังจะถึง</div>
        <h3 class="text-2xl sm:text-3xl font-bold tracking-tight text-[#1d1d1f] group-hover:text-[#0071e3] transition">
          ${escapeHtml(trip.title)}
        </h3>
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-[#6e6e73]">
          <span class="inline-flex items-center gap-1.5">
            <i data-lucide="map-pin" class="w-4 h-4 text-[#0071e3]"></i>
            <strong class="text-[#1d1d1f]">${(trip.stops || []).length}</strong> สถานที่ในแผน
          </span>
          <span class="inline-flex items-center gap-1.5">
            <i data-lucide="building-2" class="w-4 h-4 text-slate-600"></i>
            <strong class="text-[#1d1d1f]">${hotelCount}</strong> โรงแรมที่พัก
          </span>
          ${trip.hotels?.[0] ? `<span class="truncate max-w-[260px] text-[#515154]">• ${escapeHtml(trip.hotels[0].name)}</span>` : ''}
        </div>
        ${
          nextStops.length > 0
            ? `<div class="pt-1 flex flex-wrap gap-1.5">
                ${nextStops
                  .map(
                    (s) =>
                      `<span class="text-xs px-3 py-1 rounded-full bg-white/80 text-[#1d1d1f] border border-white shadow-sm">${escapeHtml(s.time || '')} ${escapeHtml(s.name)}</span>`
                  )
                  .join('')}
                ${(trip.stops || []).length > 4 ? `<span class="text-xs px-2.5 py-1 text-[#6e6e73]">+${trip.stops.length - 4} แห่ง</span>` : ''}
              </div>`
            : ''
        }
      </div>

      <!-- Bottom Spatial Pill Action Buttons -->
      <div class="flex flex-wrap items-center justify-between gap-3 pt-1 relative z-10">
        <div class="flex flex-wrap items-center gap-2.5">
          <button type="button" id="open-upcoming-popup-btn" class="btn-apple-dark px-5 py-2.5 rounded-full text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2">
            <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
            ดูเส้นทาง &amp; นำทาง
          </button>
          <button type="button" id="quick-edit-upcoming-btn" class="btn-glass px-4 py-2.5 rounded-full text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5">
            <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
            แก้ไขแพลนนี้
          </button>
        </div>
        <button type="button" data-go-all-plans class="px-3.5 py-2 rounded-full bg-white/65 hover:bg-white text-xs font-medium text-[#515154] border border-white transition inline-flex items-center gap-1">
          ดูแพลนทั้งหมด <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
        </button>
      </div>
    </div>
  `;

  document.getElementById('upcoming-trip-trigger')?.addEventListener('click', (e) => {
    if (e.target.closest('#quick-edit-upcoming-btn') || e.target.closest('[data-go-all-plans]')) return;
    openUpcomingTripPopup(trip);
  });

  document.getElementById('quick-edit-upcoming-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    navCallbacks.openTripEditor(trip.id);
  });

  container.querySelector('[data-go-all-plans]')?.addEventListener('click', (e) => {
    e.stopPropagation();
    navCallbacks.goToView('planner');
  });
}

async function computePopupSegmentJobs(jobs) {
  for (const job of jobs) {
    const segEl = document.getElementById(job.segId);
    const metricsEl = segEl?.querySelector('.seg-metrics');
    if (!metricsEl || metricsEl.dataset.loaded === '1') continue;
    metricsEl.dataset.loaded = '1';

    const result = await estimateRouteSegment(job.from, job.to);
    if (result) {
      metricsEl.innerHTML = `
        <span class="route-pill-dist">📍 ${escapeHtml(result.distanceText)}</span>
        <span class="route-pill-dur">⏱️ ${escapeHtml(result.durationText)}</span>
      `;
    } else {
      metricsEl.innerHTML = `<span class="text-slate-400">ใส่ลิ้งก์ Google Map ที่มีพิกัดเพื่อคำนวณระยะทางอัตโนมัติ</span>`;
    }
  }
}

/**
 * Pop-up showing upcoming trip route organized day-by-day (collapsible accordion),
 * hotel Direct Google Maps, segment distance & travel time, stay duration, and inline single-stop Edit popup!
 */
export async function openUpcomingTripPopup(trip, { preserveExpanded = false } = {}) {
  const modal = document.getElementById('upcoming-trip-modal');
  const titleEl = document.getElementById('upcoming-modal-title');
  const subtitleEl = document.getElementById('upcoming-modal-subtitle');
  const bodyEl = document.getElementById('upcoming-modal-body');
  const editBtn = document.getElementById('upcoming-modal-edit-btn');
  if (!modal || !trip) return;

  if (!preserveExpanded || activePopupTripId !== trip.id) {
    expandedPopupDays.clear();
    activePopupTripId = trip.id;
  }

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

  // Render Home Starting Origin (if enabled) + Hotels section + Day-by-Day Accordion
  let html = '';
  const homeOrigin = getActiveHomeOrigin();

  if (homeOrigin) {
    const homeMapLink = buildGoogleMapsPlaceUrl(homeOrigin);
    html += `
      <div class="mb-4">
        <div class="text-xs font-semibold uppercase tracking-wide text-sky-700 mb-2 flex items-center gap-1.5">
          <i data-lucide="home" class="w-4 h-4"></i> จุดเริ่มต้นการเดินทาง (วันแรก)
        </div>
        <div class="p-3.5 rounded-2xl bg-sky-50/80 border border-sky-100 flex items-center justify-between gap-2">
          <div class="min-w-0 flex-1">
            <div class="font-semibold text-sm text-slate-800 break-words leading-snug">🏠 ${escapeHtml(homeOrigin.name)}</div>
            <div class="text-xs text-slate-500 break-words leading-snug">${escapeHtml(homeOrigin.address && !homeOrigin.address.startsWith('http') ? homeOrigin.address : 'ใช้ที่อยู่เริ่มต้นจากหน้าข้อมูลโปรไฟล์')}</div>
          </div>
          <a href="${escapeHtml(homeMapLink)}" target="_blank" rel="noopener" class="shrink-0 px-3 py-1.5 rounded-xl bg-white text-sky-700 border border-sky-200 hover:bg-sky-600 hover:text-white text-xs font-medium inline-flex items-center gap-1 transition shadow-sm">
            <i data-lucide="map-pin" class="w-3.5 h-3.5"></i> ดูหมุด
          </a>
        </div>
      </div>
    `;
  }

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
                  <div class="min-w-0 flex-1">
                    <div class="font-semibold text-sm text-slate-800 break-words leading-snug">${escapeHtml(h.name)}</div>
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
    const allDayKeys = Array.from(groupedByDate.keys());
    const allExpanded = allDayKeys.length > 0 && allDayKeys.every((k) => expandedPopupDays.has(k));
    const segmentJobsByDay = new Map();
    let dayNum = 0;

    html += `
      <div class="mb-3 flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-slate-500">เลือกวันที่ต้องการดู (${allDayKeys.length} วัน)</span>
        <button type="button" id="popup-toggle-all-days-btn" class="px-3 py-1 rounded-full bg-white/85 hover:bg-white border border-slate-200 text-[11px] font-medium text-sky-700 transition shrink-0">
          ${allExpanded ? 'พับเก็บทั้งหมด' : 'กางดูทั้งหมด'}
        </button>
      </div>
    `;

    for (const [dateKey, dayStops] of groupedByDate.entries()) {
      dayNum++;
      const dayHotel = getHotelForDate(hotels, dateKey);
      const dayLabel = dateKey === 'ยังไม่ระบุวัน' ? dateKey : `วันที่ ${dayNum} • ${formatThaiDate(dateKey)}`;
      const dayStartLabel =
        dayNum === 1 && homeOrigin
          ? `🏠 ${homeOrigin.name}`
          : dayHotel
            ? `🏨 ${dayHotel.name}`
            : '';
      const isOpen = expandedPopupDays.has(dateKey);
      const dayJobs = [];
      segmentJobsByDay.set(dateKey, dayJobs);

      html += `
        <div class="mb-3">
          <button type="button" data-popup-day-toggle="${escapeHtml(dateKey)}" class="day-accordion-header ${isOpen ? 'is-open' : ''} w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between gap-2 text-left">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-center gap-1.5">
                <span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-sky-100/90 text-sky-800 text-xs font-semibold">
                  <i data-lucide="calendar-days" class="w-3.5 h-3.5 shrink-0"></i> ${escapeHtml(dayLabel)}
                </span>
                <span class="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[11px] font-medium">${dayStops.length} สถานที่</span>
              </div>
              ${dayStartLabel ? `<div class="text-[11px] text-slate-500 mt-1 break-words leading-snug">เริ่มเดินทางจาก: ${escapeHtml(dayStartLabel)}</div>` : ''}
            </div>
            <i data-lucide="chevron-down" class="w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}"></i>
          </button>

          <div data-popup-day-panel="${escapeHtml(dateKey)}" class="${isOpen ? '' : 'hidden'} mt-2.5 space-y-3">
      `;

      dayStops.forEach((stop, idx) => {
        const originPoint =
          idx === 0
            ? dayNum === 1 && homeOrigin
              ? homeOrigin
              : dayHotel
            : dayStops[idx - 1];
        const segId = `seg_${dayNum}_${idx}`;
        const directUrl = buildGoogleMapsDirectionUrl(originPoint, stop);
        const placeUrl = buildGoogleMapsPlaceUrl(stop);
        const noteList = getStopNoteItems(stop);
        const stay = computeStayDuration(stop.time, stop.departTime);

        if (originPoint && stop) {
          dayJobs.push({ segId, from: originPoint, to: stop });
        }

        html += `
          <div class="timeline-connector pl-16 relative">
            <div class="absolute left-0 top-1 w-14 flex flex-col gap-1">
              <div class="py-1 px-1 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white text-center shadow-md">
                <div class="text-[9px] leading-none opacity-85">ถึง</div>
                <div class="text-[11px] font-semibold tabular-nums leading-tight mt-0.5">${escapeHtml(stop.time || `#${idx + 1}`)}</div>
              </div>
              ${
                stop.departTime
                  ? `<div class="py-1 px-1 rounded-xl bg-amber-50 border border-amber-200/80 text-amber-800 text-center shadow-sm">
                      <div class="text-[9px] leading-none text-amber-600">ออก</div>
                      <div class="text-[11px] font-semibold tabular-nums leading-tight mt-0.5">${escapeHtml(stop.departTime)}</div>
                    </div>`
                  : ''
              }
            </div>
            <div class="p-3.5 rounded-2xl bg-white/85 border border-slate-200/70 shadow-sm hover:border-sky-300 transition">
              ${
                originPoint
                  ? `<div id="${segId}" class="mb-2.5 p-2 rounded-xl bg-slate-50/90 border border-slate-200/60 space-y-1.5">
                      <div class="text-xs text-slate-700 flex items-start gap-1.5 min-w-0">
                        <i data-lucide="${originPoint.isHome ? 'home' : 'route'}" class="w-3.5 h-3.5 text-sky-500 shrink-0 mt-0.5"></i>
                        <span class="break-words leading-snug"><strong>${originPoint.isHome ? '🏠 ' : ''}${escapeHtml(originPoint.name)}</strong> → <strong>${escapeHtml(stop.name)}</strong></span>
                      </div>
                      <div class="seg-metrics flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">กำลังคำนวณระยะทาง...</div>
                    </div>`
                  : ''
              }
              <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                <div class="min-w-0 flex-1">
                  <div class="font-semibold text-slate-800 text-sm sm:text-base break-words leading-snug">${escapeHtml(stop.name)}</div>
                  ${
                    stay
                      ? `<div class="mt-1">
                          <span class="route-pill-stay">⏳ ${escapeHtml(stay.rangeText)} (${escapeHtml(stay.durationText)})</span>
                        </div>`
                      : ''
                  }
                  <div class="text-xs text-slate-500 mt-0.5 break-words">
                    <span>${escapeHtml([stop.province, stop.country].filter(Boolean).join(', ') || 'ไม่ระบุเมือง')}</span>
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
                <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                  <a href="${escapeHtml(directUrl)}" target="_blank" rel="noopener" class="btn-emerald px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5">
                    <i data-lucide="navigation-2" class="w-3.5 h-3.5"></i> นำทาง Google Map
                  </a>
                  <button type="button" data-popup-edit-stop="${escapeHtml(stop.id)}" title="แก้ไขสถานที่นี้" class="px-2.5 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-700 text-xs font-medium inline-flex items-center gap-1 transition">
                    <i data-lucide="pencil" class="w-3.5 h-3.5"></i> แก้ไข
                  </button>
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

    // Bind Expand All / Collapse All
    bodyEl.querySelector('#popup-toggle-all-days-btn')?.addEventListener('click', () => {
      if (allExpanded) {
        expandedPopupDays.clear();
      } else {
        allDayKeys.forEach((k) => expandedPopupDays.add(k));
      }
      openUpcomingTripPopup(trip, { preserveExpanded: true });
    });

    // Bind Day Accordion Toggles (lazy-compute route distances when a day is expanded)
    bodyEl.querySelectorAll('[data-popup-day-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dk = btn.getAttribute('data-popup-day-toggle');
        const panel = bodyEl.querySelector(`[data-popup-day-panel="${CSS.escape(dk)}"]`);
        const icon = btn.querySelector('[data-lucide="chevron-down"], svg');
        const willOpen = !expandedPopupDays.has(dk);
        if (willOpen) {
          expandedPopupDays.add(dk);
          btn.classList.add('is-open');
          panel?.classList.remove('hidden');
          icon?.classList.add('rotate-180');
          computePopupSegmentJobs(segmentJobsByDay.get(dk) || []);
        } else {
          expandedPopupDays.delete(dk);
          btn.classList.remove('is-open');
          panel?.classList.add('hidden');
          icon?.classList.remove('rotate-180');
        }
        const toggleAllBtn = bodyEl.querySelector('#popup-toggle-all-days-btn');
        if (toggleAllBtn) {
          const nowAllOpen = allDayKeys.every((k) => expandedPopupDays.has(k));
          toggleAllBtn.textContent = nowAllOpen ? 'พับเก็บทั้งหมด' : 'กางดูทั้งหมด';
        }
      });
    });

    // Bind inline single-stop Edit popup button (no navigation away!)
    bodyEl.querySelectorAll('[data-popup-edit-stop]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const stopId = btn.getAttribute('data-popup-edit-stop');
        navCallbacks.openQuickEditStop(trip, stopId, (updatedTrip) => {
          openUpcomingTripPopup(updatedTrip, { preserveExpanded: true });
        });
      });
    });

    refreshIcons();

    // Compute route distances for any already-expanded days
    for (const dk of expandedPopupDays) {
      const jobs = segmentJobsByDay.get(dk);
      if (jobs && jobs.length > 0) {
        computePopupSegmentJobs(jobs);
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
        <div data-fav-mem="${mem.id}" class="glass-card glass-card-hover rounded-[1.75rem] overflow-hidden cursor-pointer flex flex-col group">
          <div class="relative h-48 bg-gradient-to-br from-slate-200/80 via-slate-100 to-white overflow-hidden">
            ${
              src
                ? isVideo
                  ? `<video src="${escapeHtml(src)}" class="w-full h-full object-cover" muted playsinline preload="metadata"></video>`
                  : `<img src="${escapeHtml(src)}" alt="${escapeHtml(mem.place)}" class="w-full h-full object-cover group-hover:scale-105 transition duration-500">`
                : `<div class="w-full h-full flex flex-col items-center justify-center text-slate-400">
                     <i data-lucide="image" class="w-8 h-8 mb-1 opacity-60"></i>
                     <span class="text-xs">ไม่มีรูปภาพ</span>
                   </div>`
            }
            <div class="absolute inset-0 bg-gradient-to-t from-black/55 via-black/10 to-transparent pointer-events-none"></div>

            <!-- Floating Top Glass Pill (Spatial Media Card Style) -->
            <div class="absolute top-3 left-3 right-3 flex items-center justify-between gap-1.5">
              <span class="px-2.5 py-1 rounded-full bg-white/85 backdrop-blur-md text-[#1d1d1f] text-[11px] font-medium truncate shadow-sm">
                ${escapeHtml(mem.country)} • ${escapeHtml(mem.province)}
              </span>
              ${
                mediaCount > 0
                  ? `<span class="px-2 py-0.5 rounded-full bg-black/45 backdrop-blur-md text-white text-[10px] shrink-0">${mediaCount} ไฟล์</span>`
                  : ''
              }
            </div>

            <!-- Bottom Overlay Title + Circular Play/Preview Button (Matches Reference Layout) -->
            <div class="absolute bottom-3 left-3.5 right-3 flex items-end justify-between gap-2">
              <div class="min-w-0 text-white">
                <div class="text-xs leading-none mb-1 drop-shadow">${starsHtml}</div>
                <h4 class="font-semibold text-sm sm:text-base leading-snug line-clamp-1 drop-shadow">${escapeHtml(mem.place)}</h4>
                <div class="text-[11px] text-white/80">${formatThaiDate(mem.visitDate)}</div>
              </div>
              <span class="w-9 h-9 rounded-full bg-white text-[#1d1d1f] flex items-center justify-center shadow-lg shrink-0 group-hover:scale-110 transition">
                <i data-lucide="${isVideo ? 'play' : 'eye'}" class="w-4 h-4 ${isVideo ? 'fill-current' : ''}"></i>
              </span>
            </div>
          </div>
          ${
            mem.note
              ? `<div class="px-4 py-2.5 text-xs text-[#6e6e73] line-clamp-1 bg-white/55">${escapeHtml(mem.note)}</div>`
              : ''
          }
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
