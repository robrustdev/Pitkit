-- Ghost file storage. Safe to run on the live project: it does not modify existing rows.
-- (supabase.sql drops and recreates tables, so do not re-run that one.)

-- Public bucket: anyone can download a ghost by URL. Writes still go through RLS on storage.objects.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('ghosts', 'ghosts', true, 20971520, ARRAY['application/octet-stream']) -- 20 MB
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Signed-in users can add files only as "<their user id>/<sha256>.trn".
-- There are deliberately no SELECT, UPDATE or DELETE policies: clients cannot list the bucket,
-- and an uploaded ghost cannot be overwritten or removed, even by its owner.
DROP POLICY IF EXISTS "Users can upload their own ghosts" ON storage.objects;
CREATE POLICY "Users can upload their own ghosts"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'ghosts'
    AND name ~ ('^' || auth.uid()::text || '/[0-9a-f]{64}\.trn$')
  );

-- New trainers rows must point at the matching object in the bucket above.
-- App versions that still upload to S3 insert the row before uploading, so without this they would
-- leave rows whose file is missing, and those ghosts would be skipped as duplicates after updating.
DROP POLICY IF EXISTS "New trainers must use a storage key" ON public.trainers;
CREATE POLICY "New trainers must use a storage key"
  ON public.trainers AS RESTRICTIVE FOR INSERT
  WITH CHECK ( file_key = auth.uid()::text || '/' || file_hash || '.trn' );
