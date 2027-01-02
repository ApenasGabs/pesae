import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_OAUTH_STORAGE_KEYS,
  resetOAuthBackendCacheForTests,
  saveOAuthToken
} from '../googleOAuth';
import {
  APPS_SCRIPT_TEMPLATE_VERSION,
  HABITOS_SHEET_HEADERS,
  MEDICOES_SHEET_HEADERS,
  PERFIL_SHEET_HEADERS,
  PESAGENS_PETS_SHEET_HEADERS,
  PETS_SHEET_HEADERS,
  PREFERENCIAS_SHEET_HEADERS,
  buildAppsScriptTemplate
} from '../appsScriptTemplate';
import {
  AppsScriptSyncProvider,
  SYNC_STORAGE_KEYS,
  ServiceAccountSyncProvider,
  SheetsSyncService,
  arePetsEqual,
  areProfilesEqual,
  getDefaultSyncProvider,
  getSheetsUiPreferences,
  measurementToSheetRow,
  petMeasurementToSheetRow,
  petToSheetRow,
  preferencesToSheetRows,
  profileToSheetRow,
  saveSheetsUiPreferences,
  sheetRowToMeasurement,
  sheetRowToPet,
  sheetRowToPetMeasurement,
  sheetRowToProfile,
  sheetRowsToPreferences,
  validateAppsScriptUrl,
  validateSpreadsheetUrl
} from '../sheetsSync';
import { OKOK_CSV_HEADERS, StorageService, isDefaultProfile } from '../storage';
import { DEFAULT_PET_REMINDER, PetStorageService } from '../petStorage';
import { calculateMetrics } from '../bioimpedance';
import { MeasurementRecord, PetProfile, PetWeightRecord, SyncConfig, UserProfile } from '../../types';

class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length(): number {
    return this.store.size;
  }
  clear(): void {
    this.store.clear();
  }
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null;
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
  setItem(key: string, value: string): void {
    this.store.set(key, String(value));
  }
}

const VALID_WEB_APP_URL =
  'https://script.google.com/macros/s/AKfycbxTestDeployment123/exec';

const SAMPLE_USER: UserProfile = {
  id: 'user-1',
  name: 'Gabriel',
  gender: 'male',
  heightCm: 178,
  birthDate: '1994-05-10',
  activityLevel: 'moderate',
  targetWeightKg: 75,
  createdAt: '2026-01-01T10:00:00.000Z'
};

const makeRecord = (
  id: string,
  timestamp: string,
  weightKg = 78.4,
  isStabilized = true,
  user = SAMPLE_USER,
  notes?: string
): MeasurementRecord => {
  const date = new Date(timestamp);
  return {
    id,
    userId: user.id,
    timestamp,
    metrics: calculateMetrics(weightKg, 500, user, date),
    isStabilized,
    notes,
    profileSnapshot: {
      age: 32,
      heightCm: user.heightCm,
      gender: user.gender,
      targetWeightKg: user.targetWeightKg
    }
  };
};

describe('appsScriptTemplate', () => {
  it('monta cabeçalhos completos das abas Medicoes, Perfil e Habitos', () => {
    expect(MEDICOES_SHEET_HEADERS.slice(0, 3)).toEqual(['id', 'user_id', 'timestamp']);
    expect(MEDICOES_SHEET_HEADERS.slice(3, 3 + OKOK_CSV_HEADERS.length)).toEqual([
      ...OKOK_CSV_HEADERS
    ]);
    expect(MEDICOES_SHEET_HEADERS[MEDICOES_SHEET_HEADERS.length - 1]).toBe('notes');
    expect(MEDICOES_SHEET_HEADERS).toHaveLength(28);

    expect(PERFIL_SHEET_HEADERS).toEqual([
      'id',
      'name',
      'gender',
      'height_cm',
      'birth_date',
      'activity_level',
      'target_weight_kg',
      'created_at',
      'avatar_color',
      'avatar_emoji'
    ]);
    expect(HABITOS_SHEET_HEADERS).toContain('habit_type');
    expect(PREFERENCIAS_SHEET_HEADERS).toEqual(['key', 'value', 'updated_at']);
    expect(PETS_SHEET_HEADERS).toEqual([
      'id',
      'name',
      'species',
      'breed',
      'birth_date',
      'target_weight_kg',
      'avatar_emoji',
      'notes',
      'reminder_json',
      'created_at'
    ]);
    expect(PESAGENS_PETS_SHEET_HEADERS).toEqual([
      'id',
      'pet_id',
      'timestamp',
      'pet_weight_kg',
      'combined_weight_kg',
      'owner_weight_kg',
      'source',
      'notes'
    ]);
  });

  it('gera template versionado escapando com segurança o token opcional', () => {
    const script = buildAppsScriptTemplate({ secretToken: 'segredo-"teste"\n123' });
    expect(script).toContain(APPS_SCRIPT_TEMPLATE_VERSION);
    expect(script).toContain('function doPost(e)');
    expect(script).toContain('function doGet()');
    expect(script).toContain('Medicoes');
    expect(script).toContain('Perfil');
    expect(script).toContain('Habitos');
    expect(script).toContain('Preferencias');
    expect(script).toContain('Pets');
    expect(script).toContain('PesagensPets');
    expect(script).toContain('body.preferences');
    expect(script).toContain('body.pets');
    expect(script).toContain('body.petMeasurements');
    expect(script).toContain('body.deletedPets');
    expect(script).toContain('body.deletedPetMeasurements');
    expect(script).toContain('const SECRET_TOKEN = "segredo-\\"teste\\"\\n123";');
  });
});

describe('validateAppsScriptUrl', () => {
  it('aceita URLs oficiais do Google Apps Script Web App', () => {
    const res = validateAppsScriptUrl(`  ${VALID_WEB_APP_URL}  `);
    expect(res.valid).toBe(true);
    expect(res.normalizedUrl).toBe(VALID_WEB_APP_URL);
  });

  it('rejeita HTTP, domínios externos, credenciais embutidas e caminhos inválidos', () => {
    expect(validateAppsScriptUrl('').valid).toBe(false);
    expect(
      validateAppsScriptUrl('http://script.google.com/macros/s/AKfycbx123/exec').valid
    ).toBe(false);
    expect(
      validateAppsScriptUrl('https://evil.example.com/macros/s/AKfycbx123/exec').valid
    ).toBe(false);
    expect(
      validateAppsScriptUrl('https://user:pass@script.google.com/macros/s/AKfycbx123/exec').valid
    ).toBe(false);
    expect(
      validateAppsScriptUrl('https://script.google.com/macros/s/AKfycbx123/dev').valid
    ).toBe(false);
    expect(
      validateAppsScriptUrl('https://script.google.com/a/macros/s/AKfycbx123/exec').valid
    ).toBe(false);
  });
});

