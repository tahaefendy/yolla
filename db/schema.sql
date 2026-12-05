-- PostgreSQL + PostGIS şeması. API, tablolar yoksa bu dosyayı açılışta uygular.
-- Sonraki değişiklikler db/migrations/ altındadır ve her açılışta sırayla uygulanır.
-- (002: bakiye defteri · 003: ücret blokesi, teslimat, puan, bildirim, alarm, araç profili · 004: teklif yönü)
-- Koordinatlar etiketleriyle jsonb tutulur; coğrafi sorgular için sütunlar bunlardan üretilir.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE users (
  id             uuid PRIMARY KEY,
  email          text NOT NULL UNIQUE,
  name           text NOT NULL,
  phone          text NOT NULL,
  roles          text[] NOT NULL CHECK (roles <@ ARRAY['driver','sender','admin']),
  password_hash  text NOT NULL,
  verified       boolean NOT NULL,
  suspended      boolean NOT NULL,
  deleted_at     timestamptz,
  identity       jsonb,
  push_tokens    text[] NOT NULL,
  code_hash      text,
  code_expires   timestamptz,
  code_attempts  int,
  reset_hash     text,
  reset_expires  timestamptz,
  reset_attempts int
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE trips (
  id              uuid PRIMARY KEY,
  driver_id       uuid NOT NULL REFERENCES users,
  origin          jsonb NOT NULL,
  destination     jsonb NOT NULL,
  stops           jsonb NOT NULL,
  origin_geo      geography(Point, 4326) GENERATED ALWAYS AS
                    (ST_SetSRID(ST_MakePoint((origin->>'lon')::float8, (origin->>'lat')::float8), 4326)::geography) STORED,
  destination_geo geography(Point, 4326) GENERATED ALWAYS AS
                    (ST_SetSRID(ST_MakePoint((destination->>'lon')::float8, (destination->>'lat')::float8), 4326)::geography) STORED,
  depart_at       timestamptz NOT NULL,
  capacity_kg     double precision NOT NULL CHECK (capacity_kg > 0),
  capacity_liters double precision NOT NULL CHECK (capacity_liters > 0),
  max_detour_km   double precision NOT NULL CHECK (max_detour_km >= 0),
  status          text NOT NULL CHECK (status IN ('active','cancelled','completed'))
);
CREATE INDEX trips_origin_idx ON trips USING gist (origin_geo);

CREATE TABLE shipments (
  id            uuid PRIMARY KEY,
  sender_id     uuid NOT NULL REFERENCES users,
  pickup        jsonb NOT NULL,
  dropoff       jsonb NOT NULL,
  pickup_geo    geography(Point, 4326) GENERATED ALWAYS AS
                  (ST_SetSRID(ST_MakePoint((pickup->>'lon')::float8, (pickup->>'lat')::float8), 4326)::geography) STORED,
  dropoff_geo   geography(Point, 4326) GENERATED ALWAYS AS
                  (ST_SetSRID(ST_MakePoint((dropoff->>'lon')::float8, (dropoff->>'lat')::float8), 4326)::geography) STORED,
  pickup_from   timestamptz NOT NULL,
  pickup_to     timestamptz NOT NULL CHECK (pickup_to > pickup_from),
  deliver_by    timestamptz NOT NULL,
  weight_kg     double precision NOT NULL CHECK (weight_kg > 0),
  volume_liters double precision NOT NULL CHECK (volume_liters > 0),
  description   text NOT NULL,
  prohibited_declaration boolean NOT NULL CHECK (prohibited_declaration),
  status        text NOT NULL CHECK (status IN ('open','matched','delivered','cancelled')),
  photo_id      uuid
);
CREATE INDEX shipments_pickup_idx ON shipments USING gist (pickup_geo);

CREATE TABLE offers (
  id                uuid PRIMARY KEY,
  trip_id           uuid NOT NULL REFERENCES trips,
  shipment_id       uuid NOT NULL REFERENCES shipments,
  match             jsonb NOT NULL,
  status            text NOT NULL CHECK (status IN ('pending','accepted','rejected','refused_on_sight','delivered','cancelled')),
  delivery_code     text,
  delivery_attempts int,
  delivered_at      timestamptz,
  created_at        timestamptz NOT NULL,
  UNIQUE (trip_id, shipment_id)
);
-- Bir gönderi aynı anda yalnızca bir yolculukta kabul edilebilir.
CREATE UNIQUE INDEX offers_one_accept_idx ON offers (shipment_id) WHERE status IN ('accepted','delivered');

CREATE TABLE complaints (
  id              uuid PRIMARY KEY,
  by_id           uuid NOT NULL REFERENCES users,
  offer_id        uuid NOT NULL REFERENCES offers,
  text            text NOT NULL,
  created_at      timestamptz NOT NULL,
  resolution_note text,
  resolved_by     uuid REFERENCES users,
  resolved_at     timestamptz
);

CREATE TABLE blocks (
  by_id      uuid NOT NULL REFERENCES users,
  blocked_id uuid NOT NULL REFERENCES users,
  PRIMARY KEY (by_id, blocked_id)
);

CREATE TABLE preregistrations (
  email      text NOT NULL,
  role       text NOT NULL CHECK (role IN ('driver','sender')),
  city       text NOT NULL,
  consent_at timestamptz NOT NULL,
  PRIMARY KEY (email, role)
);

CREATE TABLE audit_log (
  id      uuid PRIMARY KEY,
  seq     bigserial,
  at      timestamptz NOT NULL,
  user_id uuid,
  action  text NOT NULL,
  target  text NOT NULL
);
