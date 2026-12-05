'use client';

/** Profil fotoğrafı: gösterim ve kare kırpma. */
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { api, apiBlob, type User } from './api';
import { Confirm, ErrorText, useAction } from './ui';

/** Aynı sürüm bir kez indirilir; anahtar oturuma bağlıdır. */
const cache = new Map<string, Promise<string>>();

function load(userId: string, version: string, token: string) {
  const key = `${token}:${userId}:${version}`;
  let url = cache.get(key);
  if (!url) {
    url = apiBlob(`/users/${userId}/avatar`, token).then((b) => URL.createObjectURL(b));
    cache.set(key, url);
    url.catch(() => cache.delete(key));
  }
  return url;
}

/** Fotoğraf yoksa veya alınamazsa baş harfler görünür. */
export function Avatar({ userId, version, token, fallback, className }: { userId?: string; version?: string; token?: string; fallback: string; className: string }) {
  const [shown, setShown] = useState<{ key: string; url: string }>();
  const key = userId && version && token ? `${userId}:${version}` : '';
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    load(userId!, version!, token!)
      .then((url) => !cancelled && setShown({ key, url }))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [key, userId, version, token]);
  return (
    <span className={className} aria-hidden="true">
      {key && shown?.key === key ? <img className="avatar-img" src={shown.url} alt="" /> : fallback}
    </span>
  );
}

const VIEW = 288;
const OUTPUT = 512;
const MAX_ZOOM = 4;

interface Frame {
  zoom: number;
  /** Kırpılan karenin merkezi, görüntü pikseli. */
  x: number;
  y: number;
}

const side = (image: ImageBitmap, zoom: number) => Math.min(image.width, image.height) / zoom;

/** Kare her zaman görüntünün içinde kalır. */
function clamp(image: ImageBitmap, f: Frame): Frame {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, f.zoom));
  const half = side(image, zoom) / 2;
  return { zoom, x: Math.min(image.width - half, Math.max(half, f.x)), y: Math.min(image.height - half, Math.max(half, f.y)) };
}

function draw(canvas: HTMLCanvasElement, image: ImageBitmap, f: Frame) {
  const s = side(image, f.zoom);
  const g = canvas.getContext('2d')!;
  // Saydam PNG, JPEG'e çevrilirken siyah olmasın.
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, f.x - s / 2, f.y - s / 2, s, s, 0, 0, canvas.width, canvas.height);
}

function Cropper({ image, busy, onSave, onCancel }: { image: ImageBitmap; busy: boolean; onSave: (data: string) => void; onCancel: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const [frame, setFrame] = useState<Frame>(() => ({ zoom: 1, x: image.width / 2, y: image.height / 2 }));

  useEffect(() => {
    if (canvas.current) draw(canvas.current, image, frame);
  }, [image, frame]);
  useEffect(() => canvas.current?.focus(), []);

  const change = (patch: (f: Frame) => Partial<Frame>) => setFrame((f) => clamp(image, { ...f, ...patch(f) }));

  function keys(e: KeyboardEvent<HTMLCanvasElement>) {
    const step = e.shiftKey ? 0.2 : 0.05;
    const move: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const direction = move[e.key];
    if (direction) change((f) => ({ x: f.x + direction[0] * step * side(image, f.zoom), y: f.y + direction[1] * step * side(image, f.zoom) }));
    else if (e.key === '+' || e.key === '=') change((f) => ({ zoom: f.zoom + 0.1 }));
    else if (e.key === '-') change((f) => ({ zoom: f.zoom - 0.1 }));
    else if (e.key === 'Escape') onCancel();
    else return;
    e.preventDefault();
  }

  function moved(e: PointerEvent<HTMLCanvasElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const ratio = 1 / e.currentTarget.getBoundingClientRect().width;
    const dx = (e.clientX - d.x) * ratio;
    const dy = (e.clientY - d.y) * ratio;
    drag.current = { id: d.id, x: e.clientX, y: e.clientY };
    change((f) => ({ x: f.x - dx * side(image, f.zoom), y: f.y - dy * side(image, f.zoom) }));
  }

  function save() {
    const out = document.createElement('canvas');
    out.width = out.height = OUTPUT;
    draw(out, image, frame);
    onSave(out.toDataURL('image/jpeg', 0.85).split(',')[1]!);
  }

  return (
    <div className="cropper">
      <canvas
        ref={canvas}
        width={VIEW}
        height={VIEW}
        tabIndex={0}
        role="application"
        aria-label="Fotoğraf kırpma alanı. Ok tuşlarıyla kaydırın, artı ve eksi ile yakınlaştırın."
        onKeyDown={keys}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
        }}
        onPointerMove={moved}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <label>
        Yakınlaştır
        <input type="range" min={1} max={MAX_ZOOM} step={0.05} value={frame.zoom} onChange={(e) => change(() => ({ zoom: Number(e.target.value) }))} />
      </label>
      <p className="muted">Sürükleyerek veya ok tuşlarıyla konumlandırın. Daire içi profilinizde görünür.</p>
      <div className="actions">
        <button type="button" disabled={busy} onClick={save}>
          {busy ? 'Kaydediliyor…' : 'Fotoğrafı kaydet'}
        </button>
        <button type="button" className="secondary" disabled={busy} onClick={onCancel}>
          Vazgeç
        </button>
      </div>
    </div>
  );
}

export function AvatarEditor({ me, token, fallback, onChange }: { me: User; token: string; fallback: string; onChange: (user: User) => void }) {
  const { busy, error, run } = useAction();
  const [image, setImage] = useState<ImageBitmap | null>(null);
  useEffect(() => () => image?.close(), [image]);

  const send = (path: string, body: unknown) =>
    run(async () => {
      onChange(await api<User>(path, body, token));
      setImage(null);
    });

  return (
    <div className="avatar-editor">
      <div className="avatar-current">
        <Avatar userId={me.id} version={me.avatar} token={token} fallback={fallback} className="avatar avatar-large" />
        <p className="muted">Fotoğrafınız, teklif ilettiğiniz veya aldığınız kişilere görünür.</p>
      </div>
      {image ? (
        <Cropper image={image} busy={busy} onSave={(data) => send('/me/avatar', { data })} onCancel={() => setImage(null)} />
      ) : (
        <>
          <label>
            {me.avatar ? 'Fotoğrafı değiştir' : 'Fotoğraf yükle'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const input = e.currentTarget;
                const file = input.files?.[0];
                if (!file) return;
                run(async () => {
                  try {
                    setImage(
                      await createImageBitmap(file).catch(() => {
                        throw new Error('Bu dosya fotoğraf olarak açılamadı.');
                      }),
                    );
                  } finally {
                    input.value = '';
                  }
                });
              }}
            />
          </label>
          {me.avatar && (
            <Confirm
              label="Fotoğrafı kaldır"
              effect="Yerine baş harfleriniz görünür."
              onConfirm={async () => onChange(await api<User>('/me/avatar/remove', {}, token))}
            />
          )}
        </>
      )}
      <ErrorText message={error} />
    </div>
  );
}
