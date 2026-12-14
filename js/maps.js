// Trip Pocket — Google Maps Analyzer, Free OSRM Distance/Duration, Route Optimizer & Google-Style Map Picker

import { resolveShortMapLinkViaScript } from './cloud.js';

const routeCache = new Map();

/**
 * Parse latitude, longitude and optional place name from common Google Maps URLs
 */
export function parseGoogleMapsLink(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return { lat: null, lng: null, placeHint: '', isShortLink: false };

  const plainMatch = input.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (plainMatch) {
    return {
      lat: parseFloat(plainMatch[1]),
      lng: parseFloat(plainMatch[2]),
      placeHint: '',
      isShortLink: false
    };
  }

  let lat = null;
  let lng = null;
  let placeHint = '';

  // Priority 1: Exact pin !3dLAT!4dLNG
  const pinMatch = input.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pinMatch) {
    lat = parseFloat(pinMatch[1]);
    lng = parseFloat(pinMatch[2]);
  }

  // Priority 2: Viewport @lat,lng
  if (lat === null) {
    const atMatch = input.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      lat = parseFloat(atMatch[1]);
      lng = parseFloat(atMatch[2]);
    }
  }

  // Priority 3: Query params ?q=lat,lng or query=lat,lng or ll=lat,lng
  if (lat === null) {
    const qMatch = input.match(/[?&](?:q|query|ll|center|destination)=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/i);
    if (qMatch) {
      lat = parseFloat(qMatch[1]);
      lng = parseFloat(qMatch[2]);
    }
  }

  // Extract readable place name from /place/<NAME>/
  const placeMatch = input.match(/\/maps\/place\/([^/@?]+)/i);
  if (placeMatch && placeMatch[1]) {
    try {
      placeHint = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
    } catch (_) {
      placeHint = placeMatch[1].replace(/\+/g, ' ');
    }
  }

  const isShortLink = /(maps\.app\.goo\.gl|goo\.gl\/maps)/i.test(input);
  const validCoords =
    lat !== null &&
    lng !== null &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180;

  return {
    lat: validCoords ? Number(lat.toFixed(6)) : null,
    lng: validCoords ? Number(lng.toFixed(6)) : null,
    placeHint,
    isShortLink
  };
}

/**
 * Parse a Google Maps URL and automatically expand short links (maps.app.goo.gl) via Apps Script if needed
 */
export async function parseOrExpandGoogleMapsLink(rawUrl) {
  const input = String(rawUrl || '').trim();
  let parsed = parseGoogleMapsLink(input);
  if (parsed.lat !== null && parsed.lng !== null) {
    return { ...parsed, expandedUrl: input };
  }
  if (parsed.isShortLink) {
    const expanded = await resolveShortMapLinkViaScript(input);
    if (expanded) {
      const expandedParsed = parseGoogleMapsLink(expanded);
      return { ...expandedParsed, expandedUrl: expanded, isShortLink: true };
    }
  }
  return { ...parsed, expandedUrl: input };
}

/**
 * Build a 100% Free Direct Google Maps Directions URL
 */
export function buildGoogleMapsDirectionUrl(origin, destination) {
  const toParam = (pt) => {
    if (!pt) return '';
    if (pt.lat !== null && pt.lat !== undefined && pt.lng !== null && pt.lng !== undefined && pt.lat !== '' && pt.lng !== '') {
      return `${pt.lat},${pt.lng}`;
    }
    const label = [pt.name, pt.province, pt.country].filter(Boolean).join(', ');
    return label || '';
  };

  const destParam = toParam(destination);
  const origParam = toParam(origin);

  if (!destParam && destination?.mapUrl) return destination.mapUrl;

  if (origParam && destParam) {
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origParam)}&destination=${encodeURIComponent(destParam)}&travelmode=driving`;
  }
  if (destParam) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destParam)}&travelmode=driving`;
  }
  return destination?.mapUrl || 'https://www.google.com/maps';
}

