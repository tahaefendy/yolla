const api = process.env.API_URL ?? 'http://127.0.0.1:4000';

/** @type {import('next').NextConfig} */
export default {
  poweredByHeader: false,
  async headers() {
    const headers = [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      // OpenStreetMap karoları kaynak adresi (yalnızca alan adı) ister.
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // Konum yalnızca kendi sayfalarımızda: sürücünün açıkça başlattığı canlı takip için.
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(self)' },
    ];
    // Geliştirme sunucusu eval ve websocket kullandığı için CSP yalnızca yayında.
    if (process.env.NODE_ENV === 'production') {
      headers.push({
        key: 'Content-Security-Policy',
        value: [
          "default-src 'self'",
          "script-src 'self' 'unsafe-inline'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' blob: data: https://tile.openstreetmap.org",
          "connect-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'",
        ].join('; '),
      });
    }
    return [{ source: '/:path*', headers }];
  },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }];
  },
};
