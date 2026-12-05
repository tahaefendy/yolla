'use client';

/** Şikayetler ve işlem günlüğü. */
import { useState, type FormEvent } from 'react';
import { api, place, when } from '../lib/api';
import { ErrorText, formValues, useAction } from '../lib/ui';
import { OfferEvidence } from './actions';
import {
  ACTION,
  adminPost,
  Filters,
  ReasonAction,
  hit,
  SearchBox,
  Select,
  shortId,
  Table,
  useLimit,
  UserLink,
  type Complaint,
  type Rating,
  type SectionProps,
} from './common';

export function Complaints(props: SectionProps) {
  const [q, setQ] = useState('');
  const [state, setState] = useState<'all' | 'open' | 'closed'>('all');
  const { limit, more } = useLimit(30);
  const list = props.data.complaints
    .filter(
      (c) =>
        (state === 'all' || Boolean(c.resolution) === (state === 'closed')) &&
        hit(q, c.text, c.byName, c.againstName, c.route.description, c.id),
    )
    .sort((a, b) => Number(Boolean(a.resolution)) - Number(Boolean(b.resolution)) || b.createdAt.localeCompare(a.createdAt));
  return (
    <section>
      <h2>
        Şikayetler ({list.length}/{props.data.complaints.length})
      </h2>
      <Filters>
        <SearchBox label="Metin veya kişi" value={q} onChange={setQ} />
        <Select label="Durum" value={state} onChange={setState} options={{ all: 'Tümü', open: 'Açık', closed: 'Sonuçlanan' }} />
      </Filters>
      {list.length === 0 && <p className="empty">Eşleşen şikayet yok.</p>}
      <ul className="list">
        {list.slice(0, limit).map((c) => (
          <ComplaintCard key={c.id} {...props} complaint={c} />
        ))}
      </ul>
      {more(list.length)}
    </section>
  );
}

function ComplaintCard({ complaint: c, token, me, reload, openUser }: SectionProps & { complaint: Complaint }) {
  const { busy, error, run } = useAction();
  function resolve(e: FormEvent<HTMLFormElement>) {
    const note = formValues(e).get('note');
    run(async () => {
      await api(`/admin/complaints/${c.id}/resolve`, { note }, token);
      await reload();
    });
  }
  return (
    <li className="card">
      <p className="status">{c.resolution ? 'Sonuçlandı' : 'Açık'}</p>
      <h3>
        <UserLink id={c.byId} name={c.byName} openUser={openUser} /> → <UserLink id={c.againstId} name={c.againstName} openUser={openUser} />
      </h3>
      <p className="muted">
        {when(c.createdAt)} · {place(c.route.pickup)} → {place(c.route.dropoff)} · {c.route.description}
      </p>
      <p className="quote">{c.text}</p>
      {c.offer && (
        <details>
          <summary>Teslimat kayıtları ve bloke ücret</summary>
          <OfferEvidence offer={c.offer} token={token} me={me} reload={reload} />
        </details>
      )}
      {c.resolution ? (
        <p>
          Karar ({when(c.resolution.at)}): {c.resolution.note}
        </p>
      ) : (
        <form onSubmit={resolve}>
          <label>
            Karar notu
            <textarea name="note" required maxLength={1000} rows={2} />
          </label>
          <button disabled={busy}>Sonuçlandır</button>
          <p className="muted">Askıya alma veya bakiye işlemi için kişinin adına tıklayın.</p>
          <ErrorText message={error} />
        </form>
      )}
    </li>
  );
}

