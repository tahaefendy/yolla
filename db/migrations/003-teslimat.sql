-- Taşıma ücreti ve blokesi, teslimat kanıtı, konum paylaşımı, puanlar, uygulama içi
-- bildirimler, güzergâh alarmları ve araç profili. Tekrar çalıştırılabilir: API her
-- açılışta uygular. Eski satırlarda yeni sütunlar boş kalır (ücretsiz eski ilanlar).
ALTER TABLE users ADD COLUMN IF NOT EXISTS vehicle jsonb;
ALTER TABLE shipments ADD COLUMN IF NOT EXISTS fee jsonb;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS picked_up_at timestamptz;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS proofs jsonb;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS escrow jsonb;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS late_cancel_at timestamptz;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS tracking jsonb;
ALTER TABLE offers ADD COLUMN IF NOT EXISTS share_link jsonb;

-- Defter yeni satır türlerini kabul etsin: bloke, iade, sürücüye geçiş.
ALTER TABLE ledger DROP CONSTRAINT IF EXISTS ledger_kind_check;
ALTER TABLE ledger ADD CONSTRAINT ledger_kind_check CHECK (kind IN
  ('topup','withdrawal_hold','withdrawal_release','adjustment','fee_hold','fee_release','fee_payout'));
-- Bir bloke yalnızca bir kez kapanır: aynı teklif için hem iade hem sürücüye geçiş yazılamaz.
CREATE UNIQUE INDEX IF NOT EXISTS ledger_fee_close_idx ON ledger (ref) WHERE kind IN ('fee_release','fee_payout');

CREATE TABLE IF NOT EXISTS ratings (
  id         uuid PRIMARY KEY,
  offer_id   uuid NOT NULL REFERENCES offers,
  by_id      uuid NOT NULL REFERENCES users,
  for_id     uuid NOT NULL REFERENCES users,
  for_role   text NOT NULL CHECK (for_role IN ('driver','sender')),
  score      integer NOT NULL CHECK (score BETWEEN 1 AND 5),
  comment    text,
  created_at timestamptz NOT NULL,
  hidden     jsonb,
  UNIQUE (offer_id, by_id),
  CHECK (by_id <> for_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id      uuid PRIMARY KEY,
  seq     bigserial,
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  title   text NOT NULL,
  text    text NOT NULL,
  at      timestamptz NOT NULL,
  ref     text,
  read_at timestamptz
);

CREATE TABLE IF NOT EXISTS alarms (
  id            uuid PRIMARY KEY,
  user_id       uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('trips','shipments')),
  from_point    jsonb NOT NULL,
  to_point      jsonb NOT NULL,
  max_detour_km double precision NOT NULL CHECK (max_detour_km >= 0),
  notified      jsonb NOT NULL,
  created_at    timestamptz NOT NULL
);
