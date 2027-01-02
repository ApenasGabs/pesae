import { PhotoStorageService, StoredPhotoPayload } from './photoStorage';
import { isDefaultProfile } from './storage';
import { getTimestampDedupKey } from './storage';

export const LEGACY_APP_ORIGIN = 'https://scale.apenasgabs.dev';
export const NEW_APP_ORIGIN = 'https://pesae.apenasgabs.dev';
export const LEGACY_APP_HOST = 'scale.apenasgabs.dev';
export const NEW_APP_HOST = 'pesae.apenasgabs.dev';

export const MIGRATION_PROTOCOL_VERSION = 1;
export const MIGRATION_HASH_PREFIX = '#migrate=';
export const MIGRATION_HANDSHAKE_PARAM = 'migrate';
export const MIGRATION_HANDSHAKE_VALUE = 'handshake';
export const MAX_MIGRATION_HASH_LENGTH = 120_000;
export const MAX_PHOTO_BYTES_FOR_TRANSFER = 15 * 1024 * 1024;

export const MIGRATION_MESSAGE_TYPES = {
  READY: 'PESAE_MIGRATION_READY',
  DATA: 'PESAE_MIGRATION_DATA',
  ACK: 'PESAE_MIGRATION_ACK'
} as const;

export const MIGRATION_LOCAL_STORAGE_KEYS = [
  'pesae_users',
  'pesae_active_user_id',
  'pesae_measurements',
  'pesae_settings',
  'pesae_habit_logs',
  'pesae_fasting_sessions',
  'pesae_habit_modules',
  'pesae_pets',
  'pesae_pet_measurements',
  'pesae_sync_config',
  'pesae_sync_queue',
  'pesae_google_oauth_token',
  'pesae_sheets_ui_include_metrics',
  'pesae_sheets_ui_include_pets'
] as const;

export type MigrationStorageKey = (typeof MIGRATION_LOCAL_STORAGE_KEYS)[number];

const LEGACY_TO_MIGRATION_KEY_MAP: Record<string, MigrationStorageKey> = {
  smart_scale_users: 'pesae_users',
  smart_scale_active_user_id: 'pesae_active_user_id',
  smart_scale_measurements: 'pesae_measurements',
  smart_scale_settings: 'pesae_settings',
  smart_scale_habit_logs: 'pesae_habit_logs',
  smart_scale_fasting_sessions: 'pesae_fasting_sessions',
  smart_scale_habit_modules: 'pesae_habit_modules',
  smart_scale_pets: 'pesae_pets',
  smart_scale_pet_measurements: 'pesae_pet_measurements',
  smart_scale_sync_config: 'pesae_sync_config',
  smart_scale_sync_queue: 'pesae_sync_queue',
  smart_scale_google_oauth_token: 'pesae_google_oauth_token',
  smart_scale_sheets_ui_include_metrics: 'pesae_sheets_ui_include_metrics',
  smart_scale_sheets_ui_include_pets: 'pesae_sheets_ui_include_pets'
};

const NEW_TO_LEGACY_KEY_MAP: Partial<Record<MigrationStorageKey, string>> = Object.fromEntries(
  Object.entries(LEGACY_TO_MIGRATION_KEY_MAP).map(([legacyKey, nextKey]) => [nextKey, legacyKey])
);

const ALLOWED_KEY_SET = new Set<string>(MIGRATION_LOCAL_STORAGE_KEYS);

const ARRAY_MERGE_KEYS: readonly MigrationStorageKey[] = [
  'pesae_users',
  'pesae_measurements',
  'pesae_habit_logs',
  'pesae_fasting_sessions',
  'pesae_pets',
  'pesae_pet_measurements',
  'pesae_sync_queue'
];

const DATA_PRESENCE_KEYS: readonly MigrationStorageKey[] = [
  'pesae_users',
  'pesae_measurements',
  'pesae_pets',
  'pesae_pet_measurements',
  'pesae_habit_logs',
  'pesae_fasting_sessions',
  'pesae_settings',
  'pesae_sync_config'
];

export interface SerializedMigrationPhoto {
  measurementId: string;
  base64: string;
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  updatedAt: string;
}

