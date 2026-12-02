BEGIN;

ALTER TABLE public.medical_profiles
  ALTER COLUMN share_mode SET DEFAULT 'on';

COMMIT;
