-- Restrict item master configuration to Superadmin while preserving
-- authenticated read access used by inventory, Stock In, and Stock Out.

BEGIN;

DROP POLICY IF EXISTS "Admins manage brands" ON public.brands;
CREATE POLICY "Superadmins manage brands"
    ON public.brands
    FOR ALL
    TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Admins manage sizes" ON public.sizes;
CREATE POLICY "Superadmins manage sizes"
    ON public.sizes
    FOR ALL
    TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

DROP POLICY IF EXISTS "Admins manage items" ON public.items;
CREATE POLICY "Superadmins manage items"
    ON public.items
    FOR ALL
    TO authenticated
    USING (public.is_super_admin())
    WITH CHECK (public.is_super_admin());

COMMIT;
