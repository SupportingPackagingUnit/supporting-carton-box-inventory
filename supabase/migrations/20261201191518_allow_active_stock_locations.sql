CREATE OR REPLACE FUNCTION public.assert_location_opening_balance(p_location_id bigint)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.location_opening_balances
    WHERE location_id = p_location_id
  ) OR EXISTS (
    SELECT 1
    FROM public.inventory_balances
    WHERE location_id = p_location_id
  ) THEN
    RETURN;
  END IF;

  RAISE EXCEPTION
    'Lokasi belum memiliki saldo pembukaan atau riwayat saldo. Stock Out belum diizinkan.';
END;
$function$;
