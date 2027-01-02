export interface StorageMigrationTarget {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface LegacyStorageMigrationResult {
  migratedKeys: string[];
  removedKeys: string[];
}

export const LEGACY_STORAGE_KEY_PAIRS: ReadonlyArray<readonly [legacyKey: string, nextKey: string]> = [
  ['smart_scale_users', 'pesae_users'],
  ['smart_scale_active_user_id', 'pesae_active_user_id'],
  ['smart_scale_measurements', 'pesae_measurements'],
  ['smart_scale_settings', 'pesae_settings'],
  ['smart_scale_habit_logs', 'pesae_habit_logs'],
  ['smart_scale_fasting_sessions', 'pesae_fasting_sessions'],
  ['smart_scale_habit_modules', 'pesae_habit_modules'],
  ['smart_scale_pets', 'pesae_pets'],
  ['smart_scale_pet_measurements', 'pesae_pet_measurements'],
  ['smart_scale_sync_config', 'pesae_sync_config'],
  ['smart_scale_sync_queue', 'pesae_sync_queue'],
  ['smart_scale_google_oauth_token', 'pesae_google_oauth_token'],
  ['smart_scale_google_oauth_pkce', 'pesae_google_oauth_pkce'],
  ['smart_scale_google_oauth_native_state', 'pesae_google_oauth_native_state'],
  ['smart_scale_sheets_ui_include_metrics', 'pesae_sheets_ui_include_metrics'],
  ['smart_scale_sheets_ui_include_pets', 'pesae_sheets_ui_include_pets']
];

const ARRAY_STORAGE_KEYS = new Set<string>([
  'pesae_measurements',
  'pesae_habit_logs',
  'pesae_fasting_sessions',
  'pesae_pets',
  'pesae_pet_measurements',
  'pesae_sync_queue'
]);

const isUntouchedDefaultUserProfile = (user: unknown): boolean => {
  if (!user || typeof user !== 'object' || Array.isArray(user)) return false;
  const candidate = user as Record<string, unknown>;
  return (
    candidate.id === 'default-user' &&
    candidate.name === 'Meu Perfil' &&
    candidate.gender === 'male' &&
    candidate.heightCm === 175 &&
    candidate.birthDate === '1995-06-15' &&
    candidate.activityLevel === 'moderate' &&
    (candidate.targetWeightKg === 72 || candidate.targetWeightKg === undefined) &&
    !candidate.avatarColor &&
    !candidate.avatarEmoji
  );
};

const safeParseJson = (raw: string | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

const hasOnlyUntouchedDefaultUsers = (raw: string | null): boolean => {
  const parsed = safeParseJson(raw);
  if (!Array.isArray(parsed)) return false;
  if (parsed.length === 0) return true;
  return parsed.length === 1 && isUntouchedDefaultUserProfile(parsed[0]);
};

const isEmptyArrayJson = (raw: string | null): boolean => {
  const parsed = safeParseJson(raw);
  return Array.isArray(parsed) && parsed.length === 0;
};

const isNonEmptyArrayJson = (raw: string | null): boolean => {
  const parsed = safeParseJson(raw);
  return Array.isArray(parsed) && parsed.length > 0;
};

const getDefaultLocalStorage = (): StorageMigrationTarget | null => {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * Migra automaticamente todas as chaves legadas `smart_scale_*` para `pesae_*`
 * de forma idempotente e segura no boot da aplicação, removendo as chaves antigas após a cópia.
 */
export const migrateLegacyLocalStorage = (
  storage: StorageMigrationTarget | null = getDefaultLocalStorage()
): LegacyStorageMigrationResult => {
  const migratedKeys: string[] = [];
  const removedKeys: string[] = [];
  if (!storage) {
    return { migratedKeys, removedKeys };
  }

  let usersOverwroteDefault = false;

  for (const [legacyKey, nextKey] of LEGACY_STORAGE_KEY_PAIRS) {
    let legacyValue: string | null = null;
    try {
      legacyValue = storage.getItem(legacyKey);
    } catch {
      continue;
    }
    if (legacyValue === null) {
      continue;
    }

    let copiedOrAlreadyPresent = false;
    try {
      const existingNext = storage.getItem(nextKey);
      let shouldWrite = existingNext === null;

      if (!shouldWrite && nextKey === 'pesae_users') {
        if (hasOnlyUntouchedDefaultUsers(existingNext) && isNonEmptyArrayJson(legacyValue)) {
          shouldWrite = true;
          usersOverwroteDefault = true;
        }
      } else if (!shouldWrite && nextKey === 'pesae_active_user_id') {
        if (usersOverwroteDefault && existingNext === 'default-user') {
          shouldWrite = true;
        }
      } else if (!shouldWrite && ARRAY_STORAGE_KEYS.has(nextKey)) {
        if (isEmptyArrayJson(existingNext) && isNonEmptyArrayJson(legacyValue)) {
          shouldWrite = true;
        }
      }

      if (shouldWrite) {
        storage.setItem(nextKey, legacyValue);
        migratedKeys.push(nextKey);
      }
      copiedOrAlreadyPresent = true;
    } catch {
      copiedOrAlreadyPresent = false;
    }

    if (copiedOrAlreadyPresent && typeof storage.removeItem === 'function') {
      try {
        storage.removeItem(legacyKey);
        removedKeys.push(legacyKey);
      } catch {
        // Ignore storage removal errors in restricted environments
      }
    }
  }

  return { migratedKeys, removedKeys };
};