export function buildGoogleMapsPlaceUrl(item) {
  if (item?.mapUrl && /^https?:\/\//i.test(item.mapUrl)) return item.mapUrl;
  if (item?.lat != null && item?.lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
  }
  const label = [item?.name, item?.province, item?.country].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label || 'Thailand')}`;
}

/**
 * Haversine distance in km
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(km) {
  if (km == null || isNaN(km)) return '-';
  if (km < 1) return `${Math.round(km * 1000)} ม.`;
  if (km < 100) return `${km.toFixed(1)} กม.`;
  return `${Math.round(km).toLocaleString()} กม.`;
}

export function formatDuration(minutes) {
  if (minutes == null || isNaN(minutes)) return '-';
  const mins = Math.max(1, Math.round(minutes));
  if (mins < 60) return `${mins} นาที`;
  const hrs = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem > 0 ? `${hrs} ชม. ${rem} นาที` : `${hrs} ชม.`;
}

/**
 * Estimate travel distance & duration between 2 points using Free OSRM Public API
 */
export async function estimateRouteSegment(fromPt, toPt) {
  if (
    !fromPt || !toPt ||
    fromPt.lat == null || fromPt.lng == null ||
    toPt.lat == null || toPt.lng == null
  ) {
    return null;
  }

  const key = `${fromPt.lat},${fromPt.lng}->${toPt.lat},${toPt.lng}`;
  if (routeCache.has(key)) return routeCache.get(key);

  const straightKm = haversineKm(fromPt.lat, fromPt.lng, toPt.lat, toPt.lng);

  if (straightKm > 1500) {
    const flightMins = Math.round((straightKm / 780) * 60 + 35);
    const res = {
      distanceKm: straightKm,
      durationMin: flightMins,
      distanceText: formatDistance(straightKm),
      durationText: `${formatDuration(flightMins)} (บินโดยประมาณ)`,
      source: 'flight'
    };
    routeCache.set(key, res);
    return res;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const url = `https://router.project-osrm.org/route/v1/driving/${fromPt.lng},${fromPt.lat};${toPt.lng},${toPt.lat}?overview=false`;
    const resp = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (resp.ok) {
      const data = await resp.json();
      if (data.code === 'Ok' && data.routes && data.routes[0]) {
        const km = data.routes[0].distance / 1000;
        const mins = data.routes[0].duration / 60;
        const res = {
          distanceKm: km,
          durationMin: mins,
          distanceText: formatDistance(km),
          durationText: formatDuration(mins),
          source: 'osrm'
        };
        routeCache.set(key, res);
        return res;
      }
    }
  } catch (_) {
    // Fallback to Haversine
  }

  const estRoadKm = straightKm * 1.25;
  const avgSpeedKmh = estRoadKm < 10 ? 28 : estRoadKm < 50 ? 45 : 68;
  const estMins = Math.max(2, (estRoadKm / avgSpeedKmh) * 60);
  const res = {
    distanceKm: estRoadKm,
    durationMin: estMins,
    distanceText: `~${formatDistance(estRoadKm)}`,
    durationText: `~${formatDuration(estMins)}`,
    source: 'estimate'
  };
  routeCache.set(key, res);
  return res;
}

