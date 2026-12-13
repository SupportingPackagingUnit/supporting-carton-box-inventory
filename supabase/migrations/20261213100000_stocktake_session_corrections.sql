BEGIN;

-- Koreksi sesi Stock Take yang salah dibuat (khusus Super Admin, tercatat di audit).
-- Tahap 1: sesi belum dihitung   -> ubah sesi / hapus sesi.
-- Tahap 2: sudah ada hitungan    -> batalkan sesi atau satu line (data hitung tetap disimpan).
-- Tahap 3: line sudah rekonsiliasi -> batalkan rekonsiliasi (kembali ke saldo sebelumnya),
--          hanya jika saldo line belum berubah sejak rekonsiliasi.

ALTER TABLE public.stocktake_sessions
  DROP CONSTRAINT IF EXISTS stocktake_sessions_status_check,
  ADD CONSTRAINT stocktake_sessions_status_check
    CHECK (status IN ('planned', 'in_progress', 'completed', 'cancelled')),
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS cancel_reason text;

ALTER TABLE public.stocktake_location_tasks
  DROP CONSTRAINT IF EXISTS stocktake_location_tasks_status_check,
  ADD CONSTRAINT stocktake_location_tasks_status_check
    CHECK (status IN ('pending', 'in_progress', 'awaiting_verification',
                      'returned_for_correction', 'verified', 'cancelled')),
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS cancel_reason text;

ALTER TABLE public.stocktake_reconciliations
  DROP CONSTRAINT IF EXISTS stocktake_reconciliations_status_check,
  ADD CONSTRAINT stocktake_reconciliations_status_check
    CHECK (status IN ('completed', 'failed', 'reverted')),
  ADD COLUMN IF NOT EXISTS reverted_at timestamptz,
  ADD COLUMN IF NOT EXISTS reverted_by uuid REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS revert_reason text;

-- Helper: pastikan pemanggil Super Admin aktif.
CREATE OR REPLACE FUNCTION public.require_stocktake_super_admin()
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Silakan login terlebih dahulu';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = v_user AND is_active AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Hanya Super Admin yang dapat mengoreksi sesi Stock Take';
  END IF;
  RETURN v_user;
END;
$function$;

REVOKE ALL ON FUNCTION public.require_stocktake_super_admin() FROM PUBLIC, anon, authenticated;

