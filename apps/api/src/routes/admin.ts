import { emailKey } from '@yolla/core';
import type { Context, Register } from '../context.ts';
import { PHOTO_KINDS, removePhotos } from '../identity.ts';
import type { Identity, Offer, Rating, Role, User } from '../store.ts';
import { email, HttpError, newEmail, phoneNumber, str } from '../validate.ts';
import { publicPayment, publicWithdrawal } from './wallet.ts';

/**
 * Yönetici uçları. Kurallar:
 * - Her uç 'admin' rolüyle korunur (app.ts); arayüzdeki gizleme yalnızca kolaylıktır.
 * - Değişiklik yapan her işlem gerekçe (note) ister ve gerekçeyle işlem günlüğüne yazılır.
 * - Yönetici hesapları bu panelden düzenlenemez, askıya alınamaz ve yönetici rolü
 *   verilemez/alınamaz (yetki yükseltme ve son yöneticinin kilitlenmesi engellenir).
 * - Yönetici kendi kimlik başvurusuna, kendi bakiyesine ve kendi çekim talebine karar veremez.
 * - Taraf olduğu teklifin bloke ücretini sürücüye geçiremez, kendisiyle ilgili puan yorumunu
 *   gizleyemez veya açamaz.
 */
export const reason = (v: unknown) => str(v, 'note', 500, 3);

