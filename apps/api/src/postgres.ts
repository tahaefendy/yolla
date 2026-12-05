/**
 * PostgreSQL kalıcılığı. Veri açılışta belleğe okunur; her kayıtta yalnızca
 * değişen satırlar tek işlemde yazılır. Bu yüzden aynı veritabanına TEK API
 * süreci bağlanmalıdır (tek VPS hedefi). Birden çok süreç gerekirse bu katman
 * sorgu tabanlı bir depoyla değiştirilmelidir.
 */
import { readdir, readFile } from 'node:fs/promises';
import type { Data, Offer, Store } from './store.ts';

export interface Queryable {
  query(text: string, params?: unknown[]): Promise<{ rows: any[] }>;
}

export interface Sql extends Queryable {
  transaction(work: (q: Queryable) => Promise<void>): Promise<void>;
  /** Parametresiz, birden çok deyimli betik çalıştırır. */
  script(text: string): Promise<void>;
}

type Row = Record<string, unknown>;
interface Table {
  name: string;
  keys: string[];
  rows(d: Data): Row[];
}

const time = (ms: number | undefined) => (ms === undefined ? null : new Date(ms).toISOString());
const json = (v: unknown) => JSON.stringify(v);

/** Sıra yabancı anahtarlara göredir: yazma baştan, silme sondan. */
const TABLES: Table[] = [
  {
    name: 'users',
    keys: ['id'],
    rows: (d) =>
      d.users.map((u) => ({
        id: u.id,
        email: u.email,
        name: u.name,
        phone: u.phone,
        roles: [...u.roles],
        password_hash: u.passwordHash,
        verified: u.verified,
        created_at: u.createdAt ?? null,
        suspended: Boolean(u.suspended),
        deleted_at: u.deletedAt ?? null,
        identity: u.identity ? json(u.identity) : null,
        push_tokens: [...(u.pushTokens ?? [])],
        vehicle: u.vehicle ? json(u.vehicle) : null,
        avatar_id: u.avatarId ?? null,
        driver_application: u.driverApplication ? json(u.driverApplication) : null,
        code_hash: u.code?.hash ?? null,
        code_expires: time(u.code?.expiresAt),
        code_attempts: u.code?.attempts ?? null,
        reset_hash: u.reset?.hash ?? null,
        reset_expires: time(u.reset?.expiresAt),
        reset_attempts: u.reset?.attempts ?? null,
      })),
  },
  {
    name: 'sessions',
    keys: ['token_hash'],
    rows: (d) => d.sessions.map((s) => ({ token_hash: s.tokenHash, user_id: s.userId, expires_at: time(s.expiresAt) })),
  },
  {
    name: 'payments',
    keys: ['id'],
    rows: (d) =>
      d.payments.map((p) => ({
        id: p.id,
        user_id: p.userId,
        amount: p.amount,
        provider: p.provider,
        status: p.status,
        token: p.token ?? null,
        created_at: p.createdAt,
        completed_at: p.completedAt ?? null,
      })),
  },
  {
    name: 'withdrawals',
    keys: ['id'],
    rows: (d) =>
      d.withdrawals.map((w) => ({
        id: w.id,
        user_id: w.userId,
        amount: w.amount,
        iban_sealed: w.ibanSealed,
        iban_last4: w.ibanLast4,
        status: w.status,
        created_at: w.createdAt,
        review: w.review ? json(w.review) : null,
        paid: w.paid ? json(w.paid) : null,
      })),
  },
  {
    // Satırlar yalnızca eklenir; veritabanındaki tetikleyici güncellemeyi ve silmeyi reddeder.
    name: 'ledger',
    keys: ['id'],
    rows: (d) =>
      d.ledger.map((e) => ({
        id: e.id,
        user_id: e.userId,
        amount: e.amount,
        kind: e.kind,
        ref: e.ref,
        note: e.note ?? null,
        by_id: e.byId ?? null,
        at: e.at,
      })),
  },
  {
    name: 'trips',
    keys: ['id'],
    rows: (d) =>
      d.trips.map((t) => ({
        id: t.id,
        driver_id: t.driverId,
        origin: json(t.origin),
        destination: json(t.destination),
        stops: json(t.stops),
        depart_at: t.departAt,
        capacity_kg: t.capacityKg,
        capacity_liters: t.capacityLiters,
        max_detour_km: t.maxDetourKm,
        status: t.status,
      })),
  },
  {
    name: 'shipments',
    keys: ['id'],
    rows: (d) =>
      d.shipments.map((s) => ({
        id: s.id,
        sender_id: s.senderId,
        pickup: json(s.pickup),
        dropoff: json(s.dropoff),
        pickup_from: s.pickupFrom,
        pickup_to: s.pickupTo,
        deliver_by: s.deliverBy,
        weight_kg: s.weightKg,
        volume_liters: s.volumeLiters,
        description: s.description,
        prohibited_declaration: s.prohibitedDeclaration,
        status: s.status,
        photo_id: s.photoId ?? null,
        fee: s.fee ? json(s.fee) : null,
      })),
  },
  {
    name: 'offers',
    keys: ['id'],
    rows: (d) => {
      // Kabulü bırakan satırlar önce yazılır; aksi halde tekil kabul dizini geçici olarak çakışabilir.
      const holds = (o: Offer) => Number(o.status === 'accepted' || o.status === 'delivered');
      return [...d.offers]
        .sort((a, b) => holds(a) - holds(b))
        .map((o) => ({
          id: o.id,
          trip_id: o.tripId,
          shipment_id: o.shipmentId,
          match: json(o.match),
          initiator: o.initiator ?? null,
          status: o.status,
          driver_accepted_at: o.driverAcceptedAt ?? null,
          delivery_code: o.delivery?.code ?? null,
          delivery_attempts: o.delivery?.attempts ?? null,
          delivered_at: o.delivery?.deliveredAt ?? null,
          picked_up_at: o.pickedUpAt ?? null,
          proofs: o.proofs ? json(o.proofs) : null,
          escrow: o.escrow ? json(o.escrow) : null,
          late_cancel_at: o.lateCancelAt ?? null,
          tracking: o.tracking ? json(o.tracking) : null,
          share_link: o.shareLink ? json(o.shareLink) : null,
          created_at: o.createdAt,
        }));
    },
  },
  {
    name: 'ratings',
    keys: ['id'],
    rows: (d) =>
      d.ratings.map((r) => ({
        id: r.id,
        offer_id: r.offerId,
        by_id: r.byId,
        for_id: r.forId,
        for_role: r.forRole,
        score: r.score,
        comment: r.comment ?? null,
        created_at: r.createdAt,
        hidden: r.hidden ? json(r.hidden) : null,
      })),
  },
  {
    name: 'notifications',
    keys: ['id'],
    rows: (d) =>
      d.notifications.map((n) => ({
        id: n.id,
        user_id: n.userId,
        title: n.title,
        text: n.text,
        at: n.at,
        ref: n.ref ?? null,
        read_at: n.readAt ?? null,
      })),
  },
  {
    name: 'alarms',
    keys: ['id'],
    rows: (d) =>
      d.alarms.map((a) => ({
        id: a.id,
        user_id: a.userId,
        kind: a.kind,
        from_point: json(a.from),
        to_point: json(a.to),
        max_detour_km: a.maxDetourKm,
        notified: json(a.notified),
        created_at: a.createdAt,
      })),
  },
  {
    name: 'complaints',
    keys: ['id'],
    rows: (d) =>
      d.complaints.map((c) => ({
        id: c.id,
        by_id: c.byId,
        offer_id: c.offerId,
        text: c.text,
        created_at: c.createdAt,
        resolution_note: c.resolution?.note ?? null,
        resolved_by: c.resolution?.byId ?? null,
        resolved_at: c.resolution?.at ?? null,
      })),
  },
  {
    name: 'blocks',
    keys: ['by_id', 'blocked_id'],
    rows: (d) => d.blocks.map((b) => ({ by_id: b.byId, blocked_id: b.blockedId })),
  },
  {
    name: 'preregistrations',
    keys: ['email', 'role'],
    rows: (d) => d.preregistrations.map((p) => ({ email: p.email, role: p.role, city: p.city, consent_at: p.consentAt })),
  },
  {
    name: 'account_deletions',
    keys: ['id'],
    rows: (d) =>
      d.deletions.map((r) => ({
        id: r.id,
        user_id: r.userId,
        status: r.status,
        reason: r.reason ?? null,
        created_at: r.createdAt,
        closed_at: r.closedAt ?? null,
        review: r.review ? json(r.review) : null,
      })),
  },
  {
    name: 'audit_log',
    keys: ['id'],
    rows: (d) =>
      d.audit.map((a) => ({ id: a.id, at: a.at, user_id: a.userId, action: a.action, target: a.target, note: a.note ?? null })),
  },
];

