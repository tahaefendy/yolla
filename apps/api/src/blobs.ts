import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** Fotoğraf dosyaları. Kimlikler sunucuda üretilir, kullanıcı girdisi yol olmaz. */
export interface Blobs {
  put(id: string, bytes: Buffer): Promise<void>;
  get(id: string): Promise<Buffer | null>;
  remove(id: string): Promise<void>;
}

export function memoryBlobs(): Blobs {
  const map = new Map<string, Buffer>();
  return {
    put: async (id, bytes) => void map.set(id, bytes),
    get: async (id) => map.get(id) ?? null,
    remove: async (id) => void map.delete(id),
  };
}

export function directoryBlobs(dir: string): Blobs {
  return {
    async put(id, bytes) {
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, id), bytes, { mode: 0o600 });
    },
    async get(id) {
      try {
        return await readFile(join(dir, id));
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw e;
      }
    },
    remove: (id) => rm(join(dir, id), { force: true }),
  };
}
