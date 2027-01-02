const LEGACY_PHOTO_DB_NAME = 'smart_scale_photos_db';
const PHOTO_DB_NAME = 'pesae_photos_db';
const PHOTO_DB_VERSION = 1;
const PHOTO_STORE_NAME = 'measurement_photos';
const DEFAULT_MAX_DIMENSION = 1280;
const DEFAULT_QUALITY = 0.78;
const MAX_INPUT_BYTES = 25 * 1024 * 1024;

const migratedFactories = new WeakSet<IDBFactory>();
const inFlightMigrations = new WeakMap<IDBFactory, Promise<void>>();

export interface StoredPhotoPayload {
  measurementId: string;
  data: ArrayBuffer;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  updatedAt: string;
}

export interface MeasurementPhotoResult {
  measurementId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  updatedAt: string;
}

export interface CompressedImageResult {
  blob: Blob;
  mimeType: string;
  width: number;
  height: number;
}

export const computeCompressedDimensions = (
  width: number,
  height: number,
  maxDimension: number = DEFAULT_MAX_DIMENSION
): { width: number; height: number } => {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxDimension) {
    return { width: safeW, height: safeH };
  }
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale))
  };
};

const getIndexedDbFactory = (): IDBFactory | null => {
  if (typeof globalThis !== 'undefined' && 'indexedDB' in globalThis && globalThis.indexedDB) {
    return globalThis.indexedDB;
  }
  return null;
};

