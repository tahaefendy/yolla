import { randomUUID, timingSafeEqual } from 'node:crypto';
import { emailKey } from '@yolla/core';
import { MAX_ATTEMPTS, type Context, type Register } from '../context.ts';
import {
  IDENTITY_TAKEN,
  identityKeys,
  parseIdentity,
  queryRegistry,
  removePhotos,
  storeIdentity,
  type IdentityKeys,
  type Person,
} from '../identity.ts';
import { isExpoToken } from '../notify.ts';
import { hashPassword, newToken, rateLimiter, sha256, sixDigits, verifyPassword } from '../security.ts';
import type { User } from '../store.ts';
import { email, HttpError, newEmail, phoneNumber, str } from '../validate.ts';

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
  // Sınır, kayıt olsun olmasın her adrese aynı uygulanır; aynı kutunun farklı yazımları tek sayılır.
  const limitMail = (address: string) => {
    if (!mailLimit(emailKey(address))) throw new HttpError(429, 'Bu adrese çok fazla kod istendi');
  };
  // Hesap yokken de aynı parola işi yapılır.
  const decoy = hashPassword(newToken());

  /** Kayıtta aynı posta kutusunu kullanan hesap; doğrulanmış olan, sonra birebir yazılan önce gelir. */
  function mailboxAccount(address: string) {
    const key = emailKey(address);
    const same = db.users.filter((u) => emailKey(u.email) === key);
    const exact = (u: User) => u.email === address;
    return same.find((u) => u.verified && exact(u)) ?? same.find((u) => u.verified) ?? same.find(exact) ?? same[0];
  }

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

  // Kimlik başvurusu, "bu kimlik kayıtlı mı" bilgisinin ve nüfus kaydı sorgusunun deneme
  // yanılmayla yoklanmasına karşı sınırlıdır. Sorgu bağlıyken ayrıca kimlik numarası başına
  // günlük sınır vardır. Sorgu sonucu kullanıcıya söylenmez; yalnızca yönetici görür.
  const identityAttempts = rateLimiter(10, 3_600_000);
  const registryPerId = rateLimiter(5, 24 * 3_600_000);
  // Kimliği tutan hesaba, kimliğiyle kayıt denendiği günde en çok bir kez bildirilir.
  const takenNotice = rateLimiter(1, 24 * 3_600_000);

  const limitIdentity = (...keys: string[]) => {
    for (const key of keys) {
      if (!identityAttempts(key)) throw new HttpError(429, 'Çok fazla kimlik başvurusu yapıldı. Lütfen daha sonra yeniden deneyin.');
    }
  };

  /** Aynı T.C. kimlik no veya seri no başka bir hesapta kayıtlıysa başvuru reddedilir. */
  function refuseTaken(keys: IdentityKeys, exceptId?: string) {
    const holder = ctx.identityHolder(keys, exceptId);
    if (!holder) return;
    if (takenNotice(holder.id)) {
      ctx.notify(
        holder.id,
        'Kimlik bilgilerinizle kayıt denendi',
        'Kimlik bilgilerinizle yeni bir Yolla hesabı açılmak istendi ve engellendi. Bu siz değilseniz bize bildirin.',
      );
    }
    throw new HttpError(409, IDENTITY_TAKEN);
  }

  async function checkRegistry(person: Person, keys: IdentityKeys) {
    if (ctx.registry.live && !registryPerId(keys.fingerprint)) {
      throw new HttpError(429, 'Çok fazla kimlik sorgusu yapıldı. Lütfen daha sonra yeniden deneyin.');
    }
    return queryRegistry(ctx.registry, person);
  }

  /** Doğrulanmayan kayıtların belgeleri süresiz tutulmaz. */
  async function purgeUnverified() {
    const stale = db.users.filter(
      (u) => !u.verified && !u.deletedAt && u.identity && Date.parse(u.identity.submittedAt) < Date.now() - UNVERIFIED_MS,
    );
    if (!stale.length) return;
    db.users = db.users.filter((u) => !stale.includes(u));
    db.notifications = db.notifications.filter((n) => !stale.some((u) => u.id === n.userId));
    await Promise.all(stale.map((u) => removePhotos(u.identity, ctx.blobs)));
  }

  on('POST', '/api/auth/register', 'none', async ({ body, ip }) => {
    const address = newEmail(body.email);
    const password = str(body.password, 'password', 128, 10);
    const phone = phoneNumber(body.phone);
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
    let u = mailboxAccount(address);
    if (u?.verified) {
      // Aynı yanıt döner; durum yalnızca adresin sahibine bildirilir.
      send(u.email, 'Yolla hesabınız zaten var', 'Bu adresle kayıt denendi. Parolanızı unuttuysanız giriş ekranından sıfırlayın.');
      return {};
    }
    limitIdentity(`ip:${ip}`);
    const keys = identityKeys(ctx.vault, parsed.person);
    refuseTaken(keys);
    const registry = await checkRegistry(parsed.person, keys);
    const identity = await storeIdentity(parsed, registry, ctx);
    // Beklemeler sırasında durum değişmiş olabilir; denetim ile yazım arasında bekleme yok.
    u = mailboxAccount(address);
    const previous = u?.identity;
    if (u?.verified) {
      await removePhotos(identity, ctx.blobs);
      return {};
    }
    if (ctx.identityHolder(keys)) {
      await removePhotos(identity, ctx.blobs);
      refuseTaken(keys);
      throw new HttpError(409, IDENTITY_TAKEN);
    }
    if (u) Object.assign(u, { email: address, name, phone, roles, passwordHash, identity });
    else {
      u = { id: randomUUID(), email: address, name, phone, roles, passwordHash, verified: false, createdAt: new Date().toISOString(), identity };
      db.users.push(u);
    }
    log(u.id, 'register', u.id);
    // Parola ile kod birlikte yazılır: araya aynı adresle başka bir kayıt giremez.
    const issued = issueCode(address, 'Yolla doğrulama kodu');
    u.code = issued.stored;
    await removePhotos(previous, ctx.blobs);
    return issued.response;
  }, { maxBody: IDENTITY_BODY });

  on('POST', '/api/auth/verify', 'none', async ({ body }) => {
    const u = db.users.find((x) => x.email === email(body.email));
    const code = str(body.code, 'code', 6, 6);
    if (!u) throw badCode();
    const pending = u.code;
    const hash = u.passwordHash;
    const codeOk = useCode(pending, code);
    // Parola da istenir: başkasının yeniden kaydettiği parola, e-posta sahibince onaylanamaz.
    const passwordOk = await verifyPassword(str(body.password, 'password', 128), hash);
    // Parola işlenirken kod kullanılmış, hesap yeniden kaydedilmiş veya silinmiş olabilir.
    if (!codeOk || !passwordOk || u.code !== pending || u.passwordHash !== hash || !db.users.includes(u)) throw badCode();
    // Aynı kimlikle iki doğrulanmamış kayıt varsa önce doğrulayan hesabı alır; diğeri
    // hesap açılmadan silinir. Denetim ile verified = true arasında bekleme yok.
    if (!u.verified && u.identity && ctx.identityHolder(u.identity, u.id)) {
      db.users = db.users.filter((x) => x !== u);
      db.notifications = db.notifications.filter((n) => n.userId !== u.id);
      log(null, 'register.identity_taken', u.id);
      await removePhotos(u.identity, ctx.blobs);
      throw new HttpError(409, IDENTITY_TAKEN);
    }
    if (!u.verified && db.users.some((x) => x !== u && x.verified && emailKey(x.email) === emailKey(u.email))) {
      throw new HttpError(409, 'Bu e-posta adresiyle zaten bir hesap var. Giriş yapın veya parolanızı sıfırlayın.');
    }
    u.verified = true;
    delete u.code;
    if (config.adminEmail && u.email === config.adminEmail && !u.roles.includes('admin')) u.roles.push('admin');
    log(u.id, 'verify', u.id);
    return publicUser(u);
  });

  on('POST', '/api/auth/login', 'none', async ({ body }) => {
    const u = db.users.find((x) => x.email === email(body.email));
    const password = str(body.password, 'password', 128);
    const hash = u?.passwordHash;
    const passwordOk = await verifyPassword(password, hash || (await decoy));
    // Parola işlenirken sıfırlanmış veya hesap silinmişse eski parolayla oturum açılmaz.
    if (!u || !passwordOk || !u.verified || u.passwordHash !== hash) {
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
    const passwordHash = await hashPassword(password);
    if (u.deletedAt) throw badCode();
    u.passwordHash = passwordHash;
    db.sessions = db.sessions.filter((s) => s.userId !== u.id);
    log(u.id, 'password.reset', u.id);
    return { ok: true };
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
    async ({ body, user, ip }) => {
      const u = user!;
      const replaceable = () => u.identity?.status !== 'approved' || publicUser(u).licenseExpired;
      if (!replaceable()) throw new HttpError(409, 'Kimliğiniz zaten onaylı');
      const parsed = parseIdentity(body.identity, u.roles);
      limitIdentity(`ip:${ip}`, `user:${u.id}`);
      const keys = identityKeys(ctx.vault, parsed.person);
      // Kendi hesabında yeniden başvuru serbesttir.
      refuseTaken(keys, u.id);
      const registry = await checkRegistry(parsed.person, keys);
      // Yeniden başvuru da (ör. süresi dolan sürücü belgesi) yönetici onayına düşer.
      const identity = await storeIdentity(parsed, registry, ctx);
      if (u.deletedAt || u.suspended) {
        await removePhotos(identity, ctx.blobs);
        throw new HttpError(403, 'Hesap kapalı');
      }
      if (!replaceable()) {
        await removePhotos(identity, ctx.blobs);
        throw new HttpError(409, 'Kimliğiniz zaten onaylı');
      }
      if (ctx.identityHolder(keys, u.id)) {
        await removePhotos(identity, ctx.blobs);
        refuseTaken(keys, u.id);
        throw new HttpError(409, IDENTITY_TAKEN);
      }
      const previous = u.identity;
      u.identity = identity;
      u.name = `${parsed.person.firstName} ${parsed.person.lastName}`;
      // Teklif geçmişi olan hesabın eski belgeleri olası inceleme için silinmez.
      if (!ctx.hasOffers(u.id)) await removePhotos(previous, ctx.blobs);
      log(u.id, 'identity.submit', u.id);
      return publicUser(u);
    },
    { maxBody: IDENTITY_BODY },
  );

  /**
   * Gönderici hesabının sürücü başvurusu. Onaylı kimlik yerinde kalır (gönderici işlemleri sürer);
   * başvuru yönetici onayına düşer ve yalnızca aynı T.C. kimlik numarasıyla yapılabilir.
   */
  on(
    'POST',
    '/api/driver-application',
    'sender',
    async ({ body, user, ip }) => {
      const u = user!;
      const check = () => {
        if (u.deletedAt || u.suspended) throw new HttpError(403, 'Hesap kapalı');
        if (u.roles.includes('driver')) throw new HttpError(409, 'Hesabınız zaten sürücü hesabı');
        if (u.identity?.status !== 'approved') throw new HttpError(409, 'Önce kimlik doğrulamanız onaylanmalı');
        if (u.driverApplication?.status === 'pending') throw new HttpError(409, 'Sürücü başvurunuz zaten inceleniyor');
      };
      check();
      const parsed = parseIdentity(body.identity, ['driver']);
      limitIdentity(`ip:${ip}`, `user:${u.id}`);
      const keys = identityKeys(ctx.vault, parsed.person);
      const samePerson = () => {
        if (keys.fingerprint !== u.identity!.fingerprint) {
          throw new HttpError(409, 'T.C. kimlik numarası onaylı kimliğinizle aynı olmalı');
        }
      };
      samePerson();
      refuseTaken(keys, u.id);
      const registry = await checkRegistry(parsed.person, keys);
      const identity = await storeIdentity(parsed, registry, ctx);
      try {
        // Beklemeler sırasında durum değişmiş olabilir; denetim ile yazım arasında bekleme yok.
        check();
        samePerson();
        refuseTaken(keys, u.id);
      } catch (e) {
        await removePhotos(identity, ctx.blobs);
        throw e;
      }
      const previous = u.driverApplication;
      u.driverApplication = identity;
      log(u.id, 'driver.apply', u.id);
      ctx.notifyAdmins('Yeni sürücü başvurusu', 'Kimlik onayı bölümünde inceleme bekliyor.', `driver:${u.id}`);
      await removePhotos(previous, ctx.blobs);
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
}
