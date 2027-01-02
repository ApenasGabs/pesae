import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  OAuthSheetsProvider,
  PESAE_SPREADSHEET_TITLE,
  uploadProgressPhotoToDrive
} from '../oauthSheetsProvider';
import { GOOGLE_DRIVE_FILE_SCOPE, saveOAuthToken } from '../googleOAuth';
import {
  HABITOS_SHEET_HEADERS,
  MEDICOES_SHEET_HEADERS,
  PERFIL_SHEET_HEADERS,
  PESAGENS_PETS_SHEET_HEADERS,
  PETS_SHEET_HEADERS,
  PREFERENCIAS_SHEET_HEADERS
} from '../../shared/sheetsSchema';
import { SyncConfig } from '../../types';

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

const baseConfig: SyncConfig = {
  provider: 'google_oauth',
  enabled: true,
  webAppUrl: '',
  spreadsheetId: '',
  spreadsheetUrl: '',
  autoSync: true
};

describe('OAuthSheetsProvider', () => {
  let storage: MemoryStorage;
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    storage = new MemoryStorage();
    Object.defineProperty(globalThis, 'localStorage', {
      value: storage,
      configurable: true
    });
    originalFetch = globalThis.fetch;
    saveOAuthToken({
      accessToken: 'valid-oauth-token',
      expiresAtMs: Date.now() + 3600_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('provisiona automaticamente planilha "Pesaê - Histórico" quando não existe no Drive', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url === 'https://sheets.googleapis.com/v4/spreadsheets' && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            spreadsheetId: 'created-sheet-id-123456',
            properties: { title: PESAE_SPREADSHEET_TITLE }
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchUpdate')) {
        return new Response(JSON.stringify({ totalUpdatedCells: 44 }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    const provisioned = await provider.ensureSpreadsheet(baseConfig);

    expect(provisioned.created).toBe(true);
    expect(provisioned.spreadsheetId).toBe('created-sheet-id-123456');
    expect(provisioned.spreadsheetTitle).toBe(PESAE_SPREADSHEET_TITLE);
    expect(provisioned.sheetNames).toEqual([
      'Medicoes',
      'Perfil',
      'Habitos',
      'Preferencias',
      'Pets',
      'PesagensPets'
    ]);

    const headerUpdateCall = fetchMock.mock.calls.find((call) =>
      String(call[0]).includes('/values:batchUpdate')
    );
    const body = JSON.parse(String(headerUpdateCall?.[1]?.body)) as {
      data: Array<{ range: string; values: string[][] }>;
    };
    expect(body.data[0].values[0]).toEqual([...MEDICOES_SHEET_HEADERS]);
    expect(body.data[1].values[0]).toEqual([...PERFIL_SHEET_HEADERS]);
    expect(body.data[2].values[0]).toEqual([...HABITOS_SHEET_HEADERS]);
    expect(body.data[3].values[0]).toEqual([...PREFERENCIAS_SHEET_HEADERS]);
    expect(body.data[4].values[0]).toEqual([...PETS_SHEET_HEADERS]);
    expect(body.data[5].values[0]).toEqual([...PESAGENS_PETS_SHEET_HEADERS]);
  });

  it('reutiliza planilha existente no segundo dispositivo e cria abas Preferencias, Pets e PesagensPets faltantes de forma retrocompatível', async () => {
    const captured: {
      addedSheetsPayload: { requests?: Array<{ addSheet?: { properties?: { title?: string } } }> } | null;
      addedHeadersPayload: { data?: Array<{ range: string; values: string[][] }> } | null;
    } = { addedSheetsPayload: null, addedHeadersPayload: null };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://www.googleapis.com/drive/v3/files')) {
        return new Response(
          JSON.stringify({
            files: [
              {
                id: 'existing-sheet-987654',
                name: PESAE_SPREADSHEET_TITLE,
                webViewLink: 'https://docs.google.com/spreadsheets/d/existing-sheet-987654/edit'
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/v4/spreadsheets/existing-sheet-987654?fields=')) {
        return new Response(
          JSON.stringify({
            properties: { title: PESAE_SPREADSHEET_TITLE },
            sheets: [
              { properties: { title: 'Medicoes' } },
              { properties: { title: 'Perfil' } },
              { properties: { title: 'Habitos' } }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/existing-sheet-987654:batchUpdate')) {
        captured.addedSheetsPayload = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ replies: [] }), { status: 200 });
      }
      if (url.includes('/values:batchGet')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...PERFIL_SHEET_HEADERS]] },
              { values: [[...HABITOS_SHEET_HEADERS]] },
              { values: [] },
              { values: [] },
              { values: [] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchUpdate')) {
        captured.addedHeadersPayload = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ totalUpdatedCells: 3 }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    const res = await provider.testConnection(baseConfig);
    expect(res.ok).toBe(true);
    expect(res.sheetNames).toEqual([
      'Medicoes',
      'Perfil',
      'Habitos',
      'Preferencias',
      'Pets',
      'PesagensPets'
    ]);
    expect(res.message).toContain('conectada com sucesso');
    expect(captured.addedSheetsPayload?.requests).toEqual([
      { addSheet: { properties: { title: 'Preferencias' } } },
      { addSheet: { properties: { title: 'Pets' } } },
      { addSheet: { properties: { title: 'PesagensPets' } } }
    ]);
    expect(captured.addedHeadersPayload?.data).toEqual([
      { range: 'Preferencias!A1', values: [[...PREFERENCIAS_SHEET_HEADERS]] },
      { range: 'Pets!A1', values: [[...PETS_SHEET_HEADERS]] },
      { range: 'PesagensPets!A1', values: [[...PESAGENS_PETS_SHEET_HEADERS]] }
    ]);
  });

  it('executa pull em lote único (values:batchGet) e push com upsert por id e key para Preferencias', async () => {
    const capturedUpdates: Array<{ range: string; values: unknown[][] }> = [];
    const capturedAppends: Array<{ url: string; values: unknown[][] }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v4/spreadsheets/sheet-abc-123456789012?fields=')) {
        return new Response(
          JSON.stringify({
            properties: { title: PESAE_SPREADSHEET_TITLE },
            sheets: [
              { properties: { title: 'Medicoes' } },
              { properties: { title: 'Perfil' } },
              { properties: { title: 'Habitos' } },
              { properties: { title: 'Preferencias' } },
              { properties: { title: 'Pets' } },
              { properties: { title: 'PesagensPets' } }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('ranges=Medicoes!1%3A1')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...PERFIL_SHEET_HEADERS]] },
              { values: [[...HABITOS_SHEET_HEADERS]] },
              { values: [[...PREFERENCIAS_SHEET_HEADERS]] },
              { values: [[...PETS_SHEET_HEADERS]] },
              { values: [[...PESAGENS_PETS_SHEET_HEADERS]] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('ranges=Medicoes!A%3AAB')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              {
                values: [
                  ['id', 'user_id', 'timestamp', 'weight_kg'],
                  ['m-1', 'u-1', '2026-12-01T10:00:00.000Z', '77.5']
                ]
              },
              {
                values: [
                  ['id', 'name'],
                  ['u-1', 'Gabriel']
                ]
              },
              {
                values: [
                  ['key', 'value', 'updated_at'],
                  ['themeMode', 'dark', '2026-12-01T10:00:00.000Z']
                ]
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchUpdate')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          data?: Array<{ range: string; values: unknown[][] }>;
        };
        if (parsed.data) capturedUpdates.push(...parsed.data);
        return new Response(JSON.stringify({ ok: true, method: init?.method }), { status: 200 });
      }
      if (url.includes(':append')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { values?: unknown[][] };
        if (parsed.values) capturedAppends.push({ url, values: parsed.values });
        return new Response(JSON.stringify({ ok: true, method: init?.method }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    const configured: SyncConfig = {
      ...baseConfig,
      spreadsheetId: 'sheet-abc-123456789012',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-abc-123456789012/edit'
    };

    expect(provider.isConfigured(configured)).toBe(true);

    const pulled = await provider.pull(configured);
    expect(pulled.measurements).toHaveLength(1);
    expect(pulled.measurements[0].id).toBe('m-1');
    expect(pulled.profiles).toHaveLength(1);
    expect(pulled.profiles[0].name).toBe('Gabriel');
    expect(pulled.preferences).toEqual([
      { key: 'themeMode', value: 'dark', updated_at: '2026-12-01T10:00:00.000Z' }
    ]);

    const pushed = await provider.push(configured, {
      measurements: [
        { id: 'm-1', user_id: 'u-1', weight_kg: 77.6 },
        { id: 'm-2', user_id: 'u-1', weight_kg: 77.2 }
      ],
      profiles: [{ id: 'u-1', name: 'Gabriel' }],
      preferences: [
        { key: 'themeMode', value: 'light', updated_at: '2026-12-02T10:00:00.000Z' },
        { key: 'weightUnit', value: 'lb', updated_at: '2026-12-02T10:00:00.000Z' }
      ]
    });
    expect(pushed).toEqual({
      pushedMeasurements: 2,
      pushedProfiles: 1,
      pushedPreferences: 2,
      deletedMeasurements: 0,
      pushedPets: 0,
      pushedPetMeasurements: 0,
      deletedPets: 0,
      deletedPetMeasurements: 0
    });
    expect(capturedUpdates.some((u) => u.range === 'Preferencias!A2')).toBe(true);
    expect(
      capturedAppends.some(
        (a) => a.url.includes('Preferencias') && a.values[0]?.[0] === 'weightUnit'
      )
    ).toBe(true);
  });

  it('considera isConfigured false quando token está expirado sem refreshToken, e true quando há refreshToken', () => {
    const provider = new OAuthSheetsProvider();
    const configured: SyncConfig = {
      ...baseConfig,
      spreadsheetId: 'sheet-abc-123456789012',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-abc-123456789012/edit'
    };

    saveOAuthToken({
      accessToken: 'expired-no-refresh',
      expiresAtMs: Date.now() - 10_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });
    expect(provider.isConfigured(configured)).toBe(false);

    saveOAuthToken({
      accessToken: 'expired-with-refresh',
      expiresAtMs: Date.now() - 10_000,
      refreshToken: '1//durable-refresh',
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });
    expect(provider.isConfigured(configured)).toBe(true);
  });

  it('remove linhas na aba Medicoes via batchUpdate deleteDimension em ordem decrescente', async () => {
    const captured: {
      deleteBatchPayload: {
        requests?: Array<{
          deleteDimension?: {
            range?: { sheetId: number; dimension: string; startIndex: number; endIndex: number };
          };
        }>;
      } | null;
    } = { deleteBatchPayload: null };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v4/spreadsheets/sheet-abc-123456789012?fields=')) {
        return new Response(
          JSON.stringify({
            properties: { title: PESAE_SPREADSHEET_TITLE },
            sheets: [
              { properties: { sheetId: 42, title: 'Medicoes' } },
              { properties: { sheetId: 43, title: 'Perfil' } },
              { properties: { sheetId: 44, title: 'Habitos' } },
              { properties: { sheetId: 45, title: 'Preferencias' } },
              { properties: { sheetId: 46, title: 'Pets' } },
              { properties: { sheetId: 47, title: 'PesagensPets' } }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchGet?ranges=Medicoes!1%3A1')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...PERFIL_SHEET_HEADERS]] },
              { values: [[...HABITOS_SHEET_HEADERS]] },
              { values: [[...PREFERENCIAS_SHEET_HEADERS]] },
              { values: [[...PETS_SHEET_HEADERS]] },
              { values: [[...PESAGENS_PETS_SHEET_HEADERS]] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchGet?ranges=Medicoes!A%3AAB')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              {
                values: [
                  ['id', 'user_id', 'timestamp', 'weight_kg'],
                  ['m-1', 'u-1', '2026-12-01T10:00:00.000Z', '77.5'],
                  ['m-2', 'u-1', '2026-12-02T10:00:00.000Z', '77.2'],
                  ['', 'u-1', '2026-12-03T10:00:00.000Z', '77.0']
                ]
              },
              { values: [['id', 'name']] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v4/spreadsheets/sheet-abc-123456789012:batchUpdate')) {
        captured.deleteBatchPayload = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ replies: [] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    const configured: SyncConfig = {
      ...baseConfig,
      spreadsheetId: 'sheet-abc-123456789012',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-abc-123456789012/edit'
    };

    const res = await provider.push(configured, {
      measurements: [],
      profiles: [],
      deletedMeasurements: [
        { id: 'm-1', user_id: 'u-1', timestamp: '2026-12-01T10:00:00.000Z' },
        { id: 'm-fallback', user_id: 'u-1', timestamp: '2026-12-03T10:00:00.000Z' }
      ]
    });

    expect(res).toEqual({
      pushedMeasurements: 0,
      pushedProfiles: 0,
      pushedPreferences: 0,
      deletedMeasurements: 2,
      pushedPets: 0,
      pushedPetMeasurements: 0,
      deletedPets: 0,
      deletedPetMeasurements: 0
    });
    expect(captured.deleteBatchPayload?.requests).toEqual([
      {
        deleteDimension: {
          range: { sheetId: 42, dimension: 'ROWS', startIndex: 3, endIndex: 4 }
        }
      },
      {
        deleteDimension: {
          range: { sheetId: 42, dimension: 'ROWS', startIndex: 1, endIndex: 2 }
        }
      }
    ]);
  });

  it('envia foto de progresso para pasta dedicada "Pesaê - Fotos" via drive.file', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith('https://www.googleapis.com/drive/v3/files?q=')) {
        return new Response(JSON.stringify({ files: [] }), { status: 200 });
      }
      if (url === 'https://www.googleapis.com/drive/v3/files' && init?.method === 'POST') {
        return new Response(JSON.stringify({ id: 'folder-photos-1' }), { status: 200 });
      }
      if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
        return new Response(JSON.stringify({ id: 'photo-file-99' }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const blob = new Blob(['fake-jpeg'], { type: 'image/jpeg' });
    const res = await uploadProgressPhotoToDrive(blob, 'progresso.jpg');
    expect(res).toEqual({ fileId: 'photo-file-99', folderId: 'folder-photos-1' });
  });

  it('adiciona colunas avatar_color e avatar_emoji ao cabeçalho Perfil legado sem alterar dados existentes', async () => {
    const legacyPerfilHeaders = PERFIL_SHEET_HEADERS.slice(0, 8);
    const captured: {
      headerUpdate: { data?: Array<{ range: string; values: string[][] }> } | null;
    } = { headerUpdate: null };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v4/spreadsheets/legacy-sheet-1234567890?fields=')) {
        return new Response(
          JSON.stringify({
            properties: { title: PESAE_SPREADSHEET_TITLE },
            sheets: [
              { properties: { title: 'Medicoes' } },
              { properties: { title: 'Perfil' } },
              { properties: { title: 'Habitos' } },
              { properties: { title: 'Preferencias' } },
              { properties: { title: 'Pets' } },
              { properties: { title: 'PesagensPets' } }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchGet?ranges=Medicoes!1%3A1')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...legacyPerfilHeaders]] },
              { values: [[...HABITOS_SHEET_HEADERS]] },
              { values: [[...PREFERENCIAS_SHEET_HEADERS]] },
              { values: [[...PETS_SHEET_HEADERS]] },
              { values: [[...PESAGENS_PETS_SHEET_HEADERS]] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('/values:batchUpdate')) {
        captured.headerUpdate = JSON.parse(String(init?.body ?? '{}'));
        return new Response(JSON.stringify({ totalUpdatedCells: 10 }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    await provider.testConnection({
      ...baseConfig,
      spreadsheetId: 'legacy-sheet-1234567890',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/legacy-sheet-1234567890/edit'
    });

    expect(captured.headerUpdate?.data).toEqual([
      { range: 'Perfil!A1', values: [[...PERFIL_SHEET_HEADERS]] }
    ]);
  });

  it('sincroniza pull, push e deleteDimension para Pets e PesagensPets', async () => {
    const capturedDeleteRequests: Array<{
      deleteDimension?: {
        range?: { sheetId: number; dimension: string; startIndex: number; endIndex: number };
      };
    }> = [];
    const capturedAppends: Array<{ url: string; values: unknown[][] }> = [];

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/v4/spreadsheets/sheet-pets-1234567890?fields=')) {
        return new Response(
          JSON.stringify({
            properties: { title: PESAE_SPREADSHEET_TITLE },
            sheets: [
              { properties: { sheetId: 42, title: 'Medicoes' } },
              { properties: { sheetId: 43, title: 'Perfil' } },
              { properties: { sheetId: 44, title: 'Habitos' } },
              { properties: { sheetId: 45, title: 'Preferencias' } },
              { properties: { sheetId: 46, title: 'Pets' } },
              { properties: { sheetId: 47, title: 'PesagensPets' } }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('ranges=Medicoes!1%3A1')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...PERFIL_SHEET_HEADERS]] },
              { values: [[...HABITOS_SHEET_HEADERS]] },
              { values: [[...PREFERENCIAS_SHEET_HEADERS]] },
              { values: [[...PETS_SHEET_HEADERS]] },
              { values: [[...PESAGENS_PETS_SHEET_HEADERS]] }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.includes('ranges=Medicoes!A%3AAB')) {
        return new Response(
          JSON.stringify({
            valueRanges: [
              { values: [[...MEDICOES_SHEET_HEADERS]] },
              { values: [[...PERFIL_SHEET_HEADERS]] },
              { values: [[...PREFERENCIAS_SHEET_HEADERS]] },
              {
                values: [
                  [...PETS_SHEET_HEADERS],
                  ['pet-1', 'Thor', 'dog', 'Shih-tzu', '', '7.5', '🐶', '', '{}', '2026-12-01T10:00:00.000Z'],
                  ['pet-del', 'Old', 'cat', '', '', '', '🐱', '', '{}', '2026-11-01T10:00:00.000Z']
                ]
              },
              {
                values: [
                  [...PESAGENS_PETS_SHEET_HEADERS],
                  ['pm-1', 'pet-1', '2026-12-10T10:00:00.000Z', '7.4', '79.4', '72', 'ble', ''],
                  ['pm-del', 'pet-del', '2026-11-10T10:00:00.000Z', '4.1', '76.1', '72', 'manual', '']
                ]
              }
            ]
          }),
          { status: 200 }
        );
      }
      if (url.endsWith('/v4/spreadsheets/sheet-pets-1234567890:batchUpdate')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as {
          requests?: typeof capturedDeleteRequests;
        };
        if (parsed.requests) capturedDeleteRequests.push(...parsed.requests);
        return new Response(JSON.stringify({ replies: [] }), { status: 200 });
      }
      if (url.includes(':append')) {
        const parsed = JSON.parse(String(init?.body ?? '{}')) as { values?: unknown[][] };
        if (parsed.values) capturedAppends.push({ url, values: parsed.values });
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    globalThis.fetch = fetchMock as typeof globalThis.fetch;

    const provider = new OAuthSheetsProvider();
    const configured: SyncConfig = {
      ...baseConfig,
      spreadsheetId: 'sheet-pets-1234567890',
      spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/sheet-pets-1234567890/edit'
    };

    const pulled = await provider.pull(configured);
    expect(pulled.pets).toHaveLength(2);
    expect(pulled.pets?.[0].name).toBe('Thor');
    expect(pulled.petMeasurements).toHaveLength(2);
    expect(pulled.petMeasurements?.[0].pet_weight_kg).toBe('7.4');

    const pushed = await provider.push(configured, {
      measurements: [],
      profiles: [],
      pets: [{ id: 'pet-new', name: 'Luna', species: 'cat' }],
      petMeasurements: [
        { id: 'pm-new', pet_id: 'pet-new', timestamp: '2026-12-20T09:00:00.000Z', pet_weight_kg: 4.2 }
      ],
      deletedPets: [{ id: 'pet-del' }],
      deletedPetMeasurements: [{ id: 'pm-del', pet_id: 'pet-del', timestamp: '2026-11-10T10:00:00.000Z' }]
    });

    expect(pushed).toEqual({
      pushedMeasurements: 0,
      pushedProfiles: 0,
      pushedPreferences: 0,
      deletedMeasurements: 0,
      pushedPets: 1,
      pushedPetMeasurements: 1,
      deletedPets: 1,
      deletedPetMeasurements: 1
    });
    expect(capturedAppends.some((a) => a.url.includes('Pets!A1'))).toBe(true);
    expect(capturedAppends.some((a) => a.url.includes('PesagensPets!A1'))).toBe(true);
    expect(capturedDeleteRequests).toEqual([
      { deleteDimension: { range: { sheetId: 46, dimension: 'ROWS', startIndex: 2, endIndex: 3 } } },
      { deleteDimension: { range: { sheetId: 47, dimension: 'ROWS', startIndex: 2, endIndex: 3 } } }
    ]);
  });
});