export interface MigrationPayload {
  version: typeof MIGRATION_PROTOCOL_VERSION;
  sourceOrigin: string;
  exportedAt: string;
  localStorage: Partial<Record<MigrationStorageKey, string>>;
  photos: SerializedMigrationPhoto[];
}

export interface MigrationApplySummary {
  mode: 'merge' | 'overwrite';
  usersAdded: number;
  measurementsAdded: number;
  petsAdded: number;
  photosImported: number;
  duplicatesSkipped: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const getDefaultStorage = (): StorageLike | null => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
};

export const isLegacyDomain = (hostname?: string): boolean => {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')).toLowerCase();
  return host === LEGACY_APP_HOST;
};

export const isNewDomain = (hostname?: string): boolean => {
  const host = (hostname ?? (typeof window !== 'undefined' ? window.location.hostname : '')).toLowerCase();
  return host === NEW_APP_HOST;
};

export const isAllowedMigrationOrigin = (origin: string, expectedOrigin: string): boolean => {
  if (!origin || !expectedOrigin) return false;
  return origin === expectedOrigin;
};

export const shouldShowLegacyMigrationBanner = (
  hostname?: string,
  storage: StorageLike | null = getDefaultStorage()
): boolean => {
  if (!isLegacyDomain(hostname)) return false;
  return hasMigratableLocalData(storage);
};

const isUntouchedDefaultUser = (item: unknown): boolean => isDefaultProfile(item);

const readStorageKeyWithLegacyFallback = (
  storage: StorageLike,
  key: MigrationStorageKey
): string | null => {
  const current = storage.getItem(key);
  if (typeof current === 'string') return current;
  const legacyKey = NEW_TO_LEGACY_KEY_MAP[key];
  return legacyKey ? storage.getItem(legacyKey) : null;
};

export const hasMigratableLocalData = (
  storage: StorageLike | null = getDefaultStorage()
): boolean => {
  if (!storage) return false;
  for (const key of DATA_PRESENCE_KEYS) {
    const raw = readStorageKeyWithLegacyFallback(storage, key);
    if (!raw || raw.trim().length === 0) continue;
    try {
      const parsed = JSON.parse(raw);
      if (key === 'pesae_users' && Array.isArray(parsed)) {
        if (parsed.length > 1) return true;
        if (parsed.length === 1 && !isUntouchedDefaultUser(parsed[0])) return true;
        continue;
      }
      if (Array.isArray(parsed) && parsed.length > 0) return true;
      if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) return true;
    } catch {
      return true;
    }
  }
  return false;
};

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
};

const base64ToBytes = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const bytesToBase64Url = (bytes: Uint8Array): string =>
  bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');

const base64UrlToBytes = (input: string): Uint8Array => {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  return base64ToBytes(padded + '='.repeat(padLen));
};

const isPlainRecord = (val: unknown): val is Record<string, unknown> =>
  Boolean(val && typeof val === 'object' && !Array.isArray(val));

const isValidPhotoItem = (item: unknown): item is SerializedMigrationPhoto => {
  if (!isPlainRecord(item)) return false;
  if (typeof item.measurementId !== 'string' || !item.measurementId.trim()) return false;
  if (typeof item.base64 !== 'string' || !item.base64.trim()) return false;
  if (typeof item.mimeType !== 'string' || !item.mimeType.startsWith('image/')) return false;
  if (typeof item.sizeBytes !== 'number' || !Number.isFinite(item.sizeBytes)) return false;
  if (item.sizeBytes < 0 || item.sizeBytes > MAX_PHOTO_BYTES_FOR_TRANSFER) return false;
  if (typeof item.updatedAt !== 'string' || !item.updatedAt.trim()) return false;
  return true;
};

