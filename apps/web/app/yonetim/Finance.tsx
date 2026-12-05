'use client';

import { useState } from 'react';
import { when } from '../lib/api';
import { ENTRY_KIND, formatTL, PAYMENT_STATUS, WITHDRAWAL_STATUS, type LedgerEntry, type Payment, type Withdrawal } from '../lib/money';
import { ErrorText, useAction } from '../lib/ui';
import { WithdrawalCard } from './actions';
import {
  adminPost,
  Filters,
  hit,
  ROLES_TEXT,
  SearchBox,
  Select,
  Table,
  useLimit,
  UserLink,
  type PaymentRow,
  type SectionProps,
} from './common';

const VIEWS = { withdrawals: 'Çekim talepleri', balances: 'Bakiyeler', payments: 'Yüklemeler', ledger: 'Hareketler' } as const;

export default function Finance(props: SectionProps) {
  const { data } = props;
  const [view, setView] = useState<keyof typeof VIEWS>('withdrawals');
  const f = data.overview.finance;
  return (
    <section>
      <h2>Bakiye işlemleri</h2>
      {data.finance.provider && !data.finance.provider.live && (
        <p className="notice test-mode">
          <strong>TEST MODU · gerçek para yok.</strong> Yüklemeler sahte sağlayıcıdan gelir; &quot;ödendi&quot; işareti para
          göndermez. iyzico bağlı değil.
        </p>
      )}
      {!data.finance.provider && <p className="notice">Ödeme sağlayıcısı bağlı değil: bakiye yükleme kapalı.</p>}
      {data.finance.issues.length > 0 && (
        <div className="notice" role="alert">
          <strong>Defter tutarsızlığı:</strong>
          <ul>
            {data.finance.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      )}
      <dl className="stats">
        <div>
          <dt>Kullanıcı bakiyeleri</dt>
          <dd>{formatTL(f.available)}</dd>
        </div>
        <div>
          <dt>Çekim için bloke</dt>
          <dd>{formatTL(f.held)}</dd>
          <small>
            {f.withdrawalsPending} karar bekliyor · {f.withdrawalsApproved} ödeme bekliyor
          </small>
        </div>
        <div>
          <dt>Bloke taşıma ücreti</dt>
          <dd>{formatTL(f.escrow)}</dd>
          <small>Teslim onayında sürücüye geçer; komisyon yok</small>
        </div>
        <div>
          <dt>Toplam yükleme</dt>
          <dd>{formatTL(f.topups)}</dd>
          <small>Son 7 gün {formatTL(f.topups7d)}</small>
        </div>
        <div>
          <dt>Ödenen çekim</dt>
          <dd>{formatTL(f.paidOut)}</dd>
        </div>
      </dl>
      <nav className="tabs admin-tabs" aria-label="Bakiye bölümü">
        {(Object.keys(VIEWS) as (keyof typeof VIEWS)[]).map((k) => (
          <button key={k} className={view === k ? '' : 'secondary'} aria-pressed={view === k} onClick={() => setView(k)}>
            {VIEWS[k]}
          </button>
        ))}
      </nav>
      {view === 'withdrawals' ? (
        <Withdrawals {...props} />
      ) : view === 'balances' ? (
        <Balances {...props} />
      ) : view === 'payments' ? (
        <Payments {...props} />
      ) : (
        <Ledger {...props} />
      )}
    </section>
  );
}

function Withdrawals(props: SectionProps) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'open' | 'all' | Withdrawal['status']>('open');
  const { limit, more } = useLimit(30);
  const list = props.data.withdrawals.filter(
    (w) =>
      (status === 'all' || (status === 'open' ? w.status === 'pending' || w.status === 'approved' : w.status === status)) &&
      hit(q, w.userName, w.ibanLast4, w.paid?.reference, w.id),
  );
  return (
    <>
      <Filters>
        <SearchBox label="Sürücü, IBAN son 4 hane veya dekont" value={q} onChange={setQ} />
        <Select label="Durum" value={status} onChange={setStatus} options={{ open: 'Açık talepler', all: 'Tümü', ...WITHDRAWAL_STATUS }} />
      </Filters>
      {list.length === 0 && <p className="empty">Eşleşen çekim talebi yok.</p>}
      <ul className="list cards">
        {list.slice(0, limit).map((w) => (
          <WithdrawalCard key={w.id} {...props} withdrawal={w} />
        ))}
      </ul>
      {more(list.length)}
    </>
  );
}

