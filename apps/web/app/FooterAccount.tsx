'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { readSession } from './lib/api';

const GUEST: [string, string][] = [
  ['/giris', 'Giriş yap'],
  ['/giris?kayit=1', 'Kayıt ol'],
];

const MEMBER: [string, string][] = [
  ['/panel/gonderici', 'Gönderici paneli'],
  ['/panel/surucu', 'Sürücü paneli'],
  ['/panel/bakiye', 'Bakiye'],
  ['/hesap', 'Hesabım'],
];

/** Footer'daki hesap bağlantıları: oturum açıkken giriş ve kayıt yerine paneller. */
export default function FooterAccount() {
  const path = usePathname();
  const [member, setMember] = useState(false);
  useEffect(() => {
    const read = () => setMember(Boolean(readSession()));
    read();
    window.addEventListener('yolla:session', read);
    return () => window.removeEventListener('yolla:session', read);
  }, [path]);
  return (
    <nav aria-label="Hesap">
      <p className="footer-title">Hesap</p>
      <ul>
        {(member ? MEMBER : GUEST).map(([href, text]) => (
          <li key={href}>
            <Link href={href}>{text}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
