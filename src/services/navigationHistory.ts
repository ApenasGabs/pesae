import { Capacitor } from '@capacitor/core';
import type { AppTab, WeighingFlowState } from '../context/AppControllerContext';
import type { ProfileSubView } from '../components/ProfileSettingsView';

export type NavModalId =
  | 'action-sheet'
  | 'manual-weight'
  | 'user'
  | 'trend-chart'
  | 'pet-profile'
  | 'pet-detail'
  | 'habit-quick-log'
  | 'history-comparison'
  | 'photo-lightbox';

export type FullscreenOrDetailRoute =
  | 'measurement-details'
  | 'weighing'
  | 'pet-weigh'
  | 'import-export'
  | 'bioimpedance-guide'
  | 'sheets-sync';

export interface NavigationSnapshot {
  activeTab: AppTab;
  profileSubView: ProfileSubView;
  selectedRecordId: string | null;
  weighingStage: WeighingFlowState['stage'];
  activePetWeighId: string | null;
  isImportExportOpen: boolean;
  isBioimpedanceGuideOpen: boolean;
  isSyncModalOpen: boolean;
  openModal: NavModalId | null;
}

export type NavStackLayer =
  | { kind: 'home' }
  | { kind: 'tab'; tab: Exclude<AppTab, 'measure'> }
  | { kind: 'profile-subview'; subView: Exclude<ProfileSubView, 'main'> }
  | {
      kind: 'route';
      route: FullscreenOrDetailRoute;
      recordId?: string | null;
      petId?: string | null;
    }
  | { kind: 'modal'; modal: NavModalId };

export interface PesaeHistoryState {
  __pesaeNav: true;
  depth: number;
  key: string;
  snapshot: NavigationSnapshot;
}

export const ROOT_NAVIGATION_SNAPSHOT: NavigationSnapshot = {
  activeTab: 'measure',
  profileSubView: 'main',
  selectedRecordId: null,
  weighingStage: 'closed',
  activePetWeighId: null,
  isImportExportOpen: false,
  isBioimpedanceGuideOpen: false,
  isSyncModalOpen: false,
  openModal: null
};

export interface ModalFlagsInput {
  isActionSheetOpen: boolean;
  isManualWeightOpen: boolean;
  isUserModalOpen: boolean;
  isTrendChartOpen: boolean;
  isPetProfileModalOpen: boolean;
  isPetDetailModalOpen?: boolean;
  hasActiveHabit: boolean;
  localOverlayId?: NavModalId | null;
}

/**
 * Resolve o modal/sheet ativo no topo da UI, priorizando overlays locais
 * (ex.: lightbox de foto, comparação do histórico) sobre os modais globais.
 */
export const resolveTopModal = (input: ModalFlagsInput): NavModalId | null => {
  if (input.localOverlayId) return input.localOverlayId;
  if (input.isActionSheetOpen) return 'action-sheet';
  if (input.isManualWeightOpen) return 'manual-weight';
  if (input.isUserModalOpen) return 'user';
  if (input.isTrendChartOpen) return 'trend-chart';
  if (input.isPetProfileModalOpen) return 'pet-profile';
  if (input.isPetDetailModalOpen) return 'pet-detail';
  if (input.hasActiveHabit) return 'habit-quick-log';
  return null;
};

const resolveFullscreenOrDetailLayer = (
  snapshot: NavigationSnapshot
): Extract<NavStackLayer, { kind: 'route' }> | null => {
  if (snapshot.isImportExportOpen) {
    return { kind: 'route', route: 'import-export' };
  }
  if (snapshot.isBioimpedanceGuideOpen) {
    return { kind: 'route', route: 'bioimpedance-guide' };
  }
  if (snapshot.isSyncModalOpen) {
    return { kind: 'route', route: 'sheets-sync' };
  }
  if (snapshot.weighingStage !== 'closed') {
    return { kind: 'route', route: 'weighing' };
  }
  if (snapshot.activePetWeighId) {
    return { kind: 'route', route: 'pet-weigh', petId: snapshot.activePetWeighId };
  }
  if (snapshot.selectedRecordId) {
    return {
      kind: 'route',
      route: 'measurement-details',
      recordId: snapshot.selectedRecordId
    };
  }
  return null;
};

