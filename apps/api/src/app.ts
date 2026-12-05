import { createHash } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { Binary, createContext, type Body, type Deps, type Handler, type Register, type RouteOptions } from './context.ts';
import { accountRoutes } from './routes/account.ts';
import { adminRoutes } from './routes/admin.ts';
import { adminFinanceRoutes } from './routes/admin-finance.ts';
import { authRoutes } from './routes/auth.ts';
import { listingRoutes } from './routes/listings.ts';
import { offerRoutes } from './routes/offers.ts';
import { roadRoutes } from './routes/roads.ts';
import { socialRoutes } from './routes/social.ts';
import { suggestionRoutes } from './routes/suggestions.ts';
import { trackingRoutes } from './routes/tracking.ts';
import { walletRoutes } from './routes/wallet.ts';
import { rateLimiter, repeatGuard, sha256 } from './security.ts';
import type { Role } from './store.ts';
import { HttpError } from './validate.ts';

export type { Config, Deps } from './context.ts';

interface Route extends RouteOptions {
  method: string;
  pattern: RegExp;
  auth: 'none' | 'user' | Role;
  handler: Handler;
}

const DEFAULT_BODY = 32_768;
const NOT_DRIVER = 'Önce sürücü başvurusunda bulunmalısınız';
const REPEAT_WINDOWS = { successMs: 1_000, failureMs: 300 };
const REPEATED = 'Aynı istek zaten işleniyor veya az önce işlendi. Birkaç saniye içinde sonucu kontrol edin.';

export function createApp(deps: Deps): Server {
  // Sahte ödeme sağlayıcısı bedava bakiye üretir: yayın modunda hiçbir koşulda açılmaz.
  if (deps.payments && !deps.payments.live && !deps.config.devMode) {
    throw new Error('Test ödeme sağlayıcısı yalnızca DEV_MODE=true iken kullanılabilir');
  }
  const ctx = createContext(deps);
  const { db, store, config } = ctx;
  const authLimit = rateLimiter(20, 15 * 60_000);
  const generalLimit = rateLimiter(300, 60_000);
  const claim = deps.repeatGuard === false ? null : repeatGuard(deps.repeatGuard ?? REPEAT_WINDOWS);
  const routes: Route[] = [];

  const on: Register = (method, path, auth, handler, options) =>
    void routes.push({ method, auth, handler, ...options, pattern: new RegExp(`^${path.replace(/:id/g, '([\\w-]+)')}$`) });

  listingRoutes(on, ctx);
  authRoutes(on, ctx);
  offerRoutes(on, ctx);
  adminRoutes(on, ctx);
  adminFinanceRoutes(on, ctx);
  walletRoutes(on, ctx);
  roadRoutes(on, ctx);
  suggestionRoutes(on, ctx);
  socialRoutes(on, ctx);
  trackingRoutes(on, ctx);
  accountRoutes(on, ctx);

  const sessionUser = (token: string | null) => {
    if (!token) return null;
    const s = db.sessions.find((x) => x.tokenHash === sha256(token) && x.expiresAt > Date.now());
    const u = s && ctx.userById(s.userId);
    return u && !u.suspended && !u.deletedAt ? u : null;
  };

  const clientIp = (req: IncomingMessage) => {
    // Vekilin eklediği son değer alınır; öncekileri istemci uydurabilir.
    const forwarded = config.trustProxy ? String(req.headers['x-forwarded-for'] ?? '').split(',').pop()!.trim() : '';
    return forwarded || (req.socket.remoteAddress ?? '?');
  };

  return createServer(async (req, res) => {
    const send = (status: number, payload: unknown) => {
      const binary = payload instanceof Binary;
      res.writeHead(status, {
        'content-type': binary ? payload.type : 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
        'referrer-policy': 'no-referrer',
      });
      res.end(binary ? payload.bytes : JSON.stringify(payload));
    };
    let mutated = false;
    let release: ((ok: boolean) => void) | undefined;
    let status = 200;
    let result: unknown;
    try {
      const { pathname: path, searchParams: query } = new URL(req.url ?? '/', 'http://localhost');
      const ip = clientIp(req);
      if (!generalLimit(ip)) throw new HttpError(429, 'Çok fazla istek');
      let params: string[] = [];
      const route = routes.find((r) => {
        const m = r.method === req.method && r.pattern.exec(path);
        if (m) params = m.slice(1);
        return Boolean(m);
      });
      if (!route) throw new HttpError(404, 'Bulunamadı');
      const logout = path === '/api/auth/logout';
      const limited = (path.startsWith('/api/auth/') && !logout) || path === '/api/account/deletion';
      if (limited && !authLimit(ip)) {
        throw new HttpError(429, 'Çok fazla deneme, daha sonra tekrar deneyin');
      }
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
      const authorize = () => {
        const user = sessionUser(token);
        if (route.auth !== 'none') {
          if (!user) throw new HttpError(401, 'Oturum gerekli');
          if (route.auth !== 'user' && !user.roles.includes(route.auth)) {
            throw new HttpError(403, route.auth === 'driver' ? NOT_DRIVER : 'Yetki yok');
          }
        }
        return user;
      };
      let user = authorize();
      let body: Body = {};
      if (req.method === 'POST') {
        const read = await readJson(req, route.maxBody ?? DEFAULT_BODY);
        body = read.body;
        // Gövde okunurken oturum kapanmış, hesap askıya alınmış veya rol kaldırılmış olabilir.
        user = authorize();
        if (!route.readOnly) {
          if (claim) {
            // Oturumlu istekte hesap (çıkışta oturum), girişsizde adres. Parola, kod ve
            // jeton içerebildiği için anahtarın tamamı özettir.
            const who = route.auth === 'none' || !user ? `ip:${ip}` : logout ? `session:${sha256(token!)}` : `user:${user.id}`;
            const key = createHash('sha256').update(`${who}\n${path}\n`).update(read.raw).digest('base64');
            release = claim(key) ?? undefined;
            if (!release) {
              // Kopya hiç işlenmez: parola/kod denemesi sayılmaz. Genel sınır yine sayar.
              if (limited) authLimit.refund(ip);
              throw new HttpError(409, REPEATED);
            }
          }
          mutated = true;
        }
      }
      result = await route.handler({ body, params, query, user, token, ip });
    } catch (e) {
      if (e instanceof HttpError) {
        status = e.status;
        result = { error: e.message };
      } else {
        console.error(e);
        status = 500;
        result = { error: 'Sunucu hatası' };
      }
    }
    // Hatalı isteklerde de kaydedilir: deneme sayaçları kaybolmamalı.
    if (mutated) {
      try {
        await store.save();
      } catch (e) {
        console.error('Kayıt yazılamadı', e);
        status = 500;
        result = { error: 'Sunucu hatası' };
      }
    }
    release?.(status < 400);
    send(status, result);
  });
}

async function readJson(req: IncomingMessage, limit: number): Promise<{ body: Body; raw: Buffer }> {
  // JSON zorunluluğu, tarayıcıdan siteler arası form gönderimini engeller.
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'application/json bekleniyor');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'İstek çok büyük');
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks);
  try {
    const parsed: unknown = JSON.parse(raw.toString('utf8') || '{}');
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return { body: parsed as Body, raw };
  } catch {
    // aşağıdaki hataya düşer
  }
  throw new HttpError(400, 'Geçersiz JSON');
}