export function Ratings(props: SectionProps) {
  const [q, setQ] = useState('');
  const [state, setState] = useState<'all' | 'comment' | 'hidden'>('all');
  const { limit, more } = useLimit(30);
  const all = props.data.ratings;
  const list = all.filter(
    (r) => (state === 'all' || (state === 'hidden' ? Boolean(r.hidden) : Boolean(r.comment))) && hit(q, r.byName, r.forName, r.comment, r.id),
  );
  return (
    <section>
      <h2>
        Puan ve yorumlar ({list.length}/{all.length})
      </h2>
      <p className="muted">Gizlenen yorum karşı tarafa ve güven profilinde gösterilmez; puan ortalamaya katılmaya devam eder.</p>
      <Filters>
        <SearchBox label="Kişi veya yorum" value={q} onChange={setQ} />
        <Select label="Durum" value={state} onChange={setState} options={{ all: 'Tümü', comment: 'Yorumlu', hidden: 'Gizlenen' }} />
      </Filters>
      {list.length === 0 && <p className="empty">Eşleşen puan yok.</p>}
      <ul className="list cards">
        {list.slice(0, limit).map((r) => (
          <RatingCard key={r.id} {...props} rating={r} />
        ))}
      </ul>
      {more(list.length)}
    </section>
  );
}

export function RatingCard({ rating: r, token, me, reload, openUser }: Omit<SectionProps, 'data'> & { rating: Rating }) {
  const toggle = (note: string) => adminPost(token, `ratings/${r.id}/visibility`, { hidden: !r.hidden, note }, reload);
  return (
    <li className="card">
      <p className="status">
        ★ {r.score}/5{r.hidden ? ' · yorum gizli' : ''}
      </p>
      <h3>
        <UserLink id={r.byId} name={r.byName} openUser={openUser} /> → <UserLink id={r.forId} name={r.forName} openUser={openUser} />
      </h3>
      <p className="muted">
        {r.forRole === 'driver' ? 'Sürücü' : 'Gönderici'} puanlandı · {when(r.createdAt)}
      </p>
      {r.comment ? <p className="quote">{r.comment}</p> : <p className="muted">Yorum yok.</p>}
      {r.hidden && (
        <p className="muted">
          Gizleyen: {r.hidden.byName ?? '—'} · {when(r.hidden.at)} · {r.hidden.note}
        </p>
      )}
      {r.comment && r.byId !== me && r.forId !== me && (
        <ReasonAction
          danger={!r.hidden}
          label={r.hidden ? 'Yorumu göster' : 'Yorumu gizle'}
          effect={r.hidden ? 'Yorum yeniden görünür olur.' : 'Yorum karşı tarafa ve güven profilinde gösterilmez. Puan değişmez.'}
          onSubmit={toggle}
        />
      )}
    </li>
  );
}

export function Audit({ data, openUser }: SectionProps) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'all' | 'admin' | 'money'>('all');
  const { limit, more } = useLimit();
  const nameOf = (id: string) => data.users.find((u) => u.id === id)?.name;
  const list = data.audit
    .filter(
      (a) =>
        (scope === 'all' ||
          (scope === 'admin' ? a.action.startsWith('admin.') : /payment|withdrawal|balance|escrow/.test(a.action))) &&
        hit(q, a.userName, ACTION[a.action] ?? a.action, a.note, a.target, nameOf(a.target)),
    )
    .reverse();
  return (
    <section>
      <h2>İşlem günlüğü</h2>
      <p className="muted">En yeni üstte; en fazla 1000 kayıt.</p>
      <Filters>
        <SearchBox label="Kişi, işlem, gerekçe veya hedef" value={q} onChange={setQ} />
        <Select label="Kapsam" value={scope} onChange={setScope} options={{ all: 'Tümü', admin: 'Yönetici işlemleri', money: 'Para işlemleri' }} />
      </Filters>
      <Table
        empty="Kayıt yok."
        head={['Zaman', 'Yapan', 'İşlem', 'Hedef', 'Gerekçe / not']}
        rows={list.slice(0, limit).map((a) => [
          when(a.at),
          <UserLink id={a.userId} name={a.userName} openUser={openUser} />,
          ACTION[a.action] ?? a.action,
          nameOf(a.target) ? <UserLink id={a.target} name={nameOf(a.target)} openUser={openUser} /> : shortId(a.target),
          a.note ?? '—',
        ])}
      />
      {more(list.length)}
    </section>
  );
}
