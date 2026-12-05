import { randomUUID } from 'node:crypto';
import type { Context, Register } from '../context.ts';
import type { Withdrawal } from '../store.ts';
import { HttpError, str } from '../validate.ts';
import { LIMITS, MAX_ADJUSTMENT, MAX_BALANCE, tl } from '../wallet.ts';
import { reason } from './admin.ts';
import { publicPayment, publicWithdrawal, settlePayment } from './wallet.ts';

/** Bakiye, ödeme ve çekim talepleri. Yönetici kendi bakiyesine ve kendi talebine dokunamaz. */
export function adminFinanceRoutes(on: Register, ctx: Context) {
  const { db, log, userById, wallet } = ctx;
  const nameOf = (id: string | undefined) => (id ? userById(id)?.name : undefined);

  const notSelf = (targetId: string, adminId: string, message: string) => {
    if (targetId === adminId) throw new HttpError(403, message);
  };

  const withdrawalView = (w: Withdrawal) => ({
    ...publicWithdrawal(w),
    userName: nameOf(w.userId),
    reviewerName: nameOf(w.review?.byId),
    payerName: nameOf(w.paid?.byId),
    balance: wallet.balance(w.userId),
  });

  const findWithdrawal = (id: string) => {
    const w = db.withdrawals.find((x) => x.id === id);
    if (!w) throw new HttpError(404, 'Çekim talebi bulunamadı');
    return w;
  };

  on('GET', '/api/admin/finance', 'admin', () => ({
    issues: wallet.audit(),
    limits: LIMITS,
    provider: ctx.payments ? { name: ctx.payments.name, live: ctx.payments.live } : null,
  }));

  on('GET', '/api/admin/ledger', 'admin', () =>
    db.ledger
      .slice(-1000)
      .reverse()
      .map((e) => ({ ...e, userName: nameOf(e.userId), byName: nameOf(e.byId) })),
  );

  on('GET', '/api/admin/payments', 'admin', () =>
    db.payments
      .slice(-500)
      .reverse()
      .map((p) => ({ ...publicPayment(p), userName: nameOf(p.userId) })),
  );

  on('GET', '/api/admin/withdrawals', 'admin', () => [...db.withdrawals].reverse().map(withdrawalView));

  /** Ödenmemiş ödemenin sonucunu sağlayıcıdan yeniden sorgular (ör. kullanıcı dönüş sayfasına gelmediyse). */
  on('POST', '/api/admin/payments/:id/check', 'admin', async ({ params, user }) => {
    const p = db.payments.find((x) => x.id === params[0]);
    if (!p) throw new HttpError(404, 'Ödeme bulunamadı');
    log(user!.id, 'admin.payment.check', p.id);
    await settlePayment(ctx, p, user!.id);
    return { ...publicPayment(p), userName: nameOf(p.userId) };
  });

  // POST: tam IBAN her görüntülemede işlem günlüğüne yazılır.
  on('POST', '/api/admin/withdrawals/:id/iban', 'admin', ({ params, user }) => {
    const w = findWithdrawal(params[0]!);
    log(user!.id, 'admin.withdrawal.iban_view', w.id);
    return { iban: ctx.vault.open(Buffer.from(w.ibanSealed, 'base64')).toString('utf8'), holder: nameOf(w.userId) };
  });

  on('POST', '/api/admin/withdrawals/:id/decision', 'admin', ({ params, body, user }) => {
    const w = findWithdrawal(params[0]!);
    if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
    notSelf(w.userId, user!.id, 'Kendi çekim talebinize karar veremezsiniz');
    // Onaylanmış ama ödenemeyen talep (ör. havale geri döndü) de reddedilebilir; yoksa tutar bloke kalırdı.
    if (w.status !== 'pending' && !(w.status === 'approved' && !body.approve)) {
      throw new HttpError(409, body.approve ? 'Talep beklemede değil' : 'Bu talep artık reddedilemez');
    }
    if (body.approve) {
      const owner = userById(w.userId);
      if (!owner || owner.deletedAt || owner.suspended) throw new HttpError(409, 'Askıdaki veya silinmiş hesabın talebi onaylanamaz');
      if (owner.identity?.status !== 'approved') throw new HttpError(409, 'Kimliği onaylı olmayan hesabın talebi onaylanamaz');
    }
    const note = reason(body.note);
    if (!body.approve) {
      wallet.post({ userId: w.userId, amount: w.amount, kind: 'withdrawal_release', ref: w.id, note: `Çekim talebi reddedildi: ${note}`, byId: user!.id });
    }
    w.status = body.approve ? 'approved' : 'rejected';
    w.review = { byId: user!.id, at: new Date().toISOString(), note };
    log(user!.id, body.approve ? 'admin.withdrawal.approve' : 'admin.withdrawal.reject', w.id, `${tl(w.amount)} · ${note}`);
    ctx.notify(
      w.userId,
      body.approve ? 'Çekim talebiniz onaylandı' : 'Çekim talebiniz reddedildi',
      body.approve ? 'Ödeme yapıldığında ayrıca bildirilecek.' : 'Tutar bakiyenize geri eklendi. Ayrıntılar panelinizde.',
    );
    return withdrawalView(w);
  });

  on('POST', '/api/admin/withdrawals/:id/paid', 'admin', ({ params, body, user }) => {
    const w = findWithdrawal(params[0]!);
    notSelf(w.userId, user!.id, 'Kendi çekim talebinizi işaretleyemezsiniz');
    if (w.status !== 'approved') throw new HttpError(409, 'Yalnızca onaylı talep ödendi işaretlenir');
    const reference = str(body.reference, 'reference', 100, 3);
    w.status = 'paid';
    w.paid = { byId: user!.id, at: new Date().toISOString(), reference };
    log(user!.id, 'admin.withdrawal.paid', w.id, `${tl(w.amount)} · dekont ${reference}`);
    ctx.notify(w.userId, 'Çekim talebiniz ödendi', `${tl(w.amount)} hesabınıza gönderildi.`);
    return withdrawalView(w);
  });

  /** Gerekçeli bakiye düzeltmesi. Kullanılabilir bakiye eksiye düşemez. */
  on('POST', '/api/admin/users/:id/balance', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    if (!target || target.deletedAt) throw new HttpError(404, 'Kullanıcı bulunamadı');
    notSelf(target.id, user!.id, 'Kendi bakiyenizi düzeltemezsiniz');
    // Doğrulanmamış kayıtlar 48 saat sonra silinir; defterde sahipsiz satır kalmamalı.
    if (!target.verified) throw new HttpError(409, 'E-postası doğrulanmamış hesaba bakiye işlenemez');
    const amount = body.amount;
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > MAX_ADJUSTMENT) {
      throw new HttpError(400, `Tutar sıfır olamaz ve en çok ${tl(MAX_ADJUSTMENT)} olabilir`);
    }
    const note = reason(body.note);
    const s = wallet.summary(target.id);
    if (amount > 0 && s.available + s.held + s.escrow + s.pendingTopups + amount > MAX_BALANCE) {
      throw new HttpError(409, `Bakiye üst sınırı ${tl(MAX_BALANCE)}`);
    }
    const entry = wallet.post({ userId: target.id, amount, kind: 'adjustment', ref: randomUUID(), note, byId: user!.id });
    log(user!.id, 'admin.balance.adjust', target.id, `${amount > 0 ? '+' : ''}${tl(amount)} · ${note}`);
    ctx.notify(target.id, 'Bakiyeniz düzeltildi', 'Ayrıntılar bakiye hareketlerinizde.');
    return { entry, ...wallet.summary(target.id) };
  });
}
