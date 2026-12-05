-- Bakiye defteri, ödemeler ve çekim talepleri. Tekrar çalıştırılabilir (IF NOT EXISTS):
-- API her açılışta uygular; eski veritabanları yeni alanlar olmadan da sorunsuz açılır.
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS note text;

CREATE TABLE IF NOT EXISTS payments (
  id           uuid PRIMARY KEY,
  user_id      uuid NOT NULL REFERENCES users,
  amount       integer NOT NULL CHECK (amount > 0),          -- kuruş
  provider     text NOT NULL,
  status       text NOT NULL CHECK (status IN ('pending','succeeded','failed','expired')),
  token        text,
  created_at   timestamptz NOT NULL,
  completed_at timestamptz
);

CREATE TABLE IF NOT EXISTS withdrawals (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users,
  amount      integer NOT NULL CHECK (amount > 0),           -- kuruş
  iban_sealed text NOT NULL,                                  -- AES-256-GCM, DATA_KEY ile
  iban_last4  text NOT NULL,
  status      text NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled','paid')),
  created_at  timestamptz NOT NULL,
  review      jsonb,
  paid        jsonb
);

-- Değişmez defter: bakiye satırların toplamıdır. Aynı ödeme / talep iki kez yazılamaz.
CREATE TABLE IF NOT EXISTS ledger (
  id      uuid PRIMARY KEY,
  seq     bigserial,
  user_id uuid NOT NULL REFERENCES users,
  amount  integer NOT NULL CHECK (amount <> 0),               -- kuruş, işaretli
  kind    text NOT NULL CHECK (kind IN ('topup','withdrawal_hold','withdrawal_release','adjustment')),
  ref     text NOT NULL,
  note    text,
  by_id   uuid REFERENCES users,
  at      timestamptz NOT NULL,
  UNIQUE (kind, ref)
);

CREATE OR REPLACE FUNCTION ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Bakiye defteri satırları değiştirilemez veya silinemez';
END
$$;
DROP TRIGGER IF EXISTS ledger_immutable ON ledger;
CREATE TRIGGER ledger_immutable BEFORE UPDATE OR DELETE ON ledger FOR EACH ROW EXECUTE FUNCTION ledger_immutable();
