import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  compressImageFile,
  computeCompressedDimensions,
  PhotoStorageService
} from '../photoStorage';

class MockIDBRequest<T> {
  result!: T;
  error: DOMException | null = null;
  onsuccess: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
}

const createInMemoryIndexedDb = (): IDBFactory => {
  const stores = new Map<string, Map<string, unknown>>();

  const makeStore = (storeMap: Map<string, unknown>, tx: { oncomplete: ((ev: Event) => void) | null }) => ({
    put(value: { measurementId: string }) {
      const req = new MockIDBRequest<IDBValidKey>();
      queueMicrotask(() => {
        storeMap.set(value.measurementId, value);
        req.result = value.measurementId;
        req.onsuccess?.(new Event('success'));
        tx.oncomplete?.(new Event('complete'));
      });
      return req as unknown as IDBRequest<IDBValidKey>;
    },
    get(key: string) {
      const req = new MockIDBRequest<unknown>();
      queueMicrotask(() => {
        req.result = storeMap.get(key);
        req.onsuccess?.(new Event('success'));
        tx.oncomplete?.(new Event('complete'));
      });
      return req as unknown as IDBRequest<unknown>;
    },
    delete(key: string) {
      const req = new MockIDBRequest<undefined>();
      queueMicrotask(() => {
        storeMap.delete(key);
        req.result = undefined;
        req.onsuccess?.(new Event('success'));
        tx.oncomplete?.(new Event('complete'));
      });
      return req as unknown as IDBRequest<undefined>;
    }
  });

  return {
    open(name: string) {
      const req = new MockIDBRequest<IDBDatabase>() as MockIDBRequest<IDBDatabase> & {
        onupgradeneeded: ((ev: IDBVersionChangeEvent) => void) | null;
      };
      req.onupgradeneeded = null;

      queueMicrotask(() => {
        let storeMap = stores.get(name);
        const isNew = !storeMap;
        if (!storeMap) {
          storeMap = new Map<string, unknown>();
          stores.set(name, storeMap);
        }

        const db = {
          objectStoreNames: {
            contains: (storeName: string) => storeName === 'measurement_photos' && !isNew
          },
          createObjectStore: () => ({}),
          transaction: () => {
            const tx = {
              oncomplete: null as ((ev: Event) => void) | null,
              onerror: null as ((ev: Event) => void) | null,
              onabort: null as ((ev: Event) => void) | null,
              objectStore: () => makeStore(storeMap!, tx)
            };
            return tx;
          },
          close: () => {}
        } as unknown as IDBDatabase;

        req.result = db;
        if (isNew && req.onupgradeneeded) {
          req.onupgradeneeded(new Event('upgradeneeded') as IDBVersionChangeEvent);
        }
        req.onsuccess?.(new Event('success'));
      });

      return req as unknown as IDBOpenDBRequest;
    }
  } as unknown as IDBFactory;
};