export const validateMigrationPayload = (raw: unknown): MigrationPayload | null => {
  if (!isPlainRecord(raw)) return null;
  if (raw.version !== MIGRATION_PROTOCOL_VERSION) return null;
  if (typeof raw.sourceOrigin !== 'string' || !raw.sourceOrigin.trim()) return null;
  if (typeof raw.exportedAt !== 'string' || !Number.isFinite(Date.parse(raw.exportedAt))) {
    return null;
  }
  if (!isPlainRecord(raw.localStorage)) return null;

  const filteredStorage: Partial<Record<MigrationStorageKey, string>> = {};
  for (const [rawKey, value] of Object.entries(raw.localStorage)) {
    const isDirectKey = ALLOWED_KEY_SET.has(rawKey);
    const mappedKey = isDirectKey
      ? (rawKey as MigrationStorageKey)
      : LEGACY_TO_MIGRATION_KEY_MAP[rawKey];
    if (!mappedKey) continue;
    if (typeof value !== 'string') return null;
    if (isDirectKey || !(mappedKey in filteredStorage)) {
      filteredStorage[mappedKey] = value;
    }
  }

  const photos: SerializedMigrationPhoto[] = [];
  if (raw.photos !== undefined) {
    if (!Array.isArray(raw.photos)) return null;
    for (const item of raw.photos) {
      if (!isValidPhotoItem(item)) return null;
      photos.push({
        measurementId: item.measurementId,
        base64: item.base64,
        mimeType: item.mimeType,
        sizeBytes: item.sizeBytes,
        width: typeof item.width === 'number' && Number.isFinite(item.width) ? item.width : undefined,
        height: typeof item.height === 'number' && Number.isFinite(item.height) ? item.height : undefined,
        updatedAt: item.updatedAt
      });
    }
  }

  return {
    version: MIGRATION_PROTOCOL_VERSION,
    sourceOrigin: raw.sourceOrigin,
    exportedAt: raw.exportedAt,
    localStorage: filteredStorage,
    photos
  };
};

export const collectLocalMigrationPayload = async (
  options?: {
    storage?: StorageLike | null;
    sourceOrigin?: string;
    includePhotos?: boolean;
  }
): Promise<MigrationPayload> => {
  const storage = options?.storage ?? getDefaultStorage();
  const sourceOrigin =
    options?.sourceOrigin ?? (typeof window !== 'undefined' ? window.location.origin : LEGACY_APP_ORIGIN);
  const includePhotos = options?.includePhotos ?? true;

  const data: Partial<Record<MigrationStorageKey, string>> = {};
  if (storage) {
    for (const key of MIGRATION_LOCAL_STORAGE_KEYS) {
      const value = readStorageKeyWithLegacyFallback(storage, key);
      if (typeof value === 'string') {
        data[key] = value;
      }
    }
  }

  const photos: SerializedMigrationPhoto[] = [];
  if (includePhotos && PhotoStorageService.isSupported()) {
    const rawPhotos = await PhotoStorageService.listAllPhotos();
    for (const p of rawPhotos) {
      if (p.sizeBytes > MAX_PHOTO_BYTES_FOR_TRANSFER) continue;
      photos.push({
        measurementId: p.measurementId,
        base64: bytesToBase64(new Uint8Array(p.data)),
        mimeType: p.mimeType || 'image/jpeg',
        sizeBytes: p.sizeBytes ?? p.data.byteLength,
        width: p.width,
        height: p.height,
        updatedAt: p.updatedAt || new Date().toISOString()
      });
    }
  }

  return {
    version: MIGRATION_PROTOCOL_VERSION,
    sourceOrigin,
    exportedAt: new Date().toISOString(),
    localStorage: data,
    photos
  };
};

const safeParseArray = (raw: string | null | undefined): Record<string, unknown>[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPlainRecord);
  } catch {
    return [];
  }
};

const getItemDedupKey = (key: MigrationStorageKey, item: Record<string, unknown>): string | null => {
  if (key === 'pesae_measurements') {
    const userId = typeof item.userId === 'string' ? item.userId : '';
    const ts = typeof item.timestamp === 'string' ? item.timestamp : '';
    const weight = typeof item.weightKg === 'number' ? String(item.weightKg) : '';
    if (ts) {
      return `${userId}::${getTimestampDedupKey(ts)}::${weight}`;
    }
    return typeof item.id === 'string' ? item.id : null;
  }
  if (typeof item.id === 'string' && item.id.trim()) {
    return item.id.trim();
  }
  return null;
};

