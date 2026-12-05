'use client';

import { when } from '../lib/api';
import { adminPost, ReasonAction, UserLink, type Deletion, type SectionProps } from './common';

const STATUS: Record<Deletion['status'], string> = { pending: 'Bekliyor', withdrawn: 'Geri çekildi', approved: 'Onaylandı, silindi', rejected: 'Reddedildi' };

/** Yedi günlük süreden kalan veya geçen gün. */
function remaining(dueAt: string) {
  const days = (Date.parse(dueAt) - Date.now()) / 86_400_000;
  return days < 0 ? { late: true, text: `Gecikti: ${Math.max(1, Math.ceil(-days))} gün` } : { late: false, text: `${Math.ceil(days)} gün kaldı` };
}

export default function Deletions({ data, token, reload, openUser }: SectionProps) {
  // Bekleyenler önce, süresi en yakın olan en üstte.
  const list = [...data.deletions].sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || (a.status === 'pending' ? a.dueAt.localeCompare(b.dueAt) : 0));
  return (
    <section>
      <h2>Hesap silme talepleri ({data.overview.deletionsPending} bekliyor)</h2>
      {list.length === 0 && <p className="empty">Silme talebi yok.</p>}
      <ul className="list">
        {list.map((r) => {
          const due = r.status === 'pending' ? remaining(r.dueAt) : null;
          const decide = (approve: boolean) => (note: string) => adminPost(token, `deletions/${r.id}/decision`, { approve, note }, reload);
          return (
            <li key={r.id} className="card">
              <p className={due ? (due.late ? 'status bad' : 'status wait') : 'status'}>{due ? due.text : STATUS[r.status]}</p>
              <h3>
                <UserLink id={r.userId} name={r.userName} openUser={openUser} />
              </h3>
              <p className="muted">
                {r.email} · talep {when(r.createdAt)} · son gün {when(r.dueAt)}
              </p>
              {r.reason && <p>Kullanıcının gerekçesi: {r.reason}</p>}
              {r.review && (
                <p className="muted">
                  {r.reviewerName} · {when(r.review.at)} · {r.review.note}
                </p>
              )}
              {r.blockers.length > 0 && (
                <div className="notice">
                  Şu an onaylanamaz:
                  <ul>
                    {r.blockers.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </div>
              )}
              {r.status === 'pending' && (
                <div className="actions">
                  {r.blockers.length === 0 && (
                    <ReasonAction danger label="Onayla ve sil" effect="Hesap ve kişisel veriler kalıcı olarak silinir. Geri alınamaz." onSubmit={decide(true)} />
                  )}
                  <ReasonAction label="Reddet" effect="Hesap silinmez; gerekçeyi kullanıcı görür." onSubmit={decide(false)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