/**
 * Constrói a pilha hierárquica canônica de navegação da raiz (`home`) até o topo
 * (aba secundária -> subtela de Perfil -> tela fullscreen/focada/detalhe -> modal/sheet).
 */
export const buildNavigationStack = (snapshot: NavigationSnapshot): NavStackLayer[] => {
  const stack: NavStackLayer[] = [{ kind: 'home' }];

  if (snapshot.activeTab !== 'measure') {
    stack.push({ kind: 'tab', tab: snapshot.activeTab });
    if (snapshot.activeTab === 'profile' && snapshot.profileSubView !== 'main') {
      stack.push({ kind: 'profile-subview', subView: snapshot.profileSubView });
    }
  }

  const routeLayer = resolveFullscreenOrDetailLayer(snapshot);
  if (routeLayer) {
    stack.push(routeLayer);
  }

  if (snapshot.openModal) {
    stack.push({ kind: 'modal', modal: snapshot.openModal });
  }

  return stack;
};

export const serializeNavigationStack = (stack: NavStackLayer[]): string =>
  stack
    .map((layer) => {
      switch (layer.kind) {
        case 'home':
          return 'home';
        case 'tab':
          return `tab:${layer.tab}`;
        case 'profile-subview':
          return `profile:${layer.subView}`;
        case 'route':
          if (layer.route === 'measurement-details') {
            return `route:measurement-details:${layer.recordId ?? ''}`;
          }
          if (layer.route === 'pet-weigh') {
            return `route:pet-weigh:${layer.petId ?? ''}`;
          }
          return `route:${layer.route}`;
        case 'modal':
          return `modal:${layer.modal}`;
      }
    })
    .join('>');

export const snapshotFromNavigationStack = (
  stack: NavStackLayer[]
): NavigationSnapshot => {
  const next: NavigationSnapshot = { ...ROOT_NAVIGATION_SNAPSHOT };

  for (const layer of stack) {
    switch (layer.kind) {
      case 'home':
        break;
      case 'tab':
        next.activeTab = layer.tab;
        break;
      case 'profile-subview':
        next.activeTab = 'profile';
        next.profileSubView = layer.subView;
        break;
      case 'route':
        if (layer.route === 'import-export') next.isImportExportOpen = true;
        else if (layer.route === 'bioimpedance-guide') next.isBioimpedanceGuideOpen = true;
        else if (layer.route === 'sheets-sync') next.isSyncModalOpen = true;
        else if (layer.route === 'weighing') next.weighingStage = 'in_progress';
        else if (layer.route === 'pet-weigh') next.activePetWeighId = layer.petId ?? null;
        else if (layer.route === 'measurement-details') {
          next.selectedRecordId = layer.recordId ?? null;
        }
        break;
      case 'modal':
        next.openModal = layer.modal;
        break;
    }
  }

  return next;
};

/**
 * Remove exatamente um nível do topo da pilha de navegação seguindo a prioridade:
 * modal/sheet > fullscreen/focada/detalhe > subtela de Perfil > aba secundária > home.
 */
export const stepBackNavigationSnapshot = (
  snapshot: NavigationSnapshot
): NavigationSnapshot => {
  const stack = buildNavigationStack(snapshot);
  if (stack.length <= 1) {
    return { ...ROOT_NAVIGATION_SNAPSHOT };
  }
  return snapshotFromNavigationStack(stack.slice(0, -1));
};

export const createPesaeHistoryState = (
  snapshot: NavigationSnapshot
): PesaeHistoryState => {
  const stack = buildNavigationStack(snapshot);
  return {
    __pesaeNav: true,
    depth: stack.length - 1,
    key: serializeNavigationStack(stack),
    snapshot: { ...snapshot }
  };
};

export const isPesaeHistoryState = (value: unknown): value is PesaeHistoryState => {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<PesaeHistoryState>;
  return (
    candidate.__pesaeNav === true &&
    typeof candidate.depth === 'number' &&
    typeof candidate.key === 'string' &&
    Boolean(candidate.snapshot && typeof candidate.snapshot === 'object')
  );
};

export interface HistoryLike {
  state: unknown;
  pushState: (data: unknown, unused: string, url?: string | URL | null) => void;
  replaceState: (data: unknown, unused: string, url?: string | URL | null) => void;
  go: (delta?: number) => void;
  back: () => void;
}

