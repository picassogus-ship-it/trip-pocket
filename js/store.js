// Trip Pocket — Unified Store (Local Mode + Automatic Supabase Cloud Sync)

import {
  uid,
  normalizePhone,
  getPhoneVariants,
  hashPassword,
  legacyFallbackHash,
  generateAvatarPlaceholder
} from './utils.js';
import {
  isSupabaseConfigured,
  sbFindUserByPhone,
  sbUpsertUser,
  sbFetchUserData,
  sbUpsertRecord,
  sbDeleteRecord,
  sbUpsertUserPrefs
} from './cloud.js';

const USERS_KEY = 'tp_users_v1';
const SESSION_KEY = 'tp_session_user_id_v1';
const DATA_PREFIX = 'tp_userdata_v1_';

export const state = {
  user: null,
  trips: [],
  memories: [],
  wishlist: []
};

function readLocalUsers() {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) || '[]');
  } catch (_) {
    return [];
  }
}

function writeLocalUsers(users) {
  localStorage.setItem(USERS_KEY, JSON.stringify(users));
}

function readLocalUserData(userId) {
  try {
    const raw = localStorage.getItem(`${DATA_PREFIX}${userId}`);
    if (!raw) return { trips: [], memories: [], wishlist: [] };
    const parsed = JSON.parse(raw);
    return {
      trips: Array.isArray(parsed.trips) ? parsed.trips : [],
      memories: Array.isArray(parsed.memories) ? parsed.memories : [],
      wishlist: Array.isArray(parsed.wishlist) ? parsed.wishlist : []
    };
  } catch (_) {
    return { trips: [], memories: [], wishlist: [] };
  }
}

function writeLocalUserData(userId, data) {
  localStorage.setItem(
    `${DATA_PREFIX}${userId}`,
    JSON.stringify({
      trips: data.trips || [],
      memories: data.memories || [],
      wishlist: data.wishlist || []
    })
  );
}

function persistCurrentLocal() {
  if (!state.user) return;
  writeLocalUserData(state.user.id, {
    trips: state.trips,
    memories: state.memories,
    wishlist: state.wishlist
  });
}

