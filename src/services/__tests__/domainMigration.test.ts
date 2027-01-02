import { describe, expect, it } from 'vitest';
import {
  LEGACY_APP_HOST,
  LEGACY_APP_ORIGIN,
  MAX_MIGRATION_HASH_LENGTH,
  MIGRATION_PROTOCOL_VERSION,
  NEW_APP_HOST,
  NEW_APP_ORIGIN,
  MigrationPayload,
  StorageLike,
  applyMigrationPayload,
  decodeMigrationHash,
  detectMigrationConflict,
  encodeMigrationHash,
  hasMigratableLocalData,
  isAllowedMigrationOrigin,
  isLegacyDomain,
  isNewDomain,
  shouldShowLegacyMigrationBanner,
  validateMigrationPayload
} from '../domainMigration';

const createMemoryStorage = (initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } => {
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

describe('domainMigration', () => {
  it('identifica corretamente domínio legado e domínio novo', () => {
    expect(isLegacyDomain(LEGACY_APP_HOST)).toBe(true);
    expect(isLegacyDomain(NEW_APP_HOST)).toBe(false);
    expect(isLegacyDomain('localhost')).toBe(false);

    expect(isNewDomain(NEW_APP_HOST)).toBe(true);
    expect(isNewDomain(LEGACY_APP_HOST)).toBe(false);
  });

  it('valida origem estritamente sem aceitar subdomínios ou prefixos forjados', () => {
    expect(isAllowedMigrationOrigin(LEGACY_APP_ORIGIN, LEGACY_APP_ORIGIN)).toBe(true);
    expect(isAllowedMigrationOrigin(NEW_APP_ORIGIN, NEW_APP_ORIGIN)).toBe(true);
    expect(isAllowedMigrationOrigin(`${LEGACY_APP_ORIGIN}.evil.com`, LEGACY_APP_ORIGIN)).toBe(false);
    expect(isAllowedMigrationOrigin('http://scale.apenasgabs.dev', LEGACY_APP_ORIGIN)).toBe(false);
    expect(isAllowedMigrationOrigin('', LEGACY_APP_ORIGIN)).toBe(false);
  });

  it('exibe banner no domínio antigo apenas quando existem dados locais salvos', () => {
    const emptyStorage = createMemoryStorage();
    expect(hasMigratableLocalData(emptyStorage)).toBe(false);
    expect(shouldShowLegacyMigrationBanner(LEGACY_APP_HOST, emptyStorage)).toBe(false);

    const populatedStorage = createMemoryStorage({
      pesae_users: JSON.stringify([{ id: 'u1', name: 'Ana' }])
    });
    expect(hasMigratableLocalData(populatedStorage)).toBe(true);
    expect(shouldShowLegacyMigrationBanner(LEGACY_APP_HOST, populatedStorage)).toBe(true);
    expect(shouldShowLegacyMigrationBanner(NEW_APP_HOST, populatedStorage)).toBe(false);
  });

  it('valida payload e descarta chaves fora da allowlist', () => {
    const validated = validateMigrationPayload({
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([{ id: 'u1', name: 'Gabriel' }]),
        evil_injected_key: 'malicious'
      },
      photos: [
        {
          measurementId: 'm1',
          base64: 'AAAA',
          mimeType: 'image/jpeg',
          sizeBytes: 3,
          updatedAt: '2026-12-26T21:00:00.000Z'
        }
      ]
    });

    expect(validated).not.toBeNull();
    expect(validated?.localStorage.pesae_users).toBeTruthy();
    expect('evil_injected_key' in (validated?.localStorage ?? {})).toBe(false);
    expect(validated?.photos).toHaveLength(1);

    expect(validateMigrationPayload({ version: 999 })).toBeNull();
    expect(
      validateMigrationPayload({
        version: MIGRATION_PROTOCOL_VERSION,
        sourceOrigin: LEGACY_APP_ORIGIN,
        exportedAt: '2026-12-26T21:00:00.000Z',
        localStorage: { pesae_users: 123 }
      })
    ).toBeNull();
    expect(
      validateMigrationPayload({
        version: MIGRATION_PROTOCOL_VERSION,
        sourceOrigin: LEGACY_APP_ORIGIN,
        exportedAt: '2026-12-26T21:00:00.000Z',
        localStorage: {},
        photos: [
          {
            measurementId: 'm1',
            base64: 'AAAA',
            mimeType: 'text/html',
            sizeBytes: 3,
            updatedAt: '2026-12-26T21:00:00.000Z'
          }
        ]
      })
    ).toBeNull();
  });

  it('codifica e decodifica hash #migrate= comprimido com round-trip fiel', async () => {
    const payload: MigrationPayload = {
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([{ id: 'u1', name: 'Marina' }]),
        pesae_measurements: JSON.stringify([
          { id: 'm1', userId: 'u1', weightKg: 62.5, timestamp: '2026-12-20T08:00:00.000Z' }
        ])
      },
      photos: []
    };

    const { hash, photosOmitted } = await encodeMigrationHash(payload);
    expect(hash.startsWith('#migrate=')).toBe(true);
    expect(photosOmitted).toBe(false);

    const decoded = await decodeMigrationHash(hash);
    expect(decoded).toEqual(payload);
    expect(await decodeMigrationHash('#migrate=invalid')).toBeNull();
  });

  it('omite fotos no hash #migrate= quando o payload ultrapassa o limite de URL', async () => {
    const payload: MigrationPayload = {
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([{ id: 'u1', name: 'Lucas' }])
      },
      photos: [
        {
          measurementId: 'm1',
          base64: 'A'.repeat(2_000),
          mimeType: 'image/jpeg',
          sizeBytes: 1500,
          updatedAt: '2026-12-26T21:00:00.000Z'
        }
      ]
    };

    const { hash: fullHash } = await encodeMigrationHash(payload, MAX_MIGRATION_HASH_LENGTH);
    const { hash, photosOmitted } = await encodeMigrationHash(payload, Math.max(10, fullHash.length - 5));
    expect(photosOmitted).toBe(true);
    const decoded = await decodeMigrationHash(hash);
    expect(decoded?.photos).toEqual([]);
    expect(decoded?.localStorage.pesae_users).toBe(payload.localStorage.pesae_users);
  });

  it('detecta conflito e faz merge sem duplicar pesagens', async () => {
    const existingStorage = createMemoryStorage({
      pesae_users: JSON.stringify([{ id: 'u1', name: 'Ana' }]),
      pesae_active_user_id: 'u1',
      pesae_measurements: JSON.stringify([
        { id: 'm1', userId: 'u1', weightKg: 60.0, timestamp: '2026-12-20T08:00:00.000Z' }
      ])
    });

    const incoming: MigrationPayload = {
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([
          { id: 'u1', name: 'Ana' },
          { id: 'u2', name: 'Beto' }
        ]),
        pesae_active_user_id: 'u2',
        pesae_measurements: JSON.stringify([
          // Duplicata por timestamp + peso mesmo com id diferente
          { id: 'm1-legacy', userId: 'u1', weightKg: 60.0, timestamp: '2026-12-20T08:00:00.000Z' },
          // Nova pesagem
          { id: 'm2', userId: 'u1', weightKg: 59.8, timestamp: '2026-12-21T08:00:00.000Z' }
        ])
      },
      photos: []
    };

    expect(detectMigrationConflict(incoming, existingStorage)).toBe(true);

    const summary = await applyMigrationPayload(incoming, 'merge', {
      storage: existingStorage,
      persistPhotos: false
    });

    expect(summary.usersAdded).toBe(1);
    expect(summary.measurementsAdded).toBe(1);
    expect(summary.duplicatesSkipped).toBe(2);
    expect(existingStorage.getItem('pesae_active_user_id')).toBe('u1');

    const mergedMeasurements = JSON.parse(existingStorage.getItem('pesae_measurements') || '[]');
    expect(mergedMeasurements).toHaveLength(2);
  });

  it('sobrescreve dados locais quando o usuário escolhe modo overwrite', async () => {
    const existingStorage = createMemoryStorage({
      pesae_users: JSON.stringify([{ id: 'u-old', name: 'Antigo' }]),
      pesae_active_user_id: 'u-old'
    });

    const incoming: MigrationPayload = {
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([{ id: 'u-new', name: 'Novo' }]),
        pesae_active_user_id: 'u-new'
      },
      photos: []
    };

    const summary = await applyMigrationPayload(incoming, 'overwrite', {
      storage: existingStorage,
      persistPhotos: false
    });

    expect(summary.mode).toBe('overwrite');
    expect(summary.usersAdded).toBe(1);
    expect(existingStorage.getItem('pesae_active_user_id')).toBe('u-new');
    expect(JSON.parse(existingStorage.getItem('pesae_users') || '[]')).toEqual([
      { id: 'u-new', name: 'Novo' }
    ]);
  });

  it('ignora perfil default-user não customizado e importa perfil customizado sem falso conflito', async () => {
    const untouchedTargetStorage = createMemoryStorage({
      pesae_users: JSON.stringify([
        {
          id: 'default-user',
          name: 'Meu Perfil',
          gender: 'male',
          heightCm: 175,
          birthDate: '1995-06-15',
          activityLevel: 'moderate',
          targetWeightKg: 72.0,
          createdAt: '2026-12-26T21:00:00.000Z'
        }
      ]),
      pesae_active_user_id: 'default-user'
    });

    expect(hasMigratableLocalData(untouchedTargetStorage)).toBe(false);
    expect(shouldShowLegacyMigrationBanner(LEGACY_APP_HOST, untouchedTargetStorage)).toBe(false);

    const incoming: MigrationPayload = {
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:05:00.000Z',
      localStorage: {
        pesae_users: JSON.stringify([
          {
            id: 'default-user',
            name: 'Gabriel',
            gender: 'male',
            heightCm: 180,
            birthDate: '1995-06-15',
            activityLevel: 'active',
            targetWeightKg: 75,
            createdAt: '2026-01-01T00:00:00.000Z'
          }
        ]),
        pesae_active_user_id: 'default-user',
        pesae_habit_modules: JSON.stringify({ 'default-user': ['water', 'fasting'] })
      },
      photos: []
    };

    expect(detectMigrationConflict(incoming, untouchedTargetStorage)).toBe(false);

    const summary = await applyMigrationPayload(incoming, 'merge', {
      storage: untouchedTargetStorage,
      persistPhotos: false
    });

    expect(summary.usersAdded).toBe(1);
    const savedUsers = JSON.parse(untouchedTargetStorage.getItem('pesae_users') || '[]');
    expect(savedUsers).toHaveLength(1);
    expect(savedUsers[0].name).toBe('Gabriel');
    expect(JSON.parse(untouchedTargetStorage.getItem('pesae_habit_modules') || '{}')).toEqual({
      'default-user': ['water', 'fasting']
    });
  });

  it('aceita payloads legados smart_scale_* vindos de scale.apenasgabs.dev e converte para pesae_*', async () => {
    const validated = validateMigrationPayload({
      version: MIGRATION_PROTOCOL_VERSION,
      sourceOrigin: LEGACY_APP_ORIGIN,
      exportedAt: '2026-12-26T21:00:00.000Z',
      localStorage: {
        smart_scale_users: JSON.stringify([{ id: 'u1', name: 'Gabriel' }]),
        smart_scale_active_user_id: 'u1',
        smart_scale_measurements: JSON.stringify([
          { id: 'm1', userId: 'u1', weightKg: 72.5, timestamp: '2026-12-20T08:00:00.000Z' }
        ]),
        smart_scale_settings: JSON.stringify({ themeMode: 'dark' }),
        evil_injected_key: 'malicious'
      },
      photos: []
    });

    expect(validated).not.toBeNull();
    expect(validated?.localStorage.pesae_users).toBeTruthy();
    expect(validated?.localStorage.pesae_measurements).toBeTruthy();
    expect('smart_scale_users' in (validated?.localStorage ?? {})).toBe(false);
    expect('evil_injected_key' in (validated?.localStorage ?? {})).toBe(false);

    const targetStorage = createMemoryStorage();
    const summary = await applyMigrationPayload(validated!, 'merge', {
      storage: targetStorage,
      persistPhotos: false
    });

    expect(summary.usersAdded).toBe(1);
    expect(summary.measurementsAdded).toBe(1);
    expect(targetStorage.getItem('pesae_active_user_id')).toBe('u1');
    expect(targetStorage.getItem('smart_scale_users')).toBeNull();
    expect(JSON.parse(targetStorage.getItem('pesae_settings') || '{}')).toEqual({
      themeMode: 'dark'
    });
  });
});