const openPhotoDatabaseByName = (dbName: string): Promise<IDBDatabase> => {
  const factory = getIndexedDbFactory();
  if (!factory) {
    return Promise.reject(new Error('IndexedDB não disponível neste navegador.'));
  }

  return new Promise((resolve, reject) => {
    const request = factory.open(dbName, PHOTO_DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE_NAME)) {
        db.createObjectStore(PHOTO_STORE_NAME, { keyPath: 'measurementId' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Não foi possível abrir o banco local de fotos.'));
  });
};

const openExistingLegacyPhotoDatabase = (factory: IDBFactory): Promise<IDBDatabase | null> => {
  return new Promise((resolve) => {
    let abortedNewDb = false;
    try {
      const request = factory.open(LEGACY_PHOTO_DB_NAME, PHOTO_DB_VERSION);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion === 0) {
          abortedNewDb = true;
          try {
            request.transaction?.abort();
          } catch {
            // Ignore abort errors on non-existent legacy DB
          }
        }
      };
      request.onsuccess = () => {
        if (abortedNewDb) {
          request.result.close();
          resolve(null);
          return;
        }
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const deleteLegacyPhotoDatabase = (factory: IDBFactory): Promise<void> => {
  if (typeof factory.deleteDatabase !== 'function') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const req = factory.deleteDatabase(LEGACY_PHOTO_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
};

const runLegacyPhotoMigration = async (factory: IDBFactory): Promise<void> => {
  try {
    if (typeof factory.databases === 'function') {
      const databases = await factory.databases();
      const hasLegacy = Array.isArray(databases)
        && databases.some((db) => db?.name === LEGACY_PHOTO_DB_NAME);
      if (!hasLegacy) {
        return;
      }
    } else if (typeof factory.deleteDatabase !== 'function') {
      // Minimal environments/mocks without databases() or deleteDatabase() have no legacy DB
      return;
    }

    const legacyDb = await openExistingLegacyPhotoDatabase(factory);
    if (!legacyDb) {
      return;
    }

    let legacyPhotos: StoredPhotoPayload[] = [];
    try {
      if (legacyDb.objectStoreNames.contains(PHOTO_STORE_NAME)) {
        legacyPhotos = await new Promise<StoredPhotoPayload[]>((resolve) => {
          try {
            const tx = legacyDb.transaction(PHOTO_STORE_NAME, 'readonly');
            const store = tx.objectStore(PHOTO_STORE_NAME);
            if (typeof store.getAll !== 'function') {
              resolve([]);
              return;
            }
            const req = store.getAll();
            req.onsuccess = () => {
              const rows = Array.isArray(req.result) ? req.result : [];
              resolve(
                rows.filter(
                  (rec): rec is StoredPhotoPayload =>
                    Boolean(
                      rec &&
                        typeof rec.measurementId === 'string' &&
                        rec.data instanceof ArrayBuffer
                    )
                )
              );
            };
            req.onerror = () => resolve([]);
          } catch {
            resolve([]);
          }
        });
      }
    } finally {
      legacyDb.close();
    }

    if (legacyPhotos.length > 0) {
      const targetDb = await openPhotoDatabaseByName(PHOTO_DB_NAME);
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = targetDb.transaction(PHOTO_STORE_NAME, 'readwrite');
          const store = tx.objectStore(PHOTO_STORE_NAME);

          for (const photo of legacyPhotos) {
            const checkReq = store.get(photo.measurementId);
            checkReq.onsuccess = () => {
              if (!checkReq.result) {
                store.put(photo);
              }
            };
          }

          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('Erro ao migrar fotos no IndexedDB.'));
          tx.onabort = () => reject(tx.error ?? new Error('Migração de fotos abortada.'));
        });
      } finally {
        targetDb.close();
      }
    }

    await deleteLegacyPhotoDatabase(factory);
  } catch {
    // Non-fatal: keep app usable even if legacy DB cleanup fails
  }
};

const ensureLegacyPhotoDatabaseMigrated = async (): Promise<void> => {
  const factory = getIndexedDbFactory();
  if (!factory || migratedFactories.has(factory)) {
    return;
  }

  const existingPromise = inFlightMigrations.get(factory);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = runLegacyPhotoMigration(factory)
    .then(() => {
      migratedFactories.add(factory);
    })
    .finally(() => {
      inFlightMigrations.delete(factory);
    });

  inFlightMigrations.set(factory, promise);
  return promise;
};

const openPhotoDatabase = async (): Promise<IDBDatabase> => {
  await ensureLegacyPhotoDatabaseMigrated();
  return openPhotoDatabaseByName(PHOTO_DB_NAME);
};

const runTransaction = async <T>(
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> => {
  const db = await openPhotoDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(PHOTO_STORE_NAME, mode);
      const store = tx.objectStore(PHOTO_STORE_NAME);
      const req = executor(store);

      let resultValue: T;
      let hasResult = false;

      req.onsuccess = () => {
        resultValue = req.result;
        hasResult = true;
      };
      req.onerror = () => reject(req.error ?? new Error('Erro na operação do IndexedDB.'));
      tx.oncomplete = () => resolve(hasResult ? resultValue : (undefined as T));
      tx.onerror = () => reject(tx.error ?? new Error('Transação IndexedDB falhou.'));
      tx.onabort = () => reject(tx.error ?? new Error('Transação IndexedDB abortada.'));
    });
  } finally {
    db.close();
  }
};

const canvasToBlob = (
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> => {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
};

const loadImageElement = (file: Blob): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Não foi possível decodificar a imagem selecionada.'));
    };
    img.src = objectUrl;
  });
};

