'use client';

import { useEffect, useState } from 'react';
import { api, apiBlob } from './api';
import { ErrorText, useAction } from './ui';

const MAX_SIDE = 1280;

/** Yeniden çizim yönü uygular, boyutu küçültür ve meta veriyi bırakır; sunucu ayrıca temizler. */
export async function shrink(file: File): Promise<string> {
  const image = await createImageBitmap(file).catch(() => {
    throw new Error('Bu dosya fotoğraf olarak açılamadı.');
  });
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]!;
}

export function PhotoInput({ shipmentId, token, replace, reload }: { shipmentId: string; token: string; replace: boolean; reload: () => Promise<void> }) {
  const { busy, error, run } = useAction();
  return (
    <div>
      <label>
        {replace ? 'Fotoğrafı değiştir' : 'Fotoğraf ekle'}
        <input
          type="file"
          accept="image/*"
          disabled={busy}
          onChange={(e) => {
            const input = e.currentTarget;
            const file = input.files?.[0];
            if (!file) return;
            run(async () => {
              try {
                await api(`/shipments/${shipmentId}/photo`, { data: await shrink(file) }, token);
                await reload();
              } finally {
                input.value = '';
              }
            });
          }}
        />
      </label>
      <ErrorText message={error} />
    </div>
  );
}

/** Fotoğraf oturum anahtarıyla alınır; adresi paylaşılabilir bir bağlantı değildir. */
export function PhotoView({ shipmentId, token }: { shipmentId: string; token: string }) {
  const [url, setUrl] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => () => URL.revokeObjectURL(url), [url]);

  return url ? (
    <img className="photo" src={url} alt="Gönderi fotoğrafı" />
  ) : (
    <div>
      <button
        type="button"
        className="link"
        disabled={busy}
        onClick={() => run(async () => setUrl(URL.createObjectURL(await apiBlob(`/shipments/${shipmentId}/photo`, token))))}
      >
        Fotoğrafı göster
      </button>
      <ErrorText message={error} />
    </div>
  );
}
