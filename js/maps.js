// Trip Pocket — Google Maps Analyzer, Free OSRM Distance/Duration & Leaflet Maps

const routeCache = new Map();

/**
 * Parse latitude, longitude and optional place name from common Google Maps URLs
 * Supports:
 * - https://www.google.com/maps/place/Name/@13.7563,100.5018,17z/...
 * - https://www.google.com/maps/...!3d35.7147651!4d139.7966553...
 * - https://maps.google.com/?q=13.7563,100.5018
 * - https://www.google.com/maps/search/?api=1&query=13.7563,100.5018
 * - Plain coordinates: "13.7563, 100.5018"
 */
export function parseGoogleMapsLink(rawUrl) {
  const input = String(rawUrl || '').trim();
  if (!input) return { lat: null, lng: null, placeHint: '', isShortLink: false };

  // Plain coordinate pair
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

  // Priority 1: Exact pin !3dLAT!4dLNG (more accurate than viewport @lat,lng)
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
 * Build a 100% Free Direct Google Maps Link (either directions from origin -> dest, or open destination)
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

  // If destination has no coords/label, fallback to its raw mapUrl
  if (!destParam && destination?.mapUrl) {
    return destination.mapUrl;
  }

  if (origParam && destParam) {
    return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(origParam)}&destination=${encodeURIComponent(destParam)}&travelmode=driving`;
  }

  if (destParam) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destParam)}&travelmode=driving`;
  }

  return destination?.mapUrl || 'https://www.google.com/maps';
}

export function buildGoogleMapsPlaceUrl(item) {
  if (item?.mapUrl && /^https?:\/\//i.test(item.mapUrl)) {
    return item.mapUrl;
  }
  if (item?.lat != null && item?.lng != null) {
    return `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
  }
  const label = [item?.name, item?.province, item?.country].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(label || 'Thailand')}`;
}

/**
 * Haversine distance in km (offline fallback)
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
 * Automatically falls back to Haversine + road-factor estimation if offline or across oceans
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
  if (routeCache.has(key)) {
    return routeCache.get(key);
  }

  const straightKm = haversineKm(fromPt.lat, fromPt.lng, toPt.lat, toPt.lng);

  // If very far (> 1500km, likely flight) don't query car road routing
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

  // Try free OSRM public road routing with short timeout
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
    // Silent fallback to Haversine
  }

  // Road-factor estimate fallback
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
// Interactive Leaflet Map Picker Modal
// ==========================================
let pickerMap = null;
let pickerMarker = null;
let pickerCallback = null;
let pickerCoords = { lat: 13.7563, lng: 100.5018 };

export function openMapPicker({ lat, lng, title = 'ปักหมุดพิกัดสถานที่', onConfirm }) {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  pickerCallback = onConfirm;
  pickerCoords = {
    lat: lat != null && !isNaN(lat) ? Number(lat) : 13.7563,
    lng: lng != null && !isNaN(lng) ? Number(lng) : 100.5018
  };

  document.getElementById('map-picker-title').textContent = title;
  document.getElementById('map-picker-coords-label').textContent =
    `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
  document.getElementById('map-picker-search').value = '';
  modal.classList.remove('hidden');

  setTimeout(() => {
    if (!window.L) return;
    if (!pickerMap) {
      pickerMap = L.map('leaflet-picker-canvas').setView([pickerCoords.lat, pickerCoords.lng], 12);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap'
      }).addTo(pickerMap);

      pickerMarker = L.marker([pickerCoords.lat, pickerCoords.lng], { draggable: true }).addTo(pickerMap);

      const updatePos = (newLat, newLng) => {
        pickerCoords = {
          lat: Number(newLat.toFixed(6)),
          lng: Number(newLng.toFixed(6))
        };
        pickerMarker.setLatLng([pickerCoords.lat, pickerCoords.lng]);
        document.getElementById('map-picker-coords-label').textContent =
          `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
      };

      pickerMap.on('click', (e) => updatePos(e.latlng.lat, e.latlng.lng));
      pickerMarker.on('dragend', () => {
        const p = pickerMarker.getLatLng();
        updatePos(p.lat, p.lng);
      });
    } else {
      pickerMap.invalidateSize();
      pickerMap.setView([pickerCoords.lat, pickerCoords.lng], 12);
      pickerMarker.setLatLng([pickerCoords.lat, pickerCoords.lng]);
    }
  }, 120);
}

export function initMapPickerControls() {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('close-map-picker')?.addEventListener('click', closeModal);
  document.getElementById('cancel-map-picker')?.addEventListener('click', closeModal);

  document.getElementById('confirm-map-picker')?.addEventListener('click', () => {
    if (typeof pickerCallback === 'function') {
      pickerCallback({ ...pickerCoords });
    }
    closeModal();
  });

  // Free OpenStreetMap Nominatim place search
  document.getElementById('map-picker-search-btn')?.addEventListener('click', async () => {
    const query = document.getElementById('map-picker-search').value.trim();
    if (!query || !pickerMap) return;
    const btn = document.getElementById('map-picker-search-btn');
    btn.disabled = true;
    btn.textContent = 'กำลังค้นหา...';
    try {
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`
      );
      const list = await resp.json();
      if (list && list[0]) {
        const lat = parseFloat(list[0].lat);
        const lng = parseFloat(list[0].lon);
        pickerCoords = { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        pickerMap.setView([lat, lng], 14);
        pickerMarker.setLatLng([lat, lng]);
        document.getElementById('map-picker-coords-label').textContent =
          `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
      }
    } catch (err) {
      console.warn('Nominatim search failed:', err);
    } finally {
      btn.disabled = false;
      btn.textContent = 'ค้นหา';
    }
  });
}

// ==========================================
// World Memories Interactive Map (Leaflet)
// ==========================================
let worldMap = null;
let worldMarkersLayer = null;

export function renderWorldMemoriesMap(containerId, memories) {
  const el = document.getElementById(containerId);
  if (!el || !window.L) return;

  if (!worldMap) {
    worldMap = L.map(containerId).setView([20, 100], 3);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap'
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
