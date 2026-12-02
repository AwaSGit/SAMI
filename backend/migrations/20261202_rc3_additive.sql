BEGIN;

ALTER TABLE public.medical_profiles
  ADD COLUMN IF NOT EXISTS identity_json text,
  ADD COLUMN IF NOT EXISTS medical_json text,
  ADD COLUMN IF NOT EXISTS contacts_json text,
  ADD COLUMN IF NOT EXISTS sami_id varchar(12),
  ADD COLUMN IF NOT EXISTS share_mode varchar(20) NOT NULL DEFAULT 'off',
  ADD COLUMN IF NOT EXISTS share_until timestamptz,
  ADD COLUMN IF NOT EXISTS qr_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS qr_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS qr_rotated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS medical_profiles_sami_id_key
  ON public.medical_profiles (sami_id);

ALTER TABLE public.professionals
  ADD COLUMN IF NOT EXISTS professional_json text,
  ADD COLUMN IF NOT EXISTS public_id varchar(20),
  ADD COLUMN IF NOT EXISTS qr_token_hash text,
  ADD COLUMN IF NOT EXISTS qr_version integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS qr_rotated_at timestamptz,
  ADD COLUMN IF NOT EXISTS card_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS card_hidden boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS review_checklist text NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS review_notes text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS priority varchar(20) NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS assigned_to uuid;

CREATE UNIQUE INDEX IF NOT EXISTS professionals_public_id_key
  ON public.professionals (public_id);
CREATE UNIQUE INDEX IF NOT EXISTS professionals_qr_token_hash_key
  ON public.professionals (qr_token_hash);

CREATE TABLE IF NOT EXISTS public.auth_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  jti varchar(64) NOT NULL UNIQUE,
  user_agent varchar(200),
  mfa_verified boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_expiry_idx
  ON public.auth_sessions (user_id, expires_at);

CREATE TABLE IF NOT EXISTS public.user_totp (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  secret text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  last_counter bigint NOT NULL DEFAULT -1
);

CREATE TABLE IF NOT EXISTS public.user_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, code_hash)
);

CREATE TABLE IF NOT EXISTS public.professional_proofs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  professional_id uuid NOT NULL REFERENCES public.professionals(id) ON DELETE CASCADE,
  filename varchar(120) NOT NULL,
  mime varchar(80) NOT NULL,
  content bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS professional_proofs_owner_created_idx
  ON public.professional_proofs (professional_id, created_at);

COMMIT;
