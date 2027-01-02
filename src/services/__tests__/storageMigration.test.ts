import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEGACY_STORAGE_KEY_PAIRS,
  StorageMigrationTarget,
  migrateLegacyLocalStorage
} from '../storageMigration';
import { resolveSheetsWorkerEndpoint } from '../sheetsSync';

const createMemoryStorage = (
  initial: Record<string, string> = {}
): StorageMigrationTarget & { data: Record<string, string> } => {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key] : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    }
  };
};

describe('storageMigration', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('migra todas as 16 chaves smart_scale_* para pesae_* no boot e remove as chaves legadas', () => {
    const initial: Record<string, string> = {};
    for (const [legacyKey, nextKey] of LEGACY_STORAGE_KEY_PAIRS) {
      initial[legacyKey] = `valor-${nextKey}`;
    }

    const storage = createMemoryStorage(initial);
    const result = migrateLegacyLocalStorage(storage);

    expect(result.migratedKeys).toHaveLength(LEGACY_STORAGE_KEY_PAIRS.length);
    expect(result.removedKeys).toHaveLength(LEGACY_STORAGE_KEY_PAIRS.length);

    for (const [legacyKey, nextKey] of LEGACY_STORAGE_KEY_PAIRS) {
      expect(storage.getItem(nextKey)).toBe(`valor-${nextKey}`);
      expect(storage.getItem(legacyKey)).toBeNull();
    }

    // Idempotência: segunda execução não altera nem falha
    const secondRun = migrateLegacyLocalStorage(storage);
    expect(secondRun.migratedKeys).toEqual([]);
    expect(secondRun.removedKeys).toEqual([]);
  });

  it('substitui perfil default-user não customizado pelos dados legados e preserva dados já personalizados', () => {
    const storage = createMemoryStorage({
      smart_scale_users: JSON.stringify([{ id: 'u1', name: 'Gabriel' }]),
      smart_scale_active_user_id: 'u1',
      smart_scale_measurements: JSON.stringify([{ id: 'm1', weightKg: 72.5 }]),
      smart_scale_settings: JSON.stringify({ themeMode: 'light' }),
      pesae_users: JSON.stringify([
        {
          id: 'default-user',
          name: 'Meu Perfil',
          gender: 'male',
          heightCm: 175,
          birthDate: '1995-06-15',
          activityLevel: 'moderate',
          targetWeightKg: 72
        }
      ]),
      pesae_active_user_id: 'default-user',
      pesae_measurements: JSON.stringify([]),
      pesae_settings: JSON.stringify({ themeMode: 'dark' })
    });

    migrateLegacyLocalStorage(storage);

    expect(JSON.parse(storage.getItem('pesae_users') || '[]')).toEqual([
      { id: 'u1', name: 'Gabriel' }
    ]);
    expect(storage.getItem('pesae_active_user_id')).toBe('u1');
    expect(JSON.parse(storage.getItem('pesae_measurements') || '[]')).toEqual([
      { id: 'm1', weightKg: 72.5 }
    ]);
    // Já existia configuração pesae_settings: deve ser preservada
    expect(JSON.parse(storage.getItem('pesae_settings') || '{}')).toEqual({
      themeMode: 'dark'
    });
    expect(storage.getItem('smart_scale_users')).toBeNull();
    expect(storage.getItem('smart_scale_settings')).toBeNull();
  });

  it('não remove chave legada se setItem falhar por quota ou restrição', () => {
    const storage: StorageMigrationTarget = {
      getItem: (key) => (key === 'smart_scale_settings' ? '{"themeMode":"dark"}' : null),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: vi.fn()
    };

    const result = migrateLegacyLocalStorage(storage);
    expect(result.migratedKeys).toEqual([]);
    expect(result.removedKeys).toEqual([]);
    expect(storage.removeItem).not.toHaveBeenCalled();
  });

  it('resolve PRODUCTION_WORKER_ENDPOINT para pesae.apenasgabs.dev no app nativo Capacitor', () => {
    vi.stubEnv('VITE_SHEETS_WORKER_URL', '');
    vi.stubGlobal('window', {
      location: { origin: 'https://localhost' }
    });

    expect(resolveSheetsWorkerEndpoint()).toBe('https://pesae.apenasgabs.dev/api/sheets-sync');
  });
});
