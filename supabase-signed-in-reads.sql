-- Require sign-in to read the leaderboard. Safe to run on the live project, and safe to re-run.
-- Restrictive policies override any existing "viewable by everyone" policy, whatever it is called.
DROP POLICY IF EXISTS "Signed-out users cannot read trainers" ON public.trainers;
CREATE POLICY "Signed-out users cannot read trainers"
  ON public.trainers AS RESTRICTIVE FOR SELECT TO anon USING (false);

DROP POLICY IF EXISTS "Signed-out users cannot read profiles" ON public.profiles;
CREATE POLICY "Signed-out users cannot read profiles"
  ON public.profiles AS RESTRICTIVE FOR SELECT TO anon USING (false);
