-- İki yönlü teklif: teklifi gönderen taraf. Tekrar çalıştırılabilir; eski satırlarda boş
-- kalır ve "gönderici gönderdi" anlamına gelir. Aynı yolculuk-gönderi çiftine tek teklif
-- kuralı (UNIQUE (trip_id, shipment_id)) iki yön için de geçerlidir.
ALTER TABLE offers ADD COLUMN IF NOT EXISTS initiator text CHECK (initiator IN ('driver','sender'));
