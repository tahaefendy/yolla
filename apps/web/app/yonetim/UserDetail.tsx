'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, place, when } from '../lib/api';
import { TrustBadges, vehicleLabel } from '../lib/listing';
import { ENTRY_KIND, formatTL, PAYMENT_STATUS } from '../lib/money';
import { emailProblem, normalizePhone, PHONE_PROBLEM } from '../../../../packages/core/src/contact.ts';
import { ErrorText, formValues, PhoneField, useAction } from '../lib/ui';
import { BalanceForm, OfferCard, ShipmentCard, TripCard, WithdrawalCard } from './actions';
import { RatingCard } from './sections';
import {
  accountState,
  ACTION,
  adminPost,
  ReasonAction,
  ROLES_TEXT,
  shortId,
  Table,
  useLimit,
  UserLink,
  VERIFICATION,
  type AdminUser,
  type SectionProps,
  type UserDetail as Detail,
} from './common';
import { Application } from './Verifications';

export default function UserDetail({ id, back, ...props }: SectionProps & { id: string; back: () => void }) {
  const { data, token, me, reload, openUser } = props;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const entries = useLimit(25);
  const history = useLimit(25);

  const load = useCallback(async () => {
    try {
      setDetail(await api<Detail>(`/admin/users/${id}`, undefined, token));
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Beklenmeyen hata.');
    }
  }, [id, token]);

  // Genel veri her yenilendiğinde (her işlemden sonra) ayrıntı da tazelenir.
  useEffect(() => {
    load();
  }, [load, data]);

  const backButton = (
    <button type="button" className="secondary back" onClick={back}>
      ← Kullanıcı listesi
    </button>
  );
  if (!detail || detail.user.id !== id) {
    return (
      <section>
        {backButton}
        <ErrorText message={error} />
        {!error && <div className="skeleton" role="status" aria-label="Yükleniyor" />}
      </section>
    );
  }

  const u = detail.user;
  const isAdmin = u.roles.includes('admin');
  const editable = !isAdmin && !u.deleted;
  const actions = { token, me, reload, openUser };
  const userName = (userId: string | null) => data.users.find((x) => x.id === userId)?.name;

  return (
    <>
      <section>
        {backButton}
        <ErrorText message={error} />
        <div className="card">
          <p className="status">{accountState(u)}</p>
          <h2>{u.name}</h2>
          <dl className="facts">
            <dt>E-posta</dt>
            <dd>{u.email}</dd>
            <dt>Telefon</dt>
            <dd>{u.phone || '—'}</dd>
            <dt>Roller</dt>
            <dd>{ROLES_TEXT(u.roles)}</dd>
            <dt>Kimlik onayı</dt>
            <dd>
              {VERIFICATION[u.verification]}
              {u.licenseExpired && ' · sürücü belgesinin süresi dolmuş'}
            </dd>
            {u.vehicle && (
              <>
                <dt>Araç</dt>
                <dd>
                  {vehicleLabel(u.vehicle.type)} · {u.vehicle.capacityKg} kg · {u.vehicle.capacityLiters} L
                </dd>
              </>
            )}
            <dt>Kayıt</dt>
            <dd>{u.createdAt ? when(u.createdAt) : 'bilinmiyor'}</dd>
            <dt>Kimlik</dt>
            <dd className="muted">{u.id}</dd>
          </dl>
          {isAdmin && <p className="muted">Yönetici hesapları panelden düzenlenemez ve askıya alınamaz.</p>}
          {editable && (
            <div className="actions">
              <ReasonAction
                danger={!u.suspended}
                label={u.suspended ? 'Askıyı kaldır' : 'Askıya al'}
                effect={
                  u.suspended
                    ? 'Kullanıcı yeniden giriş yapabilir; kapanan teklifler geri gelmez.'
                    : 'Oturumu kapanır ve açık teklifleri iptal edilir. Paketi teslim alınmış teklifler açık kalır; Teklifler bölümünden çözün.'
                }
                onSubmit={(note) => adminPost(token, `users/${u.id}/suspension`, { suspended: !u.suspended, note }, reload)}
              />
            </div>
          )}
        </div>
      </section>

      <div className="workspace detail">
        <div>
          {editable && <ProfileForm key={u.id} user={u} token={token} reload={reload} />}
        </div>
        <section>
          <h2>Kimlik doğrulaması</h2>
          {detail.verification ? (
            <ul className="list">
              <Application key={`${u.id}-${detail.verification.submittedAt}`} entry={detail.verification} token={token} reload={reload} />
            </ul>
          ) : (
            <p className="empty">{u.verified ? 'Kimlik başvurusu yok.' : 'E-posta doğrulanmadan başvuru incelenemez.'}</p>
          )}
        </section>
      </div>

      <section>
        <h2>Bakiye</h2>
        <dl className="stats">
          <div>
            <dt>Kullanılabilir</dt>
            <dd>{formatTL(detail.wallet.available)}</dd>
          </div>
          <div>
            <dt>Çekim için bloke</dt>
            <dd>{formatTL(detail.wallet.held)}</dd>
          </div>
          <div>
            <dt>Taşıma ücreti blokesi</dt>
            <dd>{formatTL(detail.wallet.escrow)}</dd>
          </div>
          <div>
            <dt>Sonucu bekleyen yükleme</dt>
            <dd>{formatTL(detail.wallet.pendingTopups)}</dd>
          </div>
        </dl>
        {u.id === me ? (
          <p className="muted">Kendi bakiyenizi düzeltemezsiniz.</p>
        ) : (
          !u.deleted && u.verified && <BalanceForm userId={u.id} limits={data.finance.limits} token={token} reload={reload} />
        )}

        {detail.withdrawals.length > 0 && (
          <>
            <h3 className="subhead">Çekim talepleri</h3>
            <ul className="list cards">
              {detail.withdrawals.map((w) => (
                <WithdrawalCard key={w.id} withdrawal={w} {...actions} />
              ))}
            </ul>
          </>
        )}

        <h3 className="subhead">Hareketler</h3>
        <Table
          empty="Bakiye hareketi yok."
          head={['Tarih', 'İşlem', 'Açıklama', 'Yönetici', 'Tutar']}
          rows={detail.ledger.slice(0, entries.limit).map((e) => [
            when(e.at),
            ENTRY_KIND[e.kind],
            e.note ?? '—',
            e.byName ?? '—',
            <span className={e.amount < 0 ? 'minus' : 'plus'}>
              {e.amount > 0 ? '+' : ''}
              {formatTL(e.amount)}
            </span>,
          ])}
        />
        {entries.more(detail.ledger.length)}

        {detail.payments.length > 0 && (
          <>
            <h3 className="subhead">Yükleme denemeleri</h3>
            <Table
              head={['Tarih', 'Tutar', 'Durum']}
              rows={detail.payments.map((p) => [when(p.createdAt), formatTL(p.amount), PAYMENT_STATUS[p.status]])}
            />
          </>
        )}
      </section>

      {detail.shipments.length > 0 && (
        <section>
          <h2>Siparişleri ({detail.shipments.length})</h2>
          <ul className="list cards">
            {detail.shipments.map((s) => (
              <ShipmentCard
                key={s.id}
                shipment={s}
                offers={detail.offers}
                senderName={u.name}
                realShipments={data.overview.realShipments}
                {...actions}
              />
            ))}
          </ul>
        </section>
      )}

      {detail.trips.length > 0 && (
        <section>
          <h2>Yolculukları ({detail.trips.length})</h2>
          <ul className="list cards">
            {detail.trips.map((t) => (
              <TripCard key={t.id} trip={t} offers={detail.offers} driverName={u.name} {...actions} />
            ))}
          </ul>
        </section>
      )}

      {detail.offers.length > 0 && (
        <section>
          <h2>Teklifleri ({detail.offers.length})</h2>
          <ul className="list cards">
            {detail.offers.map((o) => (
              <OfferCard key={o.id} offer={o} {...actions} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Güven, puan ve alarmlar</h2>
        {detail.trust.driver && (
          <>
            <h3 className="subhead">Sürücü olarak ({detail.trust.driver.score}/100)</h3>
            <TrustBadges trust={detail.trust.driver} driver />
          </>
        )}
        {detail.trust.sender && (
          <>
            <h3 className="subhead">Gönderici olarak</h3>
            <TrustBadges trust={detail.trust.sender} />
          </>
        )}
        {detail.alarms.length > 0 && (
          <p className="muted">
            Güzergâh alarmları: {detail.alarms.map((a) => `${place(a.from)} → ${place(a.to)} (${a.kind === 'trips' ? 'yolculuk' : 'gönderi'})`).join('; ')}
          </p>
        )}
        {detail.ratings.length > 0 && (
          <ul className="list cards">
            {detail.ratings.map((r) => (
              <RatingCard key={r.id} rating={r} {...actions} />
            ))}
          </ul>
        )}
      </section>

      {detail.complaints.length > 0 && (
        <section>
          <h2>Şikayetler ({detail.complaints.length})</h2>
          <ul className="list">
            {detail.complaints.map((c) => (
              <li key={c.id} className="card">
                <p className="status">{c.resolution ? 'Sonuçlandı' : 'Açık'}</p>
                <p className="muted">
                  {when(c.createdAt)} · {c.byId === u.id ? 'bu kullanıcı açtı' : <>açan: <UserLink id={c.byId} name={c.byName} openUser={openUser} /></>}
                  {c.route && ` · ${place(c.route.pickup)} → ${place(c.route.dropoff)}`}
                </p>
                <p className="quote">{c.text}</p>
                {c.resolution && <p>Karar: {c.resolution.note}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2>Hesap geçmişi</h2>
        <Table
          empty="Kayıt yok."
          head={['Zaman', 'Yapan', 'İşlem', 'Hedef', 'Not']}
          rows={detail.audit.slice(0, history.limit).map((a) => [
            when(a.at),
            a.userName ?? userName(a.userId) ?? '—',
            ACTION[a.action] ?? a.action,
            shortId(a.target),
            a.note ?? '—',
          ])}
        />
        {history.more(detail.audit.length)}
      </section>
    </>
  );
}

/** Yalnızca değişen alanlar gönderilir. */
function ProfileForm({ user: u, token, reload }: { user: AdminUser; token: string; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  const [done, setDone] = useState('');
  // Eski kayıttaki geçersiz numara alana taşınmaz; boş bırakılırsa değişmez.
  const phone = normalizePhone(u.phone) ?? '';

  function submit(e: FormEvent<HTMLFormElement>) {
    const f = formValues(e);
    const note = e.currentTarget.elements.namedItem('note') as HTMLTextAreaElement;
    run(async () => {
      setDone('');
      const body: Record<string, unknown> = { note: f.get('note') };
      for (const key of ['name', 'email'] as const) {
        const value = String(f.get(key) ?? '').trim();
        if (value !== u[key]) body[key] = value;
      }
      const badEmail = typeof body.email === 'string' && body.email.toLowerCase() !== u.email ? emailProblem(body.email) : '';
      if (badEmail) throw new Error(badEmail);
      const typed = String(f.get('phone') ?? '');
      if (typed) {
        const next = normalizePhone(typed);
        if (!next) throw new Error(PHONE_PROBLEM);
        if (next !== phone) body.phone = next;
      }
      const roles = f.getAll('roles').map(String);
      if ([...roles].sort().join() !== [...u.roles].sort().join()) body.roles = roles;
      if (Object.keys(body).length === 1) throw new Error('Değişiklik yapmadınız.');
      await adminPost(token, `users/${u.id}/profile`, body, reload);
      note.value = '';
      setDone('Kaydedildi.');
    });
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>Bilgileri düzenle</h2>
      <label>
        Ad soyad
        <input name="name" required minLength={3} maxLength={100} defaultValue={u.name} />
      </label>
      <p className="muted">Ad, onaylanan kimlikteki adla uyumlu olmalı; karşı taraf bu adı görür.</p>
      <PhoneField label="Cep telefonu" name="phone" initial={phone} required={Boolean(phone)} />
      {!phone && u.phone && <p className="muted">Kayıtlı numara geçerli biçimde değil: {u.phone}. Boş bırakırsanız değişmez.</p>}
      <label>
        E-posta
        <input name="email" type="email" required defaultValue={u.email} readOnly={!u.verified} />
      </label>
      <p className="muted">
        {u.verified
          ? 'E-posta değişirse kullanıcının oturumu kapanır, eski ve yeni adrese bildirim gider.'
          : 'Doğrulanmamış hesabın e-postası değiştirilemez.'}
      </p>
      <fieldset>
        <legend>Roller (yönetici rolü panelden verilemez)</legend>
        <div className="checks">
          {(['sender', 'driver'] as const).map((r) => (
            <label key={r} className="inline">
              <input type="checkbox" name="roles" value={r} defaultChecked={u.roles.includes(r)} />
              {r === 'sender' ? 'Gönderici' : 'Sürücü'}
            </label>
          ))}
        </div>
      </fieldset>
      <p className="muted">Kaldırılan rolün açık ilanları ve teklifleri kapanır. Sürücü rolü için başvuruda sürücü belgesi olmalı.</p>
      <label>
        Gerekçe (işlem günlüğüne yazılır)
        <textarea name="note" required minLength={3} maxLength={500} rows={2} />
      </label>
      <button disabled={busy}>Değişiklikleri kaydet</button>
      {done && (
        <p className="success" role="status">
          {done}
        </p>
      )}
      <ErrorText message={error} />
    </form>
  );
}
