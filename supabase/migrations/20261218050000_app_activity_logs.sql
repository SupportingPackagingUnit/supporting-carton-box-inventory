BEGIN;

-- =====================================================================
-- Log Aktivitas: siapa membuka aplikasi, kapan, dan dengan perangkat apa.
-- Hanya super_admin yang bisa membaca. Tidak ada yang bisa mengubah atau
-- menghapus log dari aplikasi. Log lebih dari 90 hari dihapus otomatis.
-- =====================================================================

-- Satu baris per perangkat (HP/PC). "no" dipakai sebagai kode HP-1, HP-2, ...
CREATE TABLE IF NOT EXISTS public.app_devices (
  device_id text PRIMARY KEY,
  no bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  model text,
  os text,
  browser text,
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.app_activity_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  username text,
  full_name text,
  role text,
  event text NOT NULL CHECK (event IN ('login', 'open', 'logout', 'login_failed')),
  device_id text REFERENCES public.app_devices(device_id) ON DELETE SET NULL,
  model text,
  os text,
  browser text,
  user_agent text,
  ip text
);

CREATE INDEX IF NOT EXISTS app_activity_logs_created_at_idx ON public.app_activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS app_activity_logs_user_idx ON public.app_activity_logs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS app_activity_logs_device_idx ON public.app_activity_logs (device_id, created_at DESC);

ALTER TABLE public.app_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_activity_logs ENABLE ROW LEVEL SECURITY;

-- Hanya super_admin aktif yang bisa membaca. Tidak ada policy insert/update/delete:
-- penulisan hanya lewat fungsi di bawah.
DROP POLICY IF EXISTS app_devices_super_admin_read ON public.app_devices;
CREATE POLICY app_devices_super_admin_read ON public.app_devices
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin' AND p.is_active
  ));

DROP POLICY IF EXISTS app_activity_logs_super_admin_read ON public.app_activity_logs;
CREATE POLICY app_activity_logs_super_admin_read ON public.app_activity_logs
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'super_admin' AND p.is_active
  ));

REVOKE ALL ON public.app_devices, public.app_activity_logs FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.app_devices, public.app_activity_logs FROM authenticated;
GRANT SELECT ON public.app_devices, public.app_activity_logs TO authenticated;

-- Bagian bersama: simpan perangkat, ambil IP, tulis 1 baris log.
CREATE OR REPLACE FUNCTION public._write_app_activity(
  p_user_id uuid,
  p_username text,
  p_full_name text,
  p_role text,
  p_event text,
  p_device_id text,
  p_model text,
  p_os text,
  p_browser text,
  p_user_agent text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_device text := nullif(left(btrim(coalesce(p_device_id, '')), 64), '');
  v_model text := nullif(left(btrim(coalesce(p_model, '')), 80), '');
  v_os text := nullif(left(btrim(coalesce(p_os, '')), 80), '');
  v_browser text := nullif(left(btrim(coalesce(p_browser, '')), 80), '');
  v_headers json;
  v_ip text;
BEGIN
  BEGIN
    v_headers := nullif(current_setting('request.headers', true), '')::json;
    v_ip := btrim(split_part(coalesce(
      v_headers ->> 'cf-connecting-ip',
      v_headers ->> 'x-real-ip',
      v_headers ->> 'x-forwarded-for', ''), ',', 1));
  EXCEPTION WHEN others THEN
    v_ip := NULL;
  END;

  IF v_device IS NOT NULL THEN
    -- UPDATE dulu agar nomor HP tidak melompat (INSERT ... ON CONFLICT memakai nomor baru).
    UPDATE public.app_devices d
      SET model = coalesce(v_model, d.model),
          os = coalesce(v_os, d.os),
          browser = coalesce(v_browser, d.browser),
          last_seen_at = now()
    WHERE d.device_id = v_device;
    IF NOT FOUND THEN
      INSERT INTO public.app_devices (device_id, model, os, browser)
      VALUES (v_device, v_model, v_os, v_browser)
      ON CONFLICT (device_id) DO NOTHING;
    END IF;
  END IF;

  INSERT INTO public.app_activity_logs
    (user_id, username, full_name, role, event, device_id, model, os, browser, user_agent, ip)
  VALUES
    (p_user_id, p_username, p_full_name, p_role, p_event, v_device, v_model, v_os, v_browser,
     left(p_user_agent, 400), nullif(left(v_ip, 64), ''));

  -- Bersih-bersih log lama (lebih dari 90 hari), cukup saat login.
  IF p_event = 'login' THEN
    DELETE FROM public.app_activity_logs WHERE created_at < now() - interval '90 days';
    DELETE FROM public.app_devices d
    WHERE d.last_seen_at < now() - interval '90 days'
      AND NOT EXISTS (SELECT 1 FROM public.app_activity_logs l WHERE l.device_id = d.device_id);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public._write_app_activity(uuid, text, text, text, text, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

-- Dipanggil aplikasi untuk user yang sudah login: login, buka aplikasi, logout.
-- Identitas user diambil dari token login (auth.uid()), bukan dari HP.
CREATE OR REPLACE FUNCTION public.log_app_activity(
  p_event text,
  p_device_id text DEFAULT NULL,
  p_model text DEFAULT NULL,
  p_os text DEFAULT NULL,
  p_browser text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_profile record;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Harus login';
  END IF;
  IF p_event NOT IN ('login', 'open', 'logout') THEN
    RAISE EXCEPTION 'Kejadian tidak dikenal';
  END IF;

  SELECT p.username, p.full_name, p.role INTO v_profile
  FROM public.profiles p WHERE p.id = auth.uid();

  PERFORM public._write_app_activity(
    auth.uid(), v_profile.username, v_profile.full_name, v_profile.role, p_event,
    p_device_id, p_model, p_os, p_browser, p_user_agent);
END;
$function$;

REVOKE ALL ON FUNCTION public.log_app_activity(text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.log_app_activity(text, text, text, text, text, text) TO authenticated;

-- Dipanggil halaman login setelah password salah. Hanya mencatat username
-- yang memang ada, dan maksimal 20 catatan per username per jam.
CREATE OR REPLACE FUNCTION public.log_failed_login(
  p_username text,
  p_device_id text DEFAULT NULL,
  p_model text DEFAULT NULL,
  p_os text DEFAULT NULL,
  p_browser text DEFAULT NULL,
  p_user_agent text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_profile record;
BEGIN
  SELECT p.id, p.username, p.full_name, p.role INTO v_profile
  FROM public.profiles p
  WHERE lower(p.username) = lower(btrim(coalesce(p_username, '')))
  LIMIT 1;

  IF v_profile.id IS NULL THEN
    RETURN;
  END IF;

  IF (SELECT count(*) FROM public.app_activity_logs l
      WHERE l.user_id = v_profile.id AND l.event = 'login_failed'
        AND l.created_at > now() - interval '1 hour') >= 20 THEN
    RETURN;
  END IF;

  PERFORM public._write_app_activity(
    v_profile.id, v_profile.username, v_profile.full_name, v_profile.role, 'login_failed',
    p_device_id, p_model, p_os, p_browser, p_user_agent);
END;
$function$;

REVOKE ALL ON FUNCTION public.log_failed_login(text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.log_failed_login(text, text, text, text, text, text) TO anon, authenticated;

COMMIT;

-- Supaya API Supabase langsung mengenali tabel & fungsi baru.
NOTIFY pgrst, 'reload schema';
