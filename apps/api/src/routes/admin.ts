import type { Context, Register } from '../context.ts';
import { PHOTO_KINDS } from '../identity.ts';
import { HttpError, str } from '../validate.ts';

export function adminRoutes(on: Register, ctx: Context) {
  const { db, log, userById, publicUser, parties } = ctx;

  on('GET', '/api/admin/users', 'admin', () => db.users.map(publicUser));
  on('GET', '/api/admin/listings', 'admin', () => ({ trips: db.trips, shipments: db.shipments }));
  on('GET', '/api/admin/complaints', 'admin', () =>
    db.complaints.map((c) => {
      const offer = db.offers.find((o) => o.id === c.offerId)!;
      const { trip, shipment } = parties(offer);
      const againstId = trip.driverId === c.byId ? shipment.senderId : trip.driverId;
      return {
        ...c,
        byName: userById(c.byId)?.name,
        againstId,
        againstName: userById(againstId)?.name,
        route: { pickup: shipment.pickup, dropoff: shipment.dropoff, description: shipment.description },
      };
    }),
  );
  on('GET', '/api/admin/audit', 'admin', () => db.audit.slice(-500));

  on('GET', '/api/admin/verifications', 'admin', () =>
    db.users
      .filter((u) => u.verified || u.deletedAt)
      .filter((u) => u.identity)
      .map((u) => ({
        ...publicUser(u),
        status: u.identity!.status,
        submittedAt: u.identity!.submittedAt,
        registry: u.identity!.registry,
        sharedNationalId: db.users.some((x) => x.id !== u.id && x.identity?.fingerprint === u.identity!.fingerprint),
      })),
  );

  // POST: her görüntüleme işlem günlüğüne kalıcı olarak yazılsın.
  on('POST', '/api/admin/users/:id/identity', 'admin', async ({ params, user }) => {
    const target = userById(params[0]!);
    const identity = target?.identity;
    if (!target || !identity) throw new HttpError(404, 'Kimlik başvurusu bulunamadı');
    log(user!.id, 'admin.identity.view', target.id);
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

  on('POST', '/api/admin/users/:id/verification', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    const identity = target?.identity;
    if (!target || !identity || target.deletedAt) throw new HttpError(404, 'Kimlik başvurusu bulunamadı');
    if (typeof body.approve !== 'boolean') throw new HttpError(400, 'Geçersiz alan: approve');
    // Yönetici incelediği başvuruyu onaylar; arada yenilendiyse karar geçmez.
    if (body.submittedAt !== identity.submittedAt) throw new HttpError(409, 'Başvuru yenilenmiş, yeniden inceleyin');
    if (body.approve && target.roles.includes('driver') && !identity.photos['licenseFront']) {
      throw new HttpError(409, 'Sürücü belgeleri eksik');
    }
    const note = body.approve ? '' : str(body.note, 'note', 500);
    identity.status = body.approve ? 'approved' : 'rejected';
    identity.review = { byId: user!.id, at: new Date().toISOString(), note };
    if (!body.approve) {
      ctx.closeOffers(user!.id, (trip, shipment) => trip.driverId === target.id || shipment.senderId === target.id);
    }
    log(user!.id, body.approve ? 'admin.identity.approve' : 'admin.identity.reject', target.id);
    ctx.notify(
      target.id,
      body.approve ? 'Kimliğiniz onaylandı' : 'Kimlik başvurunuz reddedildi',
      body.approve ? 'Artık ilan açabilirsiniz.' : 'Ayrıntıları panelinizde görüp yeniden gönderebilirsiniz.',
    );
    return publicUser(target);
  });

  on('POST', '/api/admin/users/:id/suspension', 'admin', ({ params, body, user }) => {
    const target = userById(params[0]!);
    if (!target) throw new HttpError(404, 'Kullanıcı bulunamadı');
    if (typeof body.suspended !== 'boolean') throw new HttpError(400, 'Geçersiz alan: suspended');
    if (target.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesabı askıya alınamaz');
    if (target.deletedAt) throw new HttpError(409, 'Hesap silinmiş');
    target.suspended = body.suspended;
    if (target.suspended) {
      db.sessions = db.sessions.filter((s) => s.userId !== target.id);
      ctx.closeOffers(user!.id, (trip, shipment) => trip.driverId === target.id || shipment.senderId === target.id);
    }
    log(user!.id, target.suspended ? 'admin.user.suspend' : 'admin.user.restore', target.id);
    return publicUser(target);
  });

  on('POST', '/api/admin/trips/:id/cancel', 'admin', ({ params, user }) => {
    const trip = db.trips.find((t) => t.id === params[0]);
    if (!trip) throw new HttpError(404, 'Yolculuk bulunamadı');
    if (trip.status !== 'active') throw new HttpError(409, 'Yolculuk aktif değil');
    trip.status = 'cancelled';
    ctx.closeOffers(user!.id, (t) => t.id === trip.id);
    log(user!.id, 'admin.trip.cancel', trip.id);
    return trip;
  });

  on('POST', '/api/admin/shipments/:id/cancel', 'admin', ({ params, user }) => {
    const shipment = db.shipments.find((s) => s.id === params[0]);
    if (!shipment) throw new HttpError(404, 'Gönderi bulunamadı');
    if (shipment.status !== 'open' && shipment.status !== 'matched') throw new HttpError(409, 'Gönderi kapatılamaz');
    ctx.closeOffers(user!.id, (_, s) => s.id === shipment.id);
    shipment.status = 'cancelled';
    log(user!.id, 'admin.shipment.cancel', shipment.id);
    return shipment;
  });

  on('POST', '/api/admin/complaints/:id/resolve', 'admin', ({ params, body, user }) => {
    const complaint = db.complaints.find((c) => c.id === params[0]);
    if (!complaint) throw new HttpError(404, 'Şikayet bulunamadı');
    if (complaint.resolution) throw new HttpError(409, 'Şikayet zaten kapatılmış');
    complaint.resolution = { note: str(body.note, 'note', 1000), byId: user!.id, at: new Date().toISOString() };
    log(user!.id, 'admin.complaint.resolve', complaint.id);
    return complaint;
  });
}
