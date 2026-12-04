import { createServer, type IncomingMessage, type Server } from 'node:http';
import { Binary, createContext, type Body, type Deps, type Handler, type Register, type RouteOptions } from './context.ts';
import { adminRoutes } from './routes/admin.ts';
import { authRoutes } from './routes/auth.ts';
import { listingRoutes } from './routes/listings.ts';
import { offerRoutes } from './routes/offers.ts';
import { roadRoutes } from './routes/roads.ts';
import { rateLimiter, sha256 } from './security.ts';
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

export function createApp(deps: Deps): Server {
  const ctx = createContext(deps);
  const { db, store, config } = ctx;
  const authLimit = rateLimiter(20, 15 * 60_000);
  const generalLimit = rateLimiter(300, 60_000);
  const routes: Route[] = [];

  const on: Register = (method, path, auth, handler, options) =>
    void routes.push({ method, auth, handler, ...options, pattern: new RegExp(`^${path.replace(/:id/g, '([\\w-]+)')}$`) });

  listingRoutes(on, ctx);
  authRoutes(on, ctx);
  offerRoutes(on, ctx);
  adminRoutes(on, ctx);
  roadRoutes(on, ctx);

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
      const sensitive = path.startsWith('/api/auth/') || path === '/api/account/delete';
      if (sensitive && path !== '/api/auth/logout' && !authLimit(ip)) {
        throw new HttpError(429, 'Çok fazla deneme, daha sonra tekrar deneyin');
      }
      const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? null;
      const user = sessionUser(token);
      if (route.auth !== 'none') {
        if (!user) throw new HttpError(401, 'Oturum gerekli');
        if (route.auth !== 'user' && !user.roles.includes(route.auth)) throw new HttpError(403, 'Yetki yok');
      }
      const body = req.method === 'POST' ? await readJson(req, route.maxBody ?? DEFAULT_BODY) : {};
      mutated = req.method === 'POST';
      result = await route.handler({ body, params, query, user, token });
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
    send(status, result);
  });
}

async function readJson(req: IncomingMessage, limit: number): Promise<Body> {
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
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) return parsed as Body;
  } catch {
    // aşağıdaki hataya düşer
  }
  throw new HttpError(400, 'Geçersiz JSON');
}
