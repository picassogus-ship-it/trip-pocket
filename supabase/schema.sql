-- =====================================================================
-- Trip Pocket — Supabase PostgreSQL Database Schema (Free Tier Ready)
-- วิธีใช้: ก๊อปปี้โค้ดนี้ไปวางใน Supabase > SQL Editor แล้วกดปุ่ม Run
-- =====================================================================

-- 1. ตารางบัญชีผู้ใช้ (เข้าสู่ระบบด้วยเบอร์โทร + รหัสผ่านแบบแฮช)
CREATE TABLE IF NOT EXISTS public.tp_users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  avatar TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. ตารางแผนการท่องเที่ยว (Trips + Hotels + Stops + Checklist)
CREATE TABLE IF NOT EXISTS public.tp_trips (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.tp_users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tp_trips_user ON public.tp_trips(user_id);

-- 3. ตารางบันทึกความทรงจำ (Memories + 1-5 Stars + Google Drive Media Links)
CREATE TABLE IF NOT EXISTS public.tp_memories (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.tp_users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tp_memories_user ON public.tp_memories(user_id);

-- 4. ตารางสถานที่ที่อยากไป (Wishlist / Bucket List)
CREATE TABLE IF NOT EXISTS public.tp_wishlist (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.tp_users(id) ON DELETE CASCADE,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tp_wishlist_user ON public.tp_wishlist(user_id);

-- เปิดสิทธิ์ให้หน้าเว็บเชื่อมต่อผ่าน Anon Key ได้ (สำหรับการใช้งานส่วนตัว / ครอบครัว)
ALTER TABLE public.tp_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tp_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tp_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tp_wishlist ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "allow_all_tp_users" ON public.tp_users;
CREATE POLICY "allow_all_tp_users" ON public.tp_users FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_tp_trips" ON public.tp_trips;
CREATE POLICY "allow_all_tp_trips" ON public.tp_trips FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_tp_memories" ON public.tp_memories;
CREATE POLICY "allow_all_tp_memories" ON public.tp_memories FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "allow_all_tp_wishlist" ON public.tp_wishlist;
CREATE POLICY "allow_all_tp_wishlist" ON public.tp_wishlist FOR ALL USING (true) WITH CHECK (true);