export interface NativeAppPluginLike {
  addListener?: (
    eventName: 'backButton',
    listenerFunc: (event: { canGoBack?: boolean }) => void
  ) => Promise<{ remove: () => Promise<void> | void }> | { remove: () => Promise<void> | void };
  exitApp?: () => Promise<void> | void;
}

export interface NavigationRuntimeEnv {
  history: HistoryLike;
  addEventListener: (type: string, listener: (event: any) => void) => void;
  removeEventListener: (type: string, listener: (event: any) => void) => void;
  document?: {
    addEventListener: (type: string, listener: (event: any) => void) => void;
    removeEventListener: (type: string, listener: (event: any) => void) => void;
  };
  isNativePlatform?: () => boolean;
  getNativeAppPlugin?: () => NativeAppPluginLike | null;
}

interface PendingProgrammaticPop {
  expectedDepth: number;
  expectedState: PesaeHistoryState;
  queuedSnapshot: NavigationSnapshot | null;
  timerId: ReturnType<typeof setTimeout> | null;
}

const getDefaultEnv = (): NavigationRuntimeEnv | null => {
  if (
    typeof window === 'undefined' ||
    typeof window.history?.pushState !== 'function' ||
    typeof window.history?.replaceState !== 'function' ||
    typeof window.history?.go !== 'function' ||
    typeof window.addEventListener !== 'function'
  ) {
    return null;
  }

  return {
    history: window.history,
    addEventListener: (type, listener) => window.addEventListener(type, listener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener),
    document: typeof document !== 'undefined' ? document : undefined,
    isNativePlatform: () => Capacitor.isNativePlatform(),
    getNativeAppPlugin: () => {
      const cap = Capacitor as unknown as {
        isPluginAvailable?: (name: string) => boolean;
        Plugins?: { App?: NativeAppPluginLike };
      };
      if (cap.isPluginAvailable && !cap.isPluginAvailable('App')) {
        return null;
      }
      return cap.Plugins?.App ?? null;
    }
  };
};

/**
 * Ponte determinística entre a pilha de estado React e a History API (`pushState`,
 * `replaceState`, `popstate`) + botão Voltar nativo quando disponível no Capacitor.
 */
export class NavigationHistoryBridge {
  private readonly env: NavigationRuntimeEnv | null;
  private readonly onRestoreSnapshot: (snapshot: NavigationSnapshot) => void;
  private syncedDepth = 0;
  private syncedKey = 'home';
  private pendingPop: PendingProgrammaticPop | null = null;
  private attached = false;
  private nativeRemoveHandle: { remove: () => Promise<void> | void } | null = null;
  private nativeBackListenerAttached = false;
  private disposed = false;

  constructor(
    onRestoreSnapshot: (snapshot: NavigationSnapshot) => void,
    env?: NavigationRuntimeEnv | null
  ) {
    this.onRestoreSnapshot = onRestoreSnapshot;
    this.env = env === undefined ? getDefaultEnv() : env;
  }

  getSyncedDepth(): number {
    return this.syncedDepth;
  }

  getSyncedKey(): string {
    return this.syncedKey;
  }

  init(initialSnapshot: NavigationSnapshot): void {
    if (this.attached) return;
    this.attached = true;
    this.disposed = false;

    const initialState = createPesaeHistoryState(initialSnapshot);
    this.syncedDepth = initialState.depth;
    this.syncedKey = initialState.key;

    if (!this.env) return;

    // 2 argumentos preservam URL/hash (#migrate=...) e query (?code=...) intactos
    this.env.history.replaceState(initialState, '');
    this.env.addEventListener('popstate', this.handlePopState);
    this.attachNativeListeners();
  }

  dispose(): void {
    this.disposed = true;
    if (this.pendingPop?.timerId) {
      clearTimeout(this.pendingPop.timerId);
    }
    this.pendingPop = null;

    if (!this.env || !this.attached) return;
    this.env.removeEventListener('popstate', this.handlePopState);
    this.env.document?.removeEventListener('backbutton', this.handleDocumentBackButton);
    if (this.nativeRemoveHandle) {
      void this.nativeRemoveHandle.remove();
      this.nativeRemoveHandle = null;
    }
    this.nativeBackListenerAttached = false;
    this.attached = false;
  }

