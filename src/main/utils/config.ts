// Supabase Storage bucket for ghosts. Write access is enforced by the RLS policies in supabase-storage.sql.
export const GHOSTS_BUCKET = "ghosts";

// Read-only: serves ghosts uploaded before the move to Supabase Storage. Never write here from the client.
export const LEGACY_GHOSTS_URL = "https://pitkit-ghosts.s3.us-east-2.amazonaws.com";

export const SUPABASE_URL = "https://relkxagtgkjrgdihpvkm.supabase.co";
export const SUPABASE_ANON_KEY =
	"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJlbGt4YWd0Z2tqcmdkaWhwdmttIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDc2MTAyNzksImV4cCI6MjA2MzE4NjI3OX0.GgoU3b4XIuWUFcGWjv2ZxDtPsY7NrNrybfstFT0VxO8";
