-- Only accept track and category names that are valid in a Windows file name.
-- Safe to run on the live project: NOT VALID applies the rule to new and changed rows
-- without checking or modifying existing ones. Keep in sync with src/main/utils/ghostFilePath.ts.
ALTER TABLE public.trainers DROP CONSTRAINT IF EXISTS trainers_safe_names;
ALTER TABLE public.trainers ADD CONSTRAINT trainers_safe_names CHECK (
  map !~ '[\\/:*?"<>|[:cntrl:]]' AND length(map) BETWEEN 1 AND 100
  AND bike_category !~ '[\\/:*?"<>|[:cntrl:]]' AND length(bike_category) BETWEEN 1 AND 100
) NOT VALID;

-- Lists existing rows that break the rule. No rows returned means there are none.
SELECT id, user_id, map, bike_category FROM public.trainers
WHERE (
  map !~ '[\\/:*?"<>|[:cntrl:]]' AND length(map) BETWEEN 1 AND 100
  AND bike_category !~ '[\\/:*?"<>|[:cntrl:]]' AND length(bike_category) BETWEEN 1 AND 100
) IS NOT TRUE;
