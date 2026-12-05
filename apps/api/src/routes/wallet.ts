import { randomUUID } from 'node:crypto';
import type { Context, Register } from '../context.ts';
import { isTestProvider } from '../payments.ts';
import type { Payment, User, Withdrawal } from '../store.ts';
import { HttpError } from '../validate.ts';
import {
  kurus,
  LIMITS,
  MAX_BALANCE,
  MAX_OPEN_WITHDRAWALS,
  MAX_PENDING_PAYMENTS,
  MAX_TOPUP,
  MIN_TOPUP,
  MIN_WITHDRAWAL,
  normalizeIban,
  PAYMENT_TTL_MS,
  tl,
} from '../wallet.ts';

export const publicPayment = ({ token: _token, ...p }: Payment) => p;

export const maskIban = (last4: string) => `TR•• •••• •••• •••• •••• ••${last4.slice(0, 2)} ${last4.slice(2)}`;

export const publicWithdrawal = ({ ibanSealed: _sealed, ...w }: Withdrawal) => ({ ...w, iban: maskIban(w.ibanLast4) });

/** Kullanıcıya yöneticinin hesap kimliği gönderilmez. */
const ownWithdrawal = (w: Withdrawal) => {
  const { review, paid, ...rest } = publicWithdrawal(w);
  return {
    ...rest,
    ...(review ? { review: { at: review.at, note: review.note } } : {}),
    ...(paid ? { paid: { at: paid.at, reference: paid.reference } } : {}),
  };
};

const identityApproved = (u: User) => u.identity?.status === 'approved';

const stale = (p: Payment) => Date.parse(p.createdAt) < Date.now() - PAYMENT_TTL_MS;

/**
 * Bekleyen ödemenin sonucunu sağlayıcıdan sorgular ve bir kez işler.
 * Aynı ödeme için kaç kez çağrılırsa çağrılsın bakiye en çok bir kez yüklenir:
 * sorgudan sonra durum yeniden denetlenir ve defter aynı ödemeyi ikinci kez kabul etmez.
 */
export async function settlePayment(ctx: Context, p: Payment, actorId: string): Promise<Payment> {
  if (p.status !== 'pending') return p;
  const provider = ctx.payments;
  if (!provider || provider.name !== p.provider || !p.token) {
    // Başlatılamamış veya sağlayıcısı artık bağlı olmayan ödeme: süresi dolunca kapanır.
    if (stale(p) && !p.token) Object.assign(p, { status: 'expired', completedAt: new Date().toISOString() });
    return p;
  }
  const result = await provider.retrieve(p.token).catch((e) => {
    console.error('Ödeme sonucu alınamadı', e instanceof Error ? e.message : 'bilinmeyen hata');
    return null;
  });
  // Sorgu sürerken başka bir istek sonucu işlemiş olabilir.
  if (p.status !== 'pending' || !result) return p;
  const now = new Date().toISOString();
  if (result.status === 'succeeded') {
    if (result.paymentId !== p.id || result.amount !== p.amount) {
      // Para çekilmiş olabilir: bakiye yüklenmez, yönetici incelemesi gerekir.
      Object.assign(p, { status: 'failed', completedAt: now });
      ctx.log(actorId, 'payment.mismatch', p.id, 'Sağlayıcı yanıtı ödeme kaydıyla uyuşmuyor; elle inceleyin');
      return p;
    }
    ctx.wallet.post({ userId: p.userId, amount: p.amount, kind: 'topup', ref: p.id, note: 'Bakiye yükleme' });
    Object.assign(p, { status: 'succeeded', completedAt: now });
    ctx.log(actorId, 'payment.succeeded', p.id, tl(p.amount));
    ctx.notify(p.userId, 'Bakiye yüklendi', `${tl(p.amount)} bakiyenize eklendi.`);
  } else if (result.status === 'failed') {
    Object.assign(p, { status: 'failed', completedAt: now });
    ctx.log(actorId, 'payment.failed', p.id);
  } else if (stale(p)) {
    Object.assign(p, { status: 'expired', completedAt: now });
    ctx.log(actorId, 'payment.expired', p.id);
  }
  return p;
}

