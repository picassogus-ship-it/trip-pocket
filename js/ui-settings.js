// Trip Pocket — Page 5: Settings, Profile & Free Cloud Setup (Supabase + Google Drive)

import {
  state,
  updateUserProfile,
  syncLocalToSupabase,
  exportBackupJSON,
  importBackupJSON
} from './store.js';
import {
  getCloudConfig,
  saveCloudConfig,
  isSupabaseConfigured,
  isDriveConfigured,
  testSupabaseConnection,
  testDriveConnection
} from './cloud.js';
import {
  ensureGoogleMapsLoaded,
  parseGoogleMapsLink,
  parseOrExpandGoogleMapsLink,
  openMapPicker
} from './maps.js';
import {
  compressImageToDataURL,
  generateAvatarPlaceholder,
  refreshIcons,
  alertSuccess,
  alertError,
  confirmAction,
  showLoading,
  closeLoading,
  showToast
} from './utils.js';

let settingsCallbacks = {
  onProfileChanged: () => {},
  onLogout: () => {}
};

export function initSettings(callbacks) {
  settingsCallbacks = { ...settingsCallbacks, ...callbacks };

  // Avatar change
  const avatarInput = document.getElementById('settings-avatar-input');
  document.getElementById('settings-avatar-btn')?.addEventListener('click', () => avatarInput?.click());
  avatarInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataURL(file, 360, 0.84);
      await updateUserProfile({ avatar: dataUrl });
      renderSettings();
      settingsCallbacks.onProfileChanged();
      showToast('เปลี่ยนรูปโปรไฟล์เรียบร้อยแล้ว!');
    } catch (err) {
      alertError('เปลี่ยนรูปไม่สำเร็จ', err.message);
    } finally {
      avatarInput.value = '';
    }
  });

  // Home Location Google Maps link auto-parse & Map Picker
  const homeAddrInput = document.getElementById('settings-home-address');
  let homeAddrTimer = null;
  let homeAddrSeq = 0;

  const analyzeHomeLocationInput = async (expandRemote = false) => {
    const val = homeAddrInput?.value.trim() || '';
    const latEl = document.getElementById('settings-home-lat');
    const lngEl = document.getElementById('settings-home-lng');
    const urlEl = document.getElementById('settings-home-map-url');
    const labelEl = document.getElementById('settings-home-label');
    const useOriginEl = document.getElementById('settings-home-use-origin');
    const statusEl = document.getElementById('settings-home-coord-status');
    if (!statusEl) return;

    if (!val) {
      if (latEl) latEl.value = '';
      if (lngEl) lngEl.value = '';
      if (urlEl) urlEl.value = '';
      statusEl.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Maps หรือกด "ค้นหาบนแผนที่" เพื่อผูกพิกัดจุดเริ่มต้น</span>`;
      if (expandRemote) {
        await persistHomeLocationFromDOM(false);
      }
      return;
    }

    const seq = ++homeAddrSeq;
    let parsed = parseGoogleMapsLink(val);

    const needsRemote =
      parsed.isShortLink || (parsed.isGoogleMapsLink && (parsed.lat === null || !parsed.placeHint));

    if (needsRemote && expandRemote) {
      statusEl.innerHTML = `<span class="text-sky-600">⏳ กำลังดึงพิกัดที่อยู่จาก Google Maps...</span>`;
      parsed = await parseOrExpandGoogleMapsLink(val);
      if (seq !== homeAddrSeq) return;
    } else if (needsRemote && !expandRemote) {
      statusEl.innerHTML = `<span class="text-sky-600">⏳ กำลังอ่านลิ้งก์ Google Maps...</span>`;
      return;
    }

    if (parsed.isGoogleMapsLink && urlEl) {
      urlEl.value = val;
    } else if (!parsed.isGoogleMapsLink && urlEl) {
      urlEl.value = '';
    }

    if (parsed.lat !== null && parsed.lng !== null) {
      if (latEl) latEl.value = parsed.lat;
      if (lngEl) lngEl.value = parsed.lng;
      if (labelEl && !labelEl.value.trim()) {
        labelEl.value = parsed.placeHint || 'บ้าน';
      }
      if (useOriginEl && !state.user?.homeLocation) {
        useOriginEl.checked = true;
      }
      statusEl.innerHTML = `<span class="text-emerald-600 font-medium">✓ ผูกพิกัดจุดเริ่มต้นแล้ว (${parsed.lat.toFixed(4)}, ${parsed.lng.toFixed(4)})${parsed.placeHint ? ` • ${parsed.placeHint}` : ''}</span>`;
      if (expandRemote) {
        await persistHomeLocationFromDOM(false);
      }
    } else {
      if (latEl) latEl.value = '';
      if (lngEl) lngEl.value = '';
      // Plain text address (still usable for Google Maps directions!)
      statusEl.innerHTML = `<span class="text-slate-500">ใช้ที่อยู่ข้อความสำหรับนำทางแล้ว • กดปุ่ม "ค้นหาบนแผนที่" หากต้องการปักหมุดพิกัดเพื่อคำนวณระยะทางแม่นยำ</span>`;
      if (expandRemote) {
        await persistHomeLocationFromDOM(false);
      }
    }
  };

  homeAddrInput?.addEventListener('input', () => {
    analyzeHomeLocationInput(false);
    clearTimeout(homeAddrTimer);
    homeAddrTimer = setTimeout(() => analyzeHomeLocationInput(true), 320);
  });
  homeAddrInput?.addEventListener('change', () => analyzeHomeLocationInput(true));
  homeAddrInput?.addEventListener('blur', () => analyzeHomeLocationInput(true));
  document.getElementById('settings-home-label')?.addEventListener('change', () => {
    persistHomeLocationFromDOM(false);
  });

  document.getElementById('settings-home-pick-map-btn')?.addEventListener('click', () => {
    const latEl = document.getElementById('settings-home-lat');
    const lngEl = document.getElementById('settings-home-lng');
    const urlEl = document.getElementById('settings-home-map-url');
    const labelEl = document.getElementById('settings-home-label');
    const useOriginEl = document.getElementById('settings-home-use-origin');
    const statusEl = document.getElementById('settings-home-coord-status');

    openMapPicker({
      lat: latEl?.value ? parseFloat(latEl.value) : null,
      lng: lngEl?.value ? parseFloat(lngEl.value) : null,
      initialQuery: homeAddrInput?.value.startsWith('http') ? '' : (homeAddrInput?.value.trim() || ''),
      title: 'ตั้งค่าพิกัดบ้าน / จุดเริ่มต้นการเดินทาง',
      onConfirm: async ({ lat, lng, mapUrl, placeName }) => {
        if (latEl) latEl.value = lat;
        if (lngEl) lngEl.value = lng;
        if (urlEl && mapUrl) urlEl.value = mapUrl;
        if (homeAddrInput) {
          homeAddrInput.value = placeName || mapUrl || `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
        }
        if (labelEl && !labelEl.value.trim()) {
          labelEl.value = 'บ้าน';
        }
        if (useOriginEl && !state.user?.homeLocation) {
          useOriginEl.checked = true;
        }
        if (statusEl) {
          statusEl.innerHTML = `<span class="text-emerald-600 font-medium">✓ ปักหมุดที่อยู่เริ่มต้นแล้ว (${lat.toFixed(4)}, ${lng.toFixed(4)})</span>`;
        }
        await persistHomeLocationFromDOM(false);
      }
    });
  });

  // Instant save when user toggles the "ใช้ที่อยู่นี้เป็นจุดเริ่มต้นการเดินทางเสมอ" checkbox
  document.getElementById('settings-home-use-origin')?.addEventListener('change', async (e) => {
    await persistHomeLocationFromDOM(false);
    showToast(
      e.target.checked
        ? 'ตั้งที่อยู่บ้านเป็นจุดเริ่มต้นวันแรกของทุกทริปแล้ว!'
        : 'ปิดการใช้ที่อยู่บ้านเป็นจุดเริ่มต้นแล้ว',
      'success'
    );
  });

  // Save profile form
  document.getElementById('settings-profile-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('settings-name').value.trim();
    const newPassword = document.getElementById('settings-new-password').value;
    if (!name) {
      alertError('กรุณากรอกชื่อเจ้าของบัญชี');
      return;
    }
    try {
      const homeLocation = await readHomeLocationFromDOM();
      await updateUserProfile({
        name,
        newPassword: newPassword || undefined,
        homeLocation
      });
      document.getElementById('settings-new-password').value = '';
      renderSettings();
      settingsCallbacks.onProfileChanged();
      alertSuccess('บันทึกข้อมูลโปรไฟล์และจุดเริ่มต้นแล้ว');
    } catch (err) {
      alertError('บันทึกไม่สำเร็จ', err.message);
    }
  });

  // Save & Test Supabase Config
  document.getElementById('settings-supabase-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const supabaseUrl = document.getElementById('cfg-supabase-url').value.trim();
    const supabaseKey = document.getElementById('cfg-supabase-key').value.trim();
    saveCloudConfig({ supabaseUrl, supabaseKey });
    renderCloudBadges();

    if (!supabaseUrl || !supabaseKey) {
      showToast('สลับกลับเป็นโหมดในเครื่อง (Local Mode) แล้ว', 'info');
      return;
    }

    showLoading('กำลังทดสอบเชื่อมต่อ Supabase...', 'ตรวจสอบตารางข้อมูลใน PostgreSQL');
    const res = await testSupabaseConnection();
    closeLoading();
    if (res.ok) {
      alertSuccess('เชื่อมต่อ Supabase สำเร็จ!', res.message);
    } else {
      alertError('เชื่อมต่อ Supabase ยังไม่สำเร็จ', res.message);
    }
  });

  // Sync Local data to Supabase
  document.getElementById('settings-sync-supabase-btn')?.addEventListener('click', async () => {
    if (!isSupabaseConfigured()) {
      alertError('ยังไม่ได้ตั้งค่า Supabase', 'กรุณากรอก Supabase Project URL และ Anon Key แล้วกดบันทึกก่อนครับ');
      return;
    }
    showLoading('กำลังซิงค์ข้อมูลขึ้น Supabase...', 'อัปโหลดข้อมูลบัญชี ทริป ความทรงจำ และ Wishlist');
    try {
      await syncLocalToSupabase();
      closeLoading();
      alertSuccess('ซิงค์ข้อมูลขึ้น Supabase สำเร็จ!', 'ข้อมูลทั้งหมดถูกเก็บไว้บน Cloud เรียบร้อยแล้ว');
    } catch (err) {
      closeLoading();
      alertError('ซิงค์ข้อมูลไม่สำเร็จ', err.message);
    }
  });

  // Save & Test Google Drive Script Config
  document.getElementById('settings-drive-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const driveScriptUrl = document.getElementById('cfg-drive-url').value.trim();
    const driveRootFolder = document.getElementById('cfg-drive-folder').value.trim() || 'Trip Pocket';
    const driveStartYear = parseInt(document.getElementById('cfg-drive-year').value, 10) || 2026;
    saveCloudConfig({ driveScriptUrl, driveRootFolder, driveStartYear });
    renderCloudBadges();

    if (!driveScriptUrl) {
      showToast('บันทึกการตั้งค่าโฟลเดอร์แล้ว (โหมดในเครื่อง)', 'info');
      return;
    }

    showLoading('กำลังทดสอบเชื่อมต่อ Google Drive...', 'ตรวจสอบสิทธิ์สร้างโฟลเดอร์อัตโนมัติ');
    const res = await testDriveConnection();
    closeLoading();
    if (res.ok) {
      alertSuccess('เชื่อมต่อ Google Drive สำเร็จ!', res.message);
    } else {
      alertError('เชื่อมต่อ Google Drive ไม่สำเร็จ', res.message);
    }
  });

  // Save & Test Google Maps API Key
  document.getElementById('settings-gmaps-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const googleMapsApiKey = document.getElementById('cfg-gmaps-key')?.value.trim() || '';
    saveCloudConfig({ googleMapsApiKey });
    if (!googleMapsApiKey) {
      showToast('ล้างคีย์ Google Maps แล้ว (ใช้แผนที่สำรองแทน)', 'info');
      return;
    }
    showLoading('กำลังทดสอบโหลด Google Maps...', 'ตรวจสอบการใช้งาน Maps JavaScript API');
    const ok = await ensureGoogleMapsLoaded(googleMapsApiKey);
    closeLoading();
    if (ok) {
      alertSuccess('เปิดใช้งาน Google Maps สำเร็จ!', 'ปุ่ม "ค้นหาบนแผนที่" พร้อมใช้งานแผนที่ Google Maps ในตัวแอปแล้วครับ');
    } else {
      alertError('โหลด Google Maps ไม่สำเร็จ', 'กรุณาตรวจสอบว่าคัดลอก API Key / Maps Demo Key มาครบถ้วน');
    }
  });

  // Export JSON
  document.getElementById('settings-export-btn')?.addEventListener('click', () => {
    const json = exportBackupJSON();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `trip-pocket-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('ดาวน์โหลดไฟล์สำรองข้อมูลแล้ว');
  });

  // Import JSON
  const importInput = document.getElementById('settings-import-input');
  document.getElementById('settings-import-btn')?.addEventListener('click', () => importInput?.click());
  importInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const ok = await confirmAction(
      'นำเข้าข้อมูลสำรอง?',
      'ข้อมูลทริป ความทรงจำ และสถานที่ที่อยากไปจะถูกแทนที่ด้วยไฟล์สำรองนี้',
      'นำเข้าข้อมูล'
    );
    if (!ok) {
      importInput.value = '';
      return;
    }
    try {
      const text = await file.text();
      await importBackupJSON(text);
      settingsCallbacks.onProfileChanged();
      alertSuccess('นำเข้าข้อมูลเรียบร้อยแล้ว!');
    } catch (err) {
      alertError('นำเข้าข้อมูลไม่สำเร็จ', err.message);
    } finally {
      importInput.value = '';
    }
  });

  // Logout
  document.getElementById('settings-logout-btn')?.addEventListener('click', async () => {
    const ok = await confirmAction('ออกจากระบบ?', 'คุณสามารถเข้าสู่ระบบใหม่ด้วยเบอร์โทรศัพท์และรหัสผ่านได้ทุกเมื่อ', 'ออกจากระบบ', 'warning');
    if (ok) settingsCallbacks.onLogout();
  });
}

async function readHomeLocationFromDOM() {
  const label = (document.getElementById('settings-home-label')?.value || '').trim() || 'บ้าน';
  const address = (document.getElementById('settings-home-address')?.value || '').trim();
  let mapUrl = (document.getElementById('settings-home-map-url')?.value || '').trim();
  const latStr = document.getElementById('settings-home-lat')?.value || '';
  const lngStr = document.getElementById('settings-home-lng')?.value || '';
  const useAsStartOrigin = Boolean(document.getElementById('settings-home-use-origin')?.checked);

  let lat = latStr !== '' ? parseFloat(latStr) : null;
  let lng = lngStr !== '' ? parseFloat(lngStr) : null;

  // If user pasted a Google Maps link and immediately hit Save before debounce finished, resolve it right now!
  if (lat === null && address && /https?:\/\/|maps\.app\.goo\.gl|goo\.gl\/maps/i.test(address)) {
    const parsed = await parseOrExpandGoogleMapsLink(address);
    if (parsed.lat !== null && parsed.lng !== null) {
      lat = parsed.lat;
      lng = parsed.lng;
    }
    mapUrl = address;
  }

  return {
    label,
    address,
    mapUrl,
    lat: lat != null && !isNaN(lat) ? lat : null,
    lng: lng != null && !isNaN(lng) ? lng : null,
    useAsStartOrigin
  };
}

async function persistHomeLocationFromDOM(notify = false) {
  if (!state.user) return;
  const homeLocation = await readHomeLocationFromDOM();
  await updateUserProfile({ homeLocation });
  settingsCallbacks.onProfileChanged();
  if (notify) showToast('อัปเดตจุดเริ่มต้นการเดินทางแล้ว');
}

export function renderSettings() {
  if (!state.user) return;
  const img = document.getElementById('settings-avatar-img');
  if (img) img.src = state.user.avatar || generateAvatarPlaceholder(state.user.name);
  document.getElementById('settings-name').value = state.user.name || '';
  document.getElementById('settings-phone').value = state.user.phone || '';

  const home = state.user.homeLocation || null;
  const homeLabelEl = document.getElementById('settings-home-label');
  const homeAddrEl = document.getElementById('settings-home-address');
  const homeLatEl = document.getElementById('settings-home-lat');
  const homeLngEl = document.getElementById('settings-home-lng');
  const homeUrlEl = document.getElementById('settings-home-map-url');
  const homeUseEl = document.getElementById('settings-home-use-origin');
  const homeStatusEl = document.getElementById('settings-home-coord-status');

  if (homeLabelEl) homeLabelEl.value = home?.label || 'บ้าน';
  if (homeAddrEl) homeAddrEl.value = home?.address || home?.mapUrl || '';
  if (homeLatEl) homeLatEl.value = home?.lat ?? '';
  if (homeLngEl) homeLngEl.value = home?.lng ?? '';
  if (homeUrlEl) homeUrlEl.value = home?.mapUrl || '';
  if (homeUseEl) homeUseEl.checked = Boolean(home?.useAsStartOrigin);
  if (homeStatusEl) {
    if (home?.lat != null && home?.lng != null) {
      homeStatusEl.innerHTML = `<span class="text-emerald-600 font-medium">✓ ผูกพิกัดจุดเริ่มต้นแล้ว (${Number(home.lat).toFixed(4)}, ${Number(home.lng).toFixed(4)})${home.useAsStartOrigin ? ' • เปิดใช้เป็นจุดเริ่มต้นวันแรกอยู่' : ''}</span>`;
    } else if (home?.address) {
      homeStatusEl.innerHTML = `<span class="text-slate-500">บันทึกที่อยู่ข้อความไว้แล้ว${home.useAsStartOrigin ? ' • เปิดใช้เป็นจุดเริ่มต้นวันแรกอยู่' : ''}</span>`;
    } else {
      homeStatusEl.innerHTML = `<span class="text-slate-400">วางลิ้งก์ Google Maps หรือกด "ค้นหาบนแผนที่" เพื่อผูกพิกัดจุดเริ่มต้น</span>`;
    }
  }

  const cfg = getCloudConfig();
  document.getElementById('cfg-supabase-url').value = cfg.supabaseUrl || '';
  document.getElementById('cfg-supabase-key').value = cfg.supabaseKey || '';
  document.getElementById('cfg-drive-url').value = cfg.driveScriptUrl || '';
  document.getElementById('cfg-drive-folder').value = cfg.driveRootFolder || 'Trip Pocket';
  document.getElementById('cfg-drive-year').value = cfg.driveStartYear || 2026;
  const gmapsInput = document.getElementById('cfg-gmaps-key');
  if (gmapsInput) gmapsInput.value = cfg.googleMapsApiKey || '';

  renderCloudBadges();
  refreshIcons();
}

export function renderCloudBadges() {
  const sbBadge = document.getElementById('badge-supabase-status');
  const gdBadge = document.getElementById('badge-drive-status');
  if (sbBadge) {
    if (isSupabaseConfigured()) {
      sbBadge.className = 'px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700';
      sbBadge.textContent = '● เชื่อมต่อ Supabase แล้ว';
    } else {
      sbBadge.className = 'px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-600';
      sbBadge.textContent = '○ โหมดในเครื่อง (Local)';
    }
  }
  if (gdBadge) {
    if (isDriveConfigured()) {
      gdBadge.className = 'px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-100 text-emerald-700';
      gdBadge.textContent = '● เชื่อมต่อ Google Drive แล้ว';
    } else {
      gdBadge.className = 'px-2.5 py-1 rounded-full text-xs font-medium bg-amber-100 text-amber-700';
      gdBadge.textContent = '○ ยังไม่เชื่อม Drive';
    }
  }
}
