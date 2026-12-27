import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { NativeOAuthBridgeView } from '../NativeOAuthBridgeView';

describe('NativeOAuthBridgeView', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-web-client.apps.googleusercontent.com');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renderiza a tela limpa de ponte OAuth quando ?native_oauth=1&state=... está presente', () => {
    const html = renderToStaticMarkup(
      <NativeOAuthBridgeView search="?native_oauth=1&state=estado-teste-123" />
    );

    expect(html).toContain('Conectar ao Google Sheets');
    expect(html).toContain('Continuar com o Google');
    expect(html).toContain('Voltar para o Pesaê');
    expect(html).toContain('dev.apenasgabs.pesae://oauth-callback#error=cancelled&amp;state=estado-teste-123');
    expect(html).not.toContain('VITE_GOOGLE_CLIENT_ID');
    expect(html).not.toContain('drive.file');
    expect(html).not.toContain('PKCE');
  });

  it('exibe mensagem amigável quando state está ausente na URL', () => {
    const html = renderToStaticMarkup(<NativeOAuthBridgeView search="?native_oauth=1" />);

    expect(html).toContain('Não foi possível iniciar a conexão com o Google');
    expect(html).toContain('Voltar para o Pesaê');
    expect(html).not.toContain('Continuar com o Google');
  });

  it('exibe mensagem amigável quando o Client ID não está configurado', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const html = renderToStaticMarkup(
      <NativeOAuthBridgeView search="?native_oauth=1&state=estado-teste-123" />
    );

    expect(html).toContain('temporariamente indisponível');
    expect(html).toContain('Voltar para o Pesaê');
    expect(html).not.toContain('Continuar com o Google');
  });
});
