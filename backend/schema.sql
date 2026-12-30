CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  mobile TEXT NOT NULL,
  country TEXT,
  password_hash TEXT NOT NULL,
  avatar TEXT,
  state TEXT,
  district TEXT,
  dob DATE,
  gender TEXT,
  biological_sex TEXT,
  blood_group TEXT,
  height_cm NUMERIC(5, 2),
  weight_kg NUMERIC(6, 2),
  existing_conditions TEXT,
  current_medications TEXT,
  known_allergies TEXT,
  pregnancy_status TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS session_version INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS biological_sex TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS height_cm NUMERIC(5, 2);
ALTER TABLE users ADD COLUMN IF NOT EXISTS weight_kg NUMERIC(6, 2);
ALTER TABLE users ADD COLUMN IF NOT EXISTS existing_conditions TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS current_medications TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS known_allergies TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS pregnancy_status TEXT;

CREATE TABLE IF NOT EXISTS analyses (
  id TEXT PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  file_name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'completed',
  analyzed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  result JSONB NOT NULL DEFAULT '{}'::jsonb
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'analyses_user_id_required'
      AND conrelid = 'analyses'::regclass
  ) THEN
    ALTER TABLE analyses
      ADD CONSTRAINT analyses_user_id_required CHECK (user_id IS NOT NULL) NOT VALID;
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS analyses_user_id_analyzed_at_idx
  ON analyses (user_id, analyzed_at DESC);

CREATE TABLE IF NOT EXISTS schemes (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  department TEXT NOT NULL,
  states TEXT NOT NULL,
  category TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS password_reset_tokens_user_idx
  ON password_reset_tokens (user_id, expires_at);