export function adminRoutes(on: Register, ctx: Context) {
  const { db, log, userById, publicUser, parties, wallet } = ctx;
  const nameOf = (id: string | undefined | null) => (id ? userById(id)?.name : undefined);

  const listUser = (u: User) => ({
    ...publicUser(u),
    phone: u.phone,
    createdAt: u.createdAt,
    balance: wallet.balance(u.id),
    held: wallet.held(u.id),
    escrow: wallet.escrow(u.id),
  });

  /** `driver`: gönderici hesabının sonradan yaptığı sürücü başvurusu. */
  const entry = (u: User, identity: Identity, kind?: 'driver') => ({
    ...publicUser(u),
    ...(kind ? { kind } : {}),
    status: identity.status,
    submittedAt: identity.submittedAt,
    registry: identity.registry,
    // Silinmiş ve reddedilmiş hesaplar da sayılır: yönetici geçmişi görsün.
    sharedNationalId: db.users.some((x) => x.id !== u.id && x.identity?.fingerprint === identity.fingerprint),
    sharedSerialNo: Boolean(
      identity.serialFingerprint && db.users.some((x) => x.id !== u.id && x.identity?.serialFingerprint === identity.serialFingerprint),
    ),
  });
  const verificationEntry = (u: User) => u.identity && entry(u, u.identity);

  /** Teklif özeti: taraflar, güzergâh, durum. Teslim kodu ve bağlantı anahtarı yöneticiye de gösterilmez. */
  const offerView = (o: Offer) => {
    const { trip, shipment } = parties(o);
    const { delivery, shareLink, proofs, escrow, ...rest } = o;
    return {
      ...rest,
      initiator: o.initiator ?? ('sender' as const),
      deliveredAt: delivery?.deliveredAt,
      proofs: { pickup: proofs?.pickup?.at, delivery: proofs?.delivery?.at },
      ...(escrow ? { escrow: { ...escrow, closedByName: nameOf(escrow.closedBy) } } : {}),
      ...(shareLink && Date.parse(shareLink.expiresAt) > Date.now()
        ? { shareLink: { createdAt: shareLink.createdAt, expiresAt: shareLink.expiresAt } }
        : {}),
      driverId: trip.driverId,
      driverName: nameOf(trip.driverId),
      senderId: shipment.senderId,
      senderName: nameOf(shipment.senderId),
      trip: { origin: trip.origin, stops: trip.stops, destination: trip.destination, departAt: trip.departAt, status: trip.status },
      shipment: {
        pickup: shipment.pickup,
        dropoff: shipment.dropoff,
        description: shipment.description,
        weightKg: shipment.weightKg,
        volumeLiters: shipment.volumeLiters,
        status: shipment.status,
        fee: shipment.fee,
      },
    };
  };

  const ratingView = (r: Rating) => ({
    ...r,
    byName: nameOf(r.byId),
    forName: nameOf(r.forId),
    ...(r.hidden ? { hidden: { ...r.hidden, byName: nameOf(r.hidden.byId) } } : {}),
  });

  const count = <T, K extends string>(items: T[], key: (x: T) => K) =>
    items.reduce<Record<string, number>>((acc, x) => ({ ...acc, [key(x)]: (acc[key(x)] ?? 0) + 1 }), {});

  const notifyParties = (ids: string[], title: string, text: string) => {
    for (const id of new Set(ids)) ctx.notify(id, title, text);
  };

  // ── Özet ──────────────────────────────────────────────────────────────────
  on('GET', '/api/admin/overview', 'admin', () => {
    const live = db.users.filter((u) => !u.deletedAt);
    const sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
    const week = Date.now() - 7 * 86_400_000;
    const succeeded = db.payments.filter((p) => p.status === 'succeeded');
    const balances = [...new Set(db.ledger.map((e) => e.userId))].map((id) => wallet.balance(id));
    return {
      users: {
        total: live.length,
        drivers: live.filter((u) => u.roles.includes('driver')).length,
        senders: live.filter((u) => u.roles.includes('sender')).length,
        admins: live.filter((u) => u.roles.includes('admin')).length,
        suspended: live.filter((u) => u.suspended).length,
        unverifiedEmail: live.filter((u) => !u.verified).length,
        pendingIdentity:
          live.filter((u) => u.verified && u.identity?.status === 'pending').length +
          live.filter((u) => u.driverApplication?.status === 'pending').length,
      },
      shipments: count(db.shipments, (s) => s.status),
      trips: count(db.trips, (t) => t.status),
      offers: count(db.offers, (o) => o.status),
      complaintsOpen: db.complaints.filter((c) => !c.resolution).length,
      deletionsPending: db.deletions.filter((r) => r.status === 'pending').length,
      ratings: db.ratings.length,
      carrying: db.offers.filter(ctx.carried).length,
      sharingLocation: db.offers.filter((o) => o.tracking).length,
      finance: {
        escrow: sum(db.offers.flatMap((o) => (o.escrow?.status === 'held' ? [o.escrow] : []))),
        available: balances.reduce((a, b) => a + b, 0),
        held: sum(db.withdrawals.filter((w) => w.status === 'pending' || w.status === 'approved')),
        withdrawalsPending: db.withdrawals.filter((w) => w.status === 'pending').length,
        withdrawalsApproved: db.withdrawals.filter((w) => w.status === 'approved').length,
        paidOut: sum(db.withdrawals.filter((w) => w.status === 'paid')),
        topups: sum(succeeded),
        topups7d: sum(succeeded.filter((p) => Date.parse(p.completedAt ?? p.createdAt) > week)),
        paymentsPending: db.payments.filter((p) => p.status === 'pending').length,
        issues: wallet.audit().length,
      },
      provider: ctx.payments ? { name: ctx.payments.name, live: ctx.payments.live } : null,
      realShipments: ctx.config.realShipments,
      recent: db.audit.slice(-10).reverse(),
    };
  });

  // ── Kullanıcılar ──────────────────────────────────────────────────────────
  on('GET', '/api/admin/users', 'admin', () => db.users.map(listUser));

  on('GET', '/api/admin/users/:id', 'admin', ({ params }) => {
    const u = userById(params[0]!);
    if (!u) throw new HttpError(404, 'Kullanıcı bulunamadı');
    const offers = db.offers.filter((o) => {
      const { trip, shipment } = parties(o);
      return trip.driverId === u.id || shipment.senderId === u.id;
    });
    const offerIds = new Set(offers.map((o) => o.id));
    return {
      user: listUser(u),
      // Doğrulanmamış kayıtlar kimlik onayı kuyruğuna girmez (bkz. /api/admin/verifications).
      verification: (u.verified || u.deletedAt ? verificationEntry(u) : null) ?? null,
      trips: db.trips.filter((t) => t.driverId === u.id),
      shipments: db.shipments.filter((s) => s.senderId === u.id),
      offers: offers.map(offerView),
      wallet: wallet.summary(u.id),
      trust: {
        ...(u.roles.includes('driver') ? { driver: ctx.trust(u.id, 'driver') } : {}),
        ...(u.roles.includes('sender') ? { sender: ctx.trust(u.id, 'sender') } : {}),
      },
      ratings: db.ratings.filter((r) => r.forId === u.id || r.byId === u.id).reverse().map(ratingView),
      alarms: db.alarms.filter((a) => a.userId === u.id).map(({ notified: _notified, ...a }) => a),
      ledger: db.ledger
        .filter((e) => e.userId === u.id)
        .reverse()
        .map((e) => ({ ...e, byName: nameOf(e.byId) })),
      payments: db.payments.filter((p) => p.userId === u.id).reverse().map(publicPayment),
      withdrawals: db.withdrawals.filter((w) => w.userId === u.id).reverse().map(publicWithdrawal),
      complaints: db.complaints
        .filter((c) => c.byId === u.id || offerIds.has(c.offerId))
        .map((c) => ({ ...c, byName: nameOf(c.byId) })),
      audit: db.audit
        .filter((a) => a.userId === u.id || a.target === u.id)
        .slice(-200)
        .reverse()
        .map((a) => ({ ...a, userName: nameOf(a.userId) })),
    };
  });

  on('POST', '/api/admin/users/:id/profile', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    if (!target) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (target.deletedAt) throw new HttpError(409, 'Hesap silinmiş');
    // Kendi hesabı dahil yönetici hesapları buradan değiştirilemez: rol, e-posta
    // değişikliğiyle yetki kaybı veya ele geçirme olmasın.
    if (target.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesapları panelden düzenlenemez');
    const note = reason(body.note);
    const changed: string[] = [];

    let name: string | undefined;
    let phone: string | undefined;
    let address: string | undefined;
    let roles: Role[] | undefined;
    if (body.name !== undefined) name = str(body.name, 'name', 100, 3);
    if (body.phone !== undefined) phone = phoneNumber(body.phone);
    if (body.email !== undefined) {
      address = email(body.email);
      if (address !== target.email) {
        // Doğrulama kodu eski adrese gitti; kullanıcı doğru adresle yeniden kayıt olabilir.
        if (!target.verified) throw new HttpError(409, 'Doğrulanmamış hesabın e-postası değiştirilemez');
        newEmail(address);
        const key = emailKey(address);
        if (ctx.config.adminEmail && key === emailKey(ctx.config.adminEmail)) throw new HttpError(409, 'Bu adres kullanılamaz');
        if (db.users.some((u) => u.id !== target.id && emailKey(u.email) === key)) throw new HttpError(409, 'Bu e-posta başka bir hesapta');
      }
    }
    if (body.roles !== undefined) {
      if (!Array.isArray(body.roles)) throw new HttpError(400, 'Geçersiz alan: roles');
      const wanted = [...new Set(body.roles)];
      if (wanted.length === 0 || wanted.some((r) => r !== 'driver' && r !== 'sender')) {
        throw new HttpError(400, 'Rol yalnızca sürücü ve/veya gönderici olabilir');
      }
      roles = wanted as Role[];
      if (roles.includes('driver') && !target.roles.includes('driver') && !target.identity?.licenseExpiresAt) {
        throw new HttpError(409, 'Sürücü rolü için kimlik başvurusunda sürücü belgesi olmalı');
      }
    }

    if (roles) {
      const losing = (r: Role) => target.roles.includes(r) && !roles!.includes(r);
      const carrying = db.offers.some((o) => {
        if (!ctx.carried(o)) return false;
        const { trip, shipment } = parties(o);
        return (losing('driver') && trip.driverId === target.id) || (losing('sender') && shipment.senderId === target.id);
      });
      if (carrying) throw new HttpError(409, 'Süren bir taşıma var; önce teklifi çözün, sonra rolü kaldırın');
    }

    // Tüm denetimler geçti; yazım tek seferde.
    if (name !== undefined && name !== target.name) {
      target.name = name;
      changed.push('ad');
    }
    if (phone !== undefined && phone !== target.phone) {
      target.phone = phone;
      changed.push('telefon');
    }
    if (address !== undefined && address !== target.email) {
      const old = target.email;
      target.email = address;
      changed.push('e-posta');
      // Eski adrese gönderilmiş sıfırlama kodu ve açık oturumlar yeni adrese taşınmaz.
      delete target.code;
      delete target.reset;
      db.sessions = db.sessions.filter((s) => s.userId !== target.id);
      const text = 'Hesabınızın e-posta adresi yönetici tarafından değiştirildi. Bu değişikliği siz istemediyseniz bize bildirin.';
      for (const to of [old, address]) ctx.notifier.mail(to, 'E-posta adresiniz değiştirildi', text).catch(() => {});
    }
    if (roles && roles.join() !== target.roles.join()) {
      const removed = target.roles.filter((r) => !roles!.includes(r));
      target.roles = roles;
      changed.push('roller');
      // Bırakılan rolün açık ilanları ve teklifleri kapanır.
      if (removed.includes('driver')) {
        ctx.closeOffers(user!.id, (t) => t.driverId === target.id);
        for (const t of db.trips) if (t.driverId === target.id && t.status === 'active') t.status = 'cancelled';
      }
      if (removed.includes('sender')) {
        ctx.closeOffers(user!.id, (_, s) => s.senderId === target.id);
        for (const s of db.shipments) {
          if (s.senderId === target.id && (s.status === 'open' || s.status === 'matched')) s.status = 'cancelled';
        }
      }
    }
    if (changed.length === 0) throw new HttpError(400, 'Değişiklik yok');
    log(user!.id, 'admin.user.update', target.id, `${note} (değişen: ${changed.join(', ')})`);
    if (!changed.includes('e-posta')) ctx.notify(target.id, 'Hesap bilgileriniz güncellendi', 'Ayrıntılar için panelinize bakın.');
    return listUser(target);
  });

  on('POST', '/api/admin/users/:id/suspension', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    if (!target) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (typeof body.suspended !== 'boolean') throw new HttpError(400, 'Geçersiz alan: suspended');
    if (target.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesabı askıya alınamaz');
    if (target.deletedAt) throw new HttpError(409, 'Hesap silinmiş');
    const note = reason(body.note);
    target.suspended = body.suspended;
    if (target.suspended) {
      db.sessions = db.sessions.filter((s) => s.userId !== target.id);
      ctx.closeOffers(user!.id, (trip, shipment) => trip.driverId === target.id || shipment.senderId === target.id);
    }
    log(user!.id, target.suspended ? 'admin.user.suspend' : 'admin.user.restore', target.id, note);
    return listUser(target);
  });

  // ── Kimlik onayı ──────────────────────────────────────────────────────────
  on('GET', '/api/admin/verifications', 'admin', () =>
    db.users
      .filter((u) => u.verified || u.deletedAt)
      .flatMap((u) => [...(u.identity ? [entry(u, u.identity)] : []), ...(u.driverApplication ? [entry(u, u.driverApplication, 'driver')] : [])]),
  );

  // POST: her görüntüleme işlem günlüğüne kalıcı olarak yazılsın.
  on('POST', '/api/admin/users/:id/identity', 'admin', async ({ params, body, user }) => {
    const target = userById(params[0]!);
    const identity = body.kind === 'driver' ? target?.driverApplication : target?.identity;
    if (!target || !identity) throw new HttpError(404, 'Kimlik başvurusu bulunamadı');
    log(user!.id, 'admin.identity.view', target.id, body.kind === 'driver' ? 'sürücü başvurusu' : undefined);
    const photos: { kind: string; data: string }[] = [];
    for (const kind of PHOTO_KINDS) {
      const id = identity.photos[kind];
      const sealed = id ? await ctx.blobs.get(id) : null;
      if (!sealed) continue;
      const bytes = ctx.vault.open(sealed);
      photos.push({ kind, data: `data:image/${bytes[0] === 0xff ? 'jpeg' : 'png'};base64,${bytes.toString('base64')}` });
    }
    return {
      person: ctx.vault.openPerson(identity.sealed),
      email: target.email,
      phone: target.phone,
      roles: target.roles,
      status: identity.status,
      submittedAt: identity.submittedAt,
      consentAt: identity.consentAt,
      review: identity.review,
      photos,
    };
  });

  /**
   * Gönderici hesabının sürücü başvurusu. Onayda başvuru hesabın kimliği olur ve sürücü rolü
   * eklenir; rette yalnızca başvuru kapanır, gönderici onayı ve teklifleri etkilenmez.
   */
  async function decideDriver(target: User, body: Record<string, unknown>, adminId: string) {
    const application = target.driverApplication;
    if (!application || target.deletedAt) throw new HttpError(404, 'Sürücü başvurusu bulunamadı');
    if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
    if (application.status !== 'pending') throw new HttpError(409, 'Başvuru beklemede değil');
    if (body.submittedAt !== application.submittedAt) throw new HttpError(409, 'Başvuru yenilenmiş, yeniden inceleyin');
    if (target.id === adminId) throw new HttpError(403, 'Kendi başvurunuza karar veremezsiniz');
    if (body.approve) {
      if (target.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesapları panelden düzenlenemez');
      if (!target.verified || target.suspended) throw new HttpError(409, 'Askıdaki veya doğrulanmamış hesap onaylanamaz');
      if (target.roles.includes('driver')) throw new HttpError(409, 'Hesap zaten sürücü');
      if (target.identity?.status !== 'approved' || target.identity.fingerprint !== application.fingerprint) {
        throw new HttpError(409, 'Hesabın onaylı kimliği bu başvuruyla eşleşmiyor');
      }
      if (!application.photos['licenseFront']) throw new HttpError(409, 'Sürücü belgeleri eksik');
      if (!application.licenseExpiresAt || application.licenseExpiresAt <= new Date().toISOString().slice(0, 10)) {
        throw new HttpError(409, 'Sürücü belgesinin süresi dolmuş');
      }
      if (application.registry === 'mismatch') throw new HttpError(409, 'Nüfus kaydıyla uyuşmayan başvuru onaylanamaz');
      if (ctx.identityHolder(application, target.id)) throw new HttpError(409, 'Aynı T.C. kimlik no veya seri no başka bir hesapta bekliyor ya da onaylı');
    }
    const note = body.approve ? '' : str(body.note, 'note', 500);
    // Kayıt değişiklikleri beklemeden yapılır; yalnızca dosya silme beklenir.
    let discarded: Identity | undefined;
    if (body.approve) {
      const person = ctx.vault.openPerson(application.sealed);
      if (!ctx.hasOffers(target.id)) discarded = target.identity;
      target.identity = application;
      target.name = `${person.firstName} ${person.lastName}`;
      target.roles = [...target.roles, 'driver'];
      delete target.driverApplication;
    } else {
      discarded = { ...application };
      application.photos = {};
    }
    application.status = body.approve ? 'approved' : 'rejected';
    application.review = { byId: adminId, at: new Date().toISOString(), note };
    log(adminId, body.approve ? 'admin.driver.approve' : 'admin.driver.reject', target.id, note || undefined);
    ctx.notify(
      target.id,
      body.approve ? 'Sürücü başvurunuz onaylandı' : 'Sürücü başvurunuz reddedildi',
      body.approve ? 'Artık sürücü panelinden yolculuk ekleyebilirsiniz.' : `Gerekçe: ${note}. Gönderici hesabınız etkilenmedi.`,
    );
    await removePhotos(discarded, ctx.blobs);
    return publicUser(target);
  }

  on('POST', '/api/admin/users/:id/verification', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    if (target && body.kind === 'driver') return decideDriver(target, body, user!.id);
    const identity = target?.identity;
    if (!target || !identity || target.deletedAt) throw new HttpError(404, 'Kimlik başvurusu bulunamadı');
    if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
    // Yönetici incelediği başvuruyu onaylar; arada yenilendiyse karar geçmez.
    if (body.submittedAt !== identity.submittedAt) throw new HttpError(409, 'Başvuru yenilenmiş, yeniden inceleyin');
    if (body.approve && target.roles.includes('driver') && !identity.photos['licenseFront']) {
      throw new HttpError(409, 'Sürücü belgeleri eksik');
    }
    // Yönetici kendi kimliğine karar veremez.
    if (target.id === user!.id) throw new HttpError(403, 'Kendi kimlik başvurunuza karar veremezsiniz');
    if (body.approve && !target.verified) throw new HttpError(409, 'E-postası doğrulanmamış hesap onaylanamaz');
    if (body.approve && identity.registry === 'mismatch') {
      throw new HttpError(409, 'Nüfus kaydıyla uyuşmayan başvuru onaylanamaz');
    }
    // Mevcut çakışmalar silinmez; ama ikinci hesap onaylanamaz. Önce diğer başvuru reddedilmeli.
    if (body.approve && ctx.identityHolder(identity, target.id)) {
      throw new HttpError(409, 'Aynı T.C. kimlik no veya seri no başka bir hesapta bekliyor ya da onaylı; önce o başvuruyu inceleyin');
    }
    const note = body.approve ? '' : str(body.note, 'note', 500);
    identity.status = body.approve ? 'approved' : 'rejected';
    identity.review = { byId: user!.id, at: new Date().toISOString(), note };
    if (!body.approve) {
      ctx.closeOffers(user!.id, (trip, shipment) => trip.driverId === target.id || shipment.senderId === target.id);
    }
    log(user!.id, body.approve ? 'admin.identity.approve' : 'admin.identity.reject', target.id, note || undefined);
    ctx.notify(
      target.id,
      body.approve ? 'Kimliğiniz onaylandı' : 'Kimlik başvurunuz reddedildi',
      body.approve ? 'Artık ilan açabilirsiniz.' : 'Ayrıntıları panelinizde görüp yeniden gönderebilirsiniz.',
    );
    return publicUser(target);
  });

  // ── İlanlar, siparişler, teklifler ───────────────────────────────────────
  on('GET', '/api/admin/listings', 'admin', () => ({ trips: db.trips, shipments: db.shipments }));
  on('GET', '/api/admin/offers', 'admin', () => [...db.offers].reverse().map(offerView));

  const cancelTrip = (id: string, adminId: string, note: string) => {
    const trip = db.trips.find((t) => t.id === id);
    if (!trip) throw new HttpError(404, 'Yolculuk bulunamadı');
    if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk aktif değil');
    trip.status = 'cancelled';
    ctx.closeOffers(adminId, (t) => t.id === trip.id, { carried: true });
    log(adminId, 'admin.trip.cancel', trip.id, note);
    ctx.notify(trip.driverId, 'Yolculuğunuz kapatıldı', `Yönetici yolculuğunuzu kapattı. Gerekçe: ${note}`);
    return trip;
  };

  /**
   * Yolculuk durumu:
   *   aktif → kapatıldı     : bağlı teklifler iptal, gönderiler yeniden açılır
   *   aktif → tamamlandı    : çıkış zamanı geçmiş ve teslim bekleyen kabul yoksa; bekleyen teklifler kapanır
   *   kapatıldı → aktif     : çıkış zamanı gelecekte ve sürücü onaylıysa; kapanan teklifler geri gelmez
   */
  const setTripStatus = (id: string, status: unknown, adminId: string, note: string) => {
    if (status === 'cancelled') return cancelTrip(id, adminId, note);
    const trip = db.trips.find((t) => t.id === id);
    if (!trip) throw new HttpError(404, 'Yolculuk bulunamadı');
    if (status === 'completed') {
      if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk aktif değil');
      if (Date.parse(trip.departAt) > Date.now()) throw new HttpError(409, 'Çıkış zamanı gelmemiş yolculuk tamamlanamaz');
      if (db.offers.some((o) => o.tripId === trip.id && o.status === 'accepted')) {
        throw new HttpError(409, 'Teslim bekleyen gönderi var; önce teklifi iptal edin veya teslim durumunu düzenleyin');
      }
      ctx.closeOffers(adminId, (t) => t.id === trip.id);
      trip.status = 'completed';
      ctx.notify(trip.driverId, 'Yolculuğunuz tamamlandı', `Yönetici yolculuğunuzu tamamlandı olarak işaretledi. Gerekçe: ${note}`);
    } else if (status === 'active') {
      if (trip.status !== 'cancelled') throw new HttpError(409, 'Yalnızca kapatılmış yolculuk yeniden açılabilir');
      if (Date.parse(trip.departAt) <= Date.now()) throw new HttpError(409, 'Çıkış zamanı geçmiş yolculuk yeniden açılamaz');
      if (ctx.inactive(trip.driverId) || !ctx.approved(trip.driverId, 'driver') || !userById(trip.driverId)!.roles.includes('driver')) {
        throw new HttpError(409, 'Sürücü hesabı şu an yolculuk açmaya uygun değil');
      }
      trip.status = 'active';
      ctx.notify(trip.driverId, 'Yolculuğunuz yeniden açıldı', `Yönetici yolculuğunuzu yeniden açtı. Gerekçe: ${note}`);
    } else {
      throw new HttpError(400, 'Geçersiz alan: status');
    }
    log(adminId, `admin.trip.${status}`, trip.id, note);
    return trip;
  };

  on('POST', '/api/admin/trips/:id/status', 'admin', ({ params, body, user }) =>
    setTripStatus(params[0]!, body.status, user!.id, reason(body.note)),
  );
  on('POST', '/api/admin/trips/:id/cancel', 'admin', ({ params, body, user }) => cancelTrip(params[0]!, user!.id, reason(body.note)));

  const isParty = (o: Offer, userId: string) => {
    const { trip, shipment } = parties(o);
    return trip.driverId === userId || shipment.senderId === userId;
  };

  /** Teslimi yönetici kaydeder; bloke ücret varsa sürücüye geçer. */
  const deliverByAdmin = (o: Offer, adminId: string, note: string) => {
    if (o.escrow?.status === 'held' && isParty(o, adminId)) throw new HttpError(403, 'Taraf olduğunuz teklifin ücretini çözemezsiniz');
    ctx.completeDelivery(o, adminId, { note });
  };

  /**
   * Sipariş (gönderi) durumu yalnızca tutarlı geçişlerle değişir; bağlı teklif ve
   * yolculuk birlikte güncellenir, taraflara bildirim gider:
   *   açık/eşleşti → iptal   : bağlı teklifler kapanır
   *   eşleşti → açık         : kabul edilen teklif iptal edilir, gönderi yeniden eşleşmeye açılır
   *   eşleşti → teslim edildi: kabul edilen teklif teslim edildi olur (yalnızca REAL_SHIPMENTS açıkken)
   *   iptal → açık           : alım aralığı geçmemiş ve gönderici onaylıysa; kapanan teklifler geri gelmez
   * Teslim edilmiş gönderi son durumdur.
   */
  const setShipmentStatus = (id: string, status: unknown, adminId: string, note: string) => {
    const shipment = db.shipments.find((s) => s.id === id);
    if (!shipment) throw new HttpError(404, 'Gönderi bulunamadı');
    const accepted = db.offers.find((o) => o.shipmentId === shipment.id && o.status === 'accepted');
    const driverId = accepted ? parties(accepted).trip.driverId : undefined;
    const from = shipment.status;
    if (status === 'cancelled') {
      if (from !== 'open' && from !== 'matched') throw new HttpError(409, 'Gönderi kapatılamaz');
      ctx.closeOffers(adminId, (_, s) => s.id === shipment.id, { carried: true });
      shipment.status = 'cancelled';
      ctx.notify(shipment.senderId, 'Gönderiniz kapatıldı', `Yönetici gönderinizi kapattı. Gerekçe: ${note}`);
    } else if (status === 'open') {
      if (from === 'matched' && accepted) {
        if (ctx.carried(accepted)) throw new HttpError(409, 'Paket teslim alınmış; gönderiyi iptal edin veya teslim durumunu düzenleyin');
        ctx.closeOffers(adminId, (t, s) => t.id === accepted.tripId && s.id === shipment.id);
      } else if (from === 'cancelled') {
        if (Date.parse(shipment.pickupTo) <= Date.now()) throw new HttpError(409, 'Alım aralığı geçmiş gönderi yeniden açılamaz');
        const sender = userById(shipment.senderId);
        if (ctx.inactive(shipment.senderId) || !ctx.approved(shipment.senderId, 'sender') || !sender!.roles.includes('sender')) {
          throw new HttpError(409, 'Gönderici hesabı şu an gönderi açmaya uygun değil');
        }
        ctx.notify(shipment.senderId, 'Gönderiniz yeniden açıldı', `Yönetici gönderinizi yeniden açtı. Gerekçe: ${note}`);
      } else {
        throw new HttpError(409, 'Yalnızca eşleşmiş veya iptal edilmiş gönderi yeniden açılabilir');
      }
      shipment.status = 'open';
    } else if (status === 'delivered') {
      if (!ctx.config.realShipments) throw new HttpError(409, 'Gerçek gönderi kapalıyken teslim işaretlenemez');
      if (from !== 'matched' || !accepted) throw new HttpError(409, 'Yalnızca eşleşmiş gönderi teslim edildi yapılabilir');
      deliverByAdmin(accepted, adminId, note);
      notifyParties([shipment.senderId, driverId!], 'Teslim kaydedildi', 'Gönderi yönetici tarafından teslim edildi olarak işaretlendi.');
    } else {
      throw new HttpError(400, 'Geçersiz alan: status');
    }
    log(adminId, `admin.shipment.${status}`, shipment.id, note);
    return shipment;
  };

  on('POST', '/api/admin/shipments/:id/status', 'admin', ({ params, body, user }) =>
    setShipmentStatus(params[0]!, body.status, user!.id, reason(body.note)),
  );
  on('POST', '/api/admin/shipments/:id/cancel', 'admin', ({ params, body, user }) =>
    setShipmentStatus(params[0]!, 'cancelled', user!.id, reason(body.note)),
  );

  on('POST', '/api/admin/offers/:id/cancel', 'admin', ({ params, body, user }) => {
    const offer = db.offers.find((o) => o.id === params[0]);
    if (!offer) throw new HttpError(404, 'Teklif bulunamadı');
    if (offer.status !== 'pending' && offer.status !== 'accepted') throw new HttpError(409, 'Teklif açık değil');
    const note = reason(body.note);
    // Kabul edilmiş teklifte gönderi yeniden açılır (paket teslim alınmışsa kapanır), bloke
    // ücret iade edilir, taraflara bildirim gider.
    ctx.closeOffers(user!.id, (t, s) => t.id === offer.tripId && s.id === offer.shipmentId, { carried: true });
    log(user!.id, 'admin.offer.cancel', offer.id, note);
    return offerView(offer);
  });

  /**
   * Şikayet / ihtilafta bloke ücreti çözer:
   *   refund: teklif iptal edilir, tutarın tamamı göndericiye döner
   *   payout: teslim edildi sayılır, tutar sürücüye geçer (yalnızca REAL_SHIPMENTS açıkken)
   */
  on('POST', '/api/admin/offers/:id/escrow', 'admin', ({ params, body, user }) => {
    const offer = db.offers.find((o) => o.id === params[0]);
    if (!offer) throw new HttpError(404, 'Teklif bulunamadı');
    if (body.action !== 'refund' && body.action !== 'payout') throw new HttpError(400, 'Geçersiz alan: action');
    if (offer.escrow?.status !== 'held' || offer.status !== 'accepted') throw new HttpError(409, 'Çözülecek bloke tutar yok');
    if (isParty(offer, user!.id)) throw new HttpError(403, 'Taraf olduğunuz teklifin ücretini çözemezsiniz');
    const note = reason(body.note);
    if (body.action === 'refund') {
      // Önce iade yönetici gerekçesiyle kaydedilir; teklif kapanışı aynı blokeyi ikinci kez iade etmez.
      ctx.escrow.close(offer, 'refunded', user!.id, { note });
      ctx.closeOffers(user!.id, (t, s) => t.id === offer.tripId && s.id === offer.shipmentId, { carried: true });
    } else {
      if (!ctx.config.realShipments) throw new HttpError(409, 'Gerçek gönderi kapalıyken teslim işaretlenemez');
      deliverByAdmin(offer, user!.id, note);
      const { trip, shipment } = parties(offer);
      notifyParties([shipment.senderId, trip.driverId], 'Teslim kaydedildi', 'Gönderi yönetici tarafından teslim edildi olarak işaretlendi.');
    }
    log(user!.id, `admin.escrow.${body.action}`, offer.id, note);
    return offerView(offer);
  });

  // ── Puanlar ───────────────────────────────────────────────────────────────
  on('GET', '/api/admin/ratings', 'admin', () => [...db.ratings].reverse().map(ratingView));

  /** Yorum gizlenir veya yeniden gösterilir; puan hesaba katılmaya devam eder, kayıt silinmez. */
  on('POST', '/api/admin/ratings/:id/visibility', 'admin', ({ params, body, user }) => {
    const rating = db.ratings.find((r) => r.id === params[0]);
    if (!rating) throw new HttpError(404, 'Puan bulunamadı');
    if (typeof body.hidden !== 'boolean') throw new HttpError(400, 'Geçersiz alan: hidden');
    if (rating.byId === user!.id || rating.forId === user!.id) throw new HttpError(403, 'Kendinizle ilgili yoruma karar veremezsiniz');
    if (!rating.comment) throw new HttpError(409, 'Bu puanda yorum yok');
    if (Boolean(rating.hidden) === body.hidden) throw new HttpError(409, body.hidden ? 'Yorum zaten gizli' : 'Yorum zaten görünür');
    const note = reason(body.note);
    if (body.hidden) rating.hidden = { byId: user!.id, at: new Date().toISOString(), note };
    else delete rating.hidden;
    log(user!.id, body.hidden ? 'admin.rating.hide' : 'admin.rating.show', rating.id, note);
    return ratingView(rating);
  });

  // ── Şikayetler ve günlük ──────────────────────────────────────────────────
  on('GET', '/api/admin/complaints', 'admin', () =>
    db.complaints.map((c) => {
      const offer = db.offers.find((o) => o.id === c.offerId)!;
      const { trip, shipment } = parties(offer);
      const againstId = trip.driverId === c.byId ? shipment.senderId : trip.driverId;
      return {
        ...c,
        byName: nameOf(c.byId),
        againstId,
        againstName: nameOf(againstId),
        route: { pickup: shipment.pickup, dropoff: shipment.dropoff, description: shipment.description },
        offer: offerView(offer),
      };
    }),
  );

  on('POST', '/api/admin/complaints/:id/resolve', 'admin', ({ params, body, user }) => {
    const complaint = db.complaints.find((c) => c.id === params[0]);
    if (!complaint) throw new HttpError(404, 'Şikayet bulunamadı');
    if (complaint.resolution) throw new HttpError(409, 'Şikayet zaten kapatılmış');
    complaint.resolution = { note: str(body.note, 'note', 1000), byId: user!.id, at: new Date().toISOString() };
    log(user!.id, 'admin.complaint.resolve', complaint.id, complaint.resolution.note.slice(0, 500));
    return complaint;
  });

  on('GET', '/api/admin/audit', 'admin', () => db.audit.slice(-1000).map((a) => ({ ...a, userName: nameOf(a.userId) })));
}