// ==========================================
// 1-Click Automatic Nearest-Neighbor Route Optimizer (Per Day)
// Starts from the Hotel (or first pinned stop), chains nearest -> nearest -> farthest!
// ==========================================
export function optimizeStopsByDistance(stops, hotels = []) {
  const validCoord = (p) =>
    p && p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined && !isNaN(Number(p.lat)) && !isNaN(Number(p.lng));

  // Find best hotel for a given date
  const getHotelForDate = (dateKey) => {
    const withCoords = (hotels || []).filter(validCoord);
    if (withCoords.length === 0) return null;
    const match = withCoords.find(
      (h) => (!h.checkIn || dateKey >= h.checkIn) && (!h.checkOut || dateKey <= h.checkOut)
    );
    return match || withCoords[0];
  };

  // Group stops by date preserving date order
  const grouped = new Map();
  (stops || []).forEach((s) => {
    const k = s.date || 'ยังไม่ระบุวัน';
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push({ ...s });
  });

  const optimizedAll = [];
  let totalBeforeKm = 0;
  let totalAfterKm = 0;
  let missingCoordsCount = 0;
  let optimizedDaysCount = 0;

  const computePathKm = (startPt, list) => {
    let km = 0;
    let prev = startPt;
    for (const s of list) {
      if (validCoord(prev) && validCoord(s)) {
        km += haversineKm(Number(prev.lat), Number(prev.lng), Number(s.lat), Number(s.lng));
      }
      if (validCoord(s)) prev = s;
    }
    return km;
  };

  for (const [dateKey, dayStops] of grouped.entries()) {
    const timeSlots = dayStops.map((s) => s.time || '');
    const withCoords = dayStops.filter(validCoord);
    const withoutCoords = dayStops.filter((s) => !validCoord(s));
    missingCoordsCount += withoutCoords.length;

    const startHotel = getHotelForDate(dateKey);
    totalBeforeKm += computePathKm(startHotel, dayStops);

    if (withCoords.length <= 1) {
      optimizedAll.push(...dayStops);
      totalAfterKm += computePathKm(startHotel, dayStops);
      continue;
    }

    optimizedDaysCount++;
    const remaining = [...withCoords];
    const ordered = [];

    // Starting anchor: Hotel if available; otherwise first pinned stop
    let currentAnchor = startHotel;
    if (!currentAnchor) {
      const first = remaining.shift();
      ordered.push(first);
      currentAnchor = first;
    }

    // Greedy nearest-neighbor chaining from anchor -> nearest -> next nearest -> ... -> farthest
    while (remaining.length > 0) {
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < remaining.length; i++) {
        const d = haversineKm(
          Number(currentAnchor.lat),
          Number(currentAnchor.lng),
          Number(remaining[i].lat),
          Number(remaining[i].lng)
        );
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      const nextStop = remaining.splice(bestIdx, 1)[0];
      ordered.push(nextStop);
      currentAnchor = nextStop;
    }

    const mergedDay = [...ordered, ...withoutCoords];
    // Reassign the original day's sorted time slots so timeline stays chronological
    mergedDay.forEach((s, idx) => {
      if (timeSlots[idx]) s.time = timeSlots[idx];
    });

    totalAfterKm += computePathKm(startHotel, mergedDay);
    optimizedAll.push(...mergedDay);
  }

  return {
    stops: optimizedAll,
    beforeKm: totalBeforeKm,
    afterKm: totalAfterKm,
    savedKm: Math.max(0, totalBeforeKm - totalAfterKm),
    missingCoordsCount,
    optimizedDaysCount
  };
}

// ==========================================
// Interactive Google-Powered Map Picker Modal
// ==========================================
let pickerMap = null;
let pickerMarker = null;
let pickerTileLayer = null;
let pickerCallback = null;
let pickerCoords = { lat: 13.7563, lng: 100.5018 };
let pickerMeta = { mapUrl: '', placeName: '' };

const TILE_LAYERS = {
  google: {
    url: 'https://mt1.google.com/vt/lyrs=m&hl=th&x={x}&y={y}&z={z}',
    attribution: '&copy; Google Maps'
  },
  satellite: {
    url: 'https://mt1.google.com/vt/lyrs=y&hl=th&x={x}&y={y}&z={z}',
    attribution: '&copy; Google Satellite'
  },
  osm: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap'
  }
};

function setPickerTileLayer(mode) {
  if (!pickerMap || !window.L) return;
  const spec = TILE_LAYERS[mode] || TILE_LAYERS.google;
  if (pickerTileLayer) pickerMap.removeLayer(pickerTileLayer);
  pickerTileLayer = L.tileLayer(spec.url, {
    maxZoom: 20,
    attribution: spec.attribution
  }).addTo(pickerMap);

  document.querySelectorAll('[data-map-layer]').forEach((btn) => {
    const active = btn.getAttribute('data-map-layer') === mode;
    btn.classList.toggle('bg-sky-500', active);
    btn.classList.toggle('text-white', active);
    btn.classList.toggle('bg-white/80', !active);
    btn.classList.toggle('text-slate-600', !active);
  });
}

