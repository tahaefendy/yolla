'use client';

import type { ReactNode } from 'react';
import { ROLE_EVENT } from './TripPlanner';

/** Planlayıcıda rolü seçip oraya kaydıran bağlantı. */
export default function RoleCta({ role, className, children }: { role: 'sender' | 'driver'; className?: string; children: ReactNode }) {
  return (
    <a className={className} href="#planla" onClick={() => window.dispatchEvent(new CustomEvent(ROLE_EVENT, { detail: role }))}>
      {children}
    </a>
  );
}
