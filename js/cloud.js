// Trip Pocket — Supabase PostgreSQL & Google Drive (Apps Script) Cloud Connectors

import { fileToBase64, getPhoneVariants } from './utils.js';

const CONFIG_KEY = 'tp_cloud_config_v1';

const DEFAULT_CONFIG = {
  supabaseUrl: 'https://jrnpsquoiasqwnbqcdxc.supabase.co',
  supabaseKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpybnBzcXVvaWFzcXduYnFjZHhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY5OTk0NDAsImV4cCI6MjExMjU3NTQ0MH0.FgYNtPS6yu3olXUsO_ioIVOyJjl6roySQAnrMknxvMo',
  driveScriptUrl: 'https://script.google.com/macros/s/AKfycbzjnMqasE9uNsQ8BtgDzQXnbH-kUuqdBlfm9GXRP4QrN4xrTk3QY54p7dmArCUe5FviTA/exec',
  driveRootFolder: 'Trip Pocket',
  driveStartYear: 2026,
  googleMapsApiKey: ''
};

let supabaseClient = null;
let lastSupabaseKeySig = '';
let runtimeEnvMapsKey = null;
let runtimeMapsConfigFetched = false;

export function getCloudConfig() {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const saved = JSON.parse(raw);
    return {
      supabaseUrl: saved.supabaseUrl || DEFAULT_CONFIG.supabaseUrl,
      supabaseKey: saved.supabaseKey || DEFAULT_CONFIG.supabaseKey,
      driveScriptUrl: saved.driveScriptUrl || DEFAULT_CONFIG.driveScriptUrl,
      driveRootFolder: saved.driveRootFolder || DEFAULT_CONFIG.driveRootFolder,
      driveStartYear: saved.driveStartYear || DEFAULT_CONFIG.driveStartYear,
      googleMapsApiKey: saved.googleMapsApiKey || runtimeEnvMapsKey || DEFAULT_CONFIG.googleMapsApiKey
    };
  } catch (_) {
    return { ...DEFAULT_CONFIG, googleMapsApiKey: runtimeEnvMapsKey || '' };
  }
}

export async function ensureRuntimeMapsConfig() {
  const localKey = getCloudConfig().googleMapsApiKey;
  if (localKey) return localKey;
  if (runtimeMapsConfigFetched) return runtimeEnvMapsKey || '';
  runtimeMapsConfigFetched = true;
  try {
    const resp = await fetch('/api/maps-config');
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.googleMapsApiKey) {
        runtimeEnvMapsKey = String(data.googleMapsApiKey).trim();
        return runtimeEnvMapsKey;
      }
    }
  } catch (_) {
    // Running locally without Vercel serverless endpoint
  }
  return '';
}

export function saveCloudConfig(partial) {
  const next = { ...getCloudConfig(), ...partial };
  localStorage.setItem(CONFIG_KEY, JSON.stringify(next));
  supabaseClient = null;
  lastSupabaseKeySig = '';
  return next;
}

export function isSupabaseConfigured() {
  const cfg = getCloudConfig();
  return Boolean(cfg.supabaseUrl && cfg.supabaseKey && window.supabase);
}

export function isDriveConfigured() {
  const cfg = getCloudConfig();
  return Boolean(cfg.driveScriptUrl && /^https?:\/\//i.test(cfg.driveScriptUrl));
}

export function getSupabaseClient() {
  const cfg = getCloudConfig();
  if (!cfg.supabaseUrl || !cfg.supabaseKey || !window.supabase) return null;
  const sig = `${cfg.supabaseUrl}|${cfg.supabaseKey}`;
  if (!supabaseClient || lastSupabaseKeySig !== sig) {
    supabaseClient = window.supabase.createClient(cfg.supabaseUrl.trim(), cfg.supabaseKey.trim());
    lastSupabaseKeySig = sig;
  }
  return supabaseClient;
}

export async function testSupabaseConnection() {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, message: 'ยังไม่ได้กรอก Supabase URL หรือ Anon Key' };
  }
  try {
    const { error } = await client.from('tp_users').select('id').limit(1);
    if (error) {
      return { ok: false, message: `เชื่อมต่อได้แต่ตารางยังไม่พร้อม: ${error.message}` };
    }
    return { ok: true, message: 'เชื่อมต่อ Supabase PostgreSQL สำเร็จพร้อมใช้งาน!' };
  } catch (err) {
    return { ok: false, message: err.message || 'ไม่สามารถเชื่อมต่อ Supabase ได้' };
  }
}

// ==========================================
// Supabase CRUD Helpers
// ==========================================
export async function sbFindUserByPhone(phone) {
  const client = getSupabaseClient();
  if (!client) return null;
  const variants = getPhoneVariants(phone);
  if (!variants.length) return null;
  const { data, error } = await client
    .from('tp_users')
    .select('*')
    .in('phone', variants)
    .limit(1);
  if (error) throw error;
  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    passwordHash: row.password_hash,
    avatar: row.avatar || '',
    createdAt: row.created_at
  };
}

export async function sbUpsertUser(user) {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from('tp_users').upsert({
    id: user.id,
    name: user.name,
    phone: user.phone,
    password_hash: user.passwordHash,
    avatar: user.avatar || '',
    created_at: user.createdAt || new Date().toISOString()
  });
  if (error) throw error;
}

