BEGIN;

DROP POLICY IF EXISTS "Users view transaction participants" ON public.profiles;
CREATE POLICY "Users view transaction participants"
  ON public.profiles FOR SELECT TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR public.is_supporting_admin()
    OR EXISTS (SELECT 1 FROM public.stock_in_transactions t WHERE t.created_by = profiles.id)
    OR EXISTS (SELECT 1 FROM public.stock_out_transactions t WHERE t.created_by = profiles.id)
    OR EXISTS (SELECT 1 FROM public.transaction_audit_logs a WHERE a.changed_by = profiles.id)
    OR EXISTS (SELECT 1 FROM public.inventory_movements m WHERE m.created_by = profiles.id)
    OR EXISTS (SELECT 1 FROM public.inventory_movements m WHERE m.closed_by = profiles.id)
  );

CREATE OR REPLACE VIEW public.transaction_user_directory
WITH (security_invoker = true)
AS
SELECT DISTINCT p.id, p.full_name, p.username
FROM public.profiles AS p
WHERE p.id IN (
  SELECT created_by FROM public.stock_in_transactions WHERE created_by IS NOT NULL
  UNION
  SELECT created_by FROM public.stock_out_transactions WHERE created_by IS NOT NULL
  UNION
  SELECT changed_by FROM public.transaction_audit_logs WHERE changed_by IS NOT NULL
  UNION
  SELECT created_by FROM public.inventory_movements WHERE created_by IS NOT NULL
  UNION
  SELECT closed_by FROM public.inventory_movements WHERE closed_by IS NOT NULL
);

REVOKE ALL ON public.transaction_user_directory FROM PUBLIC, anon;
GRANT SELECT ON public.transaction_user_directory TO authenticated;

COMMIT;