export const compressImageFile = async (
  file: File,
  maxDimension: number = DEFAULT_MAX_DIMENSION,
  quality: number = DEFAULT_QUALITY
): Promise<CompressedImageResult> => {
  const isImageMime = file.type ? file.type.startsWith('image/') : false;
  const isImageName = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(file.name);
  if (!isImageMime && !isImageName) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  if (file.size > MAX_INPUT_BYTES) {
    throw new Error('A imagem excede o limite de 25 MB para processamento local.');
  }

  if (typeof document === 'undefined') {
    return {
      blob: file,
      mimeType: file.type || 'image/jpeg',
      width: 0,
      height: 0
    };
  }

  let bitmap: ImageBitmap | null = null;
  let imgEl: HTMLImageElement | null = null;

  try {
    let sourceWidth = 0;
    let sourceHeight = 0;

    if (typeof createImageBitmap === 'function') {
      try {
        bitmap = await createImageBitmap(file);
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
      } catch {
        bitmap = null;
      }
    }

    if (!bitmap) {
      imgEl = await loadImageElement(file);
      sourceWidth = imgEl.naturalWidth || imgEl.width;
      sourceHeight = imgEl.naturalHeight || imgEl.height;
    }

    const { width, height } = computeCompressedDimensions(sourceWidth, sourceHeight, maxDimension);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto gráfico indisponível para comprimir a imagem.');
    }

    if (bitmap) {
      ctx.drawImage(bitmap, 0, 0, width, height);
    } else if (imgEl) {
      ctx.drawImage(imgEl, 0, 0, width, height);
    }

    const webpBlob = await canvasToBlob(canvas, 'image/webp', quality);
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      return {
        blob: webpBlob,
        mimeType: 'image/webp',
        width,
        height
      };
    }

    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', quality);
    if (jpegBlob && jpegBlob.size > 0) {
      return {
        blob: jpegBlob,
        mimeType: 'image/jpeg',
        width,
        height
      };
    }

    throw new Error('Não foi possível gerar a imagem comprimida.');
  } finally {
    bitmap?.close();
  }
};

export const PhotoStorageService = {
  isSupported(): boolean {
    return getIndexedDbFactory() !== null;
  },

  async migrateLegacyDatabase(): Promise<void> {
    if (!this.isSupported()) return;
    await ensureLegacyPhotoDatabaseMigrated();
  },

  async savePhotoBlob(
    measurementId: string,
    blob: Blob,
    dimensions?: { width?: number; height?: number }
  ): Promise<MeasurementPhotoResult> {
    const buffer = await blob.arrayBuffer();
    const mimeType = blob.type || 'image/jpeg';
    const updatedAt = new Date().toISOString();

    const payload: StoredPhotoPayload = {
      measurementId,
      data: buffer,
      mimeType,
      sizeBytes: buffer.byteLength,
      width: dimensions?.width,
      height: dimensions?.height,
      updatedAt
    };

    await runTransaction('readwrite', (store) => store.put(payload));

    return {
      measurementId,
      blob: new Blob([buffer], { type: mimeType }),
      mimeType,
      sizeBytes: buffer.byteLength,
      width: dimensions?.width,
      height: dimensions?.height,
      updatedAt
    };
  },

  async savePhotoFromFile(measurementId: string, file: File): Promise<MeasurementPhotoResult> {
    const compressed = await compressImageFile(file);
    return this.savePhotoBlob(measurementId, compressed.blob, {
      width: compressed.width,
      height: compressed.height
    });
  },

  async getPhoto(measurementId: string): Promise<MeasurementPhotoResult | null> {
    if (!this.isSupported()) return null;
    try {
      const record = await runTransaction<StoredPhotoPayload | undefined>('readonly', (store) =>
        store.get(measurementId)
      );
      if (!record || !record.data) return null;
      const mimeType = record.mimeType || 'image/jpeg';
      const blob = new Blob([record.data], { type: mimeType });
      return {
        measurementId: record.measurementId,
        blob,
        mimeType,
        sizeBytes: record.sizeBytes ?? record.data.byteLength,
        width: record.width,
        height: record.height,
        updatedAt: record.updatedAt
      };
    } catch {
      return null;
    }
  },

  async deletePhoto(measurementId: string): Promise<void> {
    if (!this.isSupported()) return;
    await runTransaction('readwrite', (store) => store.delete(measurementId));
  },

  async listAllPhotos(): Promise<StoredPhotoPayload[]> {
    if (!this.isSupported()) return [];
    try {
      const records = await runTransaction<StoredPhotoPayload[]>('readonly', (store) =>
        store.getAll()
      );
      if (!Array.isArray(records)) return [];
      return records.filter(
        (rec): rec is StoredPhotoPayload =>
          Boolean(rec && typeof rec.measurementId === 'string' && rec.data instanceof ArrayBuffer)
      );
    } catch {
      return [];
    }
  },

  async putRawPhoto(payload: StoredPhotoPayload): Promise<void> {
    if (!this.isSupported()) return;
    await runTransaction('readwrite', (store) => store.put(payload));
  }
};