export async function sbFetchUserData(userId) {
  const client = getSupabaseClient();
  if (!client) return null;

  const [tripsRes, memRes, wishRes] = await Promise.all([
    client.from('tp_trips').select('payload').eq('user_id', userId),
    client.from('tp_memories').select('payload').eq('user_id', userId),
    client.from('tp_wishlist').select('payload').eq('user_id', userId)
  ]);

  if (tripsRes.error) throw tripsRes.error;
  if (memRes.error) throw memRes.error;
  if (wishRes.error) throw wishRes.error;

  const rawWish = (wishRes.data || []).map((r) => r.payload).filter(Boolean);
  const prefsRow = rawWish.find((item) => item && item._isUserPrefs === true) || null;
  const cleanWishlist = rawWish.filter((item) => !item._isUserPrefs);

  return {
    trips: (tripsRes.data || []).map((r) => r.payload).filter(Boolean),
    memories: (memRes.data || []).map((r) => r.payload).filter(Boolean),
    wishlist: cleanWishlist,
    userPrefs: prefsRow
  };
}

export async function sbUpsertUserPrefs(userId, prefsObj) {
  const client = getSupabaseClient();
  if (!client || !userId) return;
  const recordId = `prefs_${userId}`;
  const payload = {
    id: recordId,
    _isUserPrefs: true,
    ...prefsObj,
    updatedAt: new Date().toISOString()
  };
  const { error } = await client.from('tp_wishlist').upsert({
    id: recordId,
    user_id: userId,
    payload,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
}

export async function sbUpsertRecord(table, userId, item) {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from(table).upsert({
    id: item.id,
    user_id: userId,
    payload: item,
    updated_at: new Date().toISOString()
  });
  if (error) throw error;
}

export async function sbDeleteRecord(table, id) {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.from(table).delete().eq('id', id);
  if (error) throw error;
}

// ==========================================
// Google Drive Upload via Google Apps Script
// ==========================================
export async function testDriveConnection() {
  const cfg = getCloudConfig();
  if (!cfg.driveScriptUrl) {
    return { ok: false, message: 'ยังไม่ได้กรอก Google Apps Script Web App URL' };
  }
  try {
    const resp = await fetch(cfg.driveScriptUrl.trim(), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'ping',
        rootFolder: cfg.driveRootFolder || 'Trip Pocket',
        startYear: Number(cfg.driveStartYear) || 2026
      })
    });
    const data = await resp.json();
    if (data && data.ok) {
      return {
        ok: true,
        message: `เชื่อมต่อ Google Drive สำเร็จ! โฟลเดอร์หลัก: "${data.rootFolder || cfg.driveRootFolder}"`,
        folderUrl: data.folderUrl || ''
      };
    }
    return { ok: false, message: data?.error || 'การตอบกลับจาก Apps Script ไม่ถูกต้อง' };
  } catch (err) {
    return {
      ok: false,
      message: `เชื่อมต่อไม่สำเร็จ: ${err.message || 'ตรวจสอบว่า Deploy Web App ตั้งค่า Who has access เป็น Anyone แล้ว'}`
    };
  }
}

export async function uploadFileToGoogleDrive(file, meta) {
  const cfg = getCloudConfig();
  if (!cfg.driveScriptUrl) {
    throw new Error('Google Drive Script URL ยังไม่ได้ตั้งค่า');
  }
  if (file.size > 38 * 1024 * 1024) {
    throw new Error(`ไฟล์ "${file.name}" มีขนาดใหญ่เกิน 38MB (ขีดจำกัดของ Google Apps Script)`);
  }

  const base64 = await fileToBase64(file);
  const payload = {
    action: 'uploadMedia',
    rootFolder: cfg.driveRootFolder || 'Trip Pocket',
    startYear: Number(cfg.driveStartYear) || 2026,
    visitDate: meta.visitDate || '',
    country: meta.country || 'World',
    province: meta.province || 'Trip',
    place: meta.place || 'Memory',
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    base64
  };

  const resp = await fetch(cfg.driveScriptUrl.trim(), {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });

  if (!resp.ok) {
    throw new Error(`อัปโหลดล้มเหลว (HTTP ${resp.status})`);
  }

  const data = await resp.json();
  if (!data || !data.ok) {
    throw new Error(data?.error || 'ไม่สามารถบันทึกไฟล์ลง Google Drive ได้');
  }
  return data;
}

export async function resolveMapLinkRemote(rawUrl) {
  const cfg = getCloudConfig();
  const apiKey = cfg.googleMapsApiKey || (await ensureRuntimeMapsConfig()) || '';

  // Primary: Vercel Serverless Function (/api/resolve-map) — fast, handles multi-hop + og:title/og:image + Places API
  try {
    const resp = await fetch('/api/resolve-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: rawUrl, apiKey })
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data && data.ok) {
        return {
          expandedUrl: data.expandedUrl || rawUrl,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          placeName: data.placeName || ''
        };
      }
    }
  } catch (_) {
    // Fallback to Google Apps Script when running on local python server
  }

  // Fallback: Google Apps Script Web App
  if (cfg.driveScriptUrl) {
    try {
      const resp = await fetch(cfg.driveScriptUrl.trim(), {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'resolveMapLink',
          url: rawUrl
        })
      });
      const data = await resp.json();
      if (data && data.ok) {
        return {
          expandedUrl: data.expandedUrl || rawUrl,
          lat: data.lat ?? null,
          lng: data.lng ?? null,
          placeName: data.placeName || ''
        };
      }
    } catch (_) {}
  }

  return null;
}

export async function resolveShortMapLinkViaScript(shortUrl) {
  const res = await resolveMapLinkRemote(shortUrl);
  return res?.expandedUrl || null;
}
