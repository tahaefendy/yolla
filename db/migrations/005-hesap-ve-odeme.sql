-- Ödeme onayı bekleyen kabul, profil fotoğrafı, sonradan sürücü başvurusu ve hesap silme
-- talepleri. Tekrar çalıştırılabilir.
ALTER TABLE offers ADD COLUMN IF NOT EXISTS driver_accepted_at timestamptz;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS driver_application jsonb;

CREATE TABLE IF NOT EXISTS account_deletions (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users,
  status     text NOT NULL CHECK (status IN ('pending','withdrawn','approved','rejected')),
  reason     text,
  created_at timestamptz NOT NULL,
  closed_at  timestamptz,
  review     jsonb
);
CREATE UNIQUE INDEX IF NOT EXISTS account_deletions_one_open_idx ON account_deletions (user_id) WHERE status = 'pending';