type Snapshot = Map<string, { row: Row; text: string }>;

function snapshot(table: Table, data: Data): Snapshot {
  return new Map(table.rows(data).map((row) => [json(table.keys.map((k) => row[k])), { row, text: json(row) }]));
}

function upsert(table: Table, row: Row) {
  const cols = Object.keys(row);
  const rest = cols.filter((c) => !table.keys.includes(c));
  const action = rest.length ? `DO UPDATE SET ${rest.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}` : 'DO NOTHING';
  return {
    text: `INSERT INTO ${table.name} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})
           ON CONFLICT (${table.keys.join(', ')}) ${action}`,
    params: cols.map((c) => row[c]),
  };
}

const iso = (v: Date | string) => new Date(v).toISOString();
const ms = (v: Date | string) => new Date(v).getTime();

async function load(sql: Queryable): Promise<Data> {
  const all = async (text: string) => (await sql.query(text)).rows;
  return {
    users: (await all('SELECT * FROM users')).map((r) => ({
      id: r.id,
      email: r.email,
      name: r.name,
      phone: r.phone,
      roles: r.roles,
      passwordHash: r.password_hash,
      verified: r.verified,
      ...(r.created_at ? { createdAt: iso(r.created_at) } : {}),
      ...(r.suspended ? { suspended: true } : {}),
      ...(r.deleted_at ? { deletedAt: iso(r.deleted_at) } : {}),
      ...(r.identity ? { identity: r.identity } : {}),
      ...(r.push_tokens.length ? { pushTokens: r.push_tokens } : {}),
      ...(r.vehicle ? { vehicle: r.vehicle } : {}),
      ...(r.avatar_id ? { avatarId: r.avatar_id } : {}),
      ...(r.driver_application ? { driverApplication: r.driver_application } : {}),
      ...(r.code_hash ? { code: { hash: r.code_hash, expiresAt: ms(r.code_expires), attempts: r.code_attempts } } : {}),
      ...(r.reset_hash
        ? { reset: { hash: r.reset_hash, expiresAt: ms(r.reset_expires), attempts: r.reset_attempts } }
        : {}),
    })),
    sessions: (await all('SELECT * FROM sessions')).map((r) => ({
      tokenHash: r.token_hash,
      userId: r.user_id,
      expiresAt: ms(r.expires_at),
    })),
    trips: (await all('SELECT * FROM trips ORDER BY depart_at')).map((r) => ({
      id: r.id,
      driverId: r.driver_id,
      origin: r.origin,
      destination: r.destination,
      stops: r.stops,
      departAt: iso(r.depart_at),
      capacityKg: r.capacity_kg,
      capacityLiters: r.capacity_liters,
      maxDetourKm: r.max_detour_km,
      status: r.status,
    })),
    shipments: (await all('SELECT * FROM shipments ORDER BY pickup_from')).map((r) => ({
      id: r.id,
      senderId: r.sender_id,
      pickup: r.pickup,
      dropoff: r.dropoff,
      pickupFrom: iso(r.pickup_from),
      pickupTo: iso(r.pickup_to),
      deliverBy: iso(r.deliver_by),
      weightKg: r.weight_kg,
      volumeLiters: r.volume_liters,
      description: r.description,
      prohibitedDeclaration: r.prohibited_declaration,
      status: r.status,
      ...(r.photo_id ? { photoId: r.photo_id } : {}),
      ...(r.fee ? { fee: r.fee } : {}),
    })),
    offers: (await all('SELECT * FROM offers ORDER BY created_at')).map((r) => ({
      id: r.id,
      tripId: r.trip_id,
      shipmentId: r.shipment_id,
      match: r.match,
      ...(r.initiator ? { initiator: r.initiator } : {}),
      status: r.status,
      createdAt: iso(r.created_at),
      ...(r.driver_accepted_at ? { driverAcceptedAt: iso(r.driver_accepted_at) } : {}),
      ...(r.picked_up_at ? { pickedUpAt: iso(r.picked_up_at) } : {}),
      ...(r.proofs ? { proofs: r.proofs } : {}),
      ...(r.escrow ? { escrow: r.escrow } : {}),
      ...(r.late_cancel_at ? { lateCancelAt: iso(r.late_cancel_at) } : {}),
      ...(r.tracking ? { tracking: r.tracking } : {}),
      ...(r.share_link ? { shareLink: r.share_link } : {}),
      // Boş kod da geçerli kayıttır (yöneticinin teslim işaretlemesi); yalnızca NULL "teslim yok" demek.
      ...(r.delivery_code !== null
        ? {
            delivery: {
              code: r.delivery_code,
              attempts: r.delivery_attempts,
              ...(r.delivered_at ? { deliveredAt: iso(r.delivered_at) } : {}),
            },
          }
        : {}),
    })),
    ratings: (await all('SELECT * FROM ratings ORDER BY created_at, id')).map((r) => ({
      id: r.id,
      offerId: r.offer_id,
      byId: r.by_id,
      forId: r.for_id,
      forRole: r.for_role,
      score: r.score,
      ...(r.comment ? { comment: r.comment } : {}),
      createdAt: iso(r.created_at),
      ...(r.hidden ? { hidden: r.hidden } : {}),
    })),
    notifications: (await all('SELECT * FROM notifications ORDER BY seq')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      text: r.text,
      at: iso(r.at),
      ...(r.ref ? { ref: r.ref } : {}),
      ...(r.read_at ? { readAt: iso(r.read_at) } : {}),
    })),
    alarms: (await all('SELECT * FROM alarms ORDER BY created_at, id')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      kind: r.kind,
      from: r.from_point,
      to: r.to_point,
      maxDetourKm: r.max_detour_km,
      notified: r.notified,
      createdAt: iso(r.created_at),
    })),
    complaints: (await all('SELECT * FROM complaints ORDER BY created_at')).map((r) => ({
      id: r.id,
      byId: r.by_id,
      offerId: r.offer_id,
      text: r.text,
      createdAt: iso(r.created_at),
      ...(r.resolved_at
        ? { resolution: { note: r.resolution_note, byId: r.resolved_by, at: iso(r.resolved_at) } }
        : {}),
    })),
    blocks: (await all('SELECT * FROM blocks')).map((r) => ({ byId: r.by_id, blockedId: r.blocked_id })),
    preregistrations: (await all('SELECT * FROM preregistrations ORDER BY consent_at')).map((r) => ({
      email: r.email,
      role: r.role,
      city: r.city,
      consentAt: iso(r.consent_at),
    })),
    deletions: (await all('SELECT * FROM account_deletions ORDER BY created_at, id')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      status: r.status,
      ...(r.reason ? { reason: r.reason } : {}),
      createdAt: iso(r.created_at),
      ...(r.closed_at ? { closedAt: iso(r.closed_at) } : {}),
      ...(r.review ? { review: r.review } : {}),
    })),
    audit: (await all('SELECT * FROM audit_log ORDER BY seq')).map((r) => ({
      id: r.id,
      at: iso(r.at),
      userId: r.user_id,
      action: r.action,
      target: r.target,
      ...(r.note ? { note: r.note } : {}),
    })),
    ledger: (await all('SELECT * FROM ledger ORDER BY seq')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      amount: r.amount,
      kind: r.kind,
      ref: r.ref,
      ...(r.note ? { note: r.note } : {}),
      ...(r.by_id ? { byId: r.by_id } : {}),
      at: iso(r.at),
    })),
    payments: (await all('SELECT * FROM payments ORDER BY created_at, id')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      amount: r.amount,
      provider: r.provider,
      status: r.status,
      ...(r.token ? { token: r.token } : {}),
      createdAt: iso(r.created_at),
      ...(r.completed_at ? { completedAt: iso(r.completed_at) } : {}),
    })),
    withdrawals: (await all('SELECT * FROM withdrawals ORDER BY created_at, id')).map((r) => ({
      id: r.id,
      userId: r.user_id,
      amount: r.amount,
      ibanSealed: r.iban_sealed,
      ibanLast4: r.iban_last4,
      status: r.status,
      createdAt: iso(r.created_at),
      ...(r.review ? { review: r.review } : {}),
      ...(r.paid ? { paid: r.paid } : {}),
    })),
  };
}