  sync(snapshot: NavigationSnapshot): void {
    if (!this.env || !this.attached) return;

    const nextState = createPesaeHistoryState(snapshot);
    const targetDepth = nextState.depth;
    const targetKey = nextState.key;

    if (this.pendingPop !== null) {
      this.pendingPop.queuedSnapshot = { ...snapshot };
      return;
    }

    if (targetDepth === this.syncedDepth && targetKey === this.syncedKey) {
      return;
    }

    if (targetDepth > this.syncedDepth) {
      const stack = buildNavigationStack(snapshot);
      for (let i = this.syncedDepth + 1; i <= targetDepth; i += 1) {
        const layerSnapshot =
          i === targetDepth ? snapshot : snapshotFromNavigationStack(stack.slice(0, i + 1));
        const entryState = createPesaeHistoryState(layerSnapshot);
        this.env.history.pushState(entryState, '');
      }
      this.syncedDepth = targetDepth;
      this.syncedKey = targetKey;
      return;
    }

    if (targetDepth === this.syncedDepth) {
      this.env.history.replaceState(nextState, '');
      this.syncedKey = targetKey;
      return;
    }

    // targetDepth < this.syncedDepth: fecha entradas da pilha via history.go(-delta)
    const delta = this.syncedDepth - targetDepth;
    this.syncedDepth = targetDepth;
    this.syncedKey = targetKey;

    const timerId = setTimeout(() => {
      if (!this.pendingPop || this.disposed) return;
      const pending = this.pendingPop;
      this.pendingPop = null;
      this.env?.history.replaceState(pending.expectedState, '');
      if (pending.queuedSnapshot) {
        this.sync(pending.queuedSnapshot);
      }
    }, 60);

    this.pendingPop = {
      expectedDepth: targetDepth,
      expectedState: nextState,
      queuedSnapshot: null,
      timerId
    };

    this.env.history.go(-delta);
  }

  private attachNativeListeners(): void {
    if (!this.env) return;
    const isNative = this.env.isNativePlatform?.() ?? false;
    if (!isNative) return;

    const appPlugin = this.env.getNativeAppPlugin?.() ?? null;
    if (appPlugin?.addListener) {
      this.nativeBackListenerAttached = true;
      const maybePromise = appPlugin.addListener('backButton', () => {
        if (this.syncedDepth > 0) {
          this.env?.history.back();
        } else {
          void appPlugin.exitApp?.();
        }
      });

      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === 'function') {
        void (maybePromise as Promise<{ remove: () => Promise<void> | void }>).then((handle) => {
          if (this.disposed) {
            void handle.remove();
          } else {
            this.nativeRemoveHandle = handle;
          }
        });
      } else if (maybePromise && 'remove' in maybePromise) {
        this.nativeRemoveHandle = maybePromise;
      }
      return;
    }

    this.env.document?.addEventListener('backbutton', this.handleDocumentBackButton);
  }

  private readonly handleDocumentBackButton = (event: { preventDefault?: () => void }): void => {
    if (this.nativeBackListenerAttached) return;
    if (this.syncedDepth > 0) {
      event?.preventDefault?.();
      this.env?.history.back();
    }
  };

  private readonly handlePopState = (event: { state?: unknown }): void => {
    if (!this.env) return;

    if (this.pendingPop !== null) {
      if (this.pendingPop.timerId) {
        clearTimeout(this.pendingPop.timerId);
      }
      const pending = this.pendingPop;
      this.pendingPop = null;

      if (pending.queuedSnapshot !== null) {
        this.syncedDepth = pending.expectedDepth;
        this.syncedKey = isPesaeHistoryState(event?.state)
          ? event.state.key
          : pending.expectedState.key;
        this.sync(pending.queuedSnapshot);
        return;
      }

      if (!isPesaeHistoryState(event?.state) || event.state.key !== pending.expectedState.key) {
        this.env.history.replaceState(pending.expectedState, '');
      }
      return;
    }

    const restoredState = isPesaeHistoryState(event?.state)
      ? event.state
      : createPesaeHistoryState(ROOT_NAVIGATION_SNAPSHOT);

    this.syncedDepth = restoredState.depth;
    this.syncedKey = restoredState.key;
    this.onRestoreSnapshot({ ...restoredState.snapshot });
  };
}
