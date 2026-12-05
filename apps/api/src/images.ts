/**
 * Fotoğraf meta verisini (EXIF, konum, XMP, yorum) yeniden sıkıştırmadan siler.
 * Yalnızca görüntü için gereken bölümler kopyalanır; dosya sonuna eklenen veri atılır.
 */
import { HttpError, str } from './validate.ts';

export type ImageType = 'image/jpeg' | 'image/png';

/** İlan ve teslimat fotoğraflarının sınırı. */
export const MAX_PHOTO = 2 * 1024 * 1024;
/** Fotoğraf taşıyan isteklerin gövde sınırı (base64). */
export const PHOTO_BODY = 3 * 1024 * 1024;

/** Base64 gövdeyi doğrular ve meta verisi silinmiş görseli döner. */
export function readPhoto(data: unknown): Buffer {
  const raw = Buffer.from(str(data, 'data', Math.ceil(MAX_PHOTO / 3) * 4), 'base64');
  if (raw.length > MAX_PHOTO) throw new HttpError(413, 'Fotoğraf 2 MB sınırını aşıyor');
  const image = sanitizeImage(raw);
  if (!image) throw new HttpError(415, 'Yalnızca geçerli JPEG veya PNG yüklenebilir');
  return image.bytes;
}

export const imageType = (bytes: Buffer): ImageType => (bytes[0] === 0xff ? 'image/jpeg' : 'image/png');

/** Küçük dosyada devasa boyut bildiren görseller, açan cihazın belleğini tüketir. */
const MAX_PIXELS = 4096 * 4096;
const fits = (width: number, height: number) => width > 0 && height > 0 && width * height <= MAX_PIXELS;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB']);

export function sanitizeImage(input: Buffer): { type: ImageType; bytes: Buffer } | null {
  if (input.length > 3 && input[0] === 0xff && input[1] === 0xd8 && input[2] === 0xff) {
    const bytes = jpeg(input);
    return bytes && { type: 'image/jpeg', bytes };
  }
  if (input.subarray(0, 8).equals(PNG_SIGNATURE)) {
    const bytes = png(input);
    return bytes && { type: 'image/png', bytes };
  }
  return null;
}

function jpeg(b: Buffer): Buffer | null {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  let sawScan = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0xd9) {
      if (!sawScan) return null;
      out.push(b.subarray(i, i + 2));
      return Buffer.concat(out);
    }
    if (i + 4 > b.length) return null;
    const end = i + 2 + b.readUInt16BE(i + 2);
    if (end < i + 4 || end > b.length) return null;
    // SOF0–SOF15 (C4, C8, CC hariç): yükseklik ve genişlik.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (end < i + 9 || !fits(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5))) return null;
    }
    // APP0 (JFIF) ve APP14 (Adobe renk bilgisi) dışındaki APPn ve yorum bölümleri atılır.
    const metadata = marker === 0xfe || (marker >= 0xe1 && marker <= 0xef && marker !== 0xee);
    if (!metadata) out.push(b.subarray(i, end));
    i = end;
    if (marker === 0xda) {
      sawScan = true;
      // Sıkıştırılmış veri: sonraki gerçek işaretçiye kadar kopyalanır.
      let j = i;
      while (j + 1 < b.length) {
        const next = b[j + 1]!;
        if (b[j] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        j++;
      }
      if (j + 1 >= b.length) return null;
      out.push(b.subarray(i, j));
      i = j;
    }
  }
  return null;
}

function png(b: Buffer): Buffer | null {
  const out: Buffer[] = [PNG_SIGNATURE];
  let i = 8;
  let sawData = false;
  while (i + 12 <= b.length) {
    const end = i + 12 + b.readUInt32BE(i);
    if (end > b.length) return null;
    const type = b.toString('latin1', i + 4, i + 8);
    if (i === 8 && (type !== 'IHDR' || end - i < 20 || !fits(b.readUInt32BE(i + 8), b.readUInt32BE(i + 12)))) return null;
    if (PNG_KEEP.has(type)) out.push(b.subarray(i, end));
    sawData ||= type === 'IDAT';
    if (type === 'IEND') return sawData ? Buffer.concat(out) : null;
    i = end;
  }
  return null;
}