const mergeArrays = (
  key: MigrationStorageKey,
  existingRaw: string | null,
  incomingRaw: string
): { merged: Record<string, unknown>[]; added: number; duplicatesSkipped: number } => {
  const rawExisting = safeParseArray(existingRaw);
  const incoming = safeParseArray(incomingRaw);

  // Se o domínio novo tiver apenas o perfil padrão não editado criado no boot,
  // substitui pelo(s) perfil(is) vindo(s) do domínio legado para não perder customizações.
  const existing =
    key === 'pesae_users' &&
    rawExisting.length === 1 &&
    isUntouchedDefaultUser(rawExisting[0]) &&
    incoming.length > 0
      ? []
      : rawExisting;

  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();

  for (const item of existing) {
    if (typeof item.id === 'string' && item.id.trim()) {
      seenIds.add(item.id.trim());
    }
    const dedupKey = getItemDedupKey(key, item);
    if (dedupKey) seenKeys.add(dedupKey);
  }

  const merged = [...existing];
  let added = 0;
  let duplicatesSkipped = 0;

  for (const item of incoming) {
    const itemId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : null;
    const dedupKey = getItemDedupKey(key, item);
    const isDuplicate =
      (itemId !== null && seenIds.has(itemId)) ||
      (dedupKey !== null && seenKeys.has(dedupKey));

    if (isDuplicate) {
      duplicatesSkipped += 1;
      continue;
    }

    merged.push(item);
    added += 1;
    if (itemId) seenIds.add(itemId);
    if (dedupKey) seenKeys.add(dedupKey);
  }

  return { merged, added, duplicatesSkipped };
};

export const detectMigrationConflict = (
  payload: MigrationPayload,
  storage: StorageLike | null = getDefaultStorage()
): boolean => {
  if (!storage) return false;
  if (!hasMigratableLocalData(storage)) return false;

  for (const key of ARRAY_MERGE_KEYS) {
    const existingRaw = storage.getItem(key);
    const incomingRaw = payload.localStorage[key];
    if (!existingRaw || !incomingRaw) continue;
    const existing = safeParseArray(existingRaw);
    const incoming = safeParseArray(incomingRaw);
    if (existing.length === 0 || incoming.length === 0) continue;

    if (JSON.stringify(existing) !== JSON.stringify(incoming)) {
      return true;
    }
  }

  return false;
};

export const applyMigrationPayload = async (
  payload: MigrationPayload,
  mode: 'merge' | 'overwrite',
  options?: {
    storage?: StorageLike | null;
    persistPhotos?: boolean;
  }
): Promise<MigrationApplySummary> => {
  const storage = options?.storage ?? getDefaultStorage();
  const persistPhotos = options?.persistPhotos ?? true;

  let usersAdded = 0;
  let measurementsAdded = 0;
  let petsAdded = 0;
  let duplicatesSkipped = 0;
  let photosImported = 0;

  const hasRealLocalData = hasMigratableLocalData(storage);

  if (storage) {
    for (const key of MIGRATION_LOCAL_STORAGE_KEYS) {
      const incomingRaw = payload.localStorage[key];
      if (typeof incomingRaw !== 'string') continue;

      if (mode === 'overwrite') {
        storage.setItem(key, incomingRaw);
        const parsed = safeParseArray(incomingRaw);
        if (key === 'pesae_users') usersAdded = parsed.length;
        if (key === 'pesae_measurements') measurementsAdded = parsed.length;
        if (key === 'pesae_pets') petsAdded = parsed.length;
        continue;
      }

      if (ARRAY_MERGE_KEYS.includes(key)) {
        const result = mergeArrays(key, storage.getItem(key), incomingRaw);
        storage.setItem(key, JSON.stringify(result.merged));
        duplicatesSkipped += result.duplicatesSkipped;
        if (key === 'pesae_users') usersAdded = result.added;
        if (key === 'pesae_measurements') measurementsAdded = result.added;
        if (key === 'pesae_pets') petsAdded = result.added;
      } else if (key === 'pesae_active_user_id') {
        const currentActiveId = storage.getItem(key);
        if (!currentActiveId || (!hasRealLocalData && currentActiveId === 'default-user')) {
          storage.setItem(key, incomingRaw);
        }
      } else if (
        key === 'pesae_settings' ||
        key === 'pesae_sync_config' ||
        key === 'pesae_habit_modules'
      ) {
        const existingRaw = storage.getItem(key);
        if (!existingRaw) {
          storage.setItem(key, incomingRaw);
        } else {
          try {
            const existingObj = JSON.parse(existingRaw);
            const incomingObj = JSON.parse(incomingRaw);
            if (isPlainRecord(existingObj) && isPlainRecord(incomingObj)) {
              storage.setItem(key, JSON.stringify({ ...incomingObj, ...existingObj }));
            }
          } catch {
            // Preserve existing non-parseable value
          }
        }
      } else if (!storage.getItem(key)) {
        storage.setItem(key, incomingRaw);
      }
    }
  }

  if (persistPhotos && payload.photos.length > 0 && PhotoStorageService.isSupported()) {
    for (const photo of payload.photos) {
      if (mode === 'merge') {
        const existing = await PhotoStorageService.getPhoto(photo.measurementId);
        if (existing) {
          duplicatesSkipped += 1;
          continue;
        }
      }
      const bytes = base64ToBytes(photo.base64);
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const stored: StoredPhotoPayload = {
        measurementId: photo.measurementId,
        data: buffer,
        mimeType: photo.mimeType,
        sizeBytes: buffer.byteLength,
        width: photo.width,
        height: photo.height,
        updatedAt: photo.updatedAt
      };
      await PhotoStorageService.putRawPhoto(stored);
      photosImported += 1;
    }
  }

  return {
    mode,
    usersAdded,
    measurementsAdded,
    petsAdded,
    photosImported,
    duplicatesSkipped
  };
};