export function walletRoutes(on: Register, ctx: Context) {
  const { db, wallet, log } = ctx;

  const requireIdentity = (u: User) => {
    // İstek gövdesi okunurken hesap silinmiş veya askıya alınmış olabilir.
    if (u.deletedAt || u.suspended) throw new HttpError(403, 'Hesap kapalı');
    if (!identityApproved(u)) throw new HttpError(403, 'Kimlik doğrulaması onaylanmadan bu işlem yapılamaz');
  };

  /**
   * Çekilebilecek en küçük tutar. Silme talebi bekleyen hesapta kalan bakiye asgari tutarın
   * altındaysa tamamı (yalnızca tamamı) çekilebilir; yoksa hesap hiç silinemezdi.
   */
  const minWithdrawal = (u: User) => {
    const rest = wallet.balance(u.id);
    const closing = db.deletions.some((r) => r.userId === u.id && r.status === 'pending');
    return closing && rest > 0 ? Math.min(MIN_WITHDRAWAL, rest) : MIN_WITHDRAWAL;
  };

  const view = (u: User) => ({
    ...wallet.summary(u.id),
    entries: db.ledger
      .filter((e) => e.userId === u.id)
      .slice(-200)
      .reverse()
      .map(({ byId: _by, ...e }) => e),
    payments: db.payments.filter((p) => p.userId === u.id).slice(-50).reverse().map(publicPayment),
    withdrawals: db.withdrawals.filter((w) => w.userId === u.id).slice(-50).reverse().map(ownWithdrawal),
    limits: LIMITS,
    provider: ctx.payments ? { name: ctx.payments.name, live: ctx.payments.live } : null,
    canWithdraw: identityApproved(u),
    minWithdrawal: minWithdrawal(u),
  });

  on('GET', '/api/wallet', 'user', ({ user }) => view(user!));

  on('POST', '/api/wallet/topups', 'user', async ({ body, user }) => {
    const u = user!;
    const provider = ctx.payments;
    if (!provider) throw new HttpError(503, 'Bakiye yükleme şu an kapalı');
    requireIdentity(u);
    const amount = kurus(body.amount, 'amount', MIN_TOPUP, MAX_TOPUP);
    // Süresi geçmiş bekleyen ödemeler önce sonuçlandırılır (sonuçları sağlayıcıdan sorulur).
    for (const p of db.payments.filter((x) => x.userId === u.id && x.status === 'pending' && stale(x))) {
      await settlePayment(ctx, p, u.id);
    }
    // Sorgu beklenirken hesap silinmiş veya onay düşmüş olabilir.
    requireIdentity(u);
    // Denetim ile kayıt arasında bekleme yok: eşzamanlı iki istek sınırı birlikte aşamaz.
    const pending = db.payments.filter((p) => p.userId === u.id && p.status === 'pending');
    if (pending.length >= MAX_PENDING_PAYMENTS) throw new HttpError(409, 'Sonuçlanmamış ödemeleriniz var; önce onları tamamlayın');
    const s = wallet.summary(u.id);
    if (s.available + s.held + s.escrow + s.pendingTopups + amount > MAX_BALANCE) {
      throw new HttpError(409, `Bakiye üst sınırı ${tl(MAX_BALANCE)}`);
    }
    const payment: Payment = { id: randomUUID(), userId: u.id, amount, provider: provider.name, status: 'pending', createdAt: new Date().toISOString() };
    db.payments.push(payment);
    log(u.id, 'payment.start', payment.id, tl(amount));
    try {
      // Gerçek sağlayıcıda callbackUrl tam adres olmalı (bkz. payments.ts, madde c).
      const started = await provider.start({
        paymentId: payment.id,
        amount,
        buyer: { id: u.id, name: u.name, email: u.email, phone: u.phone },
        callbackUrl: `/panel/bakiye?odeme=${payment.id}`,
      });
      payment.token = started.token;
      return { payment: publicPayment(payment), redirectUrl: started.redirectUrl };
    } catch (e) {
      if (e instanceof HttpError) throw e;
      console.error('Ödeme başlatılamadı', e instanceof Error ? e.message : 'bilinmeyen hata');
      Object.assign(payment, { status: 'failed', completedAt: new Date().toISOString() });
      throw new HttpError(502, 'Ödeme başlatılamadı, daha sonra yeniden deneyin');
    }
  });

  on('POST', '/api/wallet/topups/:id/complete', 'user', async ({ params, user }) => {
    const p = db.payments.find((x) => x.id === params[0] && x.userId === user!.id);
    if (!p) throw new HttpError(404, 'Ödeme bulunamadı');
    await settlePayment(ctx, p, user!.id);
    return { payment: publicPayment(p), ...wallet.summary(user!.id) };
  });

  /** Gönderici de sürücü de yalnızca kullanılabilir bakiyesini çeker; bloke tutarlar bakiyede zaten yoktur. */
  on('POST', '/api/wallet/withdrawals', 'user', ({ body, user }) => {
    const u = user!;
    requireIdentity(u);
    const amount = kurus(body.amount, 'amount', minWithdrawal(u), MAX_BALANCE);
    const iban = normalizeIban(body.iban);
    const open = db.withdrawals.filter((w) => w.userId === u.id && (w.status === 'pending' || w.status === 'approved'));
    if (open.length >= MAX_OPEN_WITHDRAWALS) throw new HttpError(409, `En fazla ${MAX_OPEN_WITHDRAWALS} açık çekim talebi olabilir`);
    const id = randomUUID();
    // Tutar önce bloke edilir; yetersizse talep hiç oluşmaz.
    wallet.post({ userId: u.id, amount: -amount, kind: 'withdrawal_hold', ref: id, note: 'Çekim talebi (bloke)' });
    const w: Withdrawal = {
      id,
      userId: u.id,
      amount,
      ibanSealed: ctx.vault.seal(Buffer.from(iban)).toString('base64'),
      ibanLast4: iban.slice(-4),
      status: 'pending',
      createdAt: new Date().toISOString(),
    };
    db.withdrawals.push(w);
    log(u.id, 'withdrawal.request', w.id, tl(amount));
    return ownWithdrawal(w);
  });

  on('POST', '/api/wallet/withdrawals/:id/cancel', 'user', ({ params, user }) => {
    const w = db.withdrawals.find((x) => x.id === params[0] && x.userId === user!.id);
    if (!w) throw new HttpError(404, 'Çekim talebi bulunamadı');
    if (w.status !== 'pending') throw new HttpError(409, 'Yalnızca bekleyen talep iptal edilebilir');
    wallet.post({ userId: w.userId, amount: w.amount, kind: 'withdrawal_release', ref: w.id, note: 'Çekim talebi iptal edildi' });
    w.status = 'cancelled';
    log(user!.id, 'withdrawal.cancel', w.id);
    return ownWithdrawal(w);
  });

  // Sahte ödeme sayfasının uçları: yalnızca test sağlayıcısı bağlıyken (DEV_MODE) vardır.
  const provider = ctx.payments;
  if (isTestProvider(provider)) {
    on('GET', '/api/payments/test/:id', 'user', ({ params, user }) => {
      const s = provider.describe(params[0]!, user!.id);
      if (!s) throw new HttpError(404, 'Ödeme bulunamadı');
      return { ...s, testMode: true };
    });
    on('POST', '/api/payments/test/:id', 'user', ({ params, body, user }) => {
      if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
      const s = provider.decide(params[0]!, user!.id, body.approve);
      if (!s) throw new HttpError(404, 'Ödeme bulunamadı');
      return s;
    });
  }
}