-- Tahap 1: ubah sesi yang belum dihitung sama sekali.
CREATE OR REPLACE FUNCTION public.update_stocktake_session(
  p_session_id bigint,
  p_name text,
  p_stocktake_date date,
  p_stocktake_type text,
  p_allow_full_replacement boolean,
  p_location_ids bigint[]
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := public.require_stocktake_super_admin();
  v_status text;
BEGIN
  SELECT status INTO v_status
  FROM public.stocktake_sessions
  WHERE id = p_session_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi Stock Take tidak ditemukan';
  END IF;
  IF v_status <> 'planned' OR EXISTS (
    SELECT 1 FROM public.stocktake_location_tasks t
    WHERE t.session_id = p_session_id AND t.status <> 'pending'
  ) OR EXISTS (
    SELECT 1 FROM public.stocktake_entries e
    JOIN public.stocktake_location_tasks t ON t.id = e.task_id
    WHERE t.session_id = p_session_id
  ) THEN
    RAISE EXCEPTION 'Sesi sudah mulai dihitung. Gunakan Batalkan sesi lalu buat sesi baru.';
  END IF;

  IF NULLIF(btrim(COALESCE(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Nama sesi wajib diisi';
  END IF;
  IF p_stocktake_date IS NULL THEN
    RAISE EXCEPTION 'Tanggal Stock Take wajib diisi';
  END IF;
  IF p_stocktake_type NOT IN ('opening', 'periodic', 'trial') THEN
    RAISE EXCEPTION 'Jenis Stock Take tidak valid';
  END IF;
  IF COALESCE(array_length(p_location_ids, 1), 0) = 0 THEN
    RAISE EXCEPTION 'Pilih minimal satu lokasi';
  END IF;

  UPDATE public.stocktake_sessions
  SET name = btrim(p_name),
      stocktake_date = p_stocktake_date,
      stocktake_type = p_stocktake_type,
      allow_full_replacement = (p_stocktake_type <> 'trial' AND COALESCE(p_allow_full_replacement, false)),
      updated_at = now()
  WHERE id = p_session_id;

  DELETE FROM public.stocktake_location_tasks
  WHERE session_id = p_session_id
    AND NOT (location_id = ANY (p_location_ids));

  INSERT INTO public.stocktake_location_tasks (session_id, location_id, status)
  SELECT p_session_id, l.id, 'pending'
  FROM public.locations l
  WHERE l.id = ANY (p_location_ids)
    AND l.is_active
  ON CONFLICT (session_id, location_id) DO NOTHING;

  RETURN true;
END;
$function$;

-- Tahap 1: hapus sesi yang belum dihitung sama sekali.
CREATE OR REPLACE FUNCTION public.delete_stocktake_session(p_session_id bigint)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := public.require_stocktake_super_admin();
BEGIN
  PERFORM 1 FROM public.stocktake_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi Stock Take tidak ditemukan';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.stocktake_location_tasks t
    WHERE t.session_id = p_session_id
      AND (t.status NOT IN ('pending', 'cancelled') OR t.reconciled_at IS NOT NULL)
  ) OR EXISTS (
    SELECT 1 FROM public.stocktake_entries e
    JOIN public.stocktake_location_tasks t ON t.id = e.task_id
    WHERE t.session_id = p_session_id
  ) OR EXISTS (
    SELECT 1 FROM public.stocktake_reconciliations r
    WHERE r.session_id = p_session_id
  ) OR EXISTS (
    SELECT 1 FROM public.location_opening_balances o
    JOIN public.stocktake_location_tasks t ON t.id = o.task_id
    WHERE t.session_id = p_session_id
  ) THEN
    RAISE EXCEPTION 'Sesi sudah berisi hitungan sehingga tidak bisa dihapus. Gunakan Batalkan sesi.';
  END IF;

  DELETE FROM public.stocktake_sessions WHERE id = p_session_id;
  RETURN true;
END;
$function$;

-- Tahap 2: batalkan satu line (task) yang belum direkonsiliasi.
CREATE OR REPLACE FUNCTION public.cancel_stocktake_task(p_task_id bigint, p_reason text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := public.require_stocktake_super_admin();
  v_status text;
  v_reconciled timestamptz;
  v_session_id bigint;
BEGIN
  IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
  END IF;

  SELECT status, reconciled_at, session_id
  INTO v_status, v_reconciled, v_session_id
  FROM public.stocktake_location_tasks
  WHERE id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Line Stock Take tidak ditemukan';
  END IF;
  IF v_status = 'cancelled' THEN
    RAISE EXCEPTION 'Line ini sudah dibatalkan';
  END IF;
  IF v_reconciled IS NOT NULL THEN
    RAISE EXCEPTION 'Line sudah direkonsiliasi. Gunakan Batalkan rekonsiliasi.';
  END IF;

  UPDATE public.stocktake_location_tasks
  SET status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_user,
      cancel_reason = btrim(p_reason)
  WHERE id = p_task_id;

  INSERT INTO public.stocktake_task_audit (task_id, action, old_status, new_status, reason, changed_by)
  VALUES (p_task_id, 'CANCELLED', v_status, 'cancelled', btrim(p_reason), v_user);

  -- Sesi selesai bila semua line sudah direkonsiliasi atau dibatalkan.
  UPDATE public.stocktake_sessions s
  SET status = CASE
        WHEN EXISTS (SELECT 1 FROM public.stocktake_location_tasks t
                     WHERE t.session_id = s.id AND t.reconciled_at IS NOT NULL)
        THEN 'completed' ELSE 'cancelled' END,
      cancelled_at = CASE
        WHEN EXISTS (SELECT 1 FROM public.stocktake_location_tasks t
                     WHERE t.session_id = s.id AND t.reconciled_at IS NOT NULL)
        THEN s.cancelled_at ELSE now() END,
      cancelled_by = COALESCE(s.cancelled_by, v_user),
      cancel_reason = COALESCE(s.cancel_reason, btrim(p_reason)),
      updated_at = now()
  WHERE s.id = v_session_id
    AND s.status <> 'cancelled'
    AND NOT EXISTS (
      SELECT 1 FROM public.stocktake_location_tasks t
      WHERE t.session_id = s.id
        AND t.status <> 'cancelled'
        AND t.reconciled_at IS NULL
    );

  RETURN true;
END;
$function$;

-- Tahap 2: batalkan seluruh sesi (semua line yang belum direkonsiliasi).
CREATE OR REPLACE FUNCTION public.cancel_stocktake_session(p_session_id bigint, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := public.require_stocktake_super_admin();
  v_task record;
  v_count integer := 0;
BEGIN
  IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
  END IF;

  PERFORM 1 FROM public.stocktake_sessions WHERE id = p_session_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sesi Stock Take tidak ditemukan';
  END IF;

  FOR v_task IN
    SELECT id, status FROM public.stocktake_location_tasks
    WHERE session_id = p_session_id
      AND status <> 'cancelled'
      AND reconciled_at IS NULL
    FOR UPDATE
  LOOP
    UPDATE public.stocktake_location_tasks
    SET status = 'cancelled',
        cancelled_at = now(),
        cancelled_by = v_user,
        cancel_reason = btrim(p_reason)
    WHERE id = v_task.id;

    INSERT INTO public.stocktake_task_audit (task_id, action, old_status, new_status, reason, changed_by)
    VALUES (v_task.id, 'CANCELLED', v_task.status, 'cancelled', btrim(p_reason), v_user);
    v_count := v_count + 1;
  END LOOP;

  UPDATE public.stocktake_sessions s
  SET status = CASE
        WHEN EXISTS (SELECT 1 FROM public.stocktake_location_tasks t
                     WHERE t.session_id = s.id AND t.reconciled_at IS NOT NULL)
        THEN 'completed' ELSE 'cancelled' END,
      cancelled_at = now(),
      cancelled_by = v_user,
      cancel_reason = btrim(p_reason),
      updated_at = now()
  WHERE s.id = p_session_id;

  RETURN v_count;
END;
$function$;

-- Tahap 3: batalkan rekonsiliasi satu line, kembalikan saldo + posisi sebelum rekonsiliasi.
-- Hanya boleh bila saldo line saat ini masih persis sama dengan hasil rekonsiliasi
-- (artinya belum ada Stock In / Out / Pindah / koreksi sesudahnya).
CREATE OR REPLACE FUNCTION public.revert_stocktake_reconciliation(p_task_id bigint, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := public.require_stocktake_super_admin();
  v_rec public.stocktake_reconciliations%ROWTYPE;
  v_now_bal jsonb;
  v_after_bal jsonb;
  v_now_pos jsonb;
  v_after_pos jsonb;
  v_session_id bigint;
BEGIN
  IF NULLIF(btrim(COALESCE(p_reason, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Alasan pembatalan wajib diisi';
  END IF;

  SELECT * INTO v_rec
  FROM public.stocktake_reconciliations
  WHERE task_id = p_task_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Line ini belum direkonsiliasi';
  END IF;
  IF v_rec.status <> 'completed' THEN
    RAISE EXCEPTION 'Rekonsiliasi line ini sudah dibatalkan sebelumnya';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('stocktake-reconcile:' || v_rec.location_id::text, 0)
  );
  PERFORM 1 FROM public.locations WHERE id = v_rec.location_id FOR UPDATE;

  -- Bandingkan saldo sekarang dengan hasil rekonsiliasi.
  SELECT COALESCE(jsonb_agg(x ORDER BY x), '[]'::jsonb) INTO v_now_bal
  FROM (
    SELECT b.item_id::text || ':' || b.bottom_good || ':' || b.top_good AS x
    FROM public.inventory_balances b
    WHERE b.location_id = v_rec.location_id
      AND (b.bottom_good > 0 OR b.top_good > 0)
  ) q;
  SELECT COALESCE(jsonb_agg(x ORDER BY x), '[]'::jsonb) INTO v_after_bal
  FROM (
    SELECT (r->>'item_id') || ':' || (r->>'bottom_good') || ':' || (r->>'top_good') AS x
    FROM jsonb_array_elements(v_rec.after_snapshot->'inventory_balances') r
    WHERE (r->>'bottom_good')::integer > 0 OR (r->>'top_good')::integer > 0
  ) q;
  SELECT COALESCE(jsonb_agg(x ORDER BY x), '[]'::jsonb) INTO v_now_pos
  FROM (
    SELECT pb.position_id::text || ':' || pb.item_id || ':' || pb.qty_bottom || ':' || pb.qty_top AS x
    FROM public.inventory_position_balances pb
    JOIN public.storage_positions sp ON sp.id = pb.position_id
    WHERE sp.location_id = v_rec.location_id
  ) q;
  SELECT COALESCE(jsonb_agg(x ORDER BY x), '[]'::jsonb) INTO v_after_pos
  FROM (
    SELECT (r->>'position_id') || ':' || (r->>'item_id') || ':' || (r->>'qty_bottom') || ':' || (r->>'qty_top') AS x
    FROM jsonb_array_elements(v_rec.after_snapshot->'position_balances') r
  ) q;

  IF v_now_bal <> v_after_bal OR v_now_pos <> v_after_pos THEN
    RAISE EXCEPTION 'Saldo line ini sudah berubah sejak rekonsiliasi (ada transaksi sesudahnya). Rekonsiliasi tidak bisa dibatalkan; lakukan Stock Take ulang line ini.';
  END IF;

  -- Kembalikan saldo dan posisi sebelum rekonsiliasi.
  DELETE FROM public.inventory_position_balances pb
  USING public.storage_positions sp
  WHERE pb.position_id = sp.id
    AND sp.location_id = v_rec.location_id;

  DELETE FROM public.inventory_balances
  WHERE location_id = v_rec.location_id;

  INSERT INTO public.inventory_balances (location_id, item_id, bottom_good, top_good, updated_at)
  SELECT v_rec.location_id, r.item_id, r.bottom_good, r.top_good, now()
  FROM jsonb_populate_recordset(NULL::public.inventory_balances,
         v_rec.before_snapshot->'inventory_balances') r;

  INSERT INTO public.inventory_position_balances (position_id, item_id, qty_bottom, qty_top, updated_at, updated_by)
  SELECT r.position_id, r.item_id, r.qty_bottom, r.qty_top, now(), v_user
  FROM jsonb_populate_recordset(NULL::public.inventory_position_balances,
         v_rec.before_snapshot->'position_balances') r
  WHERE r.qty_bottom + r.qty_top > 0;

  -- Saldo pembukaan yang dibuat oleh rekonsiliasi ini ikut dihapus.
  DELETE FROM public.location_opening_balances
  WHERE task_id = p_task_id;

  UPDATE public.stocktake_reconciliations
  SET status = 'reverted',
      reverted_at = now(),
      reverted_by = v_user,
      revert_reason = btrim(p_reason)
  WHERE id = v_rec.id;

  UPDATE public.stocktake_location_tasks
  SET status = 'cancelled',
      cancelled_at = now(),
      cancelled_by = v_user,
      cancel_reason = 'Rekonsiliasi dibatalkan: ' || btrim(p_reason)
  WHERE id = p_task_id
  RETURNING session_id INTO v_session_id;

  INSERT INTO public.stocktake_task_audit (task_id, action, old_status, new_status, reason, changed_by)
  VALUES (p_task_id, 'RECONCILIATION_REVERTED', 'verified', 'cancelled', btrim(p_reason), v_user);

  UPDATE public.stocktake_sessions s
  SET status = CASE
        WHEN EXISTS (SELECT 1 FROM public.stocktake_location_tasks t
                     WHERE t.session_id = s.id AND t.reconciled_at IS NOT NULL
                       AND t.status <> 'cancelled')
        THEN 'completed' ELSE 'cancelled' END,
      updated_at = now()
  WHERE s.id = v_session_id
    AND NOT EXISTS (
      SELECT 1 FROM public.stocktake_location_tasks t
      WHERE t.session_id = s.id
        AND t.status <> 'cancelled'
        AND t.reconciled_at IS NULL
    );

  RETURN jsonb_build_object(
    'task_id', p_task_id,
    'location_id', v_rec.location_id,
    'restored_items', jsonb_array_length(COALESCE(v_rec.before_snapshot->'inventory_balances', '[]'::jsonb))
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.update_stocktake_session(bigint, text, date, text, boolean, bigint[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_stocktake_session(bigint) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_stocktake_task(bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.cancel_stocktake_session(bigint, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.revert_stocktake_reconciliation(bigint, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_stocktake_session(bigint, text, date, text, boolean, bigint[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_stocktake_session(bigint) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_stocktake_task(bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_stocktake_session(bigint, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revert_stocktake_reconciliation(bigint, text) TO authenticated;

COMMIT;