function updatePickerPosition(newLat, newLng, zoom = null) {
  pickerCoords = {
    lat: Number(Number(newLat).toFixed(6)),
    lng: Number(Number(newLng).toFixed(6))
  };
  if (pickerMarker) pickerMarker.setLatLng([pickerCoords.lat, pickerCoords.lng]);
  if (pickerMap && zoom) pickerMap.setView([pickerCoords.lat, pickerCoords.lng], zoom);
  const label = document.getElementById('map-picker-coords-label');
  if (label) label.textContent = `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
}

export function openMapPicker({ lat, lng, initialQuery = '', title = 'ค้นหาและปักหมุดสถานที่ (Google Maps)', onConfirm }) {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  pickerCallback = onConfirm;
  pickerMeta = { mapUrl: '', placeName: '', fromLink: false };
  pickerCoords = {
    lat: lat != null && !isNaN(lat) ? Number(lat) : 13.7563,
    lng: lng != null && !isNaN(lng) ? Number(lng) : 100.5018
  };

  document.getElementById('map-picker-title').textContent = title;
  document.getElementById('map-picker-coords-label').textContent =
    `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
  const searchEl = document.getElementById('map-picker-search');
  if (searchEl) searchEl.value = initialQuery || '';
  const pasteEl = document.getElementById('map-picker-gmap-paste');
  if (pasteEl) pasteEl.value = '';
  const pasteStatus = document.getElementById('map-picker-paste-status');
  if (pasteStatus) pasteStatus.textContent = '';
  const resultsEl = document.getElementById('map-picker-results');
  if (resultsEl) {
    resultsEl.innerHTML = '';
    resultsEl.classList.add('hidden');
  }

  modal.classList.remove('hidden');

  setTimeout(() => {
    if (!window.L) return;
    if (!pickerMap) {
      pickerMap = L.map('leaflet-picker-canvas').setView([pickerCoords.lat, pickerCoords.lng], 13);
      setPickerTileLayer('google');

      pickerMarker = L.marker([pickerCoords.lat, pickerCoords.lng], { draggable: true }).addTo(pickerMap);

      pickerMap.on('click', (e) => updatePickerPosition(e.latlng.lat, e.latlng.lng));
      pickerMarker.on('dragend', () => {
        const p = pickerMarker.getLatLng();
        updatePickerPosition(p.lat, p.lng);
      });
    } else {
      pickerMap.invalidateSize();
      updatePickerPosition(pickerCoords.lat, pickerCoords.lng, 14);
    }
  }, 120);
}

