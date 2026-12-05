# Sunucuya kurulum

> Bu dosyalar henüz Docker olan bir makinede çalıştırılıp denenmedi.

Hedef: tek VPS (4 vCPU, 8 GB RAM), Docker ve Docker Compose kurulu, alan adı sunucuya yönlendirilmiş.

1. Depoyu sunucuya kopyalayın.
2. `cp deploy/env.example deploy/.env` ve değerleri doldurun. `DATA_KEY` kimlik verisini şifreler: yedeklerden ayrı, güvenli bir yerde saklayın; kaybolursa veriler okunamaz.
3. `cd deploy && docker compose up -d --build`
4. `ADMIN_EMAIL` adresiyle siteden kayıt olup doğrulayın.

API tablolar yoksa `db/schema.sql` dosyasını açılışta uygular. Aynı veritabanına tek API süreci bağlanabilir; `api` hizmetini çoğaltmayın. Şema değişiklikleri `db/migrations/` altındaki, tekrar çalıştırılabilir (IF NOT EXISTS) SQL dosyalarıyla yapılır; API her açılışta bunları ada göre sırayla uygular.

## Yol mesafeleri (OSRM)

```sh
sh deploy/osrm-hazirla.sh
cd deploy && docker compose --profile osrm up -d
```

`OSRM_URL` boşken eşleştirmede kuş uçuşuna dayalı tahmin kullanılır, "yol üzerinde" eşleştirmesi yapılamaz ve ana sayfadaki harita gerçek yolu çizemez (kesik düz çizgi gösterir). Yayında yol üzerinde eşleştirme için kendi OSRM sunucunuz gereklidir. Herkese açık OSRM deneme sunucusu yalnızca geliştirme modunda kullanılır; yayına uygun değildir.

## Yedek ve geri yükleme

`deploy/yedekle.sh` dosyasını günlük cron'a ekleyin ve `backups/` klasörünü sunucu dışına da kopyalayın.

```sh
docker compose exec -T db pg_restore -U yolla -d yolla --clean --if-exists < ../backups/db-TARIH.dump
docker compose exec -T api tar -C /data -xzf - < ../backups/uploads-TARIH.tar.gz
docker compose restart api
```

## Mobil sürüm

`apps/mobile` içinde `EXPO_PUBLIC_API_URL=https://alanadiniz` ile derlenir. Bildirim için Expo (EAS) proje kimliği ve `EXPO_PUSH=true` gerekir. Mağaza hesapları en sona bırakılan işlerdendir (bkz. `docs/DURUM.md`).
