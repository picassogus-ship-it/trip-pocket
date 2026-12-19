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
import { ensureGoogleMapsLoaded } from './maps.js';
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
      await updateUserProfile({ name, newPassword: newPassword || undefined });
      document.getElementById('settings-new-password').value = '';
      renderSettings();
      settingsCallbacks.onProfileChanged();
      alertSuccess('บันทึกข้อมูลโปรไฟล์แล้ว');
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

export function renderSettings() {
  if (!state.user) return;
  const img = document.getElementById('settings-avatar-img');
  if (img) img.src = state.user.avatar || generateAvatarPlaceholder(state.user.name);
  document.getElementById('settings-name').value = state.user.name || '';
  document.getElementById('settings-phone').value = state.user.phone || '';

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
