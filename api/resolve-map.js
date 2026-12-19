// Trip Pocket — Vercel Serverless Google Maps Short-Link & Metadata Resolver
// Expands maps.app.goo.gl / goo.gl / google.com/maps links and extracts coordinates + place name.

const ALLOWED_HOSTS = [
  'maps.app.goo.gl',
  'goo.gl',
  'g.co',
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.co.th',
  'www.google.co.th',
  'maps.google.co.th',
  'google.co.jp',
  'www.google.co.jp'
];

function isAllowedGoogleUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const host = u.hostname.toLowerCase();
    return ALLOWED_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch (_) {
    return false;
  }
}

function decodeHtmlEntities(str) {
  if (!str) return '';
  return String(str)
    .replace(/&quot;/gi, '"')
    .replace(/&amp;/gi, '&')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(parseInt(dec, 10)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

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

function isGenericMapTitle(name) {
  if (!name) return true;
  const clean = name.trim();
  if (!clean) return true;
  if (/^(google\s*maps?|google\s*แผนที่|แผนที่)$/i.test(clean)) return true;
  if (/^-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+$/.test(clean)) return true;
  if (/^\d+°/.test(clean)) return true;
  return false;
}

function cleanPlaceTitle(rawTitle) {
  if (!rawTitle) return '';
  let t = decodeHtmlEntities(rawTitle).trim();
  t = t.replace(/\s*-\s*Google\s*(Maps|แผนที่)\s*$/i, '').trim();
  if (t.includes(' · ')) {
    t = t.split(' · ')[0].trim();
  }
  return isGenericMapTitle(t) ? '' : t;
}

function extractCoordsFromUrl(urlStr) {
  if (!urlStr) return null;
  let decoded = urlStr;
  try {
    decoded = decodeURIComponent(urlStr);
  } catch (_) {}

  // 1. Exact pin !3dLAT!4dLNG (use last match in URL for accuracy on place links)
  const pinMatches = [...urlStr.matchAll(/!3d(-?\d+\.\d{3,})!4d(-?\d+\.\d{3,})/g)];
  if (pinMatches.length > 0) {
    const last = pinMatches[pinMatches.length - 1];
    const lat = parseFloat(last[1]);
    const lng = parseFloat(last[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 2. Embed format !2dLNG!3dLAT
  const pbMatch = urlStr.match(/!2d(-?\d+\.\d{3,})!3d(-?\d+\.\d{3,})/);
  if (pbMatch) {
    const lng = parseFloat(pbMatch[1]);
    const lat = parseFloat(pbMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 3. /maps/search/LAT,+LNG (common on iOS/Android dropped-pin share links)
  const searchCoordMatch = decoded.match(/\/maps\/search\/(-?\d{1,2}\.\d{3,})[\s,+]+(-?\d{1,3}\.\d{3,})/);
  if (searchCoordMatch) {
    const lat = parseFloat(searchCoordMatch[1]);
    const lng = parseFloat(searchCoordMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 4. Query parameters ?q=LAT,LNG or ll=LAT,LNG or center=LAT,LNG
  const qMatch = decoded.match(/[?&](?:q|query|ll|center|destination|sll|daddr|viewpoint)=(-?\d{1,2}\.\d{3,})[\s,+]+(-?\d{1,3}\.\d{3,})/i);
  if (qMatch) {
    const lat = parseFloat(qMatch[1]);
    const lng = parseFloat(qMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  // 5. Viewport @LAT,LNG
  const atMatch = urlStr.match(/@(-?\d{1,2}\.\d{3,}),(-?\d{1,3}\.\d{3,})/);
  if (atMatch) {
    const lat = parseFloat(atMatch[1]);
    const lng = parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  return null;
}

function extractPlaceFromUrl(urlStr) {
  if (!urlStr) return '';
  const placeMatch = urlStr.match(/\/maps\/place\/([^/@?&]+)/i);
  if (placeMatch && placeMatch[1]) {
    try {
      const name = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      if (!isGenericMapTitle(name)) return name;
    } catch (_) {}
  }

  try {
    const u = new URL(urlStr);
    const q = u.searchParams.get('q') || u.searchParams.get('query') || '';
    if (q && !isGenericMapTitle(q)) {
      return q.split(',')[0].trim();
    }
  } catch (_) {}

  const searchNameMatch = urlStr.match(/\/maps\/search\/([^/@?&]+)/i);
  if (searchNameMatch && searchNameMatch[1]) {
    try {
      const name = decodeURIComponent(searchNameMatch[1].replace(/\+/g, ' ')).trim();
      if (!isGenericMapTitle(name)) return name;
    } catch (_) {}
  }

  return '';
}

function extractFromHtml(html) {
  if (!html) return { coords: null, placeName: '', fullContext: '' };
  let coords = null;
  let placeName = '';
  let fullContext = '';

  // Extract meta tags (og:title, itemprop="name", title)
  const metaPatterns = [
    /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:title["']/i,
    /<meta[^>]+itemprop=["']name["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+itemprop=["']name["']/i
  ];

  for (const pat of metaPatterns) {
    const m = html.match(pat);
    if (m && m[1]) {
      const decoded = decodeHtmlEntities(m[1]).trim();
      if (!isGenericMapTitle(decoded)) {
        fullContext = decoded.replace(/\s*-\s*Google\s*(Maps|แผนที่)\s*$/i, '').trim();
        const cleaned = cleanPlaceTitle(decoded);
        if (cleaned) {
          placeName = cleaned;
          break;
        }
      }
    }
  }

  if (!placeName) {
    const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
    if (titleMatch && titleMatch[1]) {
      const cleaned = cleanPlaceTitle(titleMatch[1]);
      if (cleaned) placeName = cleaned;
    }
  }

  // Extract coordinates from og:image / staticmap meta tag (center=LAT%2CLNG or markers=LAT%2CLNG)
  const staticMapMatch = html.match(/staticmap\?[^"'<>]*?(?:center|markers)=(-?\d{1,2}\.\d{3,})(?:%2C|,)(-?\d{1,3}\.\d{3,})/i);
  if (staticMapMatch) {
    const lat = parseFloat(staticMapMatch[1]);
    const lng = parseFloat(staticMapMatch[2]);
    if (isValidLatLng(lat, lng)) coords = { lat, lng };
  }

  // Extract !3dLAT!4dLNG embedded in HTML state
  if (!coords) {
    const pinMatch = html.match(/!3d(-?\d{1,2}\.\d{4,})!4d(-?\d{1,3}\.\d{4,})/);
    if (pinMatch) {
      const lat = parseFloat(pinMatch[1]);
      const lng = parseFloat(pinMatch[2]);
      if (isValidLatLng(lat, lng)) coords = { lat, lng };
    }
  }

  // Extract /@LAT,LNG (or URL-encoded %40LAT%2CLNG) embedded in canonical/meta links in HTML
  if (!coords) {
    const atMatch =
      html.match(/\/@(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})/) ||
      html.match(/%40(-?\d{1,2}\.\d{4,})%2C(-?\d{1,3}\.\d{4,})/i);
    if (atMatch) {
      const lat = parseFloat(atMatch[1]);
      const lng = parseFloat(atMatch[2]);
      if (isValidLatLng(lat, lng)) coords = { lat, lng };
    }
  }

  // Extract [null,null,LAT,LNG] from APP_INITIALIZATION_STATE
  if (!coords) {
    const stateMatch = html.match(/\[null,null,(-?\d{1,2}\.\d{4,}),(-?\d{1,3}\.\d{4,})\]/);
    if (stateMatch) {
      const lat = parseFloat(stateMatch[1]);
      const lng = parseFloat(stateMatch[2]);
      if (isValidLatLng(lat, lng)) coords = { lat, lng };
    }
  }

  // Extract APP_INITIALIZATION_STATE=[[[altitude,LNG,LAT] camera viewport
  if (!coords) {
    const camMatch = html.match(/APP_INITIALIZATION_STATE=\[\[\[-?\d+(?:\.\d+)?,(-?\d{1,3}\.\d{4,}),(-?\d{1,2}\.\d{4,})\]/);
    if (camMatch) {
      const lng = parseFloat(camMatch[1]);
      const lat = parseFloat(camMatch[2]);
      if (isValidLatLng(lat, lng)) coords = { lat, lng };
    }
  }

  return { coords, placeName, fullContext };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const body = req.method === 'POST' ? (typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}) : {};
    const rawInput = String(body.url || req.query?.url || '').trim();
    const clientApiKey = String(body.apiKey || '').trim();
    const gmapsApiKey = process.env.GOOGLE_MAPS_API_KEY || clientApiKey;

    if (!rawInput) {
      return res.status(400).json({ ok: false, error: 'Missing url' });
    }

    // Extract URL if user pasted mobile share text like "Hotel Name https://maps.app.goo.gl/..."
    const urlTokenMatch = rawInput.match(/https?:\/\/[^\s"'<>]+/i);
    if (!urlTokenMatch) {
      return res.status(400).json({ ok: false, error: 'No valid URL found in input' });
    }

    const initialUrl = urlTokenMatch[0];
    const prefixHint = rawInput
      .replace(initialUrl, '')
      .replace(/^[\s\-–—:·•]+|[\s\-–—:·•]+$/g, '')
      .trim();

    if (!isAllowedGoogleUrl(initialUrl)) {
      return res.status(400).json({ ok: false, error: 'URL domain is not a supported Google Maps domain' });
    }

    const headers = {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'th-TH,th;q=0.9,en-US;q=0.8,en;q=0.7',
      'Cookie': 'CONSENT=YES+cb.20240115-00-p0.th+FX+999'
    };

    const chainUrls = [initialUrl];
    let currentUrl = initialUrl;
    let htmlBody = '';

    for (let hop = 0; hop < 8; hop++) {
      if (!isAllowedGoogleUrl(currentUrl)) break;

      const resp = await fetch(currentUrl, {
        method: 'GET',
        headers,
        redirect: 'manual'
      });

      const status = resp.status;
      const loc = resp.headers.get('location');

      if (status >= 300 && status < 400 && loc) {
        let nextUrl = new URL(loc, currentUrl).toString();
        // Unwrap consent.google.com?continue=... if encountered
        try {
          const parsedNext = new URL(nextUrl);
          if (parsedNext.hostname.includes('consent.google.com')) {
            const cont = parsedNext.searchParams.get('continue');
            if (cont) nextUrl = cont;
          }
        } catch (_) {}

        chainUrls.push(nextUrl);
        currentUrl = nextUrl;
        continue;
      }

      htmlBody = await resp.text();

      // Check for HTML meta-refresh or canonical redirect on dynamic short-link landing pages
      const canonicalMatch =
        htmlBody.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i) ||
        htmlBody.match(/<meta[^>]+http-equiv=["']refresh["'][^>]+content=["'][^"']*url=([^"'>\s]+)["']/i);
      if (canonicalMatch && canonicalMatch[1]) {
        const candidate = decodeHtmlEntities(canonicalMatch[1]);
        if (
          isAllowedGoogleUrl(candidate) &&
          !chainUrls.includes(candidate) &&
          candidate.includes('/maps')
        ) {
          chainUrls.push(candidate);
          currentUrl = candidate;
          continue;
        }
      }

      break;
    }

    // Extract coordinates & place name across the full redirect chain (newest to oldest)
    let coords = null;
    let placeName = '';

    for (let i = chainUrls.length - 1; i >= 0; i--) {
      if (!coords) coords = extractCoordsFromUrl(chainUrls[i]);
      if (!placeName) placeName = extractPlaceFromUrl(chainUrls[i]);
    }

    // Also inspect the HTML metadata (often has exact pin in og:image & official Thai name in og:title!)
    const htmlExtracted = extractFromHtml(htmlBody);
    if (htmlExtracted.placeName) {
      // Prefer og:title official display name over URL slug
      placeName = htmlExtracted.placeName;
    }
    if (!coords && htmlExtracted.coords) {
      coords = htmlExtracted.coords;
    }

    if (!placeName && prefixHint) {
      placeName = prefixHint;
    }

    // Fallback 1: Official Google Places API (New) Text Search if key is available & coords still missing
    const lookupQuery = htmlExtracted.fullContext || placeName;
    if (!coords && gmapsApiKey && lookupQuery) {
      try {
        const placesResp = await fetch('https://places.googleapis.com/v1/places:searchText', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': gmapsApiKey,
            'X-Goog-FieldMask': 'places.displayName,places.location,places.googleMapsUri'
          },
          body: JSON.stringify({
            textQuery: lookupQuery,
            languageCode: 'th'
          })
        });
        if (placesResp.ok) {
          const placesData = await placesResp.json();
          const first = placesData?.places?.[0];
          if (first?.location) {
            coords = {
              lat: first.location.latitude,
              lng: first.location.longitude
            };
          }
          if (!placeName && first?.displayName?.text) {
            placeName = first.displayName.text;
          }
        }
      } catch (_) {}
    }

    // Fallback 2: Nominatim geocoding if coords still missing and we extracted a place name
    if (!coords && lookupQuery) {
      try {
        const nomResp = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&accept-language=th,en&q=${encodeURIComponent(placeName || lookupQuery)}`,
          { headers: { 'User-Agent': 'TripPocketApp/1.0' } }
        );
        if (nomResp.ok) {
          const nomList = await nomResp.json();
          if (nomList && nomList[0]) {
            const lat = parseFloat(nomList[0].lat);
            const lng = parseFloat(nomList[0].lon);
            if (isValidLatLng(lat, lng)) coords = { lat, lng };
          }
        }
      } catch (_) {}
    }

    const expandedUrl = chainUrls[chainUrls.length - 1] || initialUrl;

    return res.status(200).json({
      ok: true,
      expandedUrl,
      lat: coords ? Number(coords.lat.toFixed(6)) : null,
      lng: coords ? Number(coords.lng.toFixed(6)) : null,
      placeName: placeName || ''
    });
  } catch (err) {
    return res.status(500).json({
      ok: false,
      error: err?.message || 'Failed to resolve Google Maps link'
    });
  }
}
