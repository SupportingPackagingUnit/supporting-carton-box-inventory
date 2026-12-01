BEGIN;

CREATE OR REPLACE VIEW public.transaction_user_directory
WITH (security_invoker = false)
AS
SELECT DISTINCT p.id, p.full_name, p.username
FROM public.profiles AS p
WHERE p.id IN (
  SELECT created_by FROM public.stock_in_transactions WHERE created_by IS NOT NULL
  UNION
  SELECT created_by FROM public.stock_out_transactions WHERE created_by IS NOT NULL
  UNION
  SELECT changed_by FROM public.transaction_audit_logs WHERE changed_by IS NOT NULL
);

REVOKE ALL ON public.transaction_user_directory FROM PUBLIC, anon;
GRANT SELECT ON public.transaction_user_directory TO authenticated;

COMMIT;
