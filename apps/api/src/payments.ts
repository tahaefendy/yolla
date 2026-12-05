/**
 * Ödeme sağlayıcısı (bakiye yükleme). Şu an yalnızca TEST sağlayıcısı var:
 * hiçbir dış istek yapmaz, kart verisi almaz, gerçek para hareket etmez.
 * Test sağlayıcısı yalnızca DEV_MODE=true iken bağlanır (bkz. main.ts ve app.ts).
 *
 * Akış (iyzico Ödeme Formu / Checkout Form ile aynı biçim):
 *   1. start()    → sağlayıcıda ödeme formu açılır; token ve yönlendirme adresi döner.
 *   2. Kullanıcı sağlayıcının sayfasında öder (kart bilgisi yalnızca sağlayıcıya girilir).
 *   3. Sağlayıcı kullanıcıyı callbackUrl'e döndürür.
 *   4. retrieve() → sonuç token ile SUNUCUDAN sağlayıcıya sorulur; tarayıcıdan gelen
 *      "başarılı" bilgisine asla güvenilmez. Bakiye yalnızca bu yanıta göre yüklenir.
 *
 * ── GERÇEK iyzico'YA GEÇİŞ ──────────────────────────────────────────────────
 * (Uç noktalar iyzico belgelerinden alınmıştır; yayından önce sandbox'ta doğrulayın:
 *  https://docs.iyzico.com/en/payment-methods/checkoutform/cf-implementation/cf-initialize)
 *
 * a) Yeni dosya: apps/api/src/iyzico.ts → `iyzicoPayments({ apiKey, secretKey, baseUrl })`
 *    bu dosyadaki PaymentProvider arayüzünü uygular; `live: true`, `name: 'iyzico'`.
 *    - start():    POST {baseUrl}/payment/iyzipos/checkoutform/initialize/auth/ecom
 *                  price = paidPrice = amount/100 (TRY), basketId = conversationId = paymentId,
 *                  callbackUrl, buyer (ad, e-posta, telefon; iyzico identityNumber da ister:
 *                  kimlik no şifreli kasadan yalnızca bu istek için açılmalı, günlüğe yazılmamalı),
 *                  basketItems: tek kalem "Yolla bakiye yükleme", itemType VIRTUAL.
 *                  Dönen `token` → token, `paymentPageUrl` → redirectUrl.
 *    - retrieve(): POST {baseUrl}/payment/iyzipos/checkoutform/auth/ecom/detail  { token }
 *                  paymentStatus SUCCESS ve paidPrice == amount ve basketId == paymentId ise
 *                  'succeeded'; FAILURE ise 'failed'; aksi halde 'pending'.
 *                  Yanıttaki imza (signature) doğrulanmalı.
 *    - İstekler iyzico'nun IYZWSv2 imzalı Authorization başlığıyla gönderilir (resmî
 *      iyzipay paketi veya kendi HMAC uygulamanız).
 * b) main.ts: `payments` satırında `env.IYZICO_API_KEY ? iyzicoPayments(...) : ...`
 *    Anahtarlar yalnızca .env / gizli ayar deposunda durur; koda ve günlüğe yazılmaz.
 * c) Dönüş adresi: iyzico sonucu callbackUrl'e tarayıcı üzerinden form (POST) olarak
 *    gönderir. API yalnızca JSON kabul ettiği için web tarafında bir Route Handler
 *    (ör. app/odeme/donus/route.ts) form'daki token'ı alıp kullanıcıyı
 *    /panel/bakiye?odeme=<paymentId> adresine yönlendirmeli; sonuç yine
 *    POST /api/wallet/topups/:id/complete ile sunucudan sorgulanır.
 * d) CSP: yönlendirme tam sayfa olduğu için ek izin gerekmez; iframe/popup
 *    kullanılırsa next.config.mjs'deki frame-src / script-src güncellenmeli.
 * e) Test sağlayıcısının rotaları (/api/payments/test/...) gerçek sağlayıcıda kaydedilmez.
 * ────────────────────────────────────────────────────────────────────────────
 */
import { randomBytes } from 'node:crypto';

export interface StartInput {
  paymentId: string;
  /** Kuruş */
  amount: number;
  buyer: { id: string; name: string; email: string; phone: string };
  /** Kullanıcının ödeme sonrası döneceği web adresi (göreli yol veya tam adres). */
  callbackUrl: string;
}

export type ProviderStatus = 'succeeded' | 'failed' | 'pending';

export interface PaymentProvider {
  readonly name: string;
  /** Gerçek para hareket ettiriyorsa true. Test sağlayıcısı false ve yalnızca DEV_MODE'da kabul edilir. */
  readonly live: boolean;
  start(input: StartInput): Promise<{ token: string; redirectUrl: string }>;
  retrieve(token: string): Promise<{ status: ProviderStatus; amount: number; paymentId: string }>;
}

interface TestSession {
  paymentId: string;
  amount: number;
  userId: string;
  callbackUrl: string;
  outcome: ProviderStatus;
}

/** Bellekte çalışan sahte sağlayıcı; API yeniden başlarsa bekleyen ödemeler 'failed' sayılır. */
export function testPayments() {
  const sessions = new Map<string, TestSession>();
  return {
    name: 'test',
    live: false as const,
    async start(input: StartInput) {
      if (sessions.size > 10_000) sessions.clear();
      const token = randomBytes(24).toString('base64url');
      sessions.set(token, {
        paymentId: input.paymentId,
        amount: input.amount,
        userId: input.buyer.id,
        callbackUrl: input.callbackUrl,
        outcome: 'pending',
      });
      return { token, redirectUrl: `/odeme/test?token=${token}` };
    },
    async retrieve(token: string) {
      const s = sessions.get(token);
      if (!s) return { status: 'failed' as const, amount: 0, paymentId: '' };
      return { status: s.outcome, amount: s.amount, paymentId: s.paymentId };
    },
    /** Test ödeme sayfası: yalnızca ödemeyi başlatan kullanıcı görür. */
    describe(token: string, userId: string) {
      const s = sessions.get(token);
      return s && s.userId === userId ? { amount: s.amount, callbackUrl: s.callbackUrl, outcome: s.outcome } : null;
    },
    /** Test sayfasında "öde" / "reddet". Karar bir kez verilir. */
    decide(token: string, userId: string, approve: boolean) {
      const s = sessions.get(token);
      if (!s || s.userId !== userId) return null;
      if (s.outcome === 'pending') s.outcome = approve ? 'succeeded' : 'failed';
      return { outcome: s.outcome, callbackUrl: s.callbackUrl };
    },
  } satisfies PaymentProvider & Record<string, unknown>;
}

export type TestPayments = ReturnType<typeof testPayments>;

export const isTestProvider = (p: PaymentProvider | undefined): p is TestPayments =>
  Boolean(p && !p.live && p.name === 'test' && 'decide' in p);
