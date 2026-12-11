BEGIN;

-- Info dasar item untuk orang yang men-scan QR tanpa akun.
-- Hanya mengembalikan brand, size, gsm, ream/box, dan total Bottom/Top.
-- Tidak ada lokasi, riwayat, atau data lain. Tabel tetap tertutup untuk anon.
CREATE OR REPLACE FUNCTION public.get_public_item_info(p_item_id bigint)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'brand', c.brand,
    'size', c.size,
    'gsm', c.gsm,
    'ream_per_box', c.ream_per_box,
    'bottom', COALESCE((SELECT sum(b.bottom_good) FROM public.inventory_balances b WHERE b.item_id = c.id), 0),
    'top', COALESCE((SELECT sum(b.top_good) FROM public.inventory_balances b WHERE b.item_id = c.id), 0)
  )
  FROM public.item_catalog c
  WHERE c.id = p_item_id AND c.is_active;
$function$;

REVOKE ALL ON FUNCTION public.get_public_item_info(bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_item_info(bigint) TO anon, authenticated;

COMMIT;
