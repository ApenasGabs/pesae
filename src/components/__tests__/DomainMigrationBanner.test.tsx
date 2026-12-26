import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DomainMigrationBanner } from '../DomainMigrationBanner';
import { LEGACY_APP_HOST, NEW_APP_HOST } from '../../services/domainMigration';

const stubBrowserEnv = (hostname: string, storageData: Record<string, string> = {}) => {
  const storage = {
    getItem: (key: string) => (key in storageData ? storageData[key] : null),
    setItem: (key: string, val: string) => {
      storageData[key] = val;
    },
    removeItem: (key: string) => {
      delete storageData[key];
    }
  };
  vi.stubGlobal('window', {
    location: { hostname, origin: `https://${hostname}`, pathname: '/', search: '', hash: '' },
    localStorage: storage
  });
};

describe('DomainMigrationBanner', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exibe banner no domínio legado quando há dados locais salvos', () => {
    stubBrowserEnv(LEGACY_APP_HOST, {
      smart_scale_measurements: JSON.stringify([
        { id: 'm1', userId: 'default-user', weightKg: 70, timestamp: '2026-12-26T10:00:00.000Z' }
      ])
    });

    const html = renderToStaticMarkup(<DomainMigrationBanner />);
    expect(html).toContain('Agora somos Pesaê!');
    expect(html).toContain('Transferir meus dados');
    expect(html).toContain('pesae.apenasgabs.dev');
  });

  it('não exibe banner no domínio legado quando não há dados migraveis', () => {
    stubBrowserEnv(LEGACY_APP_HOST, {});
    expect(renderToStaticMarkup(<DomainMigrationBanner />)).toBe('');
  });

  it('não exibe banner de migração no domínio novo em estado idle', () => {
    stubBrowserEnv(NEW_APP_HOST, {
      smart_scale_measurements: JSON.stringify([
        { id: 'm1', userId: 'default-user', weightKg: 70, timestamp: '2026-12-26T10:00:00.000Z' }
      ])
    });

    expect(renderToStaticMarkup(<DomainMigrationBanner />)).toBe('');
  });
});