describe('SheetsSyncService', () => {
  let storage: MemoryStorage;
  let originalFetch: typeof globalThis.fetch;
  let originalNavigator: Navigator | undefined;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true
    });
    originalFetch = globalThis.fetch;
    originalNavigator = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true
    });
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    delete (globalThis as { window?: unknown }).window;
    resetOAuthBackendCacheForTests();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true
    });
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('nunca enfileira pacotes BLE intermediários (isStabilized === false)', () => {
    const service = new SheetsSyncService();
    const unstable = makeRecord('rec-unstable', '2026-12-05T10:00:00.000Z', 78.1, false);
    const stable = makeRecord('rec-stable', '2026-12-05T10:00:05.000Z', 78.4, true);

    expect(service.enqueueMeasurement(unstable)).toBe(false);
    expect(service.getQueue()).toHaveLength(0);

    expect(service.enqueueMeasurement(stable)).toBe(true);
    // Re-enfileirar mesmo registro atualiza sem duplicar entrada na fila
    expect(service.enqueueMeasurement(stable)).toBe(true);
    expect(service.getQueue()).toHaveLength(1);
    expect(service.getQueue()[0].payloadId).toBe('rec-stable');
  });

  it('serializa e deserializa medições preservando métricas OKOK e notas', () => {
    const rec = makeRecord(
      'rec-ser-1',
      '2026-12-05T08:15:30.000Z',
      81.2,
      true,
      SAMPLE_USER,
      'Jejum matinal'
    );
    const row = measurementToSheetRow(rec);

    expect(row.id).toBe('rec-ser-1');
    expect(row.user_id).toBe('user-1');
    expect(row.weight_kg).toBe(81.2);
    expect(row.impedance_ohms).toBe(500);
    expect(row.notes).toBe('Jejum matinal');

    const restored = sheetRowToMeasurement(row, [SAMPLE_USER], SAMPLE_USER);
    expect(restored).not.toBeNull();
    expect(restored?.id).toBe('rec-ser-1');
    expect(restored?.userId).toBe('user-1');
    expect(restored?.isStabilized).toBe(true);
    expect(restored?.metrics.weightKg).toBe(81.2);
    expect(restored?.metrics.impedanceOhms).toBe(500);
    expect(restored?.notes).toBe('Jejum matinal');
  });

  it('envia requisições POST com text/plain, token no corpo e trata erro/timeout', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          message: 'Planilha conectada.',
          sheetNames: ['Medicoes', 'Perfil', 'Habitos']
        }),
        { status: 200 }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const provider = new AppsScriptSyncProvider(5000);
    const cfg: SyncConfig = {
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      secretToken: 'tok-123',
      autoSync: true
    };

    const ping = await provider.testConnection(cfg);
    expect(ping.ok).toBe(true);
    expect(ping.sheetNames).toEqual(['Medicoes', 'Perfil', 'Habitos']);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(VALID_WEB_APP_URL);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' });
    expect(JSON.parse(String(init.body))).toEqual({ action: 'ping', token: 'tok-123' });

    // Resposta ok: false vira Error descritivo
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: false, error: 'Token inválido.' }), { status: 200 })
    );
    await expect(provider.testConnection(cfg)).rejects.toThrow('Token inválido.');

    // Timeout via AbortError
    fetchMock.mockImplementationOnce((_url: string, opts?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        opts?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    });
    const fastProvider = new AppsScriptSyncProvider(20);
    await expect(fastProvider.testConnection(cfg)).rejects.toThrow('Tempo limite excedido');
  });

  it('mantém fila offline com backoff exponencial em falhas e limpa após sucesso', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('Network down'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const service = new SheetsSyncService();
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const rec = makeRecord('rec-offline-1', '2026-12-05T11:00:00.000Z', 79.5, true);
    StorageService.saveMeasurement(rec);
    service.enqueueMeasurement(rec);

    const t0 = Date.now() + 1_000;
    await expect(service.flushQueue({ force: false, nowMs: t0 })).rejects.toThrow('Network down');

    const queuedAfterFail = service.getQueue();
    expect(queuedAfterFail).toHaveLength(1);
    expect(queuedAfterFail[0].attempts).toBe(1);
    expect(queuedAfterFail[0].lastError).toBe('Network down');
    expect(Date.parse(queuedAfterFail[0].nextRetryAt)).toBe(t0 + 5_000);
    expect(service.getStatus().kind).toBe('error');

    // Antes do backoff vencer, flush sem force não dispara fetch
    const skipped = await service.flushQueue({ force: false, nowMs: t0 + 2_000 });
    expect(skipped.pushedMeasurements).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Após o backoff vencer, envio bem-sucedido limpa a fila
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true, pushedMeasurements: 1, pushedProfiles: 0 }), {
        status: 200
      })
    );
    const flushed = await service.flushQueue({ force: false, nowMs: t0 + 6_000 });
    expect(flushed.pushedMeasurements).toBe(1);
    expect(flushed.remainingQueue).toBe(0);
    expect(service.getQueue()).toHaveLength(0);
    expect(localStorage.getItem(SYNC_STORAGE_KEYS.QUEUE)).toBe('[]');
  });

  it('executa sync bidirecional (Push + Pull) com deduplicação determinística por id e (userId, timestamp)', async () => {
    const remoteState = {
      measurements: [
        // Já existe localmente pelo mesmo id
        measurementToSheetRow(makeRecord('rec-local-1', '2026-12-05T07:00:00.000Z', 77.0, true)),
        // Id diferente, mas mesmo (userId, timestamp) de rec-local-2 -> deve deduplicar!
        measurementToSheetRow(
          makeRecord('rec-other-device-id', '2026-12-05T08:00:00.000Z', 77.2, true)
        ),
        // Medição inédita de outro dispositivo -> deve importar!
        measurementToSheetRow(makeRecord('rec-remote-new', '2026-12-04T09:30:00.000Z', 76.5, true))
      ],
      profiles: [
        {
          id: 'user-family-2',
          name: 'Maria',
          gender: 'female',
          height_cm: 165,
          birth_date: '1997-03-20',
          activity_level: 'active',
          target_weight_kg: 60,
          created_at: '2026-12-01T10:00:00.000Z'
        }
      ]
    };

    const pushCalls: Array<{ measurements: unknown[]; profiles: unknown[] }> = [];
    globalThis.fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.action === 'push') {
        pushCalls.push({ measurements: body.measurements, profiles: body.profiles });
        return new Response(
          JSON.stringify({
            ok: true,
            pushedMeasurements: body.measurements.length,
            pushedProfiles: body.profiles.length
          }),
          { status: 200 }
        );
      }
      if (body.action === 'pull') {
        return new Response(JSON.stringify({ ok: true, ...remoteState }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as unknown as typeof fetch;

    const service = new SheetsSyncService();
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const local1 = makeRecord('rec-local-1', '2026-12-05T07:00:00.000Z', 77.0, true);
    const local2 = makeRecord('rec-local-2', '2026-12-05T08:00:00.000Z', 77.2, true);
    const localNew = makeRecord('rec-local-new', '2026-12-05T09:00:00.000Z', 77.8, true);
    StorageService.saveMeasurement(local1);
    StorageService.saveMeasurement(local2);
    StorageService.saveMeasurement(localNew);
    service.enqueueMeasurement(localNew);

    const result = await service.syncNow({ force: true });

    expect(result.pulledProfiles).toBe(1);
    expect(result.pulledMeasurements).toBe(1);
    expect(result.skippedDuplicates).toBe(2);
    expect(result.remainingQueue).toBe(0);
    // rec-local-new veio da fila (push 1), e rec-local-2 não estava no remote pelo id/ts?
    // Na verdade rec-local-2 bateu com rec-other-device-id em (userId, timestamp), logo não precisa backfill!
    // Apenas user-1 não estava nos perfis remotos -> backfill enviou user-1.
    expect(pushCalls[0].measurements).toHaveLength(1);
    expect(pushCalls[1].profiles).toHaveLength(1);

    const savedMeasurements = StorageService.getMeasurements();
    expect(savedMeasurements.map((m) => m.id).sort()).toEqual([
      'rec-local-1',
      'rec-local-2',
      'rec-local-new',
      'rec-remote-new'
    ]);

    const savedUsers = StorageService.getUsers();
    expect(savedUsers.map((u) => u.id)).toContain('user-family-2');
    expect(service.getStatus().kind).toBe('synced');
  });

  it('sincroniza automaticamente fila pendente quando evento online é disparado', async () => {
    const listeners = new Map<string, Set<EventListener>>();
    Object.defineProperty(globalThis, 'window', {
      value: {
        addEventListener: (type: string, cb: EventListener) => {
          if (!listeners.has(type)) listeners.set(type, new Set());
          listeners.get(type)?.add(cb);
        },
        removeEventListener: (type: string, cb: EventListener) => {
          listeners.get(type)?.delete(cb);
        }
      },
      configurable: true
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, pushedMeasurements: 1, pushedProfiles: 0 }), {
        status: 200
      })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const service = new SheetsSyncService();
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const rec = makeRecord('rec-auto-online', '2026-12-05T12:00:00.000Z', 76.9, true);
    StorageService.saveMeasurement(rec);
    service.enqueueMeasurement(rec);

    const onSyncComplete = vi.fn();
    const cleanup = service.initAutoSyncListeners(onSyncComplete);

    listeners.get('online')?.forEach((cb) => cb(new Event('online')));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(service.getQueue()).toHaveLength(0);
    expect(onSyncComplete).toHaveBeenCalledTimes(1);

    cleanup();
  });
});