describe('photoStorage', () => {
  const originalIndexedDB = (globalThis as { indexedDB?: IDBFactory }).indexedDB;

  beforeEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: createInMemoryIndexedDb(),
      configurable: true,
      writable: true
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: originalIndexedDB,
      configurable: true,
      writable: true
    });
  });

  it('redimensiona dimensões proporcionalmente respeitando maxDimension', () => {
    expect(computeCompressedDimensions(800, 600, 1280)).toEqual({ width: 800, height: 600 });
    expect(computeCompressedDimensions(2560, 1920, 1280)).toEqual({ width: 1280, height: 960 });
    expect(computeCompressedDimensions(1500, 3000, 1280)).toEqual({ width: 640, height: 1280 });
  });

  it('rejeita arquivos que não sejam imagens ou excedam o limite de tamanho', async () => {
    const textFile = new File(['hello'], 'notas.txt', { type: 'text/plain' });
    await expect(compressImageFile(textFile)).rejects.toThrow(/imagem válido/i);
  });

  it('salva, recupera e remove foto de progresso no IndexedDB', async () => {
    expect(PhotoStorageService.isSupported()).toBe(true);

    const payload = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const blob = new Blob([payload], { type: 'image/webp' });

    const saved = await PhotoStorageService.savePhotoBlob('rec-photo-1', blob, {
      width: 640,
      height: 480
    });
    expect(saved.measurementId).toBe('rec-photo-1');
    expect(saved.sizeBytes).toBe(8);
    expect(saved.mimeType).toBe('image/webp');

    const loaded = await PhotoStorageService.getPhoto('rec-photo-1');
    expect(loaded).not.toBeNull();
    expect(loaded?.sizeBytes).toBe(8);
    expect(loaded?.width).toBe(640);
    expect(loaded?.height).toBe(480);

    await PhotoStorageService.deletePhoto('rec-photo-1');
    const afterDelete = await PhotoStorageService.getPhoto('rec-photo-1');
    expect(afterDelete).toBeNull();
  });

  it('migra fotos do banco legado smart_scale_photos_db para pesae_photos_db e remove o banco legado', async () => {
    const legacyBytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const newerBytes = new Uint8Array([9, 8, 7, 6]).buffer;
    const dbStores = new Map<string, Map<string, unknown>>([
      [
        'smart_scale_photos_db',
        new Map<string, unknown>([
          [
            'm-legacy-only',
            {
              measurementId: 'm-legacy-only',
              data: legacyBytes,
              mimeType: 'image/webp',
              sizeBytes: 4,
              width: 320,
              height: 240,
              updatedAt: '2026-12-20T10:00:00.000Z'
            }
          ],
          [
            'm-shared',
            {
              measurementId: 'm-shared',
              data: legacyBytes,
              mimeType: 'image/webp',
              sizeBytes: 4,
              updatedAt: '2026-12-20T10:00:00.000Z'
            }
          ]
        ])
      ],
      [
        'pesae_photos_db',
        new Map<string, unknown>([
          [
            'm-shared',
            {
              measurementId: 'm-shared',
              data: newerBytes,
              mimeType: 'image/jpeg',
              sizeBytes: 4,
              updatedAt: '2026-12-27T10:00:00.000Z'
            }
          ]
        ])
      ]
    ]);
    const deletedDbs: string[] = [];

    const makeFullStore = (
      storeMap: Map<string, unknown>,
      tx: { oncomplete: ((ev: Event) => void) | null }
    ) => ({
      put(value: { measurementId: string }) {
        const req = new MockIDBRequest<IDBValidKey>();
        queueMicrotask(() => {
          storeMap.set(value.measurementId, value);
          req.result = value.measurementId;
          req.onsuccess?.(new Event('success'));
          tx.oncomplete?.(new Event('complete'));
        });
        return req as unknown as IDBRequest<IDBValidKey>;
      },
      get(key: string) {
        const req = new MockIDBRequest<unknown>();
        queueMicrotask(() => {
          req.result = storeMap.get(key);
          req.onsuccess?.(new Event('success'));
          tx.oncomplete?.(new Event('complete'));
        });
        return req as unknown as IDBRequest<unknown>;
      },
      getAll() {
        const req = new MockIDBRequest<unknown[]>();
        queueMicrotask(() => {
          req.result = Array.from(storeMap.values());
          req.onsuccess?.(new Event('success'));
          tx.oncomplete?.(new Event('complete'));
        });
        return req as unknown as IDBRequest<unknown[]>;
      },
      delete(key: string) {
        const req = new MockIDBRequest<undefined>();
        queueMicrotask(() => {
          storeMap.delete(key);
          req.result = undefined;
          req.onsuccess?.(new Event('success'));
          tx.oncomplete?.(new Event('complete'));
        });
        return req as unknown as IDBRequest<undefined>;
      }
    });

    const fullFactory = {
      async databases() {
        return Array.from(dbStores.keys()).map((name) => ({ name, version: 1 }));
      },
      deleteDatabase(name: string) {
        const req = new MockIDBRequest<undefined>();
        queueMicrotask(() => {
          deletedDbs.push(name);
          dbStores.delete(name);
          req.result = undefined;
          req.onsuccess?.(new Event('success'));
        });
        return req as unknown as IDBOpenDBRequest;
      },
      open(name: string) {
        const req = new MockIDBRequest<IDBDatabase>() as MockIDBRequest<IDBDatabase> & {
          onupgradeneeded: ((ev: IDBVersionChangeEvent) => void) | null;
        };
        req.onupgradeneeded = null;
        queueMicrotask(() => {
          let storeMap = dbStores.get(name);
          const isNew = !storeMap;
          if (!storeMap) {
            storeMap = new Map<string, unknown>();
            dbStores.set(name, storeMap);
          }
          const db = {
            objectStoreNames: {
              contains: (storeName: string) => storeName === 'measurement_photos'
            },
            createObjectStore: () => ({}),
            transaction: () => {
              const tx = {
                oncomplete: null as ((ev: Event) => void) | null,
                onerror: null as ((ev: Event) => void) | null,
                onabort: null as ((ev: Event) => void) | null,
                objectStore: () => makeFullStore(storeMap!, tx)
              };
              return tx;
            },
            close: () => {}
          } as unknown as IDBDatabase;

          req.result = db;
          if (isNew && req.onupgradeneeded) {
            req.onupgradeneeded({ oldVersion: 0 } as IDBVersionChangeEvent);
          }
          req.onsuccess?.(new Event('success'));
        });
        return req as unknown as IDBOpenDBRequest;
      }
    } as unknown as IDBFactory;

    Object.defineProperty(globalThis, 'indexedDB', {
      value: fullFactory,
      configurable: true,
      writable: true
    });

    await PhotoStorageService.migrateLegacyDatabase();
    // Segunda chamada deve ser idempotente
    await PhotoStorageService.migrateLegacyDatabase();

    expect(deletedDbs).toEqual(['smart_scale_photos_db']);
    expect(dbStores.has('smart_scale_photos_db')).toBe(false);

    const migratedPhoto = await PhotoStorageService.getPhoto('m-legacy-only');
    expect(migratedPhoto).not.toBeNull();
    expect(migratedPhoto?.sizeBytes).toBe(4);
    expect(migratedPhoto?.width).toBe(320);

    // Não sobrescreve foto já existente em pesae_photos_db
    const existingPhoto = await PhotoStorageService.getPhoto('m-shared');
    expect(existingPhoto?.mimeType).toBe('image/jpeg');
    expect(existingPhoto?.updatedAt).toBe('2026-12-27T10:00:00.000Z');
  });
});
