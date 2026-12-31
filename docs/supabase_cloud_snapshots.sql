-- Migración SQL idempotente para respaldos en la nube y lectura móvil (AEGIS // TERMINAL)
-- Ejecutar en Supabase SQL Editor si no se aplicó mediante MCP.

CREATE TABLE IF NOT EXISTS public.user_cloud_snapshots (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  schema_version integer NOT NULL DEFAULT 1,
  bundle_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  finance_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  agenda_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  strata_recent jsonb NOT NULL DEFAULT '[]'::jsonb,
  mobile_readonly jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.user_cloud_snapshots ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.user_cloud_snapshots FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_cloud_snapshots TO authenticated;

DROP POLICY IF EXISTS user_cloud_snapshots_select_own ON public.user_cloud_snapshots;
CREATE POLICY user_cloud_snapshots_select_own
  ON public.user_cloud_snapshots
  FOR SELECT
  TO authenticated
  USING ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_cloud_snapshots_insert_own ON public.user_cloud_snapshots;
CREATE POLICY user_cloud_snapshots_insert_own
  ON public.user_cloud_snapshots
  FOR INSERT
  TO authenticated
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_cloud_snapshots_update_own ON public.user_cloud_snapshots;
CREATE POLICY user_cloud_snapshots_update_own
  ON public.user_cloud_snapshots
  FOR UPDATE
  TO authenticated
  USING ((select auth.uid()) = user_id)
  WITH CHECK ((select auth.uid()) = user_id);

DROP POLICY IF EXISTS user_cloud_snapshots_delete_own ON public.user_cloud_snapshots;
CREATE POLICY user_cloud_snapshots_delete_own
  ON public.user_cloud_snapshots
  FOR DELETE
  TO authenticated
  USING ((select auth.uid()) = user_id);

-- Bucket privado de Storage + políticas completas (SELECT/INSERT/UPDATE/DELETE para permitir upsert)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('aegis-cloud', 'aegis-cloud', false, 26214400, ARRAY['application/json'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS strata_private_backup_update ON storage.objects;
CREATE POLICY strata_private_backup_update
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('strata-projects', 'aegis-cloud')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  )
  WITH CHECK (
    bucket_id IN ('strata-projects', 'aegis-cloud')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS strata_private_backup_delete ON storage.objects;
CREATE POLICY strata_private_backup_delete
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('strata-projects', 'aegis-cloud')
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS aegis_cloud_private_select ON storage.objects;
CREATE POLICY aegis_cloud_private_select
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'aegis-cloud'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );

DROP POLICY IF EXISTS aegis_cloud_private_insert ON storage.objects;
CREATE POLICY aegis_cloud_private_insert
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'aegis-cloud'
    AND (storage.foldername(name))[1] = (select auth.uid())::text
  );
