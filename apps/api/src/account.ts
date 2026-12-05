/**
 * Hesap silme. Silme yalnızca kullanıcının talebi ve yönetici onayıyla yapılır.
 * Para kaybolmasın diye bekleyen ödeme, bloke ücret, açık çekim, bakiye veya süren taşıma
 * varken onay verilmez. Kişisel veriler silinir; karşı tarafın kayıtları bütün kalsın diye
 * hesap anonim olarak durur.
 */
import type { Context } from './context.ts';
import { removePhotos } from './identity.ts';
import type { Offer, User } from './store.ts';
import { tl } from './wallet.ts';

/** Talebin sonuçlandırılacağı süre (gün). */
export const DELETION_DAYS = 7;
export const deletionDue = (createdAt: string) => new Date(Date.parse(createdAt) + DELETION_DAYS * 86_400_000).toISOString();

const isMine = (ctx: Context, o: Offer, userId: string) => {
  const { trip, shipment } = ctx.parties(o);
  return trip.driverId === userId || shipment.senderId === userId;
};

/** Silmeyi şu an engelleyen durumlar; boşsa silinebilir. */
export function deletionBlockers(ctx: Context, u: User): string[] {
  const money = ctx.wallet.summary(u.id);
  const carrying = ctx.db.offers.some((o) => ctx.carried(o) && isMine(ctx, o, u.id));
  return [
    // Askıdaki kişi hesabını sildirip aynı kimlikle yeniden kaydolamasın.
    u.suspended ? 'Hesap askıda; askı çözülmeden silinemez' : '',
    money.pendingTopups > 0 ? 'Sonucu bekleyen bir ödeme var' : '',
    carrying ? 'Süren bir taşıma var; teslim edilmeli veya yönetici çözmeli' : '',
    money.escrow > 0 ? `Bloke taşıma ücreti var (${tl(money.escrow)}); gönderi iptal edilmeli veya teslim tamamlanmalı` : '',
    money.held > 0 ? `Açık çekim talebi var (${tl(money.held)}); ödenmeli veya iptal edilmeli` : '',
    money.available > 0 ? `Hesapta bakiye var (${tl(money.available)}); önce çekilmeli veya iade edilmeli` : '',
  ].filter(Boolean);
}

/**
 * Hesabı anonimleştirir. Çağıran önce `deletionBlockers` boş mu diye bakar ve arada beklemez.
 * Kayıt değişiklikleri eşzamanlıdır; dönen söz yalnızca dosya silmeyi bekler.
 */
export function eraseAccount(ctx: Context, u: User, actorId: string): Promise<unknown> {
  const { db } = ctx;
  ctx.closeOffers(u.id, (t, s) => t.driverId === u.id || s.senderId === u.id);
  for (const t of db.trips) {
    if (t.driverId !== u.id) continue;
    if (t.status === 'active') t.status = 'cancelled';
    for (const p of [t.origin, t.destination, ...t.stops]) delete p.label;
  }
  const photos: string[] = [];
  for (const s of db.shipments) {
    if (s.senderId !== u.id) continue;
    if (s.status === 'open' || s.status === 'matched') s.status = 'cancelled';
    s.description = '(silindi)';
    delete s.pickup.label;
    delete s.dropoff.label;
    if (s.photoId) photos.push(s.photoId);
    delete s.photoId;
  }
  for (const o of db.offers) if (isMine(ctx, o, u.id)) ctx.stopTracking(o);
  // Puanlar kalır; silinen hesabın yazdığı ve hakkında yazılan yorum metinleri silinir.
  for (const r of db.ratings) if (r.byId === u.id || r.forId === u.id) delete r.comment;
  for (const r of db.deletions) if (r.userId === u.id) delete r.reason;
  db.notifications = db.notifications.filter((n) => n.userId !== u.id);
  db.alarms = db.alarms.filter((a) => a.userId !== u.id);
  db.preregistrations = db.preregistrations.filter((p) => p.email !== u.email);
  db.sessions = db.sessions.filter((s) => s.userId !== u.id);
  db.blocks = db.blocks.filter((b) => b.byId !== u.id);
  if (u.avatarId) photos.push(u.avatarId);
  const application = u.driverApplication;
  Object.assign(u, {
    email: `silindi-${u.id}@silindi.invalid`,
    name: 'Silinmiş kullanıcı',
    phone: '',
    passwordHash: '',
    verified: false,
    deletedAt: new Date().toISOString(),
  });
  delete u.vehicle;
  delete u.avatarId;
  delete u.driverApplication;
  delete u.pushTokens;
  delete u.code;
  delete u.reset;
  // Teklif geçmişi olan hesabın şifreli kimlik kaydı, olası yasaklı madde incelemesi için saklanır.
  const identity = ctx.hasOffers(u.id) ? undefined : u.identity;
  if (identity) delete u.identity;
  ctx.log(actorId, 'account.delete', u.id);
  return Promise.all([...photos.map((id) => ctx.blobs.remove(id)), removePhotos(identity, ctx.blobs), removePhotos(application, ctx.blobs)]);
}
