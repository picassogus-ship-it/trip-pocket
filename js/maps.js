// Trip Pocket — Google Maps Link Analyzer, Official Google Maps JS SDK Picker (Places API New + AdvancedMarkerElement) & Free Route Optimizer

import {
  getCloudConfig,
  saveCloudConfig,
  ensureRuntimeMapsConfig,
  resolveMapLinkRemote
} from './cloud.js';

const routeCache = new Map();
const resolvedLinkCache = new Map();

function isValidLatLng(lat, lng) {
  return (
    lat !== null &&
    lng !== null &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

function isGenericPlaceLabel(str) {
  if (!str) return true;
  const s = String(str).trim();
  if (!s) return true;
  if (/^(google\s*maps?|google\s*แผนที่|แผนที่|dropped\s*pin|ปักหมุด)$/i.test(s)) return true;
  if (/^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(s)) return true;
  if (/^\d+°/.test(s)) return true;
  return false;
}

/**
 * Parse latitude, longitude and optional place name from Google Maps URLs or share text
 */
export function parseGoogleMapsLink(rawInput) {
  const fullText = String(rawInput || '').trim();
  if (!fullText) {
    return { lat: null, lng: null, placeHint: '', isShortLink: false, isGoogleMapsLink: false, cleanUrl: '' };
  }

  // Plain coordinate pair e.g. "12.57174, 101.89906"
  const plainMatch = fullText.match(/^(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)$/);
  if (plainMatch) {
    const lat = parseFloat(plainMatch[1]);
    const lng = parseFloat(plainMatch[2]);
    return {
      lat: isValidLatLng(lat, lng) ? Number(lat.toFixed(6)) : null,
      lng: isValidLatLng(lat, lng) ? Number(lng.toFixed(6)) : null,
      placeHint: '',
      isShortLink: false,
      isGoogleMapsLink: false,
      cleanUrl: ''
    };
  }

  // Extract URL token if user pasted mobile share text like: "Avika bed&brew https://maps.app.goo.gl/..."
  const urlTokenMatch = fullText.match(/https?:\/\/[^\s"'<>]+/i);
  const input = urlTokenMatch ? urlTokenMatch[0] : fullText;
  const prefixText = urlTokenMatch
    ? fullText.replace(input, '').replace(/^[\s\-–—:·•]+|[\s\-–—:·•]+$/g, '').trim()
    : '';

  let decoded = input;
  try {
    decoded = decodeURIComponent(input);
  } catch (_) {}

  let lat = null;
  let lng = null;
  let placeHint = '';

  // Priority 1: Exact pin !3dLAT!4dLNG (take last match in URL for accuracy)
  const pinMatches = [...input.matchAll(/!3d(-?\d+\.\d{3,})!4d(-?\d+\.\d{3,})/g)];
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    lat = parseFloat(last[1]);
    lng = parseFloat(last[2]);
  }

  // Priority 2: Embed !2dLNG!3dLAT
  if (!isValidLatLng(lat, lng)) {
    const pbMatch = input.match(/!2d(-?\d+\.\d{3,})!3d(-?\d+\.\d{3,})/);
    if (pbMatch) {
      lng = parseFloat(pbMatch[1]);
      lat = parseFloat(pbMatch[2]);
    }
  }

  // Priority 3: /maps/search/LAT,+LNG (very common on mobile dropped-pin redirects)
  if (!isValidLatLng(lat, lng)) {
    const searchCoord = decoded.match(/\/maps\/search\/(-?\d{1,2}\.\d{3,})[\s,+]+(-?\d{1,3}\.\d{3,})/);
    if (searchCoord) {
      lat = parseFloat(searchCoord[1]);
      lng = parseFloat(searchCoord[2]);
    }
  }

  // Priority 4: Query params ?q=lat,lng / query= / ll= / center= / destination=
  if (!isValidLatLng(lat, lng)) {
    const qMatch = decoded.match(/[?&](?:q|query|ll|center|destination|sll|daddr|viewpoint)=(-?\d{1,2}\.\d{3,})[\s,+]+(-?\d{1,3}\.\d{3,})/i);
    if (qMatch) {
      lat = parseFloat(qMatch[1]);
      lng = parseFloat(qMatch[2]);
    }
  }

  // Priority 5: Viewport @lat,lng
  if (!isValidLatLng(lat, lng)) {
    const atMatch = input.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
    if (atMatch) {
      lat = parseFloat(atMatch[1]);
      lng = parseFloat(atMatch[2]);
    }
  }

  // Extract readable place name from /maps/place/<NAME>/
  const placeMatch = input.match(/\/maps\/place\/([^/@?&]+)/i);
  if (placeMatch && placeMatch[1]) {
    try {
      const candidate = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      if (!isGenericPlaceLabel(candidate)) placeHint = candidate;
    } catch (_) {
      const candidate = placeMatch[1].replace(/\+/g, ' ').trim();
      if (!isGenericPlaceLabel(candidate)) placeHint = candidate;
    }
  }

  // Or from ?q=<NAME> / /maps/search/<NAME>
  if (!placeHint) {
    try {
      const u = new URL(input);
      const qVal = u.searchParams.get('q') || u.searchParams.get('query') || '';
      if (qVal && !isGenericPlaceLabel(qVal)) {
        placeHint = qVal.split(' · ')[0].trim();
      }
    } catch (_) {}
  }

  if (!placeHint) {
    const sMatch = input.match(/\/maps\/search\/([^/@?&]+)/i);
    if (sMatch && sMatch[1]) {
      try {
        const candidate = decodeURIComponent(sMatch[1].replace(/\+/g, ' ')).trim();
        if (!isGenericPlaceLabel(candidate)) placeHint = candidate;
      } catch (_) {}
    }
  }

  if (!placeHint && prefixText && !isGenericPlaceLabel(prefixText)) {
    placeHint = prefixText;
  }

  const isShortLink = /(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(input);
  const isGoogleMapsLink =
    isShortLink || /(google\.[a-z.]+\/maps|maps\.google\.[a-z.]+)/i.test(input);
  const valid = isValidLatLng(lat, lng);

  return {
    lat: valid ? Number(lat.toFixed(6)) : null,
    lng: valid ? Number(lng.toFixed(6)) : null,
    placeHint,
    isShortLink,
    isGoogleMapsLink,
    cleanUrl: urlTokenMatch ? input : ''
  };
}

/**
 * Parse ANY Google Maps URL/text and automatically resolve short links & missing coordinates/names via server
 */
export async function parseOrExpandGoogleMapsLink(rawInput) {
  const input = String(rawInput || '').trim();
  if (!input) {
    return { lat: null, lng: null, placeHint: '', expandedUrl: '', isShortLink: false, isGoogleMapsLink: false };
  }

  if (resolvedLinkCache.has(input)) {
    return resolvedLinkCache.get(input);
  }

  const parsed = parseGoogleMapsLink(input);

  // If we already have BOTH exact coordinates AND place name on a full URL, return immediately
  if (!parsed.isShortLink && parsed.lat !== null && parsed.lng !== null && parsed.placeHint) {
    const instant = { ...parsed, expandedUrl: parsed.cleanUrl || input };
    resolvedLinkCache.set(input, instant);
    return instant;
  }

  // Whenever it's a short link OR a Google Maps URL missing coordinates or place name, query server resolver
  if (parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint))) {
    const remote = await resolveMapLinkRemote(input);
    if (remote) {
      const fromExpanded = remote.expandedUrl ? parseGoogleMapsLink(remote.expandedUrl) : { lat: null, lng: null, placeHint: '' };
      const finalLat = remote.lat ?? fromExpanded.lat ?? parsed.lat;
      const finalLng = remote.lng ?? fromExpanded.lng ?? parsed.lng;
      const finalPlace =
        (!isGenericPlaceLabel(remote.placeName) ? remote.placeName : '') ||
        fromExpanded.placeHint ||
        parsed.placeHint ||
        '';

      const resolved = {
        lat: isValidLatLng(finalLat, finalLng) ? Number(Number(finalLat).toFixed(6)) : null,
        lng: isValidLatLng(finalLat, finalLng) ? Number(Number(finalLng).toFixed(6)) : null,
        placeHint: finalPlace,
        expandedUrl: remote.expandedUrl || parsed.cleanUrl || input,
        isShortLink: parsed.isShortLink,
        isGoogleMapsLink: true
      };
      if (resolved.lat !== null) {
        resolvedLinkCache.set(input, resolved);
      }
      return resolved;
    }
  }

  return { ...parsed, expandedUrl: parsed.cleanUrl || input };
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
    if (pt.address && String(pt.address).trim() && !/^https?:\/\//i.test(pt.address)) {
      return String(pt.address).trim();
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
  if (item?.lat != null && item?.lng != null && item?.lat !== '' && item?.lng !== '') {
    return `https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`;
  }
  if (item?.address && String(item.address).trim() && !/^https?:\/\//i.test(item.address)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(String(item.address).trim())}`;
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
  } catch (_) {}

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
// Day 1 starts from Home Location (when active & pinned), Day 2+ starts from Hotel!
// ==========================================
export function optimizeStopsByDistance(stops, hotels = [], homeOrigin = null) {
  const validCoord = (p) =>
    p && p.lat !== null && p.lat !== undefined && p.lng !== null && p.lng !== undefined && !isNaN(Number(p.lat)) && !isNaN(Number(p.lng));

  const getHotelForDate = (dateKey) => {
    const withCoords = (hotels || []).filter(validCoord);
    if (withCoords.length === 0) return null;
    if (!dateKey || dateKey === 'ยังไม่ระบุวัน') return withCoords[0];

    const byLatestCheckIn = (a, b) => (b.checkIn || '').localeCompare(a.checkIn || '');

    const wokeUpMatches = withCoords.filter(
      (h) => h.checkIn && dateKey > h.checkIn && (!h.checkOut || dateKey <= h.checkOut)
    );
    if (wokeUpMatches.length > 0) return wokeUpMatches.sort(byLatestCheckIn)[0];

    const inclusiveMatches = withCoords.filter(
      (h) => (!h.checkIn || dateKey >= h.checkIn) && (!h.checkOut || dateKey <= h.checkOut)
    );
    if (inclusiveMatches.length > 0) return inclusiveMatches.sort(byLatestCheckIn)[0];

    const priorHotels = withCoords.filter((h) => h.checkIn && h.checkIn <= dateKey);
    if (priorHotels.length > 0) return priorHotels.sort(byLatestCheckIn)[0];

    return withCoords[0];
  };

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

  let dayNumber = 0;
  for (const [dateKey, dayStops] of grouped.entries()) {
    dayNumber++;
    const timeSlots = dayStops.map((s) => s.time || '');
    const withCoords = dayStops.filter(validCoord);
    const withoutCoords = dayStops.filter((s) => !validCoord(s));
    missingCoordsCount += withoutCoords.length;

    // Day 1 uses Home Location when active & pinned; subsequent days use Hotel
    const startAnchor =
      dayNumber === 1 && validCoord(homeOrigin)
        ? homeOrigin
        : getHotelForDate(dateKey);

    totalBeforeKm += computePathKm(startAnchor, dayStops);

    if (withCoords.length <= 1) {
      optimizedAll.push(...dayStops);
      totalAfterKm += computePathKm(startAnchor, dayStops);
      continue;
    }

    optimizedDaysCount++;
    const remaining = [...withCoords];
    const ordered = [];

    let currentAnchor = startAnchor;
    if (!currentAnchor) {
      const first = remaining.shift();
      ordered.push(first);
      currentAnchor = first;
    }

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
    mergedDay.forEach((s, idx) => {
      if (timeSlots[idx]) s.time = timeSlots[idx];
    });

    totalAfterKm += computePathKm(startAnchor, mergedDay);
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
// Official Google Maps JavaScript API Dynamic Loader (v=weekly, th/TH)
// Uses google.maps.importLibrary('maps' | 'marker' | 'places')
// ==========================================
let loadedGmapsKey = '';
let gmapsBootstrapReady = false;

async function getActiveGoogleMapsKey() {
  const cfgKey = getCloudConfig().googleMapsApiKey;
  if (cfgKey) return cfgKey.trim();
  const envKey = await ensureRuntimeMapsConfig();
  return (envKey || '').trim();
}

export async function ensureGoogleMapsLoaded(explicitKey = '') {
  const key = (explicitKey || (await getActiveGoogleMapsKey()) || '').trim();
  if (!key) return false;

  if (gmapsBootstrapReady && loadedGmapsKey === key && window.google?.maps?.importLibrary) {
    return true;
  }

  // Official Google Maps JS API Dynamic Library Import bootstrap
  // Doc: https://developers.google.com/maps/documentation/javascript/load-maps-js-api?utm_campaign=gmp_git_agentskills_v1
  if (!window.google?.maps?.importLibrary) {
    ((g) => {
      var h, a, k, p = 'The Google Maps JavaScript API', c = 'google', l = 'importLibrary', q = '__ib__', m = document, b = window;
      b = b[c] || (b[c] = {});
      var d = b.maps || (b.maps = {}), r = new Set(), e = new URLSearchParams(),
        u = () => h || (h = new Promise(async (f, n) => {
          await (a = m.createElement('script'));
          e.set('libraries', [...r] + '');
          for (k in g) e.set(k.replace(/[A-Z]/g, (t) => '_' + t[0].toLowerCase()), g[k]);
          e.set('callback', c + '.maps.' + q);
          a.src = `https://maps.${c}apis.com/maps/api/js?` + e;
          d[q] = f;
          a.onerror = () => (h = n(Error(p + ' could not load.')));
          a.nonce = m.querySelector('script[nonce]')?.nonce || '';
          m.head.append(a);
        }));
      d[l] ? console.warn(p + ' only loads once.') : (d[l] = (f, ...n) => r.add(f) && u().then(() => d[l](f, ...n)));
    })({
      key,
      v: 'weekly',
      language: 'th',
      region: 'TH'
    });
  }

  try {
    await window.google.maps.importLibrary('maps');
    loadedGmapsKey = key;
    gmapsBootstrapReady = true;
    return true;
  } catch (err) {
    console.warn('Google Maps JS SDK load error:', err);
    return false;
  }
}

// ==========================================
// In-App "ค้นหาบนแผนที่" Modal (Official Google Maps + Fallback OSM)
// ==========================================
let gmapInstance = null;
let gmapMarker = null;
let gmapAutocompleteEl = null;
let gmapPlaceClass = null;

let fallbackLeafletMap = null;
let fallbackLeafletMarker = null;

let pickerCallback = null;
let pickerCoords = { lat: 13.7563, lng: 100.5018 };
let pickerMeta = { mapUrl: '', placeName: '', fromLink: false };
let activeMapEngine = 'none'; // 'google' | 'osm'

function extractLatLngNumbers(loc) {
  if (!loc) return null;
  const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat ?? loc.latitude);
  const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng ?? loc.longitude);
  return isValidLatLng(lat, lng) ? { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) } : null;
}

function updateSelectedInfoUI() {
  const coordsEl = document.getElementById('map-picker-coords-label');
  if (coordsEl) {
    coordsEl.textContent = `${pickerCoords.lat.toFixed(5)}, ${pickerCoords.lng.toFixed(5)}`;
  }
  const nameInput = document.getElementById('map-picker-selected-name');
  if (nameInput && pickerMeta.placeName) {
    nameInput.value = pickerMeta.placeName;
  }
}

function setPickerSelection(lat, lng, placeName = '', mapUrl = '', zoom = null, fromLink = false) {
  pickerCoords = {
    lat: Number(Number(lat).toFixed(6)),
    lng: Number(Number(lng).toFixed(6))
  };
  if (placeName) pickerMeta.placeName = placeName;
  if (mapUrl) pickerMeta.mapUrl = mapUrl;
  if (fromLink) pickerMeta.fromLink = true;

  if (activeMapEngine === 'google' && gmapInstance) {
    const pos = { lat: pickerCoords.lat, lng: pickerCoords.lng };
    if (gmapMarker) gmapMarker.position = pos;
    if (zoom) {
      gmapInstance.setCenter(pos);
      gmapInstance.setZoom(zoom);
    } else {
      gmapInstance.panTo(pos);
    }
  } else if (activeMapEngine === 'osm' && fallbackLeafletMap) {
    if (fallbackLeafletMarker) fallbackLeafletMarker.setLatLng([pickerCoords.lat, pickerCoords.lng]);
    if (zoom) fallbackLeafletMap.setView([pickerCoords.lat, pickerCoords.lng], zoom);
  }

  updateSelectedInfoUI();
}

async function mountOfficialGoogleMapPicker(initialQuery = '') {
  const gmapWrap = document.getElementById('gmap-sdk-wrapper');
  const osmWrap = document.getElementById('osm-fallback-wrapper');
  const keyBanner = document.getElementById('gmap-key-setup-banner');
  const acSlot = document.getElementById('gmap-autocomplete-slot');
  const mapCanvas = document.getElementById('gmap-picker-canvas');

  if (!mapCanvas) return false;

  const ready = await ensureGoogleMapsLoaded();
  if (!ready) return false;

  const { Map } = await window.google.maps.importLibrary('maps');
  const { AdvancedMarkerElement } = await window.google.maps.importLibrary('marker');
  const { Place, PlaceAutocompleteElement } = await window.google.maps.importLibrary('places');
  gmapPlaceClass = Place;

  activeMapEngine = 'google';
  keyBanner?.classList.add('hidden');
  osmWrap?.classList.add('hidden');
  gmapWrap?.classList.remove('hidden');

  const startPos = { lat: pickerCoords.lat, lng: pickerCoords.lng };

  if (!gmapInstance) {
    gmapInstance = new Map(mapCanvas, {
      center: startPos,
      zoom: 15,
      mapId: 'DEMO_MAP_ID', // Required for AdvancedMarkerElement
      gestureHandling: 'greedy',
      mapTypeControl: true,
      streetViewControl: false,
      fullscreenControl: false,
      internalUsageAttributionIds: ['gmp_git_agentskills_v1']
    });

    gmapMarker = new AdvancedMarkerElement({
      map: gmapInstance,
      position: startPos,
      gmpDraggable: true,
      title: 'ลากหมุดเพื่อเลือกจุดที่ต้องการ'
    });

    const onMarkerDragEnd = () => {
      const coords = extractLatLngNumbers(gmapMarker.position);
      if (coords) {
        pickerCoords = coords;
        pickerMeta.mapUrl = '';
        updateSelectedInfoUI();
      }
    };
    gmapMarker.addListener('dragend', onMarkerDragEnd);
    gmapMarker.addListener('gmp-dragend', onMarkerDragEnd);

    // Click anywhere on Google Map — if user taps a Google Maps POI icon (e.placeId), fetch its official Google Maps Name!
    gmapInstance.addListener('click', async (e) => {
      const clicked = extractLatLngNumbers(e.latLng);
      if (!clicked) return;

      if (e.placeId && gmapPlaceClass) {
        e.stop();
        try {
          const poi = new gmapPlaceClass({ id: e.placeId });
          await poi.fetchFields({
            fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI']
          });
          const poiCoords = extractLatLngNumbers(poi.location) || clicked;
          const poiName = poi.displayName || '';
          if (poiName) {
            const nameInput = document.getElementById('map-picker-selected-name');
            if (nameInput) nameInput.value = poiName;
          }
          setPickerSelection(poiCoords.lat, poiCoords.lng, poiName, poi.googleMapsURI || '', null, true);
          return;
        } catch (err) {
          console.warn('POI fetchFields fallback:', err);
        }
      }

      setPickerSelection(clicked.lat, clicked.lng, '', '', null, false);
    });
  } else {
    gmapInstance.setCenter(startPos);
    gmapInstance.setZoom(15);
    if (gmapMarker) gmapMarker.position = startPos;
  }

  // Mount modern PlaceAutocompleteElement (Places API New)
  if (acSlot && !gmapAutocompleteEl) {
    try {
      gmapAutocompleteEl = new PlaceAutocompleteElement({});
      gmapAutocompleteEl.style.colorScheme = 'light';
      gmapAutocompleteEl.style.width = '100%';
      acSlot.innerHTML = '';
      acSlot.appendChild(gmapAutocompleteEl);

      gmapAutocompleteEl.addEventListener('gmp-select', async (event) => {
        try {
          const pred = event.placePrediction;
          const place = pred ? pred.toPlace() : event.detail?.place;
          if (!place) return;
          await place.fetchFields({
            fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI']
          });
          const coords = extractLatLngNumbers(place.location);
          if (coords) {
            const name = place.displayName || '';
            const nameInput = document.getElementById('map-picker-selected-name');
            if (nameInput && name) nameInput.value = name;
            setPickerSelection(coords.lat, coords.lng, name, place.googleMapsURI || '', 17, true);
          }
        } catch (err) {
          console.warn('PlaceAutocompleteElement gmp-select error:', err);
        }
      });
    } catch (err) {
      console.warn('PlaceAutocompleteElement init fallback to searchByText:', err);
    }
  }

  // If initialQuery was provided and no custom coords yet, run Place.searchByText automatically!
  if (initialQuery && gmapPlaceClass) {
    const searchInput = document.getElementById('map-picker-search');
    if (searchInput) searchInput.value = initialQuery;
    await searchPlacesOnGoogleMap(initialQuery, true);
  }

  return true;
}

async function searchPlacesOnGoogleMap(query, autoJumpOnly = false) {
  const resultsEl = document.getElementById('map-picker-results');
  if (!query) return;

  // Use official Places API (New) Place.searchByText when Google Maps SDK is active
  if (activeMapEngine === 'google' && gmapPlaceClass) {
    try {
      if (!autoJumpOnly && resultsEl) {
        resultsEl.classList.remove('hidden');
        resultsEl.innerHTML = `<div class="p-2.5 text-xs text-slate-500">กำลังค้นหา "${query}" บน Google Maps...</div>`;
      }
      const { places } = await gmapPlaceClass.searchByText({
        textQuery: query,
        fields: ['displayName', 'formattedAddress', 'location', 'googleMapsURI'],
        language: 'th',
        maxResultCount: 6
      });

      if (places && places.length > 0) {
        const firstCoords = extractLatLngNumbers(places[0].location);
        if (firstCoords) {
          setPickerSelection(
            firstCoords.lat,
            firstCoords.lng,
            places[0].displayName || query,
            places[0].googleMapsURI || '',
            16,
            true
          );
        }

        if (!autoJumpOnly && resultsEl) {
          resultsEl.classList.remove('hidden');
          resultsEl.innerHTML = places
            .map(
              (p, idx) => `
              <button type="button" data-gplace-idx="${idx}" class="w-full text-left px-3 py-2 hover:bg-sky-50 border-b border-slate-100 last:border-0 transition flex items-start justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-slate-800 truncate">${p.displayName || query}</div>
                  <div class="text-[11px] text-slate-400 truncate">${p.formattedAddress || ''}</div>
                </div>
                <span class="text-[10px] text-sky-600 font-medium shrink-0 pt-0.5">เลือก</span>
              </button>
            `
            )
            .join('');

          resultsEl.querySelectorAll('[data-gplace-idx]').forEach((btn) => {
            btn.addEventListener('click', () => {
              const chosen = places[Number(btn.getAttribute('data-gplace-idx'))];
              const c = extractLatLngNumbers(chosen?.location);
              if (c) {
                setPickerSelection(c.lat, c.lng, chosen.displayName || query, chosen.googleMapsURI || '', 17, true);
              }
              resultsEl.classList.add('hidden');
            });
          });
        }
        return;
      }
    } catch (err) {
      console.warn('Place.searchByText error:', err);
    }
  }

  // Fallback search (OpenStreetMap Nominatim + Photon) when Google Maps API Key isn't configured yet
  if (autoJumpOnly || !resultsEl) return;
  resultsEl.classList.remove('hidden');
  resultsEl.innerHTML = `<div class="p-2.5 text-xs text-slate-500">กำลังค้นหา "${query}"...</div>`;

  const list = await runFallbackOsmSearch(query);
  if (list.length === 0) {
    resultsEl.innerHTML = `
      <div class="p-3 text-xs text-amber-700 bg-amber-50/70">
        ไม่พบชื่อนี้ในแผนที่สำรอง — แนะนำวางลิ้งก์แชร์จาก Google Maps ในช่องด้านบน หรือเปิดใช้งาน Google Maps API Key เพื่อค้นหาทุกสถานที่บน Google Maps โดยตรงครับ
      </div>
    `;
    return;
  }

  resultsEl.innerHTML = list
    .map(
      (item, idx) => `
      <button type="button" data-osm-idx="${idx}" class="w-full text-left px-3 py-2 hover:bg-sky-50 border-b border-slate-100 last:border-0 transition flex items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="text-xs font-semibold text-slate-800 truncate">${item.name}</div>
          <div class="text-[11px] text-slate-400 truncate">${item.sub || ''}</div>
        </div>
        <span class="text-[10px] text-sky-600 shrink-0 pt-0.5">เลือก</span>
      </button>
    `
    )
    .join('');

  resultsEl.querySelectorAll('[data-osm-idx]').forEach((b) => {
    b.addEventListener('click', () => {
      const chosen = list[Number(b.getAttribute('data-osm-idx'))];
      if (chosen) {
        setPickerSelection(chosen.lat, chosen.lng, chosen.name, '', 16, true);
      }
      resultsEl.classList.add('hidden');
    });
  });

  setPickerSelection(list[0].lat, list[0].lng, list[0].name, '', 15, false);
}

async function runFallbackOsmSearch(query) {
  const results = [];
  const seen = new Set();
  const addItem = (name, sub, lat, lng) => {
    const key = `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
    if (seen.has(key)) return;
    seen.add(key);
    results.push({ name, sub, lat: Number(lat), lng: Number(lng) });
  };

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

function mountFallbackOsmPicker() {
  const gmapWrap = document.getElementById('gmap-sdk-wrapper');
  const osmWrap = document.getElementById('osm-fallback-wrapper');
  const keyBanner = document.getElementById('gmap-key-setup-banner');

  activeMapEngine = 'osm';
  gmapWrap?.classList.add('hidden');
  osmWrap?.classList.remove('hidden');
  keyBanner?.classList.remove('hidden');

  setTimeout(() => {
    if (!window.L) return;
    if (!fallbackLeafletMap) {
      fallbackLeafletMap = L.map('leaflet-picker-canvas').setView([pickerCoords.lat, pickerCoords.lng], 13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(fallbackLeafletMap);

      fallbackLeafletMarker = L.marker([pickerCoords.lat, pickerCoords.lng], { draggable: true }).addTo(fallbackLeafletMap);
      fallbackLeafletMap.on('click', (e) => setPickerSelection(e.latlng.lat, e.latlng.lng));
      fallbackLeafletMarker.on('dragend', () => {
        const p = fallbackLeafletMarker.getLatLng();
        setPickerSelection(p.lat, p.lng);
      });
    } else {
      fallbackLeafletMap.invalidateSize();
      setPickerSelection(pickerCoords.lat, pickerCoords.lng, '', '', 14);
    }
  }, 100);
}

export async function openMapPicker({ lat, lng, initialQuery = '', title = 'ค้นหาบนแผนที่ (Google Maps)', onConfirm }) {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  pickerCallback = onConfirm;
  const hasInitialCoords = lat != null && lng != null && !isNaN(lat) && !isNaN(lng);
  pickerCoords = {
    lat: hasInitialCoords ? Number(lat) : 13.7563,
    lng: hasInitialCoords ? Number(lng) : 100.5018
  };
  pickerMeta = {
    mapUrl: '',
    placeName: initialQuery || '',
    fromLink: false
  };

  document.getElementById('map-picker-title').textContent = title;
  const searchEl = document.getElementById('map-picker-search');
  if (searchEl) searchEl.value = initialQuery || '';
  const selectedNameEl = document.getElementById('map-picker-selected-name');
  if (selectedNameEl) selectedNameEl.value = initialQuery || '';
  const pasteEl = document.getElementById('map-picker-gmap-paste');
  if (pasteEl) pasteEl.value = '';
  const pasteStatus = document.getElementById('map-picker-paste-status');
  if (pasteStatus) pasteStatus.textContent = '';
  const resultsEl = document.getElementById('map-picker-results');
  if (resultsEl) {
    resultsEl.innerHTML = '';
    resultsEl.classList.add('hidden');
  }

  updateSelectedInfoUI();
  modal.classList.remove('hidden');

  const mountedGoogle = await mountOfficialGoogleMapPicker(!hasInitialCoords ? initialQuery : '');
  if (!mountedGoogle) {
    mountFallbackOsmPicker();
  }
}

export function initMapPickerControls() {
  const modal = document.getElementById('map-picker-modal');
  if (!modal) return;

  const closeModal = () => modal.classList.add('hidden');
  document.getElementById('close-map-picker')?.addEventListener('click', closeModal);
  document.getElementById('cancel-map-picker')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => {
    if (e.target.id === 'map-picker-modal') closeModal();
  });

  // Pin at current map center button (super easy for 1-finger panning on mobile!)
  document.getElementById('map-picker-pin-center-btn')?.addEventListener('click', () => {
    if (activeMapEngine === 'google' && gmapInstance) {
      const c = extractLatLngNumbers(gmapInstance.getCenter());
      if (c) setPickerSelection(c.lat, c.lng);
    } else if (activeMapEngine === 'osm' && fallbackLeafletMap) {
      const c = fallbackLeafletMap.getCenter();
      if (c) setPickerSelection(c.lat, c.lng);
    }
  });

  // Inline quick-save for Google Maps API Key / Demo Key right inside the modal
  document.getElementById('gmap-inline-save-key-btn')?.addEventListener('click', async () => {
    const inp = document.getElementById('gmap-inline-key-input');
    const key = inp?.value.trim() || '';
    if (!key) return;
    saveCloudConfig({ googleMapsApiKey: key });
    const q = document.getElementById('map-picker-search')?.value.trim() || '';
    const ok = await mountOfficialGoogleMapPicker(q);
    if (!ok) {
      alert('ไม่สามารถโหลด Google Maps ด้วยคีย์นี้ได้ กรุณาตรวจสอบคีย์อีกครั้ง');
    }
  });

  // Instant Google Maps Link paste box inside modal (debounced input + paste + change for iOS Safari!)
  const pasteInput = document.getElementById('map-picker-gmap-paste');
  const pasteStatus = document.getElementById('map-picker-paste-status');
  let pasteTimer = null;

  const handlePasteLink = async () => {
    const val = pasteInput?.value.trim() || '';
    if (!val) {
      if (pasteStatus) pasteStatus.textContent = '';
      return;
    }
    if (pasteStatus) {
      pasteStatus.innerHTML = `<span class="text-sky-600">⏳ กำลังดึงพิกัดและชื่อสถานที่จากลิ้งก์ Google Maps...</span>`;
    }
    const parsed = await parseOrExpandGoogleMapsLink(val);
    if (parsed.lat !== null && parsed.lng !== null) {
      const name = parsed.placeHint || '';
      setPickerSelection(parsed.lat, parsed.lng, name, val, 17, true);
      if (name) {
        const searchBox = document.getElementById('map-picker-search');
        if (searchBox) searchBox.value = name;
        const selBox = document.getElementById('map-picker-selected-name');
        if (selBox) selBox.value = name;
      }
      if (pasteStatus) {
        pasteStatus.innerHTML = `<span class="text-emerald-600 font-medium">✓ พบพิกัดบนแผนที่แล้ว! ${name ? `(กรอกชื่อ "${name}" ให้อัตโนมัติ)` : ''}</span>`;
      }
    } else {
      if (pasteStatus) {
        pasteStatus.innerHTML = `<span class="text-amber-600">ไม่พบพิกัดในลิ้งก์นี้ ลองพิมพ์ชื่อค้นหาด้านบนหรือเลื่อนแผนที่ปักหมุดได้เลยครับ</span>`;
      }
    }
  };

  pasteInput?.addEventListener('input', () => {
    clearTimeout(pasteTimer);
    pasteTimer = setTimeout(handlePasteLink, 320);
  });
  pasteInput?.addEventListener('change', handlePasteLink);

  // Search box & button
  const triggerSearch = async () => {
    const query = document.getElementById('map-picker-search')?.value.trim() || '';
    if (!query) return;

    // If user pasted a Google Maps URL directly into the search bar, resolve it as a link!
    if (/https?:\/\/|maps\.app\.goo\.gl|goo\.gl\/maps|^-?\d+\.\d+\s*,\s*-?\d+\.\d+$/i.test(query)) {
      if (pasteInput) pasteInput.value = query;
      await handlePasteLink();
      return;
    }

    const btn = document.getElementById('map-picker-search-btn');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'กำลังค้นหา...';
    }
    await searchPlacesOnGoogleMap(query, false);
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'ค้นหา';
    }
  };

  document.getElementById('map-picker-search-btn')?.addEventListener('click', triggerSearch);
  document.getElementById('map-picker-search')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      triggerSearch();
    }
  });

  // Confirm button returns coords + Google Maps URL + selected/edited place name
  document.getElementById('confirm-map-picker')?.addEventListener('click', () => {
    const editedName = document.getElementById('map-picker-selected-name')?.value.trim() || pickerMeta.placeName || '';
    if (typeof pickerCallback === 'function') {
      pickerCallback({
        ...pickerCoords,
        mapUrl:
          pickerMeta.mapUrl ||
          `https://www.google.com/maps/search/?api=1&query=${pickerCoords.lat},${pickerCoords.lng}`,
        placeName: editedName,
        fromLink: Boolean(pickerMeta.fromLink || editedName)
      });
    }
    closeModal();
  });
}