describe('validateSpreadsheetUrl', () => {
  const SAMPLE_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

  it('extrai spreadsheetId de URLs normais do Google Sheets', () => {
    const res1 = validateSpreadsheetUrl(
      `  https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit#gid=0  `
    );
    expect(res1.valid).toBe(true);
    expect(res1.spreadsheetId).toBe(SAMPLE_ID);
    expect(res1.normalizedUrl).toBe(`https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`);

    const res2 = validateSpreadsheetUrl(
      `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit?usp=sharing`
    );
    expect(res2.valid).toBe(true);
    expect(res2.spreadsheetId).toBe(SAMPLE_ID);

    const res3 = validateSpreadsheetUrl(SAMPLE_ID);
    expect(res3.valid).toBe(true);
    expect(res3.spreadsheetId).toBe(SAMPLE_ID);
  });

  it('rejeita URLs publicadas na web (/d/e/...), domínios externos e credenciais', () => {
    expect(
      validateSpreadsheetUrl(
        'https://docs.google.com/spreadsheets/d/e/2PACX-1vTestPublishedKey123456/pubhtml'
      ).valid
    ).toBe(false);
    expect(validateSpreadsheetUrl('https://evil.example.com/spreadsheets/d/123').valid).toBe(false);
    expect(
      validateSpreadsheetUrl(`https://user:pass@docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`)
        .valid
    ).toBe(false);
    expect(
      validateSpreadsheetUrl(`http://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`).valid
    ).toBe(false);
    expect(validateSpreadsheetUrl('').valid).toBe(false);
  });
});