async function runMultiSourcePlaceSearch(query) {
  const results = [];
  const seen = new Set();
  const addItem = (name, sub, lat, lng) => {
    const key = `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ name, sub, lat: Number(lat), lng: Number(lng) });
  };

  // Source 1: Nominatim with Thai + English language support
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=6&accept-language=th,en&q=${encodeURIComponent(query)}`;
    const r = await fetch(nomUrl);
    if (r.ok) {
      const list = await r.json();
      (list || []).forEach((item) => {
        const parts = String(item.display_name || '').split(',').map((s) => s.trim());
        addItem(parts[0] || query, parts.slice(1, 4).join(', '), item.lat, item.lon);
      });
    }
  } catch (_) {}

  // Source 2: Photon (Komoot) — great fuzzy matching for POIs
  if (results.length < 4) {
    try {
      const phUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6`;
      const r = await fetch(phUrl);
      if (r.ok) {
        const data = await r.json();
        (data.features || []).forEach((f) => {
          const p = f.properties || {};
          const [lng, lat] = f.geometry?.coordinates || [];
          if (lat != null && lng != null) {
            const sub = [p.city || p.county || p.state, p.country].filter(Boolean).join(', ');
            addItem(p.name || p.street || query, sub, lat, lng);
          }
        });
      }
    } catch (_) {}
  }

  return results.slice(0, 6);
}

export function initMapPickerControls() {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('close-map-picker')?.addEventListener('click', closeModal);
  document.getElementById('cancel-map-picker')?.addEventListener('click', closeModal);

  // Layer switch buttons (Google Map / Satellite / OSM)
  document.querySelectorAll('[data-map-layer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setPickerTileLayer(btn.getAttribute('data-map-layer'));
    });
  });

  // Direct "Open in Google Maps" search button
  document.getElementById('map-picker-open-gmaps-btn')?.addEventListener('click', () => {
    const q = document.getElementById('map-picker-search')?.value.trim() || '';
    const url = q
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`
      : `https://www.google.com/maps/@${pickerCoords.lat},${pickerCoords.lng},15z`;
    window.open(url, '_blank', 'noopener');
  });

  // Instant Google Maps Link paste box (auto-expands short maps.app.goo.gl links too!)
  const pasteInput = document.getElementById('map-picker-gmap-paste');
  const pasteStatus = document.getElementById('map-picker-paste-status');
  const handlePasteLink = async () => {
    const val = pasteInput?.value.trim() || '';
    if (!val) {
      if (pasteStatus) pasteStatus.textContent = '';
      return;
    }
    if (pasteStatus) {
      pasteStatus.innerHTML = `<span class="text-sky-600">กำลังดึงพิกัดจากลิ้งก์ Google Maps...</span>`;
    }
    const parsed = await parseOrExpandGoogleMapsLink(val);
    if (parsed.lat !== null && parsed.lng !== null) {
      updatePickerPosition(parsed.lat, parsed.lng, 16);
      pickerMeta.mapUrl = val;
      if (parsed.placeHint) {
        pickerMeta.placeName = parsed.placeHint;
        pickerMeta.fromLink = true;
        const searchBox = document.getElementById('map-picker-search');
        if (searchBox) searchBox.value = parsed.placeHint;
      }
      if (pasteStatus) {
        pasteStatus.innerHTML = `<span class="text-emerald-600 font-medium">✓ ปักหมุดตรงจุดจาก Google Maps แล้ว! ${parsed.placeHint ? `(${parsed.placeHint})` : ''}</span>`;
      }
    } else {
      if (pasteStatus) {
        pasteStatus.innerHTML = `<span class="text-amber-600">ยังไม่พบพิกัดในลิ้งก์นี้ ลองก๊อปลิ้งก์แชร์จาก Google Maps หรือคลิกปักหมุดบนแผนที่ได้เลย</span>`;
      }
    }
  };
  pasteInput?.addEventListener('change', handlePasteLink);
  pasteInput?.addEventListener('paste', () => setTimeout(handlePasteLink, 60));

  // Confirm button returns coords + optional Google Map URL & place name
  document.getElementById('confirm-map-picker')?.addEventListener('click', () => {
    if (typeof pickerCallback === 'function') {
      pickerCallback({
        ...pickerCoords,
        mapUrl: pickerMeta.mapUrl || `https://www.google.com/maps/search/?api=1&query=${pickerCoords.lat},${pickerCoords.lng}`,
        placeName: pickerMeta.placeName || '',
        fromLink: Boolean(pickerMeta.fromLink)
      });
    }
    closeModal();
  });

  // Search button & Enter key with multi-result dropdown
  const triggerSearch = async () => {
    const query = document.getElementById('map-picker-search')?.value.trim() || '';
    const resultsEl = document.getElementById('map-picker-results');
    const btn = document.getElementById('map-picker-search-btn');
    if (!query || !resultsEl) return;

    // If user pasted a Google Maps link or coordinates directly into the search bar, parse it right away!
    if (/google\.com\/maps|maps\.app\.goo\.gl|goo\.gl\/maps|^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/i.test(query)) {
      if (pasteInput) pasteInput.value = query;
      await handlePasteLink();
      return;
    }

    btn.disabled = true;
    btn.textContent = 'ค้นหา...';
    resultsEl.classList.remove('hidden');
    resultsEl.innerHTML = `<div class="p-2.5 text-xs text-slate-500">กำลังค้นหา "${query}"...</div>`;

    const list = await runMultiSourcePlaceSearch(query);
    btn.disabled = false;
    btn.textContent = 'ค้นหา';

    if (list.length === 0) {
      resultsEl.innerHTML = `
        <div class="p-3 text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
          <span>ไม่พบชื่อนี้ในแผนที่ฟรี กดค้นหาบน Google Maps โดยตรงแล้ววางลิ้งก์แชร์ได้เลย</span>
          <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}" target="_blank" rel="noopener" class="px-2.5 py-1 rounded-lg bg-sky-500 text-white font-medium">
            เปิด Google Maps ↗
          </a>
        </div>
      `;
      return;
    }

    resultsEl.innerHTML = list
      .map(
        (item, idx) => `
        <button type="button" data-pick-res="${idx}" class="w-full text-left px-3 py-2 hover:bg-sky-50 border-b border-slate-100 last:border-0 transition flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-xs font-semibold text-slate-800 truncate">${item.name}</div>
            <div class="text-[11px] text-slate-400 truncate">${item.sub || ''}</div>
          </div>
          <span class="text-[10px] text-sky-600 shrink-0 pt-0.5">เลือก</span>
        </button>
      `
      )
      .join('');

    resultsEl.querySelectorAll('[data-pick-res]').forEach((b) => {
      b.addEventListener('click', () => {
        const chosen = list[Number(b.getAttribute('data-pick-res'))];
        if (!chosen) return;
        updatePickerPosition(chosen.lat, chosen.lng, 16);
        pickerMeta.placeName = chosen.name;
        resultsEl.classList.add('hidden');
      });
    });

    // Also jump map to first result immediately for preview
    updatePickerPosition(list[0].lat, list[0].lng, 15);
  };

  document.getElementById('map-picker-search-btn')?.addEventListener('click', triggerSearch);
  document.getElementById('map-picker-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerSearch();
    }
  });
}

