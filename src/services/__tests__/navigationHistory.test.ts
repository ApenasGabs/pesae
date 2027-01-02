import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildNavigationStack,
  createPesaeHistoryState,
  isPesaeHistoryState,
  NativeAppPluginLike,
  NavigationHistoryBridge,
  NavigationRuntimeEnv,
  NavigationSnapshot,
  NavModalId,
  resolveTopModal,
  ROOT_NAVIGATION_SNAPSHOT,
  stepBackNavigationSnapshot
} from '../navigationHistory';
import { clearMigrationHash, MIGRATION_HASH_PREFIX } from '../domainMigration';
import type { ProfileSubView } from '../../components/ProfileSettingsView';

function createFakeRuntimeEnv(options: {
  asyncPopstate?: boolean;
  isNative?: boolean;
  appPlugin?: NativeAppPluginLike | null;
} = {}) {
  const entries: unknown[] = [null];
  let index = 0;
  const listeners = new Map<string, Set<(event: any) => void>>();
  const docListeners = new Map<string, Set<(event: any) => void>>();

  const emit = (map: Map<string, Set<(event: any) => void>>, type: string, event: any) => {
    for (const fn of map.get(type) ?? []) {
      fn(event);
    }
  };

  const history = {
    get state() {
      return entries[index];
    },
    get length() {
      return entries.length;
    },
    pushState: (data: unknown) => {
      entries.splice(index + 1);
      entries.push(data);
      index = entries.length - 1;
    },
    replaceState: (data: unknown) => {
      entries[index] = data;
    },
    go: (delta = 0) => {
      const nextIndex = index + delta;
      if (nextIndex < 0 || nextIndex >= entries.length) return;
      index = nextIndex;
      const fire = () => emit(listeners, 'popstate', { state: entries[index] });
      if (options.asyncPopstate) {
        queueMicrotask(fire);
      } else {
        fire();
      }
    },
    back: () => {
      history.go(-1);
    }
  };

  const env: NavigationRuntimeEnv = {
    history,
    addEventListener: (type, listener) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type, listener) => {
      listeners.get(type)?.delete(listener);
    },
    document: {
      addEventListener: (type, listener) => {
        if (!docListeners.has(type)) docListeners.set(type, new Set());
        docListeners.get(type)!.add(listener);
      },
      removeEventListener: (type, listener) => {
        docListeners.get(type)?.delete(listener);
      }
    },
    isNativePlatform: () => options.isNative ?? false,
    getNativeAppPlugin: () => options.appPlugin ?? null
  };

  return {
    env,
    getEntries: () => [...entries],
    getIndex: () => index,
    simulateSystemBack: () => {
      if (index <= 0) return false;
      index -= 1;
      emit(listeners, 'popstate', { state: entries[index] });
      return true;
    },
    simulateSystemForward: () => {
      if (index >= entries.length - 1) return false;
      index += 1;
      emit(listeners, 'popstate', { state: entries[index] });
      return true;
    },
    dispatchDocumentBackButton: () => {
      let defaultPrevented = false;
      emit(docListeners, 'backbutton', {
        preventDefault: () => {
          defaultPrevented = true;
        }
      });
      return defaultPrevented;
    }
  };
}