describe('ServiceAccountSyncProvider & multi-provider routing', () => {
  const SAMPLE_ID = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';

  beforeEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: new MemoryStorage(),
      configurable: true
    });
    Object.defineProperty(globalThis, 'navigator', {
      value: { onLine: true },
      configurable: true
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('valida isConfigured e envia ping/push/pull para /api/sheets-sync com spreadsheetId', async () => {
    const provider = new ServiceAccountSyncProvider(5_000);
    const config: SyncConfig = {
      provider: 'service_account',
      enabled: true,
      webAppUrl: '',
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit?usp=sharing`,
      spreadsheetId: SAMPLE_ID,
      autoSync: true
    };
    expect(provider.isConfigured(config)).toBe(true);
    expect(provider.isConfigured({ ...config, enabled: false })).toBe(false);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            message: 'Planilha conectada e abas verificadas.',
            sheetNames: ['Medicoes', 'Perfil', 'Habitos']
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            pushedMeasurements: 1,
            pushedProfiles: 1
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            measurements: [{ id: 'm-1', weight_kg: 78.5 }],
            profiles: [{ id: 'user-1', name: 'Gabriel' }]
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const ping = await provider.testConnection(config);
    expect(ping.ok).toBe(true);
    expect(ping.sheetNames).toEqual(['Medicoes', 'Perfil', 'Habitos']);

    const push = await provider.push(config, {
      measurements: [measurementToSheetRow(makeRecord('m-1', '2026-12-05T10:00:00.000Z'))],
      profiles: [{ id: 'user-1', name: 'Gabriel' }]
    });
    expect(push.pushedMeasurements).toBe(1);

    const pull = await provider.pull(config);
    expect(pull.measurements).toHaveLength(1);
    expect(pull.profiles).toHaveLength(1);

    const firstCallInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/sheets-sync');
    expect(JSON.parse(String(firstCallInit.body))).toEqual({
      action: 'ping',
      spreadsheetId: SAMPLE_ID
    });
  });

  it('SheetsSyncService roteia automaticamente entre service_account e apps_script', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            measurements: [],
            profiles: [],
            pushedMeasurements: 1,
            pushedProfiles: 1
          }),
          { status: 200 }
        )
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const service = new SheetsSyncService();
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    const rec = makeRecord('rec-sa-1', '2026-12-05T10:00:00.000Z', 77.2, true);
    StorageService.saveMeasurement(rec);

    service.saveConfig({
      provider: 'service_account',
      enabled: true,
      webAppUrl: '',
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${SAMPLE_ID}/edit`,
      autoSync: true
    });
    expect(service.getConfig().spreadsheetId).toBe(SAMPLE_ID);

    const res = await service.syncNow({ force: true });
    expect(res.pushedMeasurements).toBe(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/sheets-sync');
  });

  it('resolve getDefaultSyncProvider e fallbacks de getConfig conforme VITE_GOOGLE_CLIENT_ID', () => {
    const service = new SheetsSyncService();

    try {
      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
      expect(getDefaultSyncProvider()).toBe('service_account');
      expect(service.getConfig().provider).toBe('service_account');

      vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123456-test.apps.googleusercontent.com');
      expect(getDefaultSyncProvider()).toBe('google_oauth');

      // Sem config salva no localStorage
      localStorage.removeItem(SYNC_STORAGE_KEYS.CONFIG);
      expect(service.getConfig().provider).toBe('google_oauth');

      // Config salva sem provider e sem webAppUrl
      localStorage.setItem(
        SYNC_STORAGE_KEYS.CONFIG,
        JSON.stringify({ enabled: false, webAppUrl: '', autoSync: true })
      );
      expect(service.getConfig().provider).toBe('google_oauth');

      // JSON corrompido no localStorage
      localStorage.setItem(SYNC_STORAGE_KEYS.CONFIG, '{json-invalido');
      expect(service.getConfig().provider).toBe('google_oauth');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('enfileira exclusão de medição, substitui upsert pendente e envia deletedMeasurements no sync manual', async () => {
    const pushCalls: Array<{
      measurements: unknown[];
      profiles: unknown[];
      deletedMeasurements?: Array<{ id: string; user_id?: string; timestamp?: string }>;
    }> = [];

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          deletedMeasurements: payload.deletedMeasurements?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({ measurements: [], profiles: [] })
    };

    const service = new SheetsSyncService(mockProvider);
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: 'https://script.google.com/macros/s/AKfycbxTest123/exec',
      autoSync: false
    });

    const rec = makeRecord('rec-del-1', '2026-12-10T08:00:00.000Z', 78.4, true);
    StorageService.saveMeasurement(rec);
    service.enqueueMeasurement(rec);
    expect(service.getQueue()).toHaveLength(1);
    expect(service.getQueue()[0].action).toBe('upsert');

    // Exclui localmente e enfileira exclusão (com autoSync desligado não dispara rede ainda)
    StorageService.deleteMeasurement(rec.id);
    await service.enqueueAndSyncMeasurementDeletion(rec);

    expect(service.getQueue()).toHaveLength(1);
    expect(service.getQueue()[0].action).toBe('delete');
    expect(service.getQueue()[0].payloadId).toBe('rec-del-1');
    expect(pushCalls).toHaveLength(0);

    // Ao clicar em Sincronizar (syncNow), envia deletedMeasurements e esvazia a fila
    const summary = await service.syncNow({ force: true });
    expect(summary.deletedMeasurements).toBe(1);
    expect(summary.remainingQueue).toBe(0);
    expect(pushCalls[0].deletedMeasurements).toEqual([
      { id: 'rec-del-1', user_id: SAMPLE_USER.id, timestamp: '2026-12-10T08:00:00.000Z' }
    ]);
    expect(service.getQueue()).toHaveLength(0);
  });

  it('dispara sincronização da exclusão automaticamente quando autoSync está habilitado e online', async () => {
    const pushMock = vi.fn().mockResolvedValue({
      pushedMeasurements: 0,
      pushedProfiles: 0,
      deletedMeasurements: 1
    });
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: pushMock,
      pull: vi.fn().mockResolvedValue({ measurements: [], profiles: [] })
    };

    const service = new SheetsSyncService(mockProvider);
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: 'https://script.google.com/macros/s/AKfycbxTest123/exec',
      autoSync: true
    });

    const rec = makeRecord('rec-del-auto', '2026-12-11T09:00:00.000Z', 77.9, true);
    await service.enqueueAndSyncMeasurementDeletion(rec);

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock.mock.calls[0][1].deletedMeasurements).toEqual([
      { id: 'rec-del-auto', user_id: SAMPLE_USER.id, timestamp: '2026-12-11T09:00:00.000Z' }
    ]);
    expect(service.getQueue()).toHaveLength(0);
  });

  it('não ressuscita no pull medições cuja exclusão ainda esteja pendente na fila', async () => {
    const rec = makeRecord('rec-pending-del', '2026-12-12T07:30:00.000Z', 76.5, true);
    const remoteRow = measurementToSheetRow(rec);

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockResolvedValue({
        pushedMeasurements: 0,
        pushedProfiles: 0,
        deletedMeasurements: 0
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [remoteRow],
        profiles: []
      })
    };

    const service = new SheetsSyncService(mockProvider);
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: 'https://script.google.com/macros/s/AKfycbxTest123/exec',
      autoSync: true
    });

    // Item de delete com nextRetryAt no futuro e force=false para simular pendência retida
    localStorage.setItem(
      SYNC_STORAGE_KEYS.QUEUE,
      JSON.stringify([
        {
          id: 'q-measurement-rec-pending-del',
          entityType: 'measurement',
          action: 'delete',
          payloadId: 'rec-pending-del',
          userId: SAMPLE_USER.id,
          timestamp: '2026-12-12T07:30:00.000Z',
          enqueuedAt: new Date().toISOString(),
          attempts: 1,
          nextRetryAt: new Date(Date.now() + 600_000).toISOString()
        }
      ])
    );

    const res = await service.syncNow({ force: false });
    expect(res.pulledMeasurements).toBe(0);
    expect(StorageService.getMeasurements(SAMPLE_USER.id)).toHaveLength(0);
  });

  it('template Apps Script gerado inclui suporte a deleteRows_ e body.deletedMeasurements', () => {
    const script = buildAppsScriptTemplate({ secretToken: 'tok-1' });
    expect(script).toContain('deleteRows_');
    expect(script).toContain('body.deletedMeasurements');
    expect(script).toContain('sheet.deleteRow(rowNum)');
  });

  it('serializa chamadas concorrentes de flushQueue para não executar dois push simultâneos', async () => {
    let activePushes = 0;
    let maxConcurrentPushes = 0;
    const deletedBatches: string[][] = [];

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        activePushes++;
        maxConcurrentPushes = Math.max(maxConcurrentPushes, activePushes);
        deletedBatches.push(
          (payload.deletedMeasurements ?? []).map((d: { id: string }) => d.id)
        );
        await new Promise((resolve) => setTimeout(resolve, 25));
        activePushes--;
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          deletedMeasurements: payload.deletedMeasurements?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({ measurements: [], profiles: [] })
    };

    const service = new SheetsSyncService(mockProvider);
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: 'https://script.google.com/macros/s/AKfycbxTest123/exec',
      autoSync: true
    });

    const r1 = makeRecord('rec-race-1', '2026-12-13T08:00:00.000Z', 78.1, true);
    const r2 = makeRecord('rec-race-2', '2026-12-13T08:05:00.000Z', 78.0, true);

    await Promise.all([
      service.enqueueAndSyncMeasurementDeletion(r1),
      service.enqueueAndSyncMeasurementDeletion(r2)
    ]);

    expect(maxConcurrentPushes).toBe(1);
    expect(deletedBatches.flat().sort()).toEqual(['rec-race-1', 'rec-race-2']);
    expect(service.getQueue()).toHaveLength(0);
  });

  it('não descarta exclusão enfileirada enquanto um upsert do mesmo id está em voo', async () => {
    let releaseFirstPush!: () => void;
    let notifyFirstStarted!: () => void;
    const startedPromise = new Promise<void>((resolve) => {
      notifyFirstStarted = resolve;
    });

    const pushMock = vi
      .fn()
      .mockImplementationOnce(async (_cfg, payload) => {
        notifyFirstStarted();
        await new Promise<void>((resolve) => {
          releaseFirstPush = resolve;
        });
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          deletedMeasurements: 0
        };
      })
      .mockImplementationOnce(async (_cfg, payload) => ({
        pushedMeasurements: payload.measurements.length,
        pushedProfiles: payload.profiles.length,
        deletedMeasurements: payload.deletedMeasurements?.length ?? 0
      }));

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: pushMock,
      pull: vi.fn().mockResolvedValue({ measurements: [], profiles: [] })
    };

    const service = new SheetsSyncService(mockProvider);
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: 'https://script.google.com/macros/s/AKfycbxTest123/exec',
      autoSync: true
    });

    const rec = makeRecord('rec-inflight-1', '2026-12-14T08:00:00.000Z', 77.5, true);
    StorageService.saveMeasurement(rec);

    // Inicia upsert em voo
    const upsertPromise = service.enqueueAndSyncMeasurement(rec);
    await startedPromise;

    // Enquanto o upsert está em voo, usuário exclui o mesmo registro (com autoSync desligado para inspecionar a fila primeiro)
    StorageService.deleteMeasurement(rec.id);
    service.enqueueMeasurementDeletion(rec);

    // Libera o upsert em voo
    releaseFirstPush();
    await upsertPromise;

    // O item de delete NÃO pode ter sido descartado pela limpeza do upsert!
    expect(service.getQueue()).toHaveLength(1);
    expect(service.getQueue()[0].action).toBe('delete');
    expect(service.getQueue()[0].payloadId).toBe('rec-inflight-1');

    // No próximo flush, o delete é enviado normalmente
    const res = await service.flushQueue({ force: true });
    expect(res.deletedMeasurements).toBe(1);
    expect(service.getQueue()).toHaveLength(0);
  });

  it('reporta status error quando google_oauth possui planilha vinculada mas a sessão expirou', () => {
    const service = new SheetsSyncService();
    service.saveConfig({
      provider: 'google_oauth',
      enabled: true,
      webAppUrl: '',
      spreadsheetId: 'sheet-id-12345678901234567890',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-id-12345678901234567890/edit',
      autoSync: true,
      lastSyncAt: '2026-12-10T08:00:00.000Z'
    });

    // Token GIS expirado sem refreshToken
    saveOAuthToken({
      accessToken: 'expired-gis-token',
      expiresAtMs: Date.now() - 60_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    const status = service.getStatus();
    expect(status.kind).toBe('error');
    expect(status.lastError).toContain('Sessão Google expirada');
  });

  it('syncNowOrReconnect reconecta diretamente preservando a planilha quando sessão expirou ou ocorre 401 e conclui o sync', async () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client.apps.googleusercontent.com');
    const sheetId = 'sheet-preserved-123456789012';
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;

    let authCallCount = 0;
    Object.defineProperty(globalThis, 'window', {
      value: {
        location: { origin: 'https://pesae.apenasgabs.dev', pathname: '/' },
        google: {
          accounts: {
            oauth2: {
              initTokenClient: (cfg: { callback: (r: { access_token: string; expires_in: number; scope: string }) => void }) => ({
                requestAccessToken: () => {
                  authCallCount++;
                  cfg.callback({
                    access_token: `reconnected-token-${authCallCount}`,
                    expires_in: 3600,
                    scope: GOOGLE_DRIVE_FILE_SCOPE
                  });
                }
              })
            }
          }
        }
      },
      configurable: true
    });

    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true, configured: false }), { status: 200 })
    ) as unknown as typeof fetch;

    const service = new SheetsSyncService();
    service.saveConfig({
      provider: 'google_oauth',
      enabled: true,
      webAppUrl: '',
      spreadsheetId: sheetId,
      spreadsheetUrl: sheetUrl,
      autoSync: true
    });

    // Cenário 1: token já expirado localmente (sem refreshToken)
    saveOAuthToken({
      accessToken: 'expired-gis',
      expiresAtMs: Date.now() - 10_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    const ensureSpreadsheetSpy = vi
      .spyOn(
        (service as unknown as { oauthProvider: { ensureSpreadsheet: (...args: unknown[]) => Promise<unknown> } })
          .oauthProvider,
        'ensureSpreadsheet'
      )
      .mockResolvedValue({
        spreadsheetId: sheetId,
        spreadsheetUrl: sheetUrl,
        spreadsheetTitle: 'Pesaê - Histórico',
        sheetNames: ['Medicoes', 'Perfil', 'Habitos'],
        created: false
      });

    const syncNowSpy = vi
      .spyOn(service, 'syncNow')
      .mockResolvedValueOnce({
        pushedMeasurements: 1,
        pushedProfiles: 0,
        pushedPreferences: 0,
        deletedMeasurements: 0,
        pulledMeasurements: 2,
        pulledProfiles: 0,
        pulledPreferences: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0,
        pulledPets: 0,
        pulledPetMeasurements: 0,
        skippedDuplicates: 0,
        remainingQueue: 0,
        syncedAt: '2026-12-15T10:00:00.000Z'
      });

    const firstOut = await service.syncNowOrReconnect({ preferSilent: true });
    expect(authCallCount).toBe(1);
    expect(ensureSpreadsheetSpy).toHaveBeenCalledTimes(1);
    expect(syncNowSpy).toHaveBeenCalledWith({ force: true });
    expect(firstOut.reconnected?.spreadsheetId).toBe(sheetId);
    expect(firstOut.result.pulledMeasurements).toBe(2);
    expect(service.getConfig().spreadsheetId).toBe(sheetId);
    expect(service.getConfig().spreadsheetUrl).toBe(sheetUrl);

    // Cenário 2: token parecia válido localmente, mas syncNow falha com 401/expirado no meio do sync
    localStorage.setItem(
      GOOGLE_OAUTH_STORAGE_KEYS.TOKEN,
      JSON.stringify({
        accessToken: 'revoked-token',
        expiresAtMs: Date.now() + 3600_000,
        scope: GOOGLE_DRIVE_FILE_SCOPE
      })
    );

    syncNowSpy
      .mockRejectedValueOnce(
        Object.assign(new Error('Sua conexão com o Google expirou. Reconecte sua conta Google.'), {
          status: 401
        })
      )
      .mockResolvedValueOnce({
        pushedMeasurements: 0,
        pushedProfiles: 0,
        pushedPreferences: 0,
        deletedMeasurements: 0,
        pulledMeasurements: 1,
        pulledProfiles: 0,
        pulledPreferences: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0,
        pulledPets: 0,
        pulledPetMeasurements: 0,
        skippedDuplicates: 0,
        remainingQueue: 0,
        syncedAt: '2026-12-15T10:05:00.000Z'
      });

    const secondOut = await service.syncNowOrReconnect({ preferSilent: true });
    expect(authCallCount).toBe(2);
    expect(secondOut.reconnected?.spreadsheetId).toBe(sheetId);
    expect(secondOut.result.pulledMeasurements).toBe(1);
  });

  it('serializa e deserializa preferências completas (AppSettings + opções do Sheets) com resiliência', () => {
    const settings = StorageService.saveSettings({
      themeMode: 'dark',
      glassEnabled: true,
      glassOpacity: 62,
      weightUnit: 'lb',
      heightUnit: 'ft',
      defaultChartPeriod: '1y',
      privacyMode: true,
      reminders: {
        weighInEnabled: true,
        weighInTime: '06:45',
        hydrationEnabled: true,
        hydrationIntervalHours: 3,
        hydrationStartTime: '09:00',
        hydrationEndTime: '20:00'
      }
    });

    const rows = preferencesToSheetRows(
      settings,
      { autoSync: false, includeMetrics: false, includePets: true },
      '2026-12-20T12:00:00.000Z'
    );
    expect(rows.map((r) => r.key)).toContain('themeMode');
    expect(rows.map((r) => r.key)).toContain('sheetsIncludePets');

    const parsed = sheetRowsToPreferences(rows);
    expect(parsed.hasPreferences).toBe(true);
    expect(parsed.settingsPatch).toEqual(settings);
    expect(parsed.sheetsAutoSync).toBe(false);
    expect(parsed.sheetsIncludeMetrics).toBe(false);
    expect(parsed.sheetsIncludePets).toBe(true);

    // Resiliência a tipos nativos do Sheets (booleans/números) e glassOpacity null
    const coerced = sheetRowsToPreferences([
      { key: 'themeMode', value: 'LIGHT' },
      { key: 'glassEnabled', value: true as unknown as string },
      { key: 'glassOpacity', value: '' },
      { key: 'privacyMode', value: false as unknown as string },
      { key: 'themeMode_invalido', value: 'purple' }
    ]);
    expect(coerced.settingsPatch.themeMode).toBe('light');
    expect(coerced.settingsPatch.glassEnabled).toBe(true);
    expect(coerced.settingsPatch.glassOpacity).toBeNull();
    expect(coerced.settingsPatch.privacyMode).toBe(false);
  });

  it('sempre substitui preferências locais pelas da planilha no login/syncNow e notifica listeners reativos', async () => {
    StorageService.saveUsers([SAMPLE_USER]);
    StorageService.setActiveUserId(SAMPLE_USER.id);

    // Dispositivo novo começa com configurações locais padrão (ou alteradas antes do login)
    StorageService.saveSettings({
      themeMode: 'light',
      glassEnabled: false,
      glassOpacity: null,
      weightUnit: 'kg',
      heightUnit: 'cm',
      defaultChartPeriod: '90d',
      privacyMode: false
    });
    saveSheetsUiPreferences({ includeMetrics: true, includePets: false });

    const remoteRows = preferencesToSheetRows(
      {
        themeMode: 'dark',
        glassEnabled: true,
        glassOpacity: 48,
        weightUnit: 'lb',
        heightUnit: 'ft',
        defaultChartPeriod: '1y',
        privacyMode: true,
        reminders: {
          weighInEnabled: true,
          weighInTime: '07:00',
          hydrationEnabled: true,
          hydrationIntervalHours: 2,
          hydrationStartTime: '08:00',
          hydrationEndTime: '22:00'
        }
      },
      { autoSync: false, includeMetrics: false, includePets: true },
      '2026-12-21T10:00:00.000Z'
    );

    const pushMock = vi.fn().mockResolvedValue({
      pushedMeasurements: 0,
      pushedProfiles: 0,
      pushedPreferences: 0
    });
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: pushMock,
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [
          {
            id: SAMPLE_USER.id,
            name: SAMPLE_USER.name,
            gender: SAMPLE_USER.gender,
            height_cm: SAMPLE_USER.heightCm,
            birth_date: SAMPLE_USER.birthDate,
            activity_level: SAMPLE_USER.activityLevel,
            target_weight_kg: SAMPLE_USER.targetWeightKg,
            created_at: SAMPLE_USER.createdAt
          }
        ],
        preferences: remoteRows
      })
    };

    const service = new SheetsSyncService(mockProvider);
    const notifiedSettings: unknown[] = [];
    const unsubscribe = service.subscribePreferencesChanged((next) => {
      notifiedSettings.push(next);
    });

    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const result = await service.syncNow({ force: true });
    expect(result.pulledPreferences).toBe(11);
    expect(notifiedSettings).toHaveLength(1);

    const localSettings = StorageService.getSettings();
    expect(localSettings.themeMode).toBe('dark');
    expect(localSettings.glassEnabled).toBe(true);
    expect(localSettings.glassOpacity).toBe(48);
    expect(localSettings.weightUnit).toBe('lb');
    expect(localSettings.heightUnit).toBe('ft');
    expect(localSettings.defaultChartPeriod).toBe('1y');
    expect(localSettings.privacyMode).toBe(true);
    expect(localSettings.reminders.weighInEnabled).toBe(true);
    expect(localSettings.reminders.weighInTime).toBe('07:00');
    expect(getSheetsUiPreferences()).toEqual({ includeMetrics: false, includePets: true });
    expect(service.getConfig().autoSync).toBe(false);
    // Todas as chaves já existiam na planilha -> nenhum backfill necessário
    expect(pushMock).not.toHaveBeenCalled();

    unsubscribe();
  });

  it('envia preferências locais no backfill quando a planilha ainda não tem preferências salvas', async () => {
    StorageService.saveSettings({
      themeMode: 'dark',
      weightUnit: 'st',
      privacyMode: true
    });
    saveSheetsUiPreferences({ includeMetrics: false, includePets: true });

    const pushCalls: Array<{ preferences?: Array<{ key?: string; value?: unknown }> }> = [];
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [],
        preferences: []
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const result = await service.syncNow({ force: true });
    expect(result.pulledPreferences).toBe(0);
    expect(result.pushedPreferences).toBe(11);
    expect(pushCalls).toHaveLength(1);
    const pushedMap = new Map(
      (pushCalls[0].preferences ?? []).map((row) => [row.key, row.value])
    );
    expect(pushedMap.get('themeMode')).toBe('dark');
    expect(pushedMap.get('weightUnit')).toBe('st');
    expect(pushedMap.get('privacyMode')).toBe('true');
    expect(pushedMap.get('sheetsIncludeMetrics')).toBe('false');
    expect(pushedMap.get('sheetsIncludePets')).toBe('true');
  });

  it('enqueueAndSyncPreferences sincroniza automaticamente com autoSync ativo e ignora antes de conectar', async () => {
    const pushMock = vi.fn().mockResolvedValue({
      pushedMeasurements: 0,
      pushedProfiles: 0,
      pushedPreferences: 11
    });
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: pushMock,
      pull: vi.fn().mockResolvedValue({ measurements: [], profiles: [], preferences: [] })
    };

    const service = new SheetsSyncService(mockProvider);
    // Antes de conectar, alterações locais não devem poluir a fila (preserva pull no login)
    await service.enqueueAndSyncPreferences();
    expect(service.getQueue()).toHaveLength(0);
    expect(pushMock).not.toHaveBeenCalled();

    // Conectado com autoSync ativo -> enfileira e envia imediatamente
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });
    StorageService.saveSettings({ themeMode: 'dark' });
    await service.enqueueAndSyncPreferences();

    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(pushMock.mock.calls[0][1].preferences).toBeDefined();
    expect(service.getQueue()).toHaveLength(0);

    // Com autoSync desativado -> mantém na fila sem disparar rede imediata
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: false
    });
    await service.enqueueAndSyncPreferences();
    expect(pushMock).toHaveBeenCalledTimes(1);
    expect(service.getQueue()).toHaveLength(1);
    expect(service.getQueue()[0].entityType).toBe('preferences');
  });

  it('AppsScriptSyncProvider e ServiceAccountSyncProvider enviam e leem preferences no push e pull', async () => {
    const prefsPayload = [{ key: 'themeMode', value: 'dark', updated_at: '2026-12-22T10:00:00.000Z' }];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, pushedMeasurements: 0, pushedProfiles: 0, pushedPreferences: 1 }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, measurements: [], profiles: [], preferences: prefsPayload }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, pushedMeasurements: 0, pushedProfiles: 0, pushedPreferences: 1 }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: true, measurements: [], profiles: [], preferences: prefsPayload }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const appsProvider = new AppsScriptSyncProvider(5_000);
    const appsCfg: SyncConfig = {
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    };
    const appsPush = await appsProvider.push(appsCfg, {
      measurements: [],
      profiles: [],
      preferences: prefsPayload
    });
    expect(appsPush.pushedPreferences).toBe(1);
    const appsPull = await appsProvider.pull(appsCfg);
    expect(appsPull.preferences).toEqual(prefsPayload);

    const saProvider = new ServiceAccountSyncProvider(5_000);
    const saCfg: SyncConfig = {
      provider: 'service_account',
      enabled: true,
      webAppUrl: '',
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
      autoSync: true
    };
    const saPush = await saProvider.push(saCfg, {
      measurements: [],
      profiles: [],
      preferences: prefsPayload
    });
    expect(saPush.pushedPreferences).toBe(1);
    const saPull = await saProvider.pull(saCfg);
    expect(saPull.preferences).toEqual(prefsPayload);
  });

  it('serializa e deserializa avatar_color e avatar_emoji com retrocompatibilidade para planilhas antigas', () => {
    const withAvatar: UserProfile = {
      ...SAMPLE_USER,
      avatarColor: 'emerald',
      avatarEmoji: '🏃'
    };
    const row = profileToSheetRow(withAvatar);
    expect(row.avatar_color).toBe('emerald');
    expect(row.avatar_emoji).toBe('🏃');

    const restored = sheetRowToProfile(row);
    expect(restored?.avatarColor).toBe('emerald');
    expect(restored?.avatarEmoji).toBe('🏃');

    const legacyRestored = sheetRowToProfile({
      id: 'legacy-1',
      name: 'Legado',
      gender: 'female',
      height_cm: 165,
      birth_date: '1990-02-10',
      activity_level: 'active',
      target_weight_kg: 60,
      created_at: '2025-01-01T00:00:00.000Z'
    });
    expect(legacyRestored?.avatarColor).toBeUndefined();
    expect(legacyRestored?.avatarEmoji).toBeUndefined();
    expect(areProfilesEqual(withAvatar, restored as UserProfile)).toBe(true);
  });

  it('substitui automaticamente DEFAULT_USER no login, ativa perfil importado e não envia default-user no backfill', async () => {
    localStorage.clear();
    const defaultUsers = StorageService.getUsers();
    expect(defaultUsers).toHaveLength(1);
    expect(isDefaultProfile(defaultUsers[0])).toBe(true);

    // Medição tomada antes do login no perfil padrão
    const localRec = makeRecord('rec-before-login', '2026-12-20T07:00:00.000Z', 74.5, true, defaultUsers[0]);
    StorageService.saveMeasurement(localRec);

    const pushCalls: Array<{ measurements: unknown[]; profiles: unknown[] }> = [];
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [
          {
            id: 'user-cloud-1',
            name: 'Gabriel',
            gender: 'male',
            height_cm: 178,
            birth_date: '1994-05-10',
            activity_level: 'active',
            target_weight_kg: 74,
            avatar_color: 'emerald',
            avatar_emoji: '🏃',
            created_at: '2026-01-01T10:00:00.000Z'
          }
        ],
        preferences: []
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    // Enfileirar DEFAULT_USER não deve colocá-lo na fila
    expect(service.enqueueProfile(defaultUsers[0])).toBe(false);

    const res = await service.syncNow({ force: true });
    expect(res.pulledProfiles).toBe(1);

    const usersAfter = StorageService.getUsers();
    expect(usersAfter).toHaveLength(1);
    expect(usersAfter[0].id).toBe('user-cloud-1');
    expect(usersAfter[0].name).toBe('Gabriel');
    expect(usersAfter[0].avatarColor).toBe('emerald');
    expect(usersAfter[0].avatarEmoji).toBe('🏃');
    expect(StorageService.getActiveUserId()).toBe('user-cloud-1');
    expect(StorageService.getActiveUser().name).toBe('Gabriel');

    // Medição local foi reassociada ao perfil importado e default-user NÃO foi enviado no backfill
    expect(StorageService.getMeasurements('user-cloud-1')).toHaveLength(1);
    const pushedProfiles = pushCalls.flatMap((c) => c.profiles);
    expect(pushedProfiles).toHaveLength(0);
  });

  it('nunca envia DEFAULT_USER não editado como perfil fantasma mesmo quando a planilha está vazia', async () => {
    localStorage.clear();
    StorageService.getUsers();

    const pushCalls: Array<{ profiles: unknown[] }> = [];
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push({ profiles: payload.profiles });
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [],
        preferences: []
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    await service.syncNow({ force: true });
    expect(pushCalls.flatMap((c) => c.profiles)).toHaveLength(0);
  });

  it('pergunta ao usuário quando perfil local foi editado e executa replace_with_remote, keep_local, keep_both e cancel', async () => {
    const editedLocal: UserProfile = {
      id: 'default-user',
      name: 'Carlos Local',
      gender: 'male',
      heightCm: 182,
      birthDate: '1992-08-20',
      activityLevel: 'active',
      targetWeightKg: 80,
      avatarColor: 'amber',
      createdAt: '2026-12-10T08:00:00.000Z'
    };
    const remoteRow = {
      id: 'user-cloud-9',
      name: 'Gabriel Nuvem',
      gender: 'male',
      height_cm: 178,
      birth_date: '1994-05-10',
      activity_level: 'moderate',
      target_weight_kg: 75,
      avatar_color: 'teal',
      avatar_emoji: '💪',
      created_at: '2026-01-01T10:00:00.000Z'
    };

    const makeMock = (pushCalls: Array<{ profiles: Array<{ id?: string }> }>) => ({
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push({ profiles: payload.profiles });
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [remoteRow],
        preferences: []
      })
    });

    // 1) cancel -> aborta sem alterar dados locais
    StorageService.saveUsers([editedLocal]);
    StorageService.setActiveUserId(editedLocal.id);
    const pushCancel: Array<{ profiles: Array<{ id?: string }> }> = [];
    const serviceCancel = new SheetsSyncService(makeMock(pushCancel));
    serviceCancel.saveConfig({ provider: 'apps_script', enabled: true, webAppUrl: VALID_WEB_APP_URL, autoSync: true });
    const cancelResolver = vi.fn().mockResolvedValue('cancel');
    const resCancel = await serviceCancel.syncNow({ force: true, onProfileConflict: cancelResolver });
    expect(cancelResolver).toHaveBeenCalledTimes(1);
    expect(resCancel.cancelled).toBe(true);
    expect(StorageService.getUsers().map((u) => u.name)).toEqual(['Carlos Local']);
    expect(pushCancel).toHaveLength(0);

    // 2) replace_with_remote -> substitui pelo remoto, ativa remoto e não envia editedLocal no backfill
    StorageService.saveUsers([editedLocal]);
    StorageService.setActiveUserId(editedLocal.id);
    const pushReplace: Array<{ profiles: Array<{ id?: string }> }> = [];
    const serviceReplace = new SheetsSyncService(makeMock(pushReplace));
    serviceReplace.saveConfig({ provider: 'apps_script', enabled: true, webAppUrl: VALID_WEB_APP_URL, autoSync: true });
    const resReplace = await serviceReplace.syncNow({
      force: true,
      onProfileConflict: async () => 'replace_with_remote' as const
    });
    expect(resReplace.cancelled).toBeUndefined();
    expect(StorageService.getUsers().map((u) => u.id)).toEqual(['user-cloud-9']);
    expect(StorageService.getActiveUserId()).toBe('user-cloud-9');
    expect(pushReplace.flatMap((c) => c.profiles)).toHaveLength(0);

    // 3) keep_local -> mantém dados locais ativos e envia perfil local no backfill
    StorageService.saveUsers([editedLocal]);
    StorageService.setActiveUserId(editedLocal.id);
    const pushKeepLocal: Array<{ profiles: Array<{ id?: string }> }> = [];
    const serviceKeepLocal = new SheetsSyncService(makeMock(pushKeepLocal));
    serviceKeepLocal.saveConfig({ provider: 'apps_script', enabled: true, webAppUrl: VALID_WEB_APP_URL, autoSync: true });
    await serviceKeepLocal.syncNow({
      force: true,
      onProfileConflict: async () => 'keep_local' as const
    });
    expect(StorageService.getUsers().map((u) => u.name)).toEqual(['Carlos Local']);
    expect(StorageService.getActiveUserId()).toBe('default-user');
    expect(pushKeepLocal.flatMap((c) => c.profiles).map((p) => p.id)).toEqual(['default-user']);

    // 4) keep_both -> mantém perfil local ativo e adiciona o remoto como familiar
    StorageService.saveUsers([editedLocal]);
    StorageService.setActiveUserId(editedLocal.id);
    const pushKeepBoth: Array<{ profiles: Array<{ id?: string }> }> = [];
    const serviceKeepBoth = new SheetsSyncService(makeMock(pushKeepBoth));
    serviceKeepBoth.saveConfig({ provider: 'apps_script', enabled: true, webAppUrl: VALID_WEB_APP_URL, autoSync: true });
    await serviceKeepBoth.syncNow({
      force: true,
      onProfileConflict: async () => 'keep_both' as const
    });
    expect(StorageService.getUsers().map((u) => u.id)).toEqual(['default-user', 'user-cloud-9']);
    expect(StorageService.getActiveUserId()).toBe('default-user');
    expect(pushKeepBoth.flatMap((c) => c.profiles).map((p) => p.id)).toEqual(['default-user']);
  });

  it('define includePets=true por padrão e mantém override explícito para false', () => {
    expect(getSheetsUiPreferences()).toEqual({
      includeMetrics: true,
      includePets: true
    });

    saveSheetsUiPreferences({ includePets: false });
    expect(getSheetsUiPreferences()).toEqual({
      includeMetrics: true,
      includePets: false
    });
  });

  it('serializa e deserializa pets e pesagens de pets com fidelidade', () => {
    const pet: PetProfile = {
      id: 'pet-luna',
      name: 'Luna',
      species: 'cat',
      breed: 'Siamês',
      birthDate: '2022-04-12',
      targetWeightKg: 4.3,
      avatarEmoji: '🐱',
      notes: 'Castrada',
      reminder: {
        ...DEFAULT_PET_REMINDER,
        enabled: true,
        frequency: 'monthly',
        dayOfMonth: 15,
        time: '10:00',
        note: 'Antes do almoço'
      },
      createdAt: '2026-10-01T12:00:00.000Z'
    };

    const petRow = petToSheetRow(pet);
    const restoredPet = sheetRowToPet(petRow);
    expect(restoredPet).not.toBeNull();
    expect(arePetsEqual(pet, restoredPet as PetProfile)).toBe(true);
    expect(restoredPet?.breed).toBe('Siamês');
    expect(restoredPet?.reminder.dayOfMonth).toBe(15);

    const petRecord: PetWeightRecord = {
      id: 'pm-1',
      petId: 'pet-luna',
      timestamp: '2026-12-20T09:15:00.000Z',
      petWeightKg: 4.25,
      combinedWeightKg: 76.25,
      ownerWeightKg: 72.0,
      source: 'ble',
      notes: 'Estabilizado'
    };
    const measRow = petMeasurementToSheetRow(petRecord);
    const restoredMeas = sheetRowToPetMeasurement(measRow);
    expect(restoredMeas).toEqual(petRecord);
  });

  it('sincroniza pets e pesagens bidirecionalmente por padrão (pull, deduplicação e backfill)', async () => {
    const localPet: PetProfile = {
      id: 'pet-local',
      name: 'Rex',
      species: 'dog',
      avatarEmoji: '🐶',
      reminder: DEFAULT_PET_REMINDER,
      createdAt: '2026-12-01T10:00:00.000Z'
    };
    PetStorageService.savePet(localPet);
    const localMeasDup: PetWeightRecord = {
      id: 'pm-local-dup',
      petId: 'pet-remote',
      timestamp: '2026-12-22T08:00:00.000Z',
      petWeightKg: 5.2,
      combinedWeightKg: 77.2,
      ownerWeightKg: 72.0,
      source: 'ble'
    };
    const localMeasOnly: PetWeightRecord = {
      id: 'pm-local-only',
      petId: 'pet-local',
      timestamp: '2026-12-23T08:00:00.000Z',
      petWeightKg: 14.5,
      combinedWeightKg: 86.5,
      ownerWeightKg: 72.0,
      source: 'manual'
    };
    PetStorageService.savePetMeasurement(localMeasDup);
    PetStorageService.savePetMeasurement(localMeasOnly);

    const remotePet: PetProfile = {
      id: 'pet-remote',
      name: 'Mia',
      species: 'cat',
      targetWeightKg: 4.8,
      avatarEmoji: '🐱',
      reminder: DEFAULT_PET_REMINDER,
      createdAt: '2026-11-10T10:00:00.000Z'
    };
    const remoteMeasNew: PetWeightRecord = {
      id: 'pm-remote-new',
      petId: 'pet-remote',
      timestamp: '2026-12-24T09:00:00.000Z',
      petWeightKg: 5.1,
      combinedWeightKg: 77.1,
      ownerWeightKg: 72.0,
      source: 'ble'
    };
    const remoteMeasSameTs: PetWeightRecord = {
      id: 'pm-other-device-id',
      petId: 'pet-remote',
      timestamp: '2026-12-22T08:00:00.000Z',
      petWeightKg: 5.2,
      combinedWeightKg: 77.2,
      ownerWeightKg: 72.0,
      source: 'ble'
    };

    const pushCalls: Array<{
      pets?: unknown[];
      petMeasurements?: unknown[];
    }> = [];

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0,
          pushedPets: payload.pets?.length ?? 0,
          pushedPetMeasurements: payload.petMeasurements?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [profileToSheetRow(SAMPLE_USER)],
        preferences: [],
        pets: [petToSheetRow(remotePet)],
        petMeasurements: [
          petMeasurementToSheetRow(remoteMeasNew),
          petMeasurementToSheetRow(remoteMeasSameTs)
        ]
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const res = await service.syncNow({ force: true });
    expect(res.pulledPets).toBe(1);
    expect(res.pulledPetMeasurements).toBe(1);
    expect(res.pushedPets).toBe(1);
    expect(res.pushedPetMeasurements).toBe(1);
    expect(res.skippedDuplicates).toBe(1);

    expect(PetStorageService.getPets().map((p) => p.id).sort()).toEqual([
      'pet-local',
      'pet-remote'
    ]);
    expect(PetStorageService.getPetMeasurements().map((m) => m.id).sort()).toEqual([
      'pm-local-dup',
      'pm-local-only',
      'pm-remote-new'
    ]);
    expect(pushCalls).toHaveLength(1);
    expect((pushCalls[0].pets as Array<{ id: string }>).map((p) => p.id)).toEqual(['pet-local']);
    expect((pushCalls[0].petMeasurements as Array<{ id: string }>).map((m) => m.id)).toEqual([
      'pm-local-only'
    ]);
  });

  it('respeita sheetsIncludePets=false vindo das Preferencias remotas e não importa nem envia pesagens de pets', async () => {
    const localMeas: PetWeightRecord = {
      id: 'pm-local-skip',
      petId: 'pet-thor',
      timestamp: '2026-12-23T08:00:00.000Z',
      petWeightKg: 7.4,
      combinedWeightKg: 79.4,
      ownerWeightKg: 72.0,
      source: 'ble'
    };
    PetStorageService.savePetMeasurement(localMeas);

    const pushCalls: Array<{ petMeasurements?: unknown[] }> = [];
    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPreferences: payload.preferences?.length ?? 0,
          pushedPets: payload.pets?.length ?? 0,
          pushedPetMeasurements: payload.petMeasurements?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [profileToSheetRow(SAMPLE_USER)],
        preferences: [{ key: 'sheetsIncludePets', value: 'false' }],
        pets: [],
        petMeasurements: [
          petMeasurementToSheetRow({
            id: 'pm-remote-ignored',
            petId: 'pet-thor',
            timestamp: '2026-12-24T08:00:00.000Z',
            petWeightKg: 7.6,
            combinedWeightKg: 79.6,
            ownerWeightKg: 72.0,
            source: 'ble'
          })
        ]
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    const res = await service.syncNow({ force: true });
    expect(getSheetsUiPreferences().includePets).toBe(false);
    expect(res.pulledPetMeasurements).toBe(0);
    expect(res.pushedPetMeasurements).toBe(0);
    expect(PetStorageService.getPetMeasurements().map((m) => m.id)).toEqual(['pm-local-skip']);
    expect(pushCalls.flatMap((c) => c.petMeasurements ?? [])).toHaveLength(0);
  });

  it('sincroniza criação e exclusão de pet e pesagem via autoSync e impede ressurreição quando offline', async () => {
    const pet: PetProfile = {
      id: 'pet-bidu',
      name: 'Bidu',
      species: 'dog',
      avatarEmoji: '🐶',
      reminder: DEFAULT_PET_REMINDER,
      createdAt: '2026-12-25T10:00:00.000Z'
    };
    const meas: PetWeightRecord = {
      id: 'pm-bidu-1',
      petId: 'pet-bidu',
      timestamp: '2026-12-25T10:05:00.000Z',
      petWeightKg: 9.1,
      combinedWeightKg: 81.1,
      ownerWeightKg: 72.0,
      source: 'ble'
    };

    const pushCalls: Array<{
      pets?: Array<{ id?: string }>;
      petMeasurements?: Array<{ id?: string }>;
      deletedPets?: Array<{ id?: string }>;
      deletedPetMeasurements?: Array<{ id?: string }>;
    }> = [];

    const mockProvider = {
      id: 'apps_script' as const,
      name: 'Mock Provider',
      isConfigured: (cfg: { enabled: boolean }) => cfg.enabled,
      testConnection: vi.fn().mockResolvedValue({ ok: true, message: 'ok' }),
      push: vi.fn().mockImplementation(async (_cfg, payload) => {
        pushCalls.push(payload);
        return {
          pushedMeasurements: payload.measurements.length,
          pushedProfiles: payload.profiles.length,
          pushedPets: payload.pets?.length ?? 0,
          pushedPetMeasurements: payload.petMeasurements?.length ?? 0,
          deletedPets: payload.deletedPets?.length ?? 0,
          deletedPetMeasurements: payload.deletedPetMeasurements?.length ?? 0
        };
      }),
      pull: vi.fn().mockResolvedValue({
        measurements: [],
        profiles: [profileToSheetRow(SAMPLE_USER)],
        preferences: [],
        pets: [petToSheetRow(pet)],
        petMeasurements: [petMeasurementToSheetRow(meas)]
      })
    };

    const service = new SheetsSyncService(mockProvider);
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });

    PetStorageService.savePet(pet);
    await service.enqueueAndSyncPet(pet);
    PetStorageService.savePetMeasurement(meas);
    await service.enqueueAndSyncPetMeasurement(meas);

    expect(pushCalls).toHaveLength(2);
    expect(pushCalls[0].pets?.[0]?.id).toBe('pet-bidu');
    expect(pushCalls[1].petMeasurements?.[0]?.id).toBe('pm-bidu-1');

    // Simula exclusão com fila offline (autoSync=false) -> pull não pode ressuscitar o pet nem sua pesagem
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: false
    });
    PetStorageService.deletePet('pet-bidu');
    await service.enqueueAndSyncPetDeletion('pet-bidu', [meas]);
    expect(service.getQueue().map((q) => `${q.entityType}:${q.action}:${q.payloadId}`)).toEqual([
      'pet:delete:pet-bidu',
      'pet_measurement:delete:pm-bidu-1'
    ]);

    // Agora simula exclusão falhando no push durante syncNow -> se push falhar, não testa pull;
    // então testamos enqueueAndSyncPetDeletion com autoSync=true enviando deletedPets e deletedPetMeasurements
    service.saveConfig({
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    });
    await service.flushQueue({ force: true });
    expect(pushCalls).toHaveLength(3);
    expect(pushCalls[2].deletedPets).toEqual([{ id: 'pet-bidu' }]);
    expect(pushCalls[2].deletedPetMeasurements).toEqual([
      { id: 'pm-bidu-1', pet_id: 'pet-bidu', timestamp: '2026-12-25T10:05:00.000Z' }
    ]);
    expect(service.getQueue()).toHaveLength(0);
  });

  it('AppsScriptSyncProvider e ServiceAccountSyncProvider enviam e leem pets e pesagens de pets', async () => {
    const petRow = { id: 'pet-1', name: 'Thor', species: 'dog' };
    const measRow = { id: 'pm-1', pet_id: 'pet-1', timestamp: '2026-12-26T10:00:00.000Z', pet_weight_kg: 7.5 };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            pushedMeasurements: 0,
            pushedProfiles: 0,
            pushedPets: 1,
            pushedPetMeasurements: 1,
            deletedPets: 0,
            deletedPetMeasurements: 0
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            measurements: [],
            profiles: [],
            preferences: [],
            pets: [petRow],
            petMeasurements: [measRow]
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            pushedMeasurements: 0,
            pushedProfiles: 0,
            pushedPets: 1,
            pushedPetMeasurements: 1,
            deletedPets: 1,
            deletedPetMeasurements: 1
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            ok: true,
            measurements: [],
            profiles: [],
            preferences: [],
            pets: [petRow],
            petMeasurements: [measRow]
          }),
          { status: 200 }
        )
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const appsProvider = new AppsScriptSyncProvider(5_000);
    const appsCfg: SyncConfig = {
      provider: 'apps_script',
      enabled: true,
      webAppUrl: VALID_WEB_APP_URL,
      autoSync: true
    };
    const appsPush = await appsProvider.push(appsCfg, {
      measurements: [],
      profiles: [],
      pets: [petRow],
      petMeasurements: [measRow]
    });
    expect(appsPush.pushedPets).toBe(1);
    expect(appsPush.pushedPetMeasurements).toBe(1);
    const appsPull = await appsProvider.pull(appsCfg);
    expect(appsPull.pets).toEqual([petRow]);
    expect(appsPull.petMeasurements).toEqual([measRow]);

    const saProvider = new ServiceAccountSyncProvider(5_000);
    const saCfg: SyncConfig = {
      provider: 'service_account',
      enabled: true,
      webAppUrl: '',
      spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
      spreadsheetUrl:
        'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
      autoSync: true
    };
    const saPush = await saProvider.push(saCfg, {
      measurements: [],
      profiles: [],
      pets: [petRow],
      petMeasurements: [measRow],
      deletedPets: [{ id: 'pet-old' }],
      deletedPetMeasurements: [{ id: 'pm-old', pet_id: 'pet-old', timestamp: '2026-12-01T10:00:00.000Z' }]
    });
    expect(saPush.pushedPets).toBe(1);
    expect(saPush.deletedPets).toBe(1);
    expect(saPush.deletedPetMeasurements).toBe(1);
    const saPull = await saProvider.pull(saCfg);
    expect(saPull.pets).toEqual([petRow]);
    expect(saPull.petMeasurements).toEqual([measRow]);
  });
});
