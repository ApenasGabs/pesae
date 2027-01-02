import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SheetsSyncModal } from '../SheetsSyncModal';
import { GOOGLE_DRIVE_FILE_SCOPE, saveOAuthToken } from '../../services/googleOAuth';
import { SyncStatus } from '../../types';

describe('SheetsSyncModal', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, String(v)),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear()
      },
      configurable: true
    });
  });

  it('renderiza o fluxo limpo de conexão com conta Google sem expor abas técnicas em produção', () => {
    vi.stubEnv('DEV', false);
    const status: SyncStatus = { kind: 'unconfigured', pendingCount: 0 };
    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Conexão com sua conta Google');
    expect(html).toContain('Conectar conta Google');
    expect(html).toContain('Pesaê - Histórico');
    expect(html).not.toContain('GOOGLE_SERVICE_ACCOUNT_JSON');
    expect(html).not.toContain('Cloudflare Pages');
    expect(html).not.toContain('VITE_GOOGLE_CLIENT_ID');
    expect(html).not.toContain('drive.file');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('prioriza Google OAuth como provedor padrão quando VITE_GOOGLE_CLIENT_ID está configurado', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123456-test.apps.googleusercontent.com');
    const status: SyncStatus = { kind: 'unconfigured', pendingCount: 0 };
    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Conectar conta Google');
    expect(html).not.toContain('temporariamente indisponível');
    expect(html).not.toContain('VITE_GOOGLE_CLIENT_ID');
  });

  it('renderiza o botão Conectar Google Sheets (OAuth) quando o provedor OAuth está ativo', () => {
    vi.stubEnv('DEV', false);
    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'google_oauth',
        enabled: true,
        webAppUrl: '',
        autoSync: true
      })
    );
    const status: SyncStatus = { kind: 'unconfigured', pendingCount: 0 };
    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Conectar conta Google');
    expect(html).not.toContain('drive.file');
    expect(html).toContain('Pesaê - Histórico');
  });

  it('renderiza a tela Google Sheets com switches de opções e ação de desconexão quando conectado', () => {
    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'service_account',
        enabled: true,
        spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        webAppUrl: '',
        autoSync: true
      })
    );

    const status: SyncStatus = {
      kind: 'synced',
      pendingCount: 0,
      lastSyncAt: new Date().toISOString()
    };

    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        userName="Marina"
        recordsCount={142}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Google Sheets');
    expect(html).toContain('data-testid="sheets-back-button"');
    expect(html).toContain('bg-surface glass-surface border border-border');
    expect(html).toContain('Cópia automática das pesagens');
    expect(html).toContain('Conectado');
    expect(html).toContain('Pesaê — Marina');
    expect(html).toContain('142 linhas');
    expect(html).toContain('Abrir planilha');
    expect(html).toContain('Sincronizar agora');
    expect(html).toContain('Opções');
    expect(html).toContain('Sincronizar a cada pesagem');
    expect(html).toContain('Incluir as 22 métricas');
    expect(html).toContain('Incluir pesagens dos pets');
    expect(html).toContain('Desconectar conta Google');
  });

  it('exibe "Sessão expirada" e CTA direto "Reconectar conta Google" quando sessão OAuth expirou sem refreshToken', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123456-test.apps.googleusercontent.com');
    const spreadsheetId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
    const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'google_oauth',
        enabled: true,
        spreadsheetId,
        spreadsheetUrl,
        webAppUrl: '',
        autoSync: true
      })
    );
    saveOAuthToken({
      accessToken: 'expired-gis-token',
      expiresAtMs: Date.now() - 60_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    // Mesmo que o status vindo do controller ainda esteja como 'synced', o modal nunca deve dizer "Conectado"
    const staleStatus: SyncStatus = {
      kind: 'synced',
      pendingCount: 0,
      lastSyncAt: new Date().toISOString()
    };

    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={staleStatus}
        userName="Marina"
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Sessão expirada');
    expect(html).not.toContain('>Conectado<');
    expect(html).toContain('Pesaê — Marina');
    expect(html).toContain('Abrir planilha');
    expect(html).toContain('data-testid="sheets-reconnect-button"');
    expect(html).toContain('Reconectar conta Google');
    expect(html).toContain('data-testid="sheets-sync-now-button"');
    expect(html).toContain('Sincronizar agora');
  });

  it('mantém estado "Conectado" quando accessToken expirou mas há refreshToken disponível para renovação automática', () => {
    vi.stubEnv('DEV', false);
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '123456-test.apps.googleusercontent.com');
    const spreadsheetId = '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms';
    const spreadsheetUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'google_oauth',
        enabled: true,
        spreadsheetId,
        spreadsheetUrl,
        webAppUrl: '',
        autoSync: true
      })
    );
    saveOAuthToken({
      accessToken: 'expired-access-token',
      expiresAtMs: Date.now() - 60_000,
      refreshToken: '1//durable-refresh-token',
      refreshViaBackend: true,
      scope: GOOGLE_DRIVE_FILE_SCOPE
    });

    const status: SyncStatus = {
      kind: 'synced',
      pendingCount: 0,
      lastSyncAt: new Date().toISOString()
    };

    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        userName="Marina"
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('Conectado');
    expect(html).not.toContain('Sessão expirada');
    expect(html).not.toContain('data-testid="sheets-reconnect-button"');
    expect(html).toContain('Sincronizar agora');
  });

  it('reflete as opções sincronizadas da tela do Sheets (autoSync, métricas e pets) a partir do storage', () => {
    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'service_account',
        enabled: true,
        spreadsheetUrl:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        webAppUrl: '',
        autoSync: false
      })
    );
    localStorage.setItem('pesae_sheets_ui_include_metrics', 'false');
    localStorage.setItem('pesae_sheets_ui_include_pets', 'true');

    const status: SyncStatus = {
      kind: 'synced',
      pendingCount: 0,
      lastSyncAt: new Date().toISOString()
    };

    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain('id="switch-auto-sync" type="button" role="switch" aria-checked="false"');
    expect(html).toContain(
      'id="switch-include-metrics" type="button" role="switch" aria-checked="false"'
    );
    expect(html).toContain(
      'id="switch-include-pets" type="button" role="switch" aria-checked="true"'
    );
  });

  it('mantém o switch "Incluir pesagens dos pets" ligado por padrão quando não há override salvo', () => {
    localStorage.setItem(
      'pesae_sync_config',
      JSON.stringify({
        provider: 'service_account',
        enabled: true,
        spreadsheetUrl:
          'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit',
        spreadsheetId: '1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms',
        webAppUrl: '',
        autoSync: true
      })
    );

    const status: SyncStatus = {
      kind: 'synced',
      pendingCount: 0,
      lastSyncAt: new Date().toISOString()
    };

    const html = renderToStaticMarkup(
      <SheetsSyncModal
        isOpen={true}
        status={status}
        onClose={() => {}}
        onSyncDataChanged={() => {}}
      />
    );

    expect(html).toContain(
      'id="switch-include-pets" type="button" role="switch" aria-checked="true"'
    );
  });
});
