/** Uygulama içi bildirimler, güzergâh alarmları ve sürücünün araç profili. */
import { randomUUID } from 'node:crypto';
import { VEHICLE_TYPES, type VehicleType } from '@yolla/core';
import type { Context, Register } from '../context.ts';
import type { Alarm, User } from '../store.ts';
import { HttpError, num, point, str } from '../validate.ts';

const MAX_ALARMS = 5;

export function socialRoutes(on: Register, ctx: Context) {
  const { db, log, used } = ctx;

  const notifications = (u: User) => {
    const mine = db.notifications.filter((n) => n.userId === u.id);
    return {
      unread: mine.filter((n) => !n.readAt).length,
      items: mine.reverse().map(({ id, title, text, at, readAt }) => ({ id, title, text, at, read: Boolean(readAt) })),
    };
  };

  on('GET', '/api/notifications', 'user', ({ user }) => notifications(user!));

  /** id verilmezse hepsi okunmuş sayılır. Başkasının bildirimi değişmez. */
  on('POST', '/api/notifications/read', 'user', ({ body, user }) => {
    const id = body.id === undefined ? undefined : str(body.id, 'id', 64);
    const at = new Date().toISOString();
    for (const n of db.notifications) if (n.userId === user!.id && !n.readAt && (!id || n.id === id)) n.readAt = at;
    return notifications(user!);
  });

  const publicAlarm = ({ notified: _notified, userId: _userId, ...a }: Alarm) => a;

  on('GET', '/api/alarms', 'user', ({ user }) => db.alarms.filter((a) => a.userId === user!.id).map(publicAlarm));

  on('POST', '/api/alarms', 'user', ({ body, user }) => {
    const u = user!;
    const kind = body.kind;
    if (kind !== 'trips' && kind !== 'shipments') throw new HttpError(400, 'Geçersiz alan: kind');
    const role = kind === 'trips' ? 'sender' : 'driver';
    if (!u.roles.includes(role)) throw new HttpError(403, role === 'driver' ? 'Önce sürücü başvurusunda bulunmalısınız' : 'Yetki yok');
    ctx.requireApproved(u.id, role);
    if (db.alarms.filter((a) => a.userId === u.id).length >= MAX_ALARMS) {
      throw new HttpError(409, `En fazla ${MAX_ALARMS} güzergâh alarmı olabilir`);
    }
    const alarm: Alarm = {
      id: randomUUID(),
      userId: u.id,
      kind,
      from: point(body.from, 'from'),
      to: point(body.to, 'to'),
      maxDetourKm: kind === 'shipments' ? num(body.maxDetourKm, 'maxDetourKm', 1, 100) : 0,
      notified: [],
      createdAt: new Date().toISOString(),
    };
    db.alarms.push(alarm);
    log(u.id, 'alarm.create', alarm.id);
    return publicAlarm(alarm);
  });

  on('POST', '/api/alarms/:id/remove', 'user', ({ params, user }) => {
    const alarm = db.alarms.find((a) => a.id === params[0] && a.userId === user!.id);
    if (!alarm) throw new HttpError(404, 'Alarm bulunamadı');
    db.alarms = db.alarms.filter((a) => a !== alarm);
    log(user!.id, 'alarm.remove', alarm.id);
    return { ok: true };
  });

  on('POST', '/api/vehicle', 'driver', ({ body, user }) => {
    const u = user!;
    if (typeof body.type !== 'string' || !Object.hasOwn(VEHICLE_TYPES, body.type)) throw new HttpError(400, 'Geçersiz alan: type');
    const type = body.type as VehicleType;
    const limits = VEHICLE_TYPES[type];
    const vehicle = {
      type,
      capacityKg: num(body.capacityKg, 'capacityKg', 0.1, limits.maxKg),
      capacityLiters: num(body.capacityLiters, 'capacityLiters', 1, limits.maxLiters),
    };
    // Kabul edilmiş yükler yeni kapasiteye sığmalı.
    for (const t of db.trips) {
      if (t.driverId !== u.id || t.status !== 'active') continue;
      const load = used(t.id);
      if (load.kg > vehicle.capacityKg || load.liters > vehicle.capacityLiters) {
        throw new HttpError(409, 'Kabul ettiğiniz gönderiler bu kapasiteye sığmıyor');
      }
    }
    u.vehicle = vehicle;
    log(u.id, 'vehicle.update', u.id);
    return ctx.publicUser(u);
  });

  /** Kendi güven özeti (sürücü ve gönderici olarak). */
  on('GET', '/api/me/trust', 'user', ({ user }) => ({
    ...(user!.roles.includes('driver') ? { driver: ctx.trust(user!.id, 'driver') } : {}),
    ...(user!.roles.includes('sender') ? { sender: ctx.trust(user!.id, 'sender') } : {}),
  }));
}
