# Yolla

İstanbul–Erzurum koridorunda sürücü–gönderici eşleştirme MVP'si.

**Gerçek gönderi ve ücret akışı kapalıdır.** Gerekli izinler gelmeden `REAL_SHIPMENTS=true` yapılmaz.

Nerede olduğumuz ve kalanlar: [docs/DURUM.md](docs/DURUM.md) · Güvenlik: [docs/GUVENLIK.md](docs/GUVENLIK.md) · Sunucu: [deploy/README.md](deploy/README.md)

## Çalıştırma

Node.js 24.7 veya üstü gerekir.

```powershell
npm install
```

```powershell
Copy-Item .env.example .env
```

```powershell
npm run api
```

İkinci bir terminalde:

```powershell
npm run web
```

Site: http://127.0.0.1:3000 · API: http://127.0.0.1:4000/api/health

Örnek sürücü ve yolculuk eklemek için (API açıkken). İlk çalıştırma sürücüyü kaydeder; kimliğini `/yonetim` sayfasında onayladıktan sonra yeniden çalıştırınca yolculuk eklenir:

```powershell
node scripts/seed.mjs
```

Testler: `npm test` · Tip denetimi: `npm run typecheck` · Web derlemesi: `npm run build:web`

## Mobil uygulama

Ayrı bir projedir (`apps/mobile`). Android öykünücüsü açıkken:

```powershell
cd apps/mobile; npm install; npm run android
```

Öykünücü API'ye `10.0.2.2:4000` üzerinden erişir. Geliştirme API'si yalnızca bu bilgisayara açıktır; gerçek telefon için yayındaki https adresleri `EXPO_PUBLIC_API_URL` ve `EXPO_PUBLIC_WEB_URL` ile verilir. Kayıt ve belge gönderimi web sitesinden yapılır. Denetim: `npm run typecheck`, `npm run bundle`.

## Yönetici hesabı

Panel: http://127.0.0.1:3000/yonetim (ana sayfanın altındaki "Yönetici paneli" bağlantısı). Yönetici giriş yapınca doğrudan buraya gelir.

`.env` içinde `ADMIN_EMAIL` değerini kendi adresiniz yapın, API'yi yeniden başlatın, sonra o adresle kayıt olup doğrulayın. Yetki yalnızca doğrulama anında verilir.

## Kimlik doğrulama

Kayıt, kimlik bilgileri olmadan tamamlanmaz. Yönetici `/yonetim` > Kimlik onayı sekmesinde onaylayana kadar ilan, yolculuk ve teklif açılamaz.

| Kimden | İstenen |
| --- | --- |
| Herkes | Ad, soyad, T.C. kimlik no, kimlik seri no, doğum tarihi, e-posta, telefon |
| Yalnızca sürücü | Belge no, sınıf, veriliş ve geçerlilik tarihi, belgenin iki yüzü, 5 yönlü selfie |

- Sistem T.C. kimlik numarasının yalnızca biçimini ve denetim hanelerini kontrol eder. Nüfus kaydı sorgusu bağlı değildir (kurumsal KPS erişimi gerekir); bağlanacağı yer `apps/api/src/identity.ts` içindeki `Registry` arayüzüdür.
- Selfie karelerini tarayıcı 3 saniyelik geri sayımlarla kendisi çeker; başın istenen yöne döndüğünü denetlemez.
- Kimlik bilgileri ve belge görselleri `DATA_KEY` ile şifrelenir. Anahtar kaybolursa veriler okunamaz.

## Yapı

| Klasör | İçerik |
| --- | --- |
| `packages/core` | Alan tipleri, rota sağlayıcısı (OSRM veya tahmin), eşleştirme motoru |
| `apps/api` | HTTP API (Node), JSON dosyası veya PostgreSQL depo |
| `apps/web` | Next.js: `/`, `/giris`, `/panel`, `/hesap`, `/yonetim` |
| `apps/mobile` | Expo (React Native) uygulaması |
| `db/schema.sql` | PostgreSQL + PostGIS şeması |
| `deploy` | Docker Compose, ters vekil, OSRM hazırlığı, yedek |

## Eşleştirme

Zorunlu koşullar: kendi gönderisi olmaması, aktif yolculuk, açık gönderi, yasaklı yük beyanı, kalan ağırlık ve hacim, en fazla sapma, alım aralığı, son teslim.

Puan (0–100). Plan "dört bileşen" diyor ama adlarını vermiyor; aşağıdaki seçim bir **varsayımdır**:

| Bileşen | Ağırlık |
| --- | --- |
| Sapma | 40 |
| Zaman uyumu | 25 |
| Yol örtüşmesi | 20 |
| Kapasite payı | 15 |

## API uçları

- Açık: `GET /api/health`, `GET /api/corridor`
- Hesap: `POST /api/auth/register | verify | login | logout | forgot | reset`, `POST /api/identity`, `GET /api/me`, `POST /api/account/delete`, `POST /api/push-tokens`, `GET /api/blocks`, `POST /api/blocks/:id/remove`
- Sürücü: `POST /api/trips`, `GET /api/trips/mine`, `POST /api/trips/:id/cancel`, `POST /api/offers/:id/decision | refuse | deliver`
- Gönderici: `POST /api/shipments`, `GET /api/shipments/mine`, `POST /api/shipments/:id/cancel | photo | offers`, `GET /api/shipments/:id/matches`
- İki taraf: `GET /api/offers`, `GET /api/shipments/:id/photo`, `POST /api/offers/:id/complaints | block`
- Yönetici: `GET /api/admin/users | listings | complaints | audit | verifications`, `POST /api/admin/users/:id/identity | verification`, `POST /api/admin/users/:id/suspension`, `POST /api/admin/trips/:id/cancel`, `POST /api/admin/shipments/:id/cancel`, `POST /api/admin/complaints/:id/resolve`