// ==========================================
// Rich Demo Seed Data (for instant exploration)
// ==========================================
function buildDemoSeedData() {
  const now = new Date();
  const addDaysISO = (days) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  const tripStart = addDaysISO(9);
  const tripDay2 = addDaysISO(10);
  const tripEnd = addDaysISO(11);

  const demoTrips = [
    {
      id: 'trip_demo_kyoto',
      title: 'ทริปฤดูหนาว เกียวโต – โอซาก้า',
      startDate: tripStart,
      endDate: tripEnd,
      status: 'ready',
      budget: '45,000 บาท',
      notes: 'เตรียมบัตร ICOCA และรองเท้าเดินสบายๆ อากาศประมาณ 7–12°C',
      hotels: [
        {
          id: 'ht_demo_1',
          name: 'Cross Hotel Osaka (ย่านนัมบะ)',
          checkIn: tripStart,
          checkOut: tripEnd,
          mapUrl: 'https://www.google.com/maps/place/Cross+Hotel+Osaka/@34.670489,135.500557,17z',
          lat: 34.670489,
          lng: 135.500557
        }
      ],
      stops: [
        {
          id: 'st_demo_1',
          date: tripStart,
          time: '09:30',
          country: 'ญี่ปุ่น',
          province: 'โอซาก้า',
          name: 'ปราสาทโอซาก้า (Osaka Castle)',
          category: 'attraction',
          mapUrl: 'https://www.google.com/maps/place/Osaka+Castle/@34.687315,135.526201,16z',
          lat: 34.687315,
          lng: 135.526201,
          notes: 'ขึ้นชมวิวชั้นบนสุด + ถ่ายรูปสวนนิชิโนมารุ'
        },
        {
          id: 'st_demo_2',
          date: tripStart,
          time: '12:30',
          country: 'ญี่ปุ่น',
          province: 'โอซาก้า',
          name: 'ตลาดคุโรมง (Kuromon Market)',
          category: 'food',
          mapUrl: 'https://www.google.com/maps/place/Kuromon+Ichiba+Market/@34.665546,135.506365,17z',
          lat: 34.665546,
          lng: 135.506365,
          notes: 'ลองหอยเชลล์ย่าง เนื้อวากิว และสตรอว์เบอร์รีสด'
        },
        {
          id: 'st_demo_3',
          date: tripStart,
          time: '17:30',
          country: 'ญี่ปุ่น',
          province: 'โอซาก้า',
          name: 'โดทงโบริ & ป้ายกูลิโกะ (Dotonbori)',
          category: 'shopping',
          mapUrl: 'https://www.google.com/maps/place/Dotonbori/@34.668723,135.501297,17z',
          lat: 34.668723,
          lng: 135.501297,
          notes: 'ล่องเรือชมไฟริมคลองและเดินช้อปชินไซบาชิ'
        },
        {
          id: 'st_demo_4',
          date: tripDay2,
          time: '08:30',
          country: 'ญี่ปุ่น',
          province: 'เกียวโต',
          name: 'ศาลเจ้าฟุชิมิอินาริ (Fushimi Inari Taisha)',
          category: 'attraction',
          mapUrl: 'https://www.google.com/maps/place/Fushimi+Inari+Taisha/@34.96714,135.772672,16z',
          lat: 34.96714,
          lng: 135.772672,
          notes: 'ไปเช้าหน่อยคนไม่เยอะ ถ่ายรูปเสาโทริอิสีแดง'
        },
        {
          id: 'st_demo_5',
          date: tripDay2,
          time: '13:00',
          country: 'ญี่ปุ่น',
          province: 'เกียวโต',
          name: 'วัดคิโยมิซุ (Kiyomizu-dera)',
          category: 'attraction',
          mapUrl: 'https://www.google.com/maps/place/Kiyomizu-dera/@34.994856,135.785046,16z',
          lat: 34.994856,
          lng: 135.785046,
          notes: 'เดินเล่นถนนซันเน็นซากะ แวะคาเฟ่มัทฉะ'
        }
      ],
      checklist: [
        { id: 'ck_1', text: 'พาสปอร์ต + ลงทะเบียน Visit Japan Web', done: true },
        { id: 'ck_2', text: 'eSIM / Pocket Wi-Fi ญี่ปุ่น', done: true },
        { id: 'ck_3', text: 'ปลั๊กแปลงไฟ + Power Bank', done: false },
        { id: 'ck_4', text: 'เสื้อโค้ท ถุงมือ และฮีทเทค', done: false }
      ],
      createdAt: new Date().toISOString()
    }
  ];

  const makePostcard = (title, subtitle, c1, c2, emoji) => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${c1}"/>
          <stop offset="100%" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <rect width="900" height="600" fill="url(#bg)"/>
      <circle cx="740" cy="120" r="110" fill="rgba(255,255,255,0.22)"/>
      <circle cx="140" cy="480" r="160" fill="rgba(255,255,255,0.16)"/>
      <path d="M0 440 Q220 340 460 430 T900 390 L900 600 L0 600 Z" fill="rgba(255,255,255,0.22)"/>
      <text x="72" y="130" font-size="68">${emoji}</text>
      <text x="72" y="455" fill="#ffffff" font-family="Prompt, sans-serif" font-size="44" font-weight="700">${title}</text>
      <text x="72" y="510" fill="rgba(255,255,255,0.9)" font-family="Prompt, sans-serif" font-size="26">${subtitle}</text>
    </svg>`;
    return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
  };

  const demoMemories = [
    {
      id: 'mem_demo_1',
      visitDate: '2026-04-12',
      country: 'ญี่ปุ่น',
      province: 'โตเกียว',
      place: 'วัดอาซากุสะ (Senso-ji)',
      rating: 5,
      isFavorite: true,
      note: 'ซากุระบานเต็มทางเดินริมแม่น้ำสุมิดะ อากาศเย็นสบายมาก ขนมเมลอนปังหน้าวัดอร่อยสุดๆ!',
      lat: 35.714765,
      lng: 139.796655,
      driveFolderPath: 'Trip Pocket / 2026 / 2026-04_ญี่ปุ่น_โตเกียว',
      media: [
        {
          id: 'md_1',
          type: 'image',
          name: 'Asakusa_Sakura.svg',
          url: makePostcard('วัดอาซากุสะ โตเกียว', 'ฤดูใบไม้ผลิ • เม.ย. 2026', '#fb7185', '#6366f1', '🌸'),
          source: 'demo'
        },
        {
          id: 'md_2',
          type: 'image',
          name: 'Sumida_Sunset.svg',
          url: makePostcard('ริมแม่น้ำสุมิดะยามเย็น', 'วิวโตเกียวสกายทรี • 2026', '#f59e0b', '#ec4899', '🌇'),
          source: 'demo'
        }
      ],
      createdAt: '2026-04-14T10:00:00.000Z'
    },
    {
      id: 'mem_demo_2',
      visitDate: '2026-07-19',
      country: 'ไทย',
      province: 'เชียงใหม่',
      place: 'ม่อนแจ่ม',
      rating: 5,
      isFavorite: true,
      note: 'ตื่นเช้ามาดูทะเลหมอกหน้าเต็นท์ จิบกาแฟดริปอุ่นๆ บรรยากาศเงียบสงบมาก',
      lat: 18.935833,
      lng: 98.822778,
      driveFolderPath: 'Trip Pocket / 2026 / 2026-07_ไทย_เชียงใหม่',
      media: [
        {
          id: 'md_3',
          type: 'image',
          name: 'MonJam_Mist.svg',
          url: makePostcard('ทะเลหมอก ม่อนแจ่ม', 'เชียงใหม่ ประเทศไทย • ก.ค. 2026', '#0ea5e9', '#10b981', '⛰️'),
          source: 'demo'
        }
      ],
      createdAt: '2026-07-20T09:00:00.000Z'
    },
    {
      id: 'mem_demo_3',
      visitDate: '2026-10-05',
      country: 'ไทย',
      province: 'เชียงใหม่',
      place: 'ม่อนแจ่ม',
      rating: 5,
      isFavorite: false,
      note: 'กลับมาซ้ำรอบที่ 2 กับแก๊งเพื่อน อากาศเริ่มหนาวแล้ว ดอกไม้กำลังสวยเลย!',
      lat: 18.935833,
      lng: 98.822778,
      driveFolderPath: 'Trip Pocket / 2026 / 2026-10_ไทย_เชียงใหม่',
      media: [],
      createdAt: '2026-10-06T09:00:00.000Z'
    },
    {
      id: 'mem_demo_4',
      visitDate: '2026-09-02',
      country: 'สวิตเซอร์แลนด์',
      province: 'อินเทอร์ลาเคน',
      place: 'ทะเลสาบเบรียนซ์ (Lake Brienz)',
      rating: 5,
      isFavorite: true,
      note: 'น้ำสีฟ้าเทอร์ควอยซ์ใสเหมือนกระจก นั่งเรือชมวิวเทือกเขาแอลป์ประทับใจไม่ลืม',
      lat: 46.7272,
      lng: 7.9711,
      driveFolderPath: 'Trip Pocket / 2026 / 2026-09_สวิตเซอร์แลนด์_อินเทอร์ลาเคน',
      media: [
        {
          id: 'md_4',
          type: 'image',
          name: 'Lake_Brienz.svg',
          url: makePostcard('Lake Brienz สวิตเซอร์แลนด์', 'เทือกเขาแอลป์ • ก.ย. 2026', '#0284c7', '#2dd4bf', '🏔️'),
          source: 'demo'
        }
      ],
      createdAt: '2026-09-05T09:00:00.000Z'
    }
  ];

  const demoWishlist = [
    { id: 'wl_1', place: 'แสงเหนือ ทรอมโซ (Tromsø)', country: 'นอร์เวย์', createdAt: '2026-05-01' },
    { id: 'wl_2', place: 'เกาะเชจู ฤดูใบไม้ผลิ', country: 'เกาหลีใต้', createdAt: '2026-06-15' },
    { id: 'wl_3', place: 'หมู่บ้านชิราคาวาโกะ', country: 'ญี่ปุ่น', createdAt: '2026-08-20' }
  ];

  return { trips: demoTrips, memories: demoMemories, wishlist: demoWishlist };
}

// ==========================================
// Authentication (Name, Phone +66/09/08/06, Password & Reset)
// ==========================================
export async function registerUser({ name, phone, password }) {
  const cleanName = String(name || '').trim();
  const cleanPhone = normalizePhone(phone);
  const variants = getPhoneVariants(phone);
  if (!cleanName) throw new Error('กรุณากรอกชื่อของคุณ');
  if (cleanPhone.length < 9) throw new Error('กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง (รองรับ +66, 09, 08, 06)');
  if (!password || password.length < 4) throw new Error('กรุณาตั้งรหัสผ่านอย่างน้อย 4 ตัวอักษร');

  const passwordHash = await hashPassword(password);

  if (isSupabaseConfigured()) {
    const existingCloud = await sbFindUserByPhone(cleanPhone);
    if (existingCloud) {
      throw new Error('เบอร์โทรศัพท์นี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ หรือกด "ลืมรหัสผ่าน"');
    }
  }

  const localUsers = readLocalUsers();
  if (localUsers.some((u) => variants.includes(u.phone) || variants.includes(normalizePhone(u.phone)))) {
    throw new Error('เบอร์โทรศัพท์นี้มีบัญชีอยู่แล้ว กรุณาเข้าสู่ระบบ หรือกด "ลืมรหัสผ่าน"');
  }

  const newUser = {
    id: uid('usr'),
    name: cleanName,
    phone: cleanPhone,
    passwordHash,
    avatar: generateAvatarPlaceholder(cleanName),
    createdAt: new Date().toISOString()
  };

  localUsers.push(newUser);
  writeLocalUsers(localUsers);

  if (isSupabaseConfigured()) {
    try {
      await sbUpsertUser(newUser);
    } catch (err) {
      console.warn('Supabase user sync warning:', err);
    }
  }

  state.user = newUser;
  state.trips = [];
  state.memories = [];
  state.wishlist = [];
  persistCurrentLocal();
  localStorage.setItem(SESSION_KEY, newUser.id);
  return newUser;
}

export async function loginUser({ phone, password }) {
  const cleanPhone = normalizePhone(phone);
  const variants = getPhoneVariants(phone);
  if (!cleanPhone || !password) throw new Error('กรุณากรอกเบอร์โทรศัพท์และรหัสผ่าน');
  const passwordHash = await hashPassword(password);
  const fallbackHash = legacyFallbackHash(password);
  const passwordMatches = (storedHash) => storedHash === passwordHash || storedHash === fallbackHash;

  let found = null;

  if (isSupabaseConfigured()) {
    try {
      const cloudUser = await sbFindUserByPhone(cleanPhone);
      if (cloudUser) {
        if (!passwordMatches(cloudUser.passwordHash)) {
          throw new Error('รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง หรือกด "ลืมรหัสผ่าน"');
        }
        found = cloudUser;
        const localUsers = readLocalUsers().filter((u) => u.id !== found.id);
        localUsers.push(found);
        writeLocalUsers(localUsers);
      }
    } catch (err) {
      if (err.message.includes('รหัสผ่านไม่ถูกต้อง')) throw err;
      console.warn('Supabase login fallback to local:', err);
    }
  }

  if (!found) {
    const localUsers = readLocalUsers();
    const localMatch = localUsers.find((u) => variants.includes(u.phone) || variants.includes(normalizePhone(u.phone)));
    if (!localMatch) {
      throw new Error('ไม่พบบัญชีผู้ใช้จากเบอร์โทรศัพท์นี้ กรุณาสร้างบัญชีใหม่');
    }
    if (!passwordMatches(localMatch.passwordHash)) {
      throw new Error('รหัสผ่านไม่ถูกต้อง กรุณาลองใหม่อีกครั้ง หรือกด "ลืมรหัสผ่าน"');
    }
    found = localMatch;
  }

  state.user = found;
  localStorage.setItem(SESSION_KEY, found.id);
  await loadUserData();
  return found;
}

export async function resetUserPassword({ phone, name, newPassword }) {
  const cleanPhone = normalizePhone(phone);
  const variants = getPhoneVariants(phone);
  const cleanName = String(name || '').trim().toLowerCase();

  if (cleanPhone.length < 9) throw new Error('กรุณากรอกเบอร์โทรศัพท์ที่ลงทะเบียนไว้ (รองรับ +66, 09, 08, 06)');
  if (!cleanName) throw new Error('กรุณากรอกชื่อเจ้าของบัญชีเพื่อยืนยันตัวตน');
  if (!newPassword || newPassword.length < 4) throw new Error('กรุณาตั้งรหัสผ่านใหม่อย่างน้อย 4 ตัวอักษร');

  let targetUser = null;

  if (isSupabaseConfigured()) {
    try {
      const cloudUser = await sbFindUserByPhone(cleanPhone);
      if (cloudUser) targetUser = cloudUser;
    } catch (err) {
      console.warn('Supabase reset lookup warning:', err);
    }
  }

  const localUsers = readLocalUsers();
  if (!targetUser) {
    targetUser = localUsers.find((u) => variants.includes(u.phone) || variants.includes(normalizePhone(u.phone))) || null;
  }

  if (!targetUser) {
    throw new Error('ไม่พบบัญชีผู้ใช้จากเบอร์โทรศัพท์นี้ กรุณาตรวจสอบเบอร์หรือกดสร้างบัญชีใหม่');
  }

  const registeredName = String(targetUser.name || '').trim().toLowerCase();
  if (registeredName !== cleanName) {
    throw new Error('ชื่อเจ้าของบัญชีไม่ตรงกับที่ลงทะเบียนไว้ กรุณาตรวจสอบตัวสะกดอีกครั้ง');
  }

  const newHash = await hashPassword(newPassword);
  targetUser = {
    ...targetUser,
    passwordHash: newHash
  };

  const nextLocal = localUsers.filter((u) => u.id !== targetUser.id);
  nextLocal.push(targetUser);
  writeLocalUsers(nextLocal);

  if (isSupabaseConfigured()) {
    await sbUpsertUser(targetUser);
  }

  return targetUser;
}

export async function loginDemoAccount() {
  const demoPhone = '0899999999';
  const passwordHash = await hashPassword('1234');
  let users = readLocalUsers();
  let demoUser = users.find((u) => u.phone === demoPhone);
  if (!demoUser) {
    demoUser = {
      id: 'usr_demo_pocket',
      name: 'มิ้นท์ (นักเดินทาง)',
      phone: demoPhone,
      passwordHash,
      avatar: generateAvatarPlaceholder('M'),
      createdAt: '2026-01-01T00:00:00.000Z'
    };
    users.push(demoUser);
    writeLocalUsers(users);
    const seed = buildDemoSeedData();
    writeLocalUserData(demoUser.id, seed);
  }
  state.user = demoUser;
  localStorage.setItem(SESSION_KEY, demoUser.id);
  const localData = readLocalUserData(demoUser.id);
  if (localData.trips.length === 0 && localData.memories.length === 0) {
    const seed = buildDemoSeedData();
    writeLocalUserData(demoUser.id, seed);
    state.trips = seed.trips;
    state.memories = seed.memories;
    state.wishlist = seed.wishlist;
  } else {
    state.trips = localData.trips;
    state.memories = localData.memories;
    state.wishlist = localData.wishlist;
  }
  return demoUser;
}

export async function restoreSession() {
  const userId = localStorage.getItem(SESSION_KEY);
  if (!userId) return null;
  const localUsers = readLocalUsers();
  const user = localUsers.find((u) => u.id === userId);
  if (!user) return null;
  state.user = user;
  await loadUserData();
  return user;
}

export function logoutUser() {
  state.user = null;
  state.trips = [];
  state.memories = [];
  state.wishlist = [];
  localStorage.removeItem(SESSION_KEY);
}

export async function loadUserData() {
  if (!state.user) return;
  const local = readLocalUserData(state.user.id);
  state.trips = local.trips;
  state.memories = local.memories;
  state.wishlist = local.wishlist;

  if (isSupabaseConfigured()) {
    try {
      const cloud = await sbFetchUserData(state.user.id);
      if (cloud) {
        if (cloud.trips.length || cloud.memories.length || cloud.wishlist.length) {
          state.trips = cloud.trips;
          state.memories = cloud.memories;
          state.wishlist = cloud.wishlist;
          persistCurrentLocal();
        }
        if (cloud.userPrefs?.homeLocation) {
          state.user.homeLocation = cloud.userPrefs.homeLocation;
          const users = readLocalUsers().map((u) => (u.id === state.user.id ? { ...state.user } : u));
          writeLocalUsers(users);
        }
      }
    } catch (err) {
      console.warn('Supabase fetch warning, using local cache:', err);
    }
  }
}

export async function syncLocalToSupabase() {
  if (!state.user || !isSupabaseConfigured()) {
    throw new Error('กรุณาตั้งค่า Supabase URL และ Anon Key ก่อนซิงค์ข้อมูล');
  }
  await sbUpsertUser(state.user);
  if (state.user.homeLocation) {
    await sbUpsertUserPrefs(state.user.id, { homeLocation: state.user.homeLocation });
  }
  for (const trip of state.trips) {
    await sbUpsertRecord('tp_trips', state.user.id, trip);
  }
  for (const mem of state.memories) {
    await sbUpsertRecord('tp_memories', state.user.id, mem);
  }
  for (const wish of state.wishlist) {
    await sbUpsertRecord('tp_wishlist', state.user.id, wish);
  }
}

// ==========================================
// Profile & Home Start Origin Updates
// ==========================================
export async function updateUserProfile({ name, avatar, newPassword, homeLocation }) {
  if (!state.user) return;
  if (name && name.trim()) state.user.name = name.trim();
  if (avatar !== undefined) state.user.avatar = avatar;
  if (homeLocation !== undefined) {
    state.user.homeLocation = homeLocation;
  }
  if (newPassword) {
    if (newPassword.length < 4) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 4 ตัวอักษร');
    state.user.passwordHash = await hashPassword(newPassword);
  }

  const users = readLocalUsers().map((u) => (u.id === state.user.id ? { ...state.user } : u));
  writeLocalUsers(users);

  if (isSupabaseConfigured()) {
    try {
      await sbUpsertUser(state.user);
      if (state.user.homeLocation !== undefined) {
        await sbUpsertUserPrefs(state.user.id, { homeLocation: state.user.homeLocation });
      }
    } catch (err) {
      console.warn('Supabase profile sync warning:', err);
    }
  }
  return state.user;
}

/**
 * Return active Home Starting Location if the user filled it in AND checked "useAsStartOrigin"
 */
export function getActiveHomeOrigin() {
  const home = state.user?.homeLocation;
  if (!home || !home.useAsStartOrigin) return null;
  const hasLocation =
    (home.lat != null && home.lng != null && !isNaN(home.lat) && !isNaN(home.lng)) ||
    Boolean((home.address || '').trim()) ||
    Boolean((home.mapUrl || '').trim());
  if (!hasLocation) return null;

  return {
    name: (home.label || '').trim() || (home.address || '').trim() || 'บ้าน',
    address: (home.address || '').trim(),
    mapUrl: (home.mapUrl || '').trim(),
    lat: home.lat != null && home.lat !== '' && !isNaN(Number(home.lat)) ? Number(home.lat) : null,
    lng: home.lng != null && home.lng !== '' && !isNaN(Number(home.lng)) ? Number(home.lng) : null,
    isHome: true
  };
}

/**
 * Pick the hotel where the traveler woke up on `dateKey`.
 * A stay of checkIn..checkOut (e.g. Dec 28–30 = 3 days 2 nights) means:
 * - Nights stayed: Dec 28 and Dec 29
 * - Morning departures from this hotel: Dec 29 and Dec 30 (checkIn < dateKey <= checkOut)
 * When dates overlap (e.g. a checkout date accidentally extends past the next hotel's check-in),
 * the hotel with the latest check-in date wins.
 */
export function getHotelForDate(hotels = [], dateKey = '') {
  if (!Array.isArray(hotels) || hotels.length === 0) return null;
  if (!dateKey || dateKey === 'ยังไม่ระบุวัน') return hotels[0];

  const byLatestCheckIn = (a, b) => (b.checkIn || '').localeCompare(a.checkIn || '');

  // 1. Primary: woke up at this hotel (stayed the previous night: checkIn < dateKey <= checkOut)
  const wokeUpMatches = hotels.filter(
    (h) => h.checkIn && dateKey > h.checkIn && (!h.checkOut || dateKey <= h.checkOut)
  );
  if (wokeUpMatches.length > 0) {
    return wokeUpMatches.sort(byLatestCheckIn)[0];
  }

  // 2. Fallback: inclusive range match (e.g. check-in day itself when Home Origin is disabled)
  const inclusiveMatches = hotels.filter(
    (h) => (!h.checkIn || dateKey >= h.checkIn) && (!h.checkOut || dateKey <= h.checkOut)
  );
  if (inclusiveMatches.length > 0) {
    return inclusiveMatches.sort(byLatestCheckIn)[0];
  }

  // 3. Fallback: latest hotel whose check-in is on or before dateKey
  const priorHotels = hotels.filter((h) => h.checkIn && h.checkIn <= dateKey);
  if (priorHotels.length > 0) {
    return priorHotels.sort(byLatestCheckIn)[0];
  }

  return hotels[0];
}

// ==========================================
// Trips CRUD
// ==========================================
export async function saveTrip(trip) {
  const nowIso = new Date().toISOString();
  const normalized = {
    ...trip,
    id: trip.id || uid('trip'),
    hotels: Array.isArray(trip.hotels) ? trip.hotels : [],
    stops: Array.isArray(trip.stops) ? sortStops(trip.stops) : [],
    checklist: Array.isArray(trip.checklist) ? trip.checklist : [],
    updatedAt: nowIso,
    createdAt: trip.createdAt || nowIso
  };

  const idx = state.trips.findIndex((t) => t.id === normalized.id);
  if (idx >= 0) {
    state.trips[idx] = normalized;
  } else {
    state.trips.unshift(normalized);
  }
  persistCurrentLocal();

  if (isSupabaseConfigured() && state.user) {
    try {
      await sbUpsertRecord('tp_trips', state.user.id, normalized);
    } catch (err) {
      console.warn('Supabase saveTrip warning:', err);
    }
  }
  return normalized;
}

export async function deleteTrip(tripId) {
  state.trips = state.trips.filter((t) => t.id !== tripId);
  persistCurrentLocal();
  if (isSupabaseConfigured()) {
    try {
      await sbDeleteRecord('tp_trips', tripId);
    } catch (err) {
      console.warn('Supabase deleteTrip warning:', err);
    }
  }
}

export function sortStops(stops) {
  return [...stops].sort((a, b) => {
    const dA = a.date || '9999-99-99';
    const dB = b.date || '9999-99-99';
    if (dA !== dB) return dA.localeCompare(dB);
    const tA = a.time || '23:59';
    const tB = b.time || '23:59';
    return tA.localeCompare(tB);
  });
}

export function getUpcomingTrip() {
  if (!state.trips.length) return null;
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = state.trips
    .filter((t) => t.status !== 'completed' && (t.endDate || t.startDate || '9999-12-31') >= today)
    .sort((a, b) => (a.startDate || '9999-12-31').localeCompare(b.startDate || '9999-12-31'));

  if (upcoming.length > 0) return upcoming[0];

  const active = state.trips
    .filter((t) => t.status !== 'completed')
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));
  return active[0] || state.trips[0];
}

// ==========================================
// Memories CRUD & Travel Statistics
// ==========================================
export async function saveMemory(memory) {
  const nowIso = new Date().toISOString();
  const normalized = {
    ...memory,
    id: memory.id || uid('mem'),
    rating: Math.min(5, Math.max(1, Number(memory.rating) || 5)),
    isFavorite: Boolean(memory.isFavorite),
    media: Array.isArray(memory.media) ? memory.media : [],
    updatedAt: nowIso,
    createdAt: memory.createdAt || nowIso
  };

  const idx = state.memories.findIndex((m) => m.id === normalized.id);
  if (idx >= 0) {
    state.memories[idx] = normalized;
  } else {
    state.memories.unshift(normalized);
  }
  persistCurrentLocal();

  if (isSupabaseConfigured() && state.user) {
    try {
      await sbUpsertRecord('tp_memories', state.user.id, normalized);
    } catch (err) {
      console.warn('Supabase saveMemory warning:', err);
    }
  }
  return normalized;
}

export async function deleteMemory(memId) {
  state.memories = state.memories.filter((m) => m.id !== memId);
  persistCurrentLocal();
  if (isSupabaseConfigured()) {
    try {
      await sbDeleteRecord('tp_memories', memId);
    } catch (err) {
      console.warn('Supabase deleteMemory warning:', err);
    }
  }
}

export function computeTravelStats() {
  const countries = new Set();
  const provinces = new Set();
  const places = new Set();
  let totalVisits = 0;

  state.memories.forEach((m) => {
    const c = String(m.country || '').trim().toLowerCase();
    const p = String(m.province || '').trim().toLowerCase();
    const pl = String(m.place || '').trim().toLowerCase();
    if (c) countries.add(c);
    if (p) provinces.add(`${c}::${p}`);
    if (pl) places.add(`${c}::${p}::${pl}`);
    totalVisits += 1;
  });

  return {
    countries: countries.size,
    provinces: provinces.size,
    places: places.size,
    totalVisits
  };
}

// ==========================================
// Wishlist CRUD
// ==========================================
export async function addWishlistItem({ place, country = '' }) {
  const item = {
    id: uid('wl'),
    place: String(place || '').trim(),
    country: String(country || '').trim(),
    createdAt: new Date().toISOString()
  };
  state.wishlist.unshift(item);
  persistCurrentLocal();
  if (isSupabaseConfigured() && state.user) {
    try {
      await sbUpsertRecord('tp_wishlist', state.user.id, item);
    } catch (err) {
      console.warn('Supabase addWishlist warning:', err);
    }
  }
  return item;
}

export async function deleteWishlistItem(id) {
  state.wishlist = state.wishlist.filter((w) => w.id !== id);
  persistCurrentLocal();
  if (isSupabaseConfigured()) {
    try {
      await sbDeleteRecord('tp_wishlist', id);
    } catch (err) {
      console.warn('Supabase deleteWishlist warning:', err);
    }
  }
}

// ==========================================
// JSON Export / Import Backup
// ==========================================
export function exportBackupJSON() {
  return JSON.stringify(
    {
      app: 'Trip Pocket',
      exportedAt: new Date().toISOString(),
      profile: state.user ? { name: state.user.name, phone: state.user.phone } : null,
      trips: state.trips,
      memories: state.memories,
      wishlist: state.wishlist
    },
    null,
    2
  );
}

export async function importBackupJSON(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || typeof parsed !== 'object') throw new Error('ไฟล์สำรองไม่ถูกต้อง');
  if (Array.isArray(parsed.trips)) state.trips = parsed.trips;
  if (Array.isArray(parsed.memories)) state.memories = parsed.memories;
  if (Array.isArray(parsed.wishlist)) state.wishlist = parsed.wishlist;
  persistCurrentLocal();
  if (isSupabaseConfigured() && state.user) {
    await syncLocalToSupabase();
  }
}