describe('navigationHistory — pilha, prioridade de Voltar e History API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('resolveTopModal respeita modais e overlays locais', () => {
    expect(
      resolveTopModal({
        isActionSheetOpen: false,
        isManualWeightOpen: false,
        isUserModalOpen: false,
        isTrendChartOpen: false,
        isPetProfileModalOpen: false,
        hasActiveHabit: false
      })
    ).toBeNull();

    expect(
      resolveTopModal({
        isActionSheetOpen: true,
        isManualWeightOpen: false,
        isUserModalOpen: false,
        isTrendChartOpen: false,
        isPetProfileModalOpen: false,
        isPetDetailModalOpen: true,
        hasActiveHabit: false,
        localOverlayId: 'photo-lightbox'
      })
    ).toBe('photo-lightbox');

    expect(
      resolveTopModal({
        isActionSheetOpen: false,
        isManualWeightOpen: false,
        isUserModalOpen: false,
        isTrendChartOpen: false,
        isPetProfileModalOpen: false,
        isPetDetailModalOpen: true,
        hasActiveHabit: false
      })
    ).toBe('pet-detail');
  });

  it('segue a prioridade estrita: modal > fullscreen/detalhe > subtela Perfil > aba secundária > home', () => {
    const modals: NavModalId[] = [
      'action-sheet',
      'manual-weight',
      'user',
      'trend-chart',
      'pet-profile',
      'pet-detail',
      'habit-quick-log',
      'history-comparison',
      'photo-lightbox'
    ];

    for (const modal of modals) {
      const withModal: NavigationSnapshot = {
        ...ROOT_NAVIGATION_SNAPSHOT,
        activeTab: 'history',
        selectedRecordId: 'rec-1',
        openModal: modal
      };
      const back1 = stepBackNavigationSnapshot(withModal);
      expect(back1.openModal).toBeNull();
      expect(back1.selectedRecordId).toBe('rec-1');
      expect(back1.activeTab).toBe('history');
    }

    // Fullscreen / detalhe / focado -> volta para a tela anterior
    const subviews: Array<Exclude<ProfileSubView, 'main'>> = [
      'scale',
      'pets',
      'switcher',
      'reminders',
      'appearance',
      'about'
    ];
    for (const subView of subviews) {
      const atSubview: NavigationSnapshot = {
        ...ROOT_NAVIGATION_SNAPSHOT,
        activeTab: 'profile',
        profileSubView: subView
      };
      const backToProfileMain = stepBackNavigationSnapshot(atSubview);
      expect(backToProfileMain.activeTab).toBe('profile');
      expect(backToProfileMain.profileSubView).toBe('main');
    }

    // Abas secundárias -> retornam para home (measure)
    for (const tab of ['history', 'report', 'profile'] as const) {
      const atTab: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT, activeTab: tab };
      const backToHome = stepBackNavigationSnapshot(atTab);
      expect(backToHome).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    }

    // Home sem modal -> permanece na raiz (profundidade 0)
    expect(buildNavigationStack(ROOT_NAVIGATION_SNAPSHOT)).toHaveLength(1);
    expect(createPesaeHistoryState(ROOT_NAVIGATION_SNAPSHOT).depth).toBe(0);
  });

  it('faz unwind completo via popstate: Profile > Pets > PetWeigh > PetProfileModal > Home', () => {
    let current: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const restoredHistory: NavigationSnapshot[] = [];
    const runtime = createFakeRuntimeEnv();

    const bridge = new NavigationHistoryBridge((snap) => {
      current = snap;
      restoredHistory.push(snap);
      bridge.sync(current);
    }, runtime.env);

    bridge.init(current);
    expect(runtime.getIndex()).toBe(0);

    // 1. Vai para Perfil
    current = { ...current, activeTab: 'profile' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(1);

    // 2. Abre subtela Pets
    current = { ...current, profileSubView: 'pets' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(2);

    // 3. Inicia pesagem de pet
    current = { ...current, activePetWeighId: 'pet-1' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(3);

    // 4. Abre modal em cima
    current = { ...current, openModal: 'pet-profile' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(4);

    // Voltar #1: fecha modal, mantém pet-weigh
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current.openModal).toBeNull();
    expect(current.activePetWeighId).toBe('pet-1');

    // Voltar #2: sai de pet-weigh, volta para Perfil > Pets
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current.activePetWeighId).toBeNull();
    expect(current.activeTab).toBe('profile');
    expect(current.profileSubView).toBe('pets');

    // Voltar #3: sai de Pets, volta para Perfil principal
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current.activeTab).toBe('profile');
    expect(current.profileSubView).toBe('main');

    // Voltar #4: sai de Perfil, volta para Home
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    expect(bridge.getSyncedDepth()).toBe(0);

    // Voltar #5: já está na raiz -> navegador/PWA pode sair
    expect(runtime.simulateSystemBack()).toBe(false);
    expect(restoredHistory).toHaveLength(4);

    bridge.dispose();
  });

  it('não deixa entradas fantasmas quando usuário fecha modal ou clica BackButton da UI', async () => {
    let current: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const runtime = createFakeRuntimeEnv({ asyncPopstate: true });

    const bridge = new NavigationHistoryBridge((snap) => {
      current = snap;
      bridge.sync(current);
    }, runtime.env);

    bridge.init(current);

    // Abre Histórico -> Detalhe da medição -> Lightbox
    current = { ...current, activeTab: 'history' };
    bridge.sync(current);
    current = { ...current, selectedRecordId: 'rec-42' };
    bridge.sync(current);
    current = { ...current, openModal: 'photo-lightbox' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(3);

    // Fecha Lightbox via X na UI (não via botão Voltar)
    current = { ...current, openModal: null };
    bridge.sync(current);
    await Promise.resolve();
    expect(runtime.getIndex()).toBe(2);
    expect(bridge.getSyncedDepth()).toBe(2);

    // Fecha MeasurementDetails via BackButton da UI
    current = { ...current, selectedRecordId: null };
    bridge.sync(current);
    await Promise.resolve();
    expect(runtime.getIndex()).toBe(1);
    expect(bridge.getSyncedDepth()).toBe(1);

    // Agora aperta Voltar do sistema uma única vez: vai direto para Home (sem fantasma!)
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    expect(runtime.getIndex()).toBe(0);

    // Mais um Voltar sai do PWA
    expect(runtime.simulateSystemBack()).toBe(false);

    bridge.dispose();
  });

  it('substitui entrada no mesmo nível ao trocar abas secundárias ou QuickActionSheet -> ManualWeightModal', () => {
    let current: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const runtime = createFakeRuntimeEnv();

    const bridge = new NavigationHistoryBridge((snap) => {
      current = snap;
      bridge.sync(current);
    }, runtime.env);

    bridge.init(current);

    // Home -> History -> Report -> Profile (sempre depth 1)
    current = { ...current, activeTab: 'history' };
    bridge.sync(current);
    current = { ...current, activeTab: 'report' };
    bridge.sync(current);
    current = { ...current, activeTab: 'profile' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(1);
    expect(runtime.getEntries()).toHaveLength(2);

    // Voltar de Profile vai direto para Home
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    expect(runtime.getIndex()).toBe(0);

    // Home -> QuickActionSheet -> ManualWeightModal (replace no depth 1)
    current = { ...current, openModal: 'action-sheet' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(1);

    current = { ...current, openModal: 'manual-weight' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(1);
    expect(isPesaeHistoryState(runtime.env.history.state)).toBe(true);

    // Voltar fecha ManualWeightModal e retorna direto para Home (não reabre ActionSheet)
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    expect(runtime.getIndex()).toBe(0);

    bridge.dispose();
  });

  it('ajusta pilha ao pular de Detalhe no Histórico diretamente para Relatório via BottomNav', async () => {
    let current: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const runtime = createFakeRuntimeEnv({ asyncPopstate: true });

    const bridge = new NavigationHistoryBridge((snap) => {
      current = snap;
      bridge.sync(current);
    }, runtime.env);

    bridge.init(current);

    current = { ...current, activeTab: 'history' };
    bridge.sync(current);
    current = { ...current, selectedRecordId: 'rec-99' };
    bridge.sync(current);
    expect(runtime.getIndex()).toBe(2);

    // BottomNav -> Relatório (salta de depth 2 para depth 1 com nova aba)
    current = { ...ROOT_NAVIGATION_SNAPSHOT, activeTab: 'report' };
    bridge.sync(current);
    await Promise.resolve();

    expect(runtime.getIndex()).toBe(1);
    const activeState = runtime.env.history.state;
    expect(isPesaeHistoryState(activeState) && activeState.snapshot.activeTab).toBe('report');

    // Voltar agora retorna direto para Home
    expect(runtime.simulateSystemBack()).toBe(true);
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);

    bridge.dispose();
  });

  it('preserva hash #migrate= na inicialização e mantém history.state ao limpar hash de migração', () => {
    let currentUrl = 'https://pesae.apenasgabs.dev/#migrate=g1.abc123';
    let currentState: unknown = null;
    const replaceSpy = vi.fn((data: unknown, _unused: string, url?: string | URL | null) => {
      currentState = data;
      if (typeof url === 'string') {
        currentUrl = url.startsWith('http') ? url : `https://pesae.apenasgabs.dev${url}`;
      }
    });

    const mockWindow = {
      location: {
        pathname: '/',
        search: '',
        get hash() {
          const idx = currentUrl.indexOf('#');
          return idx >= 0 ? currentUrl.slice(idx) : '';
        }
      },
      history: {
        get state() {
          return currentState;
        },
        pushState: vi.fn(),
        replaceState: replaceSpy,
        go: vi.fn(),
        back: vi.fn()
      },
      addEventListener: vi.fn(),
      removeEventListener: vi.fn()
    };

    vi.stubGlobal('window', mockWindow);

    const bridge = new NavigationHistoryBridge(() => {}, {
      history: mockWindow.history,
      addEventListener: mockWindow.addEventListener,
      removeEventListener: mockWindow.removeEventListener
    });

    // 1. init chama replaceState com 2 argumentos, preservando #migrate=...
    bridge.init(ROOT_NAVIGATION_SNAPSHOT);
    expect(mockWindow.location.hash).toBe(`${MIGRATION_HASH_PREFIX}g1.abc123`);
    expect(isPesaeHistoryState(currentState)).toBe(true);

    // 2. DomainMigrationBanner limpa o hash preservando o history.state da navegação
    clearMigrationHash();
    expect(mockWindow.location.hash).toBe('');
    expect(isPesaeHistoryState(currentState)).toBe(true);

    bridge.dispose();
  });

  it('integra com listener nativo Android (App.backButton e fallback document backbutton)', () => {
    let current: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const exitApp = vi.fn();
    let registeredBackHandler: ((ev: { canGoBack?: boolean }) => void) | undefined;

    const runtime = createFakeRuntimeEnv({
      isNative: true,
      appPlugin: {
        addListener: (_eventName, fn) => {
          registeredBackHandler = fn;
          return { remove: vi.fn() };
        },
        exitApp
      }
    });

    const bridge = new NavigationHistoryBridge((snap) => {
      current = snap;
      bridge.sync(current);
    }, runtime.env);

    bridge.init(current);
    current = { ...current, activeTab: 'profile' };
    bridge.sync(current);
    expect(bridge.getSyncedDepth()).toBe(1);

    const handleNativeBack = registeredBackHandler as
      | ((ev: { canGoBack?: boolean }) => void)
      | undefined;
    expect(handleNativeBack).toBeDefined();

    // Back nativo fecha subtela/aba sem sair do app
    handleNativeBack!({ canGoBack: true });
    expect(current).toEqual(ROOT_NAVIGATION_SNAPSHOT);
    expect(exitApp).not.toHaveBeenCalled();

    // Back nativo na Home (depth 0) chama exitApp
    handleNativeBack!({ canGoBack: false });
    expect(exitApp).toHaveBeenCalledTimes(1);
    bridge.dispose();

    // Fallback via document 'backbutton' quando App plugin não está disponível
    const fallbackRuntime = createFakeRuntimeEnv({ isNative: true, appPlugin: null });
    let fallbackCurrent: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };
    const fallbackBridge = new NavigationHistoryBridge((snap) => {
      fallbackCurrent = snap;
      fallbackBridge.sync(fallbackCurrent);
    }, fallbackRuntime.env);

    fallbackBridge.init(fallbackCurrent);
    fallbackCurrent = { ...fallbackCurrent, openModal: 'trend-chart' };
    fallbackBridge.sync(fallbackCurrent);

    expect(fallbackRuntime.dispatchDocumentBackButton()).toBe(true);
    expect(fallbackCurrent).toEqual(ROOT_NAVIGATION_SNAPSHOT);

    // Na Home sem modal, não bloqueia saída padrão
    expect(fallbackRuntime.dispatchDocumentBackButton()).toBe(false);
    fallbackBridge.dispose();
  });
});
