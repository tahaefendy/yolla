import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import './admin.css';
import './features.css';

export const metadata: Metadata = {
  title: 'Yolla',
  description: 'İstanbul–Erzurum yolunda sürücü ve gönderici eşleşme denemesi .',
};

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="tr">
      <body>{children}</body>
    </html>
  );
}