// ==========================================
// World Memories Interactive Map (Official Google Maps JS SDK or Official OSM)
// ==========================================
let worldGmap = null;
let worldGmapMarkers = [];
let worldGmapInfoWindow = null;

let worldOsmMap = null;
let worldOsmLayer = null;

export async function renderWorldMemoriesMap(containerId, memories) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const hasGmaps = await ensureGoogleMapsLoaded();
  if (hasGmaps) {
    const { Map, InfoWindow } = await window.google.maps.importLibrary('maps');
    const { AdvancedMarkerElement } = await window.google.maps.importLibrary('marker');
    const { LatLngBounds } = await window.google.maps.importLibrary('core');

    if (!worldGmap) {
      el.innerHTML = '';
      worldGmap = new Map(el, {
        center: { lat: 20, lng: 100 },
        zoom: 3,
        mapId: 'DEMO_MAP_ID',
        gestureHandling: 'greedy',
        streetViewControl: false,
        internalUsageAttributionIds: ['gmp_git_agentskills_v1']
      });
      worldGmapInfoWindow = new InfoWindow();
    }

    worldGmapMarkers.forEach((mk) => (mk.map = null));
    worldGmapMarkers = [];

    const bounds = new LatLngBounds();
    let count = 0;

    memories.forEach((m) => {
      if (m.lat != null && m.lng != null && !isNaN(m.lat) && !isNaN(m.lng)) {
        const pos = { lat: Number(m.lat), lng: Number(m.lng) };
        bounds.extend(pos);
        count++;
        const stars = '★'.repeat(m.rating || 0) + '☆'.repeat(5 - (m.rating || 0));
        const mk = new AdvancedMarkerElement({
          map: worldGmap,
          position: pos,
          title: m.place || ''
        });
        mk.addListener('click', () => {
          worldGmapInfoWindow.setContent(`
            <div style="min-width:160px;font-family:Prompt,sans-serif;">
              <div style="font-weight:600;color:#0f172a;font-size:13px;">${m.place}</div>
              <div style="color:#64748b;font-size:11px;">${m.province}, ${m.country}</div>
              <div style="color:#f59e0b;font-size:12px;margin:2px 0;">${stars}</div>
              <div style="color:#0284c7;font-size:11px;">${m.visitDate || ''}</div>
            </div>
          `);
          worldGmapInfoWindow.open({ anchor: mk, map: worldGmap });
        });
        worldGmapMarkers.push(mk);
      }
    });

    if (count > 0) {
      worldGmap.fitBounds(bounds);
    }
    return;
  }

  // Official OpenStreetMap fallback when Google Maps API Key is not set
  if (!window.L) return;
  if (!worldOsmMap) {
    worldOsmMap = L.map(containerId).setView([20, 100], 3);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(worldOsmMap);
    worldOsmLayer = L.layerGroup().addTo(worldOsmMap);
  } else {
    worldOsmMap.invalidateSize();
    worldOsmLayer.clearLayers();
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
      L.marker([m.lat, m.lng]).bindPopup(popupHtml).addTo(worldOsmLayer);
    }
  });

  if (pts.length > 0) {
    worldOsmMap.fitBounds(pts, { padding: [36, 36], maxZoom: 12 });
  }
}
