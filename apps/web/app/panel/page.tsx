'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { readSession } from '../lib/api';
import { readDraft } from '../lib/draft';

/** Eski /panel adresi: uygun panele yönlendirir; sorgu ve # kısmı korunur. */
export default function Panel() {
  const router = useRouter();
  useEffect(() => {
    const s = readSession();
    if (!s) return router.replace('/giris');
    // Sürücü olmayan biri sürücü taslağıyla gelirse sürücü paneli onu başvuruya yönlendirir.
    const wanted = readDraft()?.role;
    const driver = wanted === 'driver' || (!s.user.roles.includes('sender') && s.user.roles.includes('driver'));
    router.replace(`${driver ? '/panel/surucu' : '/panel/gonderici'}${window.location.search}${window.location.hash}`);
  }, [router]);
  return <div className="skeleton" role="status" aria-label="Yükleniyor" />;
}
