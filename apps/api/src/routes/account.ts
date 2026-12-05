/** Hesap silme talepleri ve profil fotoğrafı. */
import { randomUUID } from 'node:crypto';
import { deletionBlockers, deletionDue, eraseAccount } from '../account.ts';
import { Binary, type Context, type Register } from '../context.ts';
import { imageType, PHOTO_BODY, readPhoto } from '../images.ts';
import { verifyPassword } from '../security.ts';
import type { DeletionRequest, User } from '../store.ts';
import { HttpError, str } from '../validate.ts';
import { reason } from './admin.ts';
import { settlePayment } from './wallet.ts';

/** İstemci kırpıp küçültür; sunucu ayrıca sınırlar. */
const MAX_AVATAR = 512 * 1024;

export function accountRoutes(on: Register, ctx: Context) {
  const { db, log, userById, blocked, inactive, parties } = ctx;

  const latest = (userId: string) => db.deletions.filter((r) => r.userId === userId).at(-1);

  /** Kullanıcıya yöneticinin hesap kimliği gönderilmez. */
  const own = (r: DeletionRequest) => {
    const { userId: _userId, review, ...rest } = r;
    return { ...rest, dueAt: deletionDue(r.createdAt), ...(review ? { review: { at: review.at, note: review.note } } : {}) };
  };

  const state = (u: User) => {
    const r = latest(u.id);
    return { request: r ? own(r) : null, blockers: deletionBlockers(ctx, u) };
  };

  on('GET', '/api/account/deletion', 'user', ({ user }) => state(user!));

  /** Talep parola ister. Hiçbir şey silinmez; karar yöneticinindir. */
  on('POST', '/api/account/deletion', 'user', async ({ body, user }) => {
    const u = user!;
    const hash = u.passwordHash;
    if (!(await verifyPassword(str(body.password, 'password', 128), hash))) throw new HttpError(403, 'Parola hatalı');
    const text = body.reason === undefined ? '' : str(body.reason, 'reason', 500, 0);
    // Parola işlenirken durum değişmiş olabilir; denetim ile yazım arasında bekleme yok.
    if (u.deletedAt || u.suspended || u.passwordHash !== hash) throw new HttpError(409, 'Hesabın durumu bu arada değişti');
    if (u.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesabı silinemez');
    if (latest(u.id)?.status === 'pending') throw new HttpError(409, 'Bekleyen bir silme talebiniz zaten var');
    const r: DeletionRequest = { id: randomUUID(), userId: u.id, status: 'pending', ...(text ? { reason: text } : {}), createdAt: new Date().toISOString() };
    db.deletions.push(r);
    log(u.id, 'account.deletion.request', r.id);
    ctx.notify(u.id, 'Hesap silme talebiniz alındı', 'Talebiniz en geç 7 gün içinde yönetici tarafından sonuçlandırılır. Sonuçlanana kadar Hesabım sayfasından geri çekebilirsiniz.');
    ctx.notifyAdmins('Yeni hesap silme talebi', '7 gün içinde sonuçlandırılmalı.', `deletion:${u.id}`);
    return state(u);
  });

  on('POST', '/api/account/deletion/withdraw', 'user', ({ user }) => {
    const r = latest(user!.id);
    if (r?.status !== 'pending') throw new HttpError(409, 'Bekleyen silme talebi yok');
    r.status = 'withdrawn';
    r.closedAt = new Date().toISOString();
    log(user!.id, 'account.deletion.withdraw', r.id);
    ctx.notify(user!.id, 'Hesap silme talebiniz geri çekildi', 'Hesabınız olduğu gibi duruyor.');
    return state(user!);
  });

  const adminView = (r: DeletionRequest) => {
    const u = userById(r.userId)!;
    return {
      ...r,
      dueAt: deletionDue(r.createdAt),
      userName: u.name,
      email: u.email,
      reviewerName: r.review ? userById(r.review.byId)?.name : undefined,
      blockers: r.status === 'pending' ? deletionBlockers(ctx, u) : [],
    };
  };

  on('GET', '/api/admin/deletions', 'admin', () => [...db.deletions].reverse().map(adminView));

  on('POST', '/api/admin/deletions/:id/decision', 'admin', async ({ params, body, user }) => {
    const r = db.deletions.find((x) => x.id === params[0]);
    if (!r) throw new HttpError(404, 'Silme talebi bulunamadı');
    if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
    const note = reason(body.note);
    const target = userById(r.userId)!;
    const open = () => {
      if (r.status !== 'pending') throw new HttpError(409, 'Talep beklemede değil');
      if (target.deletedAt) throw new HttpError(409, 'Hesap silinmiş');
      if (target.roles.includes('admin')) throw new HttpError(403, 'Yönetici hesabı silinemez');
    };
    open();
    const review = () => ({ byId: user!.id, at: new Date().toISOString(), note });
    if (!body.approve) {
      Object.assign(r, { status: 'rejected', closedAt: new Date().toISOString(), review: review() });
      log(user!.id, 'admin.account.deletion.reject', target.id, note);
      ctx.notify(target.id, 'Hesap silme talebiniz reddedildi', `Gerekçe: ${note}`);
      return adminView(r);
    }
    for (const p of db.payments.filter((x) => x.userId === target.id && x.status === 'pending')) await settlePayment(ctx, p, user!.id);
    // Sorgu sürerken talep geri çekilmiş olabilir. Buradan silmeye kadar bekleme yok.
    open();
    const blockers = deletionBlockers(ctx, target);
    if (blockers.length) throw new HttpError(409, `Şu an onaylanamaz: ${blockers.join(' · ')}`);
    const address = target.email;
    Object.assign(r, { status: 'approved', closedAt: new Date().toISOString(), review: review() });
    log(user!.id, 'admin.account.deletion.approve', target.id, note);
    const removed = eraseAccount(ctx, target, user!.id);
    // Uygulama içi bildirimler hesapla silindi; sonuç yalnızca eski adrese e-postayla gider.
    void ctx.notifier
      .mail(address, 'Hesabınız silindi', 'Hesap silme talebiniz onaylandı; hesabınız ve kişisel bilgileriniz silindi.')
      .catch((e) => console.error('E-posta gönderilemedi', e));
    await removed;
    return adminView(r);
  });

  on(
    'POST',
    '/api/me/avatar',
    'user',
    async ({ body, user }) => {
      const u = user!;
      const bytes = readPhoto(body.data);
      if (bytes.length > MAX_AVATAR) throw new HttpError(413, 'Profil fotoğrafı 512 KB sınırını aşıyor');
      const id = randomUUID();
      await ctx.blobs.put(id, bytes);
      // Yazım sürerken hesap silinmiş veya askıya alınmış olabilir; sahipsiz dosya kalmasın.
      if (u.deletedAt || u.suspended) {
        await ctx.blobs.remove(id);
        throw new HttpError(403, 'Hesap kapalı');
      }
      const previous = u.avatarId;
      u.avatarId = id;
      if (previous) await ctx.blobs.remove(previous);
      log(u.id, 'avatar.update', u.id);
      return ctx.publicUser(u);
    },
    { maxBody: PHOTO_BODY },
  );

  on('POST', '/api/me/avatar/remove', 'user', async ({ user }) => {
    const u = user!;
    const previous = u.avatarId;
    if (previous) {
      delete u.avatarId;
      log(u.id, 'avatar.remove', u.id);
      await ctx.blobs.remove(previous);
    }
    return ctx.publicUser(u);
  });

  /** Yalnızca sahibi, yönetici ve açık veya tamamlanmış bir teklifin karşı tarafı; başkasına "yok" gibi görünür. */
  on('GET', '/api/users/:id/avatar', 'user', async ({ params, user }) => {
    const target = userById(params[0]!);
    const me = user!;
    const shared = (otherId: string) =>
      db.offers.some((o) => {
        if (o.status !== 'pending' && o.status !== 'accepted' && o.status !== 'delivered') return false;
        const { trip, shipment } = parties(o);
        return (trip.driverId === me.id && shipment.senderId === otherId) || (shipment.senderId === me.id && trip.driverId === otherId);
      });
    const allowed =
      target && (target.id === me.id || me.roles.includes('admin') || (shared(target.id) && !blocked(me.id, target.id) && !inactive(target.id)));
    const bytes = allowed && target.avatarId ? await ctx.blobs.get(target.avatarId) : null;
    if (!bytes) throw new HttpError(404, 'Fotoğraf bulunamadı');
    return new Binary(imageType(bytes), bytes);
  });
}
