# Güvenlik gözden geçirmesi

4 Aralık 2026. OWASP WSTG başlıklarına göre **kendi kodumuzun gözden geçirilmesi ve otomatik testler**. Bağımsız bir sızma testi değildir; yayın öncesi çalışan sunucuya karşı ayrıca test yapılmalıdır.

## Alınan önlemler

| Alan (WSTG) | Durum |
| --- | --- |
| Kimlik (IDNT) | Kayıt ve parola sıfırlama yanıtı hesabın varlığını söylemez; girişte hesap yokken de parola işlenir |
| Kimlik doğrulama (ATHN) | Argon2id, en az 10 karakter, IP başına deneme sınırı, adres başına kod sınırı, kod başına 5 deneme |
| Oturum (SESS) | Rastgele anahtar, sunucuda özet olarak saklanır, 7 gün; çıkış, askı, parola sıfırlama ve silmede iptal |
| Kimlik verisi (CRYP) | T.C. kimlik, seri no ve belge görselleri AES-256-GCM ile şifreli; yalnızca yönetici açabilir, her görüntüleme ve karar işlem günlüğüne yazılır; onaysız hesap ilan ve teklif açamaz |
| Yetki (ATHZ) | Rol denetimi ve nesne düzeyinde erişim (IDOR testleri) |
| Girdi (INPV) | Alan doğrulama, parametreli SQL, istek boyutu sınırı |
| İş mantığı (BUSL) | Durum geçişleri, kapasite ve eşzamanlı kabul denetimi, ilan ve şikayet sınırları |
| Dosya yükleme | Yalnızca JPEG/PNG, boyut ve piksel sınırı, meta veri silme, sunucuda üretilen dosya adı, yetkili erişim |
| İstemci (CLNT) | CSP (yayında), çerçeve engeli, nosniff; API yalnızca JSON kabul eder, çerez kullanmaz |
| Yapılandırma (CONF) | Yayın modu eksik ayarla açılmaz; geliştirme modu yalnızca 127.0.0.1; vekilde HSTS |

## Bilinen açıklar ve sınırlar

- CSP, Next.js için `script-src 'unsafe-inline'` içeriyor. Web oturum anahtarı `sessionStorage`'da; XSS bulunursa okunabilir.
- Hız sınırları bellekte; API yeniden başlayınca sıfırlanır.
- Yönetici için ikinci doğrulama adımı yok.
- Telefon numarası doğrulanmıyor (yalnızca e-posta).
- Kimlik bilgisi nüfus kaydından doğrulanmıyor; selfie'de canlılık denetimi yok. Sahte belge ancak yönetici incelemesiyle yakalanır.
- `DATA_KEY` sunucudadır: sunucu ele geçirilirse kimlik verisi de açılabilir. Anahtar döndürme ve saklama süresi sonunda otomatik silme yok.
- Veritabanı yazımı başarısız olursa istek hata döner, değişiklik bellekte kalır ve sonraki kayıtta yeniden denenir.
- Mobil paketlerde `npm audit` 3 orta dereceli uyarı veriyor (`minimatch`, derleme aracı bağımlılığı); düzeltmesi kırıcı sürüm değişikliği istiyor. Sunucu ve web paketlerinde uyarı yok.
- Docker kurulumu, gerçek PostgreSQL sunucusu, SMTP, Expo bildirimi ve OSRM gerçek ortamda denenmedi. Veritabanı katmanı gömülü PostgreSQL + PostGIS (PGlite) ile test edildi.

## Yayın öncesi yapılacaklar

- [ ] Çalışan sunucuda WSTG testi (TLS, başlıklar, hız sınırı, dosya yükleme, yetki)
- [ ] Yedekten geri yükleme denemesi
- [ ] Gerçek telefonda Android ve iOS denemesi
