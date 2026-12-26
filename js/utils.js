// Trip Pocket — Shared Utilities & SweetAlert2 Wrappers

export function uid(prefix = 'tp') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function normalizePhone(phone) {
  let digits = String(phone || '').replace(/[^\d]/g, '').trim();
  // Support Thai country code formats: +6608..., +668..., 6608..., 668..., 669..., 666...
  if (digits.startsWith('660') && digits.length === 12) {
    digits = '0' + digits.slice(3);
  } else if (digits.startsWith('66') && digits.length === 11) {
    digits = '0' + digits.slice(2);
  } else if (digits.length === 9 && /^[689]/.test(digits)) {
    // Handle case where user typed 9 digits starting with 6, 8, or 9 without leading 0
    digits = '0' + digits;
  }
  return digits;
}

export function getPhoneVariants(phone) {
  const canonical = normalizePhone(phone);
  const rawDigits = String(phone || '').replace(/[^\d]/g, '').trim();
  const variants = new Set();
  if (canonical) variants.add(canonical);
  if (rawDigits) variants.add(rawDigits);
  // Also include 66xxxxxxxxx variant for backwards compatibility
  if (canonical.startsWith('0') && canonical.length === 10) {
    variants.add('66' + canonical.slice(1));
  }
  return Array.from(variants);
}