function Balances({ data, openUser }: SectionProps) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'all' | 'sender' | 'driver'>('all');
  const [show, setShow] = useState<'nonzero' | 'all'>('all');
  const { limit, more } = useLimit();
  const list = data.users
    .filter(
      (u) =>
        (!u.deleted || u.balance + u.held > 0) &&
        (role === 'all' || u.roles.includes(role)) &&
        (show === 'all' || u.balance + u.held > 0) &&
        hit(q, u.name, u.email),
    )
    .sort((a, b) => b.balance + b.held - (a.balance + a.held));
  return (
    <>
      <p className="muted">Bakiye yüklemek veya düşmek için kullanıcıyı açıp &quot;Bakiye düzelt&quot; formunu kullanın.</p>
      <Filters>
        <SearchBox label="Ad veya e-posta" value={q} onChange={setQ} />
        <Select label="Rol" value={role} onChange={setRole} options={{ all: 'Tümü', sender: 'Göndericiler', driver: 'Sürücüler' }} />
        <Select label="Göster" value={show} onChange={setShow} options={{ all: 'Herkes', nonzero: 'Bakiyesi olanlar' }} />
      </Filters>
      <Table
        empty="Eşleşen kullanıcı yok."
        head={['Kullanıcı', 'Rol', 'Kullanılabilir', 'Bloke', '']}
        rows={list.slice(0, limit).map((u) => [
          <UserLink id={u.id} name={u.name} openUser={openUser} />,
          ROLES_TEXT(u.roles),
          formatTL(u.balance),
          formatTL(u.held),
          <button type="button" className="secondary" onClick={() => openUser(u.id)} aria-label={`${u.name} bakiyesini yönet`}>
            Yönet
          </button>,
        ])}
      />
      {more(list.length)}
    </>
  );
}

function Payments(props: SectionProps) {
  const { data, openUser } = props;
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | Payment['status']>('all');
  const { limit, more } = useLimit();
  const list = data.payments.filter((p) => (status === 'all' || p.status === status) && hit(q, p.userName, p.id));
  return (
    <>
      <Filters>
        <SearchBox label="Kullanıcı veya ödeme kimliği" value={q} onChange={setQ} />
        <Select label="Durum" value={status} onChange={setStatus} options={{ all: 'Tümü', ...PAYMENT_STATUS }} />
      </Filters>
      <Table
        empty="Yükleme kaydı yok."
        head={['Tarih', 'Kullanıcı', 'Tutar', 'Sağlayıcı', 'Durum', '']}
        rows={list.slice(0, limit).map((p) => [
          when(p.createdAt),
          <UserLink id={p.userId} name={p.userName} openUser={openUser} />,
          formatTL(p.amount),
          p.provider,
          PAYMENT_STATUS[p.status],
          p.status === 'pending' ? <CheckPayment key={p.id} payment={p} {...props} /> : '',
        ])}
      />
      {more(list.length)}
    </>
  );
}

/** Sonuç yöneticiden değil, sağlayıcıdan sorgulanır; yönetici "başarılı" işaretleyemez. */
function CheckPayment({ payment, token, reload }: SectionProps & { payment: PaymentRow }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button type="button" className="secondary" disabled={busy} onClick={() => run(() => adminPost(token, `payments/${payment.id}/check`, {}, reload))}>
        Sonucu sorgula
      </button>
      <ErrorText message={error} />
    </>
  );
}

function Ledger({ data, openUser }: SectionProps) {
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'all' | LedgerEntry['kind']>('all');
  const { limit, more } = useLimit();
  const list = data.ledger.filter((e) => (kind === 'all' || e.kind === kind) && hit(q, e.userName, e.note, e.ref));
  return (
    <>
      <p className="muted">En yeni üstte; en fazla 1000 satır. Satırlar değiştirilemez ve silinemez.</p>
      <Filters>
        <SearchBox label="Kullanıcı, açıklama veya referans" value={q} onChange={setQ} />
        <Select label="İşlem" value={kind} onChange={setKind} options={{ all: 'Tümü', ...ENTRY_KIND }} />
      </Filters>
      <Table
        empty="Hareket yok."
        head={['Tarih', 'Kullanıcı', 'İşlem', 'Açıklama', 'Yönetici', 'Tutar']}
        rows={list.slice(0, limit).map((e) => [
          when(e.at),
          <UserLink id={e.userId} name={e.userName} openUser={openUser} />,
          ENTRY_KIND[e.kind],
          e.note ?? '—',
          e.byName ?? '—',
          <span className={e.amount < 0 ? 'minus' : 'plus'}>
            {e.amount > 0 ? '+' : ''}
            {formatTL(e.amount)}
          </span>,
        ])}
      />
      {more(list.length)}
    </>
  );
}
