import { randomUUID, timingSafeEqual } from 'node:crypto';
import { MAX_ATTEMPTS, type Context, type Register } from '../context.ts';
import { parseIdentity, removePhotos, storeIdentity } from '../identity.ts';
import { isExpoToken } from '../notify.ts';
import { hashPassword, newToken, rateLimiter, sha256, sixDigits, verifyPassword } from '../security.ts';
import type { User } from '../store.ts';
import { email, HttpError, str } from '../validate.ts';

const SESSION_MS = 7 * 24 * 3_600_000;
const CODE_MS = 15 * 60_000;
const UNVERIFIED_MS = 48 * 3_600_000;
/** Kimlik başvurusu 7 fotoğraf içerebilir. */
const IDENTITY_BODY = 8 * 1024 * 1024;
const badCode = () => new HttpError(400, 'Kod geçersiz veya süresi dolmuş');

export function authRoutes(on: Register, ctx: Context) {
  const { db, config, log, publicUser } = ctx;
  // IP değişse de aynı adrese sınırsız kod gönderilemez.
  const mailLimit = rateLimiter(5, 3_600_000);

  // Gönderim beklenmez: yanıt süresi adresin kayıtlı olup olmadığını ele vermez.
  const send = (address: string, subject: string, text: string) =>
    void ctx.notifier.mail(address, subject, text).catch((e) => console.error('E-posta gönderilemedi', e));
  // Sınır, kayıt olsun olmasın her adrese aynı uygulanır.
  const limitMail = (address: string) => {
    if (!mailLimit(address)) throw new HttpError(429, 'Bu adrese çok fazla kod istendi');
  };
  // Hesap yokken de aynı parola işi yapılır.
  const decoy = hashPassword(newToken());

  function issueCode(address: string, subject: string) {
    const code = sixDigits();
    send(address, subject, `Yolla kodunuz: ${code}\nKod 15 dakika geçerlidir.`);
    return {
      stored: { hash: sha256(code), expiresAt: Date.now() + CODE_MS, attempts: 0 },
      response: config.devMode ? { devCode: code } : {},
    };
  }

  function useCode(c: User['code'], code: string) {
    if (!c || c.expiresAt < Date.now() || c.attempts >= MAX_ATTEMPTS) throw badCode();
    c.attempts++;
    return timingSafeEqual(Buffer.from(sha256(code)), Buffer.from(c.hash));
  }

  /** Doğrulanmayan kayıtların belgeleri süresiz tutulmaz. */
  async function purgeUnverified() {
    const stale = db.users.filter(
      (u) => !u.verified && !u.deletedAt && u.identity && Date.parse(u.identity.submittedAt) < Date.now() - UNVERIFIED_MS,
    );
    if (!stale.length) return;
    db.users = db.users.filter((u) => !stale.includes(u));
    await Promise.all(stale.map((u) => removePhotos(u.identity, ctx.blobs)));
  }

  on('POST', '/api/auth/register', 'none', async ({ body }) => {
    const address = email(body.email);
    const password = str(body.password, 'password', 128, 10);
    const phone = str(body.phone, 'phone', 20, 10);
    const roles = Array.isArray(body.roles)
      ? [...new Set(body.roles.filter((r): r is 'driver' | 'sender' => r === 'driver' || r === 'sender'))]
      : [];
    if (roles.length === 0) throw new HttpError(400, 'Geçersiz alan: roles');
    // Kimlik bilgileri ve belgeler eksiksiz olmadan kayıt alınmaz.
    const parsed = parseIdentity(body.identity, roles);
    const name = `${parsed.person.firstName} ${parsed.person.lastName}`;
    limitMail(address);
    await purgeUnverified();
    const passwordHash = await hashPassword(password);
    let u = db.users.find((x) => x.email === address);
    if (u?.verified) {
      // Aynı yanıt döner; durum yalnızca adresin sahibine bildirilir.
      send(address, 'Yolla hesabınız zaten var', 'Bu adresle kayıt denendi. Parolanızı unuttuysanız giriş ekranından sıfırlayın.');
      return {};
    }
    const identity = await storeIdentity(parsed, ctx);
    u = db.users.find((x) => x.email === address);
    const previous = u?.identity;
    if (u?.verified) {
      await removePhotos(identity, ctx.blobs);
      return {};
    }
    if (u) Object.assign(u, { name, phone, roles, passwordHash, identity });
    else {
      u = { id: randomUUID(), email: address, name, phone, roles, passwordHash, verified: false, identity };
      db.users.push(u);
    }
    await removePhotos(previous, ctx.blobs);
    log(u.id, 'register', u.id);
    const issued = issueCode(address, 'Yolla doğrulama kodu');
    u.code = issued.stored;
    return issued.response;
  }, { maxBody: IDENTITY_BODY });

  on('POST', '/api/auth/verify', 'none', async ({ body }) => {
    const u = db.users.find((x) => x.email === email(body.email));
    const code = str(body.code, 'code', 6, 6);
    if (!u) throw badCode();
    const codeOk = useCode(u.code, code);
    // Parola da istenir: başkasının yeniden kaydettiği parola, e-posta sahibince onaylanamaz.
    const passwordOk = await verifyPassword(str(body.password, 'password', 128), u.passwordHash);
    if (!codeOk || !passwordOk) throw badCode();
    u.verified = true;
    delete u.code;
    if (config.adminEmail && u.email === config.adminEmail && !u.roles.includes('admin')) u.roles.push('admin');
    log(u.id, 'verify', u.id);
    return publicUser(u);
  });

  on('POST', '/api/auth/login', 'none', async ({ body }) => {
    const u = db.users.find((x) => x.email === email(body.email));
    const password = str(body.password, 'password', 128);
    const passwordOk = await verifyPassword(password, u?.passwordHash || (await decoy));
    if (!u || !passwordOk || !u.verified) {
      throw new HttpError(401, 'E-posta, parola veya doğrulama hatalı');
    }
    if (u.suspended) throw new HttpError(403, 'Hesap askıya alınmış');
    const token = newToken();
    db.sessions = db.sessions.filter((s) => s.expiresAt > Date.now());
    db.sessions.push({ tokenHash: sha256(token), userId: u.id, expiresAt: Date.now() + SESSION_MS });
    return { token, user: publicUser(u) };
  });

  on('POST', '/api/auth/forgot', 'none', ({ body }) => {
    const address = email(body.email);
    limitMail(address);
    const u = db.users.find((x) => x.email === address && x.verified);
    // Yanıt, adresin kayıtlı olup olmadığını söylemez (devCode yalnızca geliştirmede).
    if (!u) return {};
    const issued = issueCode(address, 'Yolla parola sıfırlama kodu');
    u.reset = issued.stored;
    return issued.response;
  });

  on('POST', '/api/auth/reset', 'none', async ({ body }) => {
    const address = email(body.email);
    const u = db.users.find((x) => x.email === address && x.verified);
    const code = str(body.code, 'code', 6, 6);
    const password = str(body.password, 'password', 128, 10);
    if (!u || !useCode(u.reset, code)) throw badCode();
    delete u.reset;
    u.passwordHash = await hashPassword(password);
    db.sessions = db.sessions.filter((s) => s.userId !== u.id);
    log(u.id, 'password.reset', u.id);
    return { ok: true };
  });

  const hasOffers = (id: string) =>
    db.offers.some((o) => {
      const { trip, shipment } = ctx.parties(o);
      return trip.driverId === id || shipment.senderId === id;
    });

  const dropPushToken = (token: string) => {
    for (const u of db.users) if (u.pushTokens) u.pushTokens = u.pushTokens.filter((t) => t !== token);
  };

  on('POST', '/api/auth/logout', 'user', ({ body, token, user }) => {
    if (typeof body.pushToken === 'string' && user!.pushTokens?.includes(body.pushToken)) dropPushToken(body.pushToken);
    db.sessions = db.sessions.filter((s) => s.tokenHash !== sha256(token!));
    return { ok: true };
  });

  on('GET', '/api/me', 'user', ({ user }) => publicUser(user!));

  /** Eski hesaplar, reddedilen başvurular ve süresi dolan belgeler için yeniden gönderim. */
  on(
    'POST',
    '/api/identity',
    'user',
    async ({ body, user }) => {
      const u = user!;
      const replaceable = () => u.identity?.status !== 'approved' || publicUser(u).licenseExpired;
      if (!replaceable()) throw new HttpError(409, 'Kimliğiniz zaten onaylı');
      const parsed = parseIdentity(body.identity, u.roles);
      const identity = await storeIdentity(parsed, ctx);
      if (!replaceable()) {
        await removePhotos(identity, ctx.blobs);
        throw new HttpError(409, 'Kimliğiniz zaten onaylı');
      }
      const previous = u.identity;
      u.identity = identity;
      u.name = `${parsed.person.firstName} ${parsed.person.lastName}`;
      // Teklif geçmişi olan hesabın eski belgeleri olası inceleme için silinmez.
      if (!hasOffers(u.id)) await removePhotos(previous, ctx.blobs);
      log(u.id, 'identity.submit', u.id);
      return publicUser(u);
    },
    { maxBody: IDENTITY_BODY },
  );

  on('POST', '/api/push-tokens', 'user', ({ body, user }) => {
    const pushToken = str(body.token, 'token', 160);
    if (!isExpoToken(pushToken)) throw new HttpError(400, 'Geçersiz alan: token');
    // Aynı cihaz yalnızca son giriş yapan hesaba bildirim alır.
    dropPushToken(pushToken);
    user!.pushTokens = [...(user!.pushTokens ?? []), pushToken].slice(-5);
    return { ok: true };
  });

  on('GET', '/api/blocks', 'user', ({ user }) =>
    db.blocks
      .filter((b) => b.byId === user!.id)
      .map((b) => ({ id: b.blockedId, name: ctx.userById(b.blockedId)?.name })),
  );

  on('POST', '/api/blocks/:id/remove', 'user', ({ params, user }) => {
    db.blocks = db.blocks.filter((b) => !(b.byId === user!.id && b.blockedId === params[0]));
    log(user!.id, 'user.unblock', params[0]!);
    return { ok: true };
  });

  /** Kişisel veriler silinir; karşı tarafın kayıtları bütün kalsın diye kimlik anonim durur. */
  on('POST', '/api/account/delete', 'user', async ({ body, user }) => {
    const u = user!;
    if (!(await verifyPassword(str(body.password, 'password', 128), u.passwordHash))) {
      throw new HttpError(403, 'Parola hatalı');
    }
    if (u.roles.includes('admin')) throw new HttpError(409, 'Yönetici hesabı silinemez');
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
    db.preregistrations = db.preregistrations.filter((p) => p.email !== u.email);
    db.sessions = db.sessions.filter((s) => s.userId !== u.id);
    db.blocks = db.blocks.filter((b) => b.byId !== u.id);
    Object.assign(u, {
      email: `silindi-${u.id}@silindi.invalid`,
      name: 'Silinmiş kullanıcı',
      phone: '',
      passwordHash: '',
      verified: false,
      deletedAt: new Date().toISOString(),
    });
    delete u.pushTokens;
    delete u.code;
    delete u.reset;
    // Teklif geçmişi olan hesabın şifreli kimlik kaydı, olası yasaklı madde incelemesi için saklanır.
    const identity = hasOffers(u.id) ? undefined : u.identity;
    if (identity) delete u.identity;
    log(u.id, 'account.delete', u.id);
    await Promise.all(photos.map((id) => ctx.blobs.remove(id)));
    await removePhotos(identity, ctx.blobs);
    return { ok: true };
  });
}