const compressUtf8Gzip = async (text: string): Promise<Uint8Array | null> => {
  if (typeof CompressionStream === 'undefined') return null;
  try {
    const input = new TextEncoder().encode(text);
    const stream = new Blob([input]).stream().pipeThrough(new CompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
};

const decompressUtf8Gzip = async (bytes: Uint8Array): Promise<string | null> => {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const cleanBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    const stream = new Blob([cleanBuffer]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  } catch {
    return null;
  }
};

const encodePayloadToHashString = async (payload: MigrationPayload): Promise<string> => {
  const json = JSON.stringify(payload);
  const gzipped = await compressUtf8Gzip(json);
  if (gzipped) {
    return `${MIGRATION_HASH_PREFIX}g1.${bytesToBase64Url(gzipped)}`;
  }
  const plainBytes = new TextEncoder().encode(json);
  return `${MIGRATION_HASH_PREFIX}p1.${bytesToBase64Url(plainBytes)}`;
};

export const encodeMigrationHash = async (
  payload: MigrationPayload,
  maxLength: number = MAX_MIGRATION_HASH_LENGTH
): Promise<{ hash: string; photosOmitted: boolean }> => {
  const fullHash = await encodePayloadToHashString(payload);
  if (fullHash.length <= maxLength || payload.photos.length === 0) {
    return { hash: fullHash, photosOmitted: false };
  }
  const withoutPhotos: MigrationPayload = { ...payload, photos: [] };
  const strippedHash = await encodePayloadToHashString(withoutPhotos);
  return { hash: strippedHash, photosOmitted: true };
};

export const decodeMigrationHash = async (hash: string): Promise<MigrationPayload | null> => {
  if (!hash || !hash.startsWith(MIGRATION_HASH_PREFIX)) return null;
  const encoded = hash.slice(MIGRATION_HASH_PREFIX.length);
  if (!encoded) return null;

  let jsonText: string | null = null;
  try {
    if (encoded.startsWith('g1.')) {
      const bytes = base64UrlToBytes(encoded.slice(3));
      jsonText = await decompressUtf8Gzip(bytes);
    } else if (encoded.startsWith('p1.')) {
      const bytes = base64UrlToBytes(encoded.slice(3));
      jsonText = new TextDecoder().decode(bytes);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (!jsonText) return null;
  try {
    const parsed = JSON.parse(jsonText);
    return validateMigrationPayload(parsed);
  } catch {
    return null;
  }
};

export const clearMigrationHash = (): void => {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  if (!window.location.hash.startsWith(MIGRATION_HASH_PREFIX)) return;
  window.history.replaceState(
    window.history.state ?? null,
    '',
    `${window.location.pathname}${window.location.search}`
  );
};
