import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SheetsSyncModal } from '../SheetsSyncModal';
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
      'smart_scale_sync_config',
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
      'smart_scale_sync_config',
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
});