// ==========================================
// World Memories Interactive Map (Leaflet with Google Maps Thai tiles)
// ==========================================
let worldMap = null;
let worldMarkersLayer = null;

export function renderWorldMemoriesMap(containerId, memories) {
  const el = document.getElementById(containerId);
  if (!el || !window.L) return;

  if (!worldMap) {
    worldMap = L.map(containerId).setView([20, 100], 3);
    L.tileLayer('https://mt1.google.com/vt/lyrs=m&hl=th&x={x}&y={y}&z={z}', {
      maxZoom: 19,
      attribution: '&copy; Google Maps'
    }).addTo(worldMap);
    worldMarkersLayer = L.layerGroup().addTo(worldMap);
  } else {
    worldMap.invalidateSize();
    worldMarkersLayer.clearLayers();
  }

  const pts = [];
  memories.forEach((m) => {
    if (m.lat != null && m.lng != null && !isNaN(m.lat) && !isNaN(m.lng)) {
      pts.push([m.lat, m.lng]);
      const stars = '★'.repeat(m.rating || 0) + '☆'.repeat(5 - (m.rating || 0));
      const popupHtml = `
        <div style="min-width:160px;font-family:Prompt,sans-serif;">
          <div style="font-weight:600;color:#0f172a;font-size:13px;">${m.place}</div>
          <div style="color:#64748b;font-size:11px;">${m.province}, ${m.country}</div>
          <div style="color:#f59e0b;font-size:12px;margin:2px 0;">${stars}</div>
          <div style="color:#0284c7;font-size:11px;">${m.visitDate || ''}</div>
        </div>
      `;
      L.marker([m.lat, m.lng]).bindPopup(popupHtml).addTo(worldMarkersLayer);
    }
  });

  if (pts.length > 0) {
    worldMap.fitBounds(pts, { padding: [36, 36], maxZoom: 12 });
  }
}