export function legacyFallbackHash(password) {
  const text = `trip-pocket-v1::${password}`;
  let h1 = 0xdeadbeef ^ text.length;
  let h2 = 0x41c6ce57 ^ text.length;
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 'fb_' + (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export async function hashPassword(password) {
  const text = `trip-pocket-v1::${password}`;
  if (window.crypto && window.crypto.subtle) {
    const encoder = new TextEncoder();
    const data = encoder.encode(text);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return legacyFallbackHash(password);
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

export function formatThaiDate(dateStr, includeYear = true) {
  if (!dateStr) return '-';
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length < 3 || parts.some(isNaN)) return dateStr;
  const [y, m, d] = parts;
  const monthLabel = THAI_MONTHS_SHORT[(m - 1) % 12] || '';
  return includeYear ? `${d} ${monthLabel} ${y}` : `${d} ${monthLabel}`;
}

export function formatDateRange(startStr, endStr) {
  if (!startStr && !endStr) return 'ยังไม่กำหนดวัน';
  if (!endStr || startStr === endStr) return formatThaiDate(startStr);
  const s = startStr.split('-');
  const e = endStr.split('-');
  if (s[0] === e[0]) {
    return `${formatThaiDate(startStr, false)} – ${formatThaiDate(endStr, true)}`;
  }
  return `${formatThaiDate(startStr, true)} – ${formatThaiDate(endStr, true)}`;
}

export function getDaysBetween(startStr, endStr) {
  if (!startStr) return [];
  const start = new Date(`${startStr}T00:00:00`);
  const end = endStr ? new Date(`${endStr}T00:00:00`) : new Date(start);
  if (isNaN(start.getTime())) return [];
  const days = [];
  const cur = new Date(start);
  let safety = 0;
  while (cur <= end && safety < 60) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    days.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
    safety++;
  }
  return days;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(`${dateStr}T00:00:00`);
  if (isNaN(target.getTime())) return null;
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Parse "HH:MM" into total minutes from midnight (or null if invalid)
 */
export function parseTimeToMinutes(timeStr) {
  if (!timeStr) return null;
  const m = String(timeStr).trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Format total minutes into "HH:MM" (wraps 24h)
 */
export function formatMinutesToTime(totalMinutes) {
  const normalized = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const hh = String(Math.floor(normalized / 60)).padStart(2, '0');
  const mm = String(normalized % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Add (or subtract) minutes from an "HH:MM" string
 */
export function addMinutesToTime(timeStr, deltaMinutes) {
  const base = parseTimeToMinutes(timeStr);
  if (base === null || deltaMinutes == null || isNaN(deltaMinutes)) return null;
  return formatMinutesToTime(base + deltaMinutes);
}

/**
 * Compute stay duration text between arrival (`time`) and departure (`departTime`).
 * Returns e.g. { rangeText: "09:00–10:00", durationText: "1 ชม.", minutes: 60 } or null.
 */
export function computeStayDuration(arrivalTime, departTime) {
  const start = parseTimeToMinutes(arrivalTime);
  const end = parseTimeToMinutes(departTime);
  if (start === null || end === null) return null;
  let diff = end - start;
  if (diff <= 0) return null;
  const hrs = Math.floor(diff / 60);
  const mins = diff % 60;
  let durationText = '';
  if (hrs > 0 && mins > 0) durationText = `${hrs} ชม. ${mins} นาที`;
  else if (hrs > 0) durationText = `${hrs} ชม.`;
  else durationText = `${mins} นาที`;
  return {
    rangeText: `${String(arrivalTime).trim()}–${String(departTime).trim()}`,
    durationText,
    minutes: diff
  };
}

/**
 * Normalize stop notes into an array of bullet items (backward-compatible with legacy `stop.notes` string)
 */
export function getStopNoteItems(stop) {
  if (!stop) return [];
  if (Array.isArray(stop.noteItems) && stop.noteItems.length > 0) {
    return stop.noteItems.map((s) => String(s || '').trim()).filter(Boolean);
  }
  if (typeof stop.notes === 'string' && stop.notes.trim()) {
    return stop.notes
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

export function buildDriveFolderPath(dateStr, country, province, rootFolder = 'Trip Pocket', startYear = 2026) {
  const parsedYear = dateStr ? parseInt(String(dateStr).slice(0, 4), 10) : new Date().getFullYear();
  const year = Math.max(Number(startYear) || 2026, isNaN(parsedYear) ? 2026 : parsedYear);
  const month = dateStr && dateStr.length >= 7 ? dateStr.slice(5, 7) : String(new Date().getMonth() + 1).padStart(2, '0');
  const safePart = (v, fallback) =>
    String(v || fallback)
      .trim()
      .replace(/[\\/:*?"<>|]+/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 32) || fallback;
  const tripFolder = `${year}-${month}_${safePart(country, 'World')}_${safePart(province, 'Trip')}`;
  return {
    rootFolder: rootFolder || 'Trip Pocket',
    year: String(year),
    tripFolder,
    fullPath: `${rootFolder || 'Trip Pocket'} / ${year} / ${tripFolder}`
  };
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function compressImageToDataURL(file, maxDim = 480, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = reject;
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const base64 = res.includes(',') ? res.split(',')[1] : res;
      resolve(base64);
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function formatFileSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// SweetAlert2 Styled Helpers
const BASE_SWAL = {
  customClass: {
    popup: 'tp-swal-popup',
    confirmButton: 'tp-swal-confirm',
    cancelButton: 'tp-swal-cancel'
  },
  buttonsStyling: false
};

export function alertSuccess(title, text = '') {
  return Swal.fire({
    ...BASE_SWAL,
    icon: 'success',
    title,
    text,
    confirmButtonText: 'ตกลง',
    timer: text ? undefined : 2200,
    timerProgressBar: !text
  });
}

export function alertError(title, text = '') {
  return Swal.fire({
    ...BASE_SWAL,
    icon: 'error',
    title,
    text,
    confirmButtonText: 'รับทราบ'
  });
}

export function alertInfo(title, htmlOrText = '', isHtml = false) {
  return Swal.fire({
    ...BASE_SWAL,
    icon: 'info',
    title,
    ...(isHtml ? { html: htmlOrText } : { text: htmlOrText }),
    confirmButtonText: 'เข้าใจแล้ว'
  });
}

export async function confirmDelete(title = 'ยืนยันการลบข้อมูล?', text = 'ข้อมูลที่ลบไปแล้วจะไม่สามารถกู้คืนได้') {
  const result = await Swal.fire({
    ...BASE_SWAL,
    icon: 'warning',
    title,
    text,
    showCancelButton: true,
    confirmButtonText: 'ลบเลย',
    cancelButtonText: 'ยกเลิก',
    reverseButtons: true,
    customClass: {
      popup: 'tp-swal-popup',
      confirmButton: 'tp-swal-danger ml-2',
      cancelButton: 'tp-swal-cancel'
    }
  });
  return result.isConfirmed;
}

export async function confirmAction(title, text, confirmText = 'ยืนยัน', icon = 'question') {
  const result = await Swal.fire({
    ...BASE_SWAL,
    icon,
    title,
    text,
    showCancelButton: true,
    confirmButtonText: confirmText,
    cancelButtonText: 'ยกเลิก',
    reverseButtons: true,
    customClass: {
      popup: 'tp-swal-popup',
      confirmButton: 'tp-swal-confirm ml-2',
      cancelButton: 'tp-swal-cancel'
    }
  });
  return result.isConfirmed;
}

export function showToast(title, icon = 'success') {
  return Swal.fire({
    toast: true,
    position: 'top-end',
    icon,
    title,
    showConfirmButton: false,
    timer: 2600,
    timerProgressBar: true,
    customClass: {
      popup: 'tp-swal-popup'
    }
  });
}

export function showLoading(title = 'กำลังดำเนินการ...', text = 'กรุณารอสักครู่') {
  Swal.fire({
    ...BASE_SWAL,
    title,
    text,
    allowOutsideClick: false,
    allowEscapeKey: false,
    didOpen: () => {
      Swal.showLoading();
    }
  });
}

export function closeLoading() {
  if (Swal.isVisible()) Swal.close();
}

export function generateAvatarPlaceholder(name) {
  const initial = (String(name || 'T').trim()[0] || 'T').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#38bdf8"/>
        <stop offset="100%" stop-color="#818cf8"/>
      </linearGradient>
    </defs>
    <rect width="200" height="200" rx="100" fill="url(#g)"/>
    <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="Prompt, sans-serif" font-size="86" font-weight="600">${initial}</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}
