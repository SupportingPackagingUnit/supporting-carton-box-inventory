BEGIN;

-- Stock Take Full Replacement: ganti stok lama satu line (lokasi) dengan hasil
-- stock take baru, termasuk saldo per posisi rak/tumpukan. Lokasi lain tidak berubah.
-- Perubahan: line yang belum punya saldo pembukaan resmi (J1-J8, L8, LL-1..7)
-- sekarang juga bisa direkonsiliasi, dan line yang sudah berisi stok bisa
-- diganti lewat sesi Opening maupun Periodic.

CREATE OR REPLACE FUNCTION public.reconcile_stocktake_location(
  p_task_id bigint
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user uuid := auth.uid();
  v_session_id bigint;
  v_location_id bigint;
  v_stocktake_type text;
  v_allow_full_replacement boolean;
  v_verified_at timestamptz;
  v_counted_at timestamptz;
  v_reconciliation_id bigint;
  v_entry record;
  v_position_id bigint;
  v_item_key text;
  v_before jsonb;
  v_before_items jsonb := '{}'::jsonb;
  v_physical_items jsonb := '{}'::jsonb;
  v_after_items jsonb := '{}'::jsonb;
  v_after jsonb;
  v_current jsonb;
  v_before_bottom integer;
  v_before_top integer;
  v_physical_bottom integer;
  v_physical_top integer;
  v_after_bottom integer;
  v_after_top integer;
BEGIN
  IF v_user IS NULL THEN
    RAISE EXCEPTION 'Silakan login terlebih dahulu';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = v_user
      AND is_active
      AND role = 'super_admin'
  ) THEN
    RAISE EXCEPTION 'Hanya Super Admin yang dapat menjalankan rekonsiliasi';
  END IF;

  SELECT t.session_id, t.location_id, s.stocktake_type, s.allow_full_replacement, t.verified_at,
         COALESCE(t.counted_at, s.updated_at)
  INTO v_session_id, v_location_id, v_stocktake_type, v_allow_full_replacement,
       v_verified_at, v_counted_at
  FROM public.stocktake_location_tasks t
  JOIN public.stocktake_sessions s ON s.id = t.session_id
  WHERE t.id = p_task_id
    AND t.status = 'verified'
  FOR UPDATE OF t;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Task belum diverifikasi atau tidak dapat direkonsiliasi';
  END IF;

  IF v_verified_at IS NULL THEN
    RAISE EXCEPTION 'Waktu verifikasi tidak ditemukan';
  END IF;
  IF v_stocktake_type NOT IN ('opening', 'periodic') THEN
    RAISE EXCEPTION 'Jenis Stock Take trial tidak dapat direkonsiliasi';
  END IF;
  IF NOT v_allow_full_replacement THEN
    RAISE EXCEPTION 'Sesi ini tidak mengaktifkan rekonsiliasi Full Replacement';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.stocktake_reconciliations r
    WHERE r.task_id = p_task_id
  ) OR EXISTS (
    SELECT 1 FROM public.stocktake_location_tasks t
    WHERE t.id = p_task_id AND t.reconciled_at IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Lokasi pada sesi Stock Take ini sudah direkonsiliasi';
  END IF;

  PERFORM 1
  FROM public.stocktake_sessions s
  WHERE s.id = v_session_id
  FOR UPDATE;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('stocktake-reconcile:' || v_location_id::text, 0)
  );

  PERFORM 1
  FROM public.locations
  WHERE id = v_location_id
  FOR UPDATE;

  IF EXISTS (
    SELECT 1
    FROM public.stocktake_entries e
    WHERE e.task_id = p_task_id
      AND e.item_id IS NOT NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.items i
        WHERE i.id = e.item_id AND i.is_active
      )
  ) THEN
    RAISE EXCEPTION 'Terdapat item tidak aktif atau tidak ditemukan';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stocktake_entries e
    WHERE e.task_id = p_task_id
      AND e.position_id IS NULL
      AND (
        NULLIF(btrim(COALESCE(e.column_code, '')), '') IS NULL
        OR e.row_number IS NULL OR e.row_number < 1
        OR e.level_number IS NULL OR e.level_number NOT BETWEEN 1 AND 5
      )
  ) THEN
    RAISE EXCEPTION 'Setiap entry rekonsiliasi wajib memiliki posisi Kolom, Baris, dan Tingkat';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stocktake_entries e
    JOIN public.storage_positions sp ON sp.id = e.position_id
    WHERE e.task_id = p_task_id
      AND sp.location_id <> v_location_id
  ) THEN
    RAISE EXCEPTION 'Posisi entry tidak berada pada lokasi tugas Stock Take';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.stocktake_entries e
    WHERE e.task_id = p_task_id
    GROUP BY
      COALESCE(e.position_id::text,
        upper(btrim(COALESCE(e.column_code, ''))) || ':' ||
        e.row_number::text || ':' || e.level_number::text),
      e.item_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Satu item tidak boleh duplikat pada posisi yang sama';
  END IF;

  -- Full Replacement: isi lokasi (line) diganti persis dengan hasil hitung.
  -- Saldo lama di lokasi ini boleh ada; lokasi tanpa saldo pembukaan resmi
  -- (mis. J1-J8) tetap boleh direkonsiliasi dan otomatis dicatat saldo pembukaannya.
  IF v_stocktake_type = 'opening' AND EXISTS (
    SELECT 1 FROM public.location_opening_balances
    WHERE location_id = v_location_id
  ) THEN
    RAISE EXCEPTION 'Lokasi sudah memiliki saldo pembukaan resmi. Gunakan sesi Periodic dengan Full Replacement.';
  END IF;

  v_before_items := (
    SELECT coalesce(
      jsonb_object_agg(
        b.item_id::text,
        jsonb_build_object('bottom', b.bottom_good, 'top', b.top_good)
      ),
      '{}'::jsonb
    )
    FROM public.inventory_balances b
    WHERE b.location_id = v_location_id
      AND (b.bottom_good > 0 OR b.top_good > 0)
  );

  v_before := jsonb_build_object(
    'inventory_balances',
    (
      SELECT coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb)
      FROM (
        SELECT * FROM public.inventory_balances
        WHERE location_id = v_location_id
      ) b
    ),
    'position_balances',
    (
      SELECT coalesce(jsonb_agg(to_jsonb(pb)), '[]'::jsonb)
      FROM (
        SELECT pb.*
        FROM public.inventory_position_balances pb
        JOIN public.storage_positions sp ON sp.id = pb.position_id
        WHERE sp.location_id = v_location_id
      ) pb
    )
  );

  DELETE FROM public.inventory_position_balances pb
  USING public.storage_positions sp
  WHERE pb.position_id = sp.id
    AND sp.location_id = v_location_id;

  DELETE FROM public.inventory_balances
  WHERE location_id = v_location_id;

  FOR v_entry IN
    SELECT * FROM public.stocktake_entries
    WHERE task_id = p_task_id
    ORDER BY id
  LOOP
    IF v_entry.position_id IS NULL THEN
      v_position_id := public.resolve_stocktake_storage_position(
        v_location_id,
        v_entry.column_code,
        v_entry.row_number,
        v_entry.level_number
      );
      UPDATE public.stocktake_entries
      SET position_id = v_position_id,
          column_code = upper(btrim(column_code)),
          counted_at = COALESCE(counted_at, now())
      WHERE id = v_entry.id;
    ELSE
      v_position_id := v_entry.position_id;
    END IF;

    IF v_entry.bottom_good > 0 OR v_entry.top_good > 0 THEN
      INSERT INTO public.inventory_position_balances (
        position_id, item_id, qty_bottom, qty_top, updated_at, updated_by
      )
      VALUES (
        v_position_id, v_entry.item_id,
        v_entry.bottom_good, v_entry.top_good, now(), v_user
      )
      ON CONFLICT (position_id, item_id)
      DO UPDATE SET
        qty_bottom = public.inventory_position_balances.qty_bottom + EXCLUDED.qty_bottom,
        qty_top = public.inventory_position_balances.qty_top + EXCLUDED.qty_top,
        updated_at = now(),
        updated_by = v_user;
    END IF;

    IF v_entry.bottom_good > 0 OR v_entry.top_good > 0 THEN
      v_item_key := v_entry.item_id::text;
      v_current := v_physical_items -> v_item_key;
      IF v_current IS NULL THEN
        v_physical_items := v_physical_items || jsonb_build_object(
          v_item_key,
          jsonb_build_object(
            'bottom', v_entry.bottom_good,
            'top', v_entry.top_good
          )
        );
      ELSE
        v_physical_items := v_physical_items || jsonb_build_object(
          v_item_key,
          jsonb_build_object(
            'bottom',
            COALESCE((v_current->>'bottom')::integer, 0) + v_entry.bottom_good,
            'top',
            COALESCE((v_current->>'top')::integer, 0) + v_entry.top_good
          )
        );
      END IF;
    END IF;
  END LOOP;

  INSERT INTO public.inventory_balances (
    location_id, item_id, bottom_good, top_good, updated_at
  )
  SELECT
    v_location_id,
    pb.item_id,
    SUM(pb.qty_bottom)::integer,
    SUM(pb.qty_top)::integer,
    now()
  FROM public.inventory_position_balances pb
  JOIN public.storage_positions sp ON sp.id = pb.position_id
  WHERE sp.location_id = v_location_id
  GROUP BY pb.item_id
  HAVING SUM(pb.qty_bottom) > 0 OR SUM(pb.qty_top) > 0;

  v_after_items := (
    SELECT coalesce(
      jsonb_object_agg(
        b.item_id::text,
        jsonb_build_object('bottom', b.bottom_good, 'top', b.top_good)
      ),
      '{}'::jsonb
    )
    FROM public.inventory_balances b
    WHERE b.location_id = v_location_id
  );

  v_after := jsonb_build_object(
    'inventory_balances',
    (
      SELECT coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb)
      FROM (
        SELECT * FROM public.inventory_balances
        WHERE location_id = v_location_id
      ) b
    ),
    'position_balances',
    (
      SELECT coalesce(jsonb_agg(to_jsonb(pb)), '[]'::jsonb)
      FROM (
        SELECT pb.*
        FROM public.inventory_position_balances pb
        JOIN public.storage_positions sp ON sp.id = pb.position_id
        WHERE sp.location_id = v_location_id
      ) pb
    )
  );

  IF NOT EXISTS (
    SELECT 1 FROM public.location_opening_balances
    WHERE location_id = v_location_id
  ) THEN
    INSERT INTO public.location_opening_balances (
      location_id, task_id, verified_by, verified_at
    )
    VALUES (
      v_location_id, p_task_id, v_user, coalesce(v_verified_at, now())
    )
    ON CONFLICT (location_id) DO NOTHING;
  END IF;

  INSERT INTO public.stocktake_reconciliations (
    session_id, task_id, location_id, stocktake_type, status,
    counted_at, verified_at, reconciled_at, reconciled_by,
    before_snapshot, after_snapshot, item_summary
  )
  VALUES (
    v_session_id, p_task_id, v_location_id, v_stocktake_type, 'completed',
    v_counted_at, v_verified_at, now(), v_user,
    v_before, v_after,
    jsonb_build_object(
      'before_items', v_before_items,
      'counted_items', v_physical_items,
      'after_items', v_after_items
    )
  )
  RETURNING id INTO v_reconciliation_id;

  INSERT INTO public.stocktake_reconciliation_items (
    reconciliation_id, item_id, classification,
    before_bottom, before_top, counted_bottom, counted_top,
    after_bottom, after_top, difference_bottom, difference_top
  )
  SELECT
    v_reconciliation_id,
    keys.item_id,
    CASE
      WHEN v_before_items -> keys.item_id::text IS NULL
        AND v_physical_items -> keys.item_id::text IS NOT NULL THEN 'new'
      WHEN v_before_items -> keys.item_id::text IS NOT NULL
        AND v_physical_items -> keys.item_id::text IS NULL THEN 'missing'
      WHEN COALESCE((v_before_items -> keys.item_id::text ->> 'bottom')::integer, 0)
         = COALESCE((v_physical_items -> keys.item_id::text ->> 'bottom')::integer, 0)
       AND COALESCE((v_before_items -> keys.item_id::text ->> 'top')::integer, 0)
         = COALESCE((v_physical_items -> keys.item_id::text ->> 'top')::integer, 0)
      THEN 'unchanged'
      ELSE 'changed'
    END,
    COALESCE((v_before_items -> keys.item_id::text ->> 'bottom')::integer, 0),
    COALESCE((v_before_items -> keys.item_id::text ->> 'top')::integer, 0),
    COALESCE((v_physical_items -> keys.item_id::text ->> 'bottom')::integer, 0),
    COALESCE((v_physical_items -> keys.item_id::text ->> 'top')::integer, 0),
    COALESCE((v_after_items -> keys.item_id::text ->> 'bottom')::integer, 0),
    COALESCE((v_after_items -> keys.item_id::text ->> 'top')::integer, 0),
    COALESCE((v_physical_items -> keys.item_id::text ->> 'bottom')::integer, 0)
      - COALESCE((v_before_items -> keys.item_id::text ->> 'bottom')::integer, 0),
    COALESCE((v_physical_items -> keys.item_id::text ->> 'top')::integer, 0)
      - COALESCE((v_before_items -> keys.item_id::text ->> 'top')::integer, 0)
  FROM (
    SELECT DISTINCT k::bigint AS item_id
    FROM jsonb_object_keys(v_before_items) AS k
    UNION
    SELECT DISTINCT k::bigint AS item_id
    FROM jsonb_object_keys(v_physical_items) AS k
  ) keys;

  UPDATE public.stocktake_location_tasks
  SET reconciled_at = now(),
      reconciled_by = v_user
  WHERE id = p_task_id;

  UPDATE public.stocktake_sessions s
  SET status = 'completed',
      updated_at = now()
  WHERE s.id = v_session_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.stocktake_location_tasks t
      WHERE t.session_id = s.id
        AND t.reconciled_at IS NULL
    );

  RETURN jsonb_build_object(
    'reconciliation_id', v_reconciliation_id,
    'session_id', v_session_id,
    'task_id', p_task_id,
    'location_id', v_location_id,
    'stocktake_type', v_stocktake_type,
    'counted_at', v_counted_at,
    'verified_at', v_verified_at,
    'reconciled_at', now(),
    'reconciled_by', v_user,
    'before', v_before,
    'after', v_after,
    'before_items', v_before_items,
    'counted_items', v_physical_items,
    'after_items', v_after_items
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.reconcile_stocktake_location(bigint)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reconcile_stocktake_location(bigint)
  TO authenticated;

COMMIT;
