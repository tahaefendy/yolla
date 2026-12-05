'use client';

import { useState } from 'react';
import { formatTL } from '../lib/money';
import {
  accountState,
  Filters,
  hit,
  ROLES_TEXT,
  SearchBox,
  Select,
  Table,
  useLimit,
  UserLink,
  VERIFICATION,
  type SectionProps,
} from './common';

export default function Users({ data, openUser }: SectionProps) {
  const [q, setQ] = useState('');
  const [role, setRole] = useState<'all' | 'sender' | 'driver' | 'admin'>('all');
  const [state, setState] = useState<'all' | 'active' | 'suspended' | 'unverified' | 'deleted'>('all');
  const [verification, setVerification] = useState<'all' | keyof typeof VERIFICATION>('all');
  const [sort, setSort] = useState<'new' | 'name' | 'balance'>('new');
  const { limit, more } = useLimit();

  const list = data.users
    .filter(
      (u) =>
        hit(q, u.name, u.email, u.phone, u.id) &&
        (role === 'all' || u.roles.includes(role)) &&
        (verification === 'all' || u.verification === verification) &&
        (state === 'all' ||
          (state === 'deleted'
            ? u.deleted
            : !u.deleted &&
              (state === 'suspended' ? u.suspended : state === 'unverified' ? !u.verified : u.verified && !u.suspended))),
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.name.localeCompare(b.name, 'tr')
        : sort === 'balance'
          ? b.balance + b.held - (a.balance + a.held)
          : (b.createdAt ?? '').localeCompare(a.createdAt ?? ''),
    );

  return (
    <section>
      <h2>
        Kullanıcılar ({list.length}/{data.users.length})
      </h2>
      <Filters>
        <SearchBox label="Ad, e-posta, telefon veya kimlik" value={q} onChange={setQ} />
        <Select label="Rol" value={role} onChange={setRole} options={{ all: 'Tümü', sender: 'Gönderici', driver: 'Sürücü', admin: 'Yönetici' }} />
        <Select
          label="Hesap"
          value={state}
          onChange={setState}
          options={{ all: 'Tümü', active: 'Etkin', suspended: 'Askıda', unverified: 'E-posta doğrulanmamış', deleted: 'Silinmiş' }}
        />
        <Select label="Kimlik onayı" value={verification} onChange={setVerification} options={{ all: 'Tümü', ...VERIFICATION }} />
        <Select label="Sıralama" value={sort} onChange={setSort} options={{ new: 'En yeni', name: 'Ada göre', balance: 'Bakiyeye göre' }} />
      </Filters>
      <Table
        empty="Eşleşen kullanıcı yok."
        head={['Kullanıcı', 'Rol', 'Hesap', 'Kimlik', 'Bakiye', '']}
        rows={list.slice(0, limit).map((u) => [
          <>
            <UserLink id={u.id} name={u.name} openUser={openUser} />
            <br />
            <span className="muted">{u.email}</span>
          </>,
          ROLES_TEXT(u.roles),
          accountState(u),
          VERIFICATION[u.verification],
          <>
            {formatTL(u.balance)}
            {u.held + u.escrow > 0 && <span className="muted"> (+{formatTL(u.held + u.escrow)} bloke)</span>}
          </>,
          <button type="button" className="secondary" onClick={() => openUser(u.id)} aria-label={`${u.name} ayrıntısı`}>
            Ayrıntı
          </button>,
        ])}
      />
      {more(list.length)}
    </section>
  );
}
