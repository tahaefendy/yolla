# Durum

4 Aralık 2026. Kural: hukuk soruları ve belge/izin işleri proje tamamlandıktan sonra, en sonda ele alınır. O zamana kadar `REAL_SHIPMENTS=false` kalır.

## Yazıldı ve bu bilgisayarda denendi

- Eşleştirme motoru, API, kullanıcı panelleri, hesap sayfası, yönetim paneli
- Fotoğraf yükleme, haritadan nokta seçimi, parola sıfırlama, ilan iptali, engel kaldırma, hesap silme
- PostgreSQL + PostGIS katmanı (gömülü PGlite ile)
- Güvenlik gözden geçirmesi ([GUVENLIK.md](GUVENLIK.md))
- Ön kayıt formu kaldırıldı, yerine doğrudan kayıt ve giriş (daha önce toplanan ön kayıtlar veride duruyor)
- Zorunlu kimlik bilgisi, sürücüde ehliyet ve 5 yönlü selfie, yönetici onayı (MVP planında yoktu; plan resmi kimlik doğrulamayı "sonraya" koyuyor)

## Yazıldı, gerçek ortamda denenmedi

| İş | Gereken |
| --- | --- |
| Mobil uygulama (tip denetimi ve Android paketi geçti) | Android öykünücüsü veya telefon |
| Sunucu kurulumu, yedek | Docker kurulu bir sunucu |
| OSRM yol mesafeleri | Türkiye verisinin hazırlanması |
| E-posta gönderimi | SMTP hesabı |
| Mobil bildirim | Expo (EAS) proje kimliği |
| Selfie çekimi | Gerçek kamerayla deneme |

## Henüz yok

- Veritabanı şema geçiş (migration) aracı
- Uygulama simgesi ve mağaza görselleri
- Nüfus kaydıyla T.C. kimlik ve seri no sorgusu (kurumsal KPS erişimi gerekir); selfie'de otomatik baş yönü ve canlılık denetimi
- Tekrarlayan yolculuk, uygulama içi mesajlaşma, canlı konum, puan ve yorum, ödeme (planda "sonraya")

## En sona bırakılanlar: belge, izin ve dış hesaplar

- [ ] Hukuk soruları (4925, 6475, BTK, KVKK, sorumluluk, yasaklı yük) ve yazılı görüş
- [ ] Gerekli yetki belgeleri
- [ ] Kimlik verisi için hukuki görüş: aydınlatma ve açık rıza metinleri (selfie biyometrik veri sayılabilir), silinen hesaplarda saklama süresi, avukat ve resmi birimlere hangi koşulda veri verileceği. **Bu bitmeden gerçek kişilerden kimlik verisi toplanmamalı.**
- [ ] KPS (nüfus kaydı sorgusu) başvurusu veya yetkili bir doğrulama hizmeti
- [ ] Kullanım şartları, gizlilik, KVKK aydınlatma ve açık rıza metinleri (sitedeki metin taslak)
- [ ] Şirket, ortaklık sözleşmesi, fikri haklar, TÜBİTAK sınırı
- [ ] "Yolla" marka ve alan adı sorgusu
- [ ] Sunucu, alan adı, SMTP, Google Play ve Apple Developer hesapları (ücretli)
- [ ] Mağaza yayını ve 12 testçiyle 14 günlük kapalı test
- [ ] İzinlerden sonra sınırlı gerçek gönderi pilotu

Plandaki "Eksikler" listesinden iş modeli, soğuk başlangıç, alıcı akışı, uyuşmazlık süreci ve rakip analizi ürün kararı bekliyor.