export async function createPostgresStore(sql: Sql): Promise<Store> {
  const { rows } = await sql.query("SELECT to_regclass('public.users') IS NOT NULL AS ready");
  if (!rows[0].ready) {
    const schema = await readFile(new URL('../../../db/schema.sql', import.meta.url), 'utf8');
    await sql.script(`BEGIN;\n${schema}\nCOMMIT;`);
  }
  await sql.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS identity jsonb');
  // Geçişler her açılışta sırayla uygulanır; her biri tekrar çalıştırılabilir yazılmıştır.
  const dir = new URL('../../../db/migrations/', import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
    await sql.script(`BEGIN;\n${await readFile(new URL(file, dir), 'utf8')}\nCOMMIT;`);
  }
  const data = await load(sql);
  let persisted = TABLES.map((t) => snapshot(t, data));
  let queue: Promise<void> = Promise.resolve();

  async function flush() {
    // Anlık görüntü eşzamanlı alınır: yazım sürerken gelen değişiklikler sonraki tura kalır.
    const next = TABLES.map((t) => snapshot(t, data));
    const writes: { text: string; params: unknown[] }[] = [];
    TABLES.forEach((table, i) => {
      for (const [key, { row, text }] of next[i]!) {
        if (persisted[i]!.get(key)?.text !== text) writes.push(upsert(table, row));
      }
    });
    const deletes: typeof writes = [];
    for (let i = TABLES.length - 1; i >= 0; i--) {
      const table = TABLES[i]!;
      for (const [key, { row }] of persisted[i]!) {
        if (next[i]!.has(key)) continue;
        deletes.push({
          text: `DELETE FROM ${table.name} WHERE ${table.keys.map((k, n) => `${k} = $${n + 1}`).join(' AND ')}`,
          params: table.keys.map((k) => row[k]),
        });
      }
    }
    // Silmeler önce: yeniden eklenen tekil değerler (ör. e-posta ile ön kayıt) çakışmaz.
    const statements = [...deletes, ...writes];
    if (statements.length === 0) return;
    await sql.transaction(async (q) => {
      for (const s of statements) await q.query(s.text, s.params);
    });
    persisted = next;
  }

  return {
    data,
    save() {
      // Önceki yazım başarısız olsa da sıradaki dener; fark yeniden hesaplanır.
      queue = queue.catch(() => {}).then(flush);
      return queue;
    },
  };
}

/** Üretim bağlantısı. İkinci bir API sürecinin aynı veritabanına yazmasını engeller. */
export async function connectPostgres(url: string): Promise<Sql> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  pool.on('error', (e) => console.error('PostgreSQL bağlantı hatası', e));
  const lock = await pool.connect();
  const { rows } = await lock.query('SELECT pg_try_advisory_lock(792001) AS ok');
  if (!rows[0].ok) throw new Error('Bu veritabanına bağlı başka bir API süreci var.');
  // Kilit bağlantısı koparsa süreç durur; yeniden başlarken kilidi tekrar alır.
  lock.on('error', (e) => {
    console.error('Veritabanı kilidi kayboldu', e);
    process.exit(1);
  });
  return {
    query: (text, params) => pool.query(text, params),
    script: async (text) => void (await pool.query(text)),
    async transaction(work) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        await work(client);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
