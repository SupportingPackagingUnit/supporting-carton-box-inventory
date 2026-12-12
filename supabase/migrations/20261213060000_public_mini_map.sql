BEGIN;

-- Data Mini Map untuk orang yang membuka /mini-map tanpa login.
-- Hanya baca: lokasi storage aktif, posisi rak/tumpukan yang berisi,
-- dan brand/size/gsm/ream per box + qty Bottom/Top. Tabel tetap tertutup untuk anon.
CREATE OR REPLACE FUNCTION public.get_public_mini_map()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'locations', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', l.id, 'code', l.code, 'description', l.description,
        'location_type', l.location_type, 'is_active', l.is_active
      ) ORDER BY l.code)
      FROM public.locations l
      WHERE l.is_active AND l.location_type = 'storage'
    ), '[]'::jsonb),
    'balances', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', b.id, 'position_id', b.position_id, 'item_id', b.item_id,
        'qty_bottom', b.qty_bottom, 'qty_top', b.qty_top,
        'storage_positions', jsonb_build_object(
          'id', p.id, 'location_id', p.location_id, 'column_code', p.column_code,
          'row_number', p.row_number, 'level_number', p.level_number
        )
      ) ORDER BY b.id)
      FROM public.inventory_position_balances b
      JOIN public.storage_positions p ON p.id = b.position_id
      WHERE b.qty_bottom > 0 OR b.qty_top > 0
    ), '[]'::jsonb),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', c.id, 'brand', c.brand, 'size', c.size, 'size_code', c.size_code,
        'gsm', c.gsm, 'ream_per_box', c.ream_per_box
      ))
      FROM public.item_catalog c
      WHERE c.id IN (
        SELECT b.item_id FROM public.inventory_position_balances b
        WHERE b.qty_bottom > 0 OR b.qty_top > 0
      )
    ), '[]'::jsonb)
  );
$function$;

REVOKE ALL ON FUNCTION public.get_public_mini_map() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_mini_map() TO anon, authenticated;

COMMIT;
