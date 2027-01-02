import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import {
  AppSettings,
  BleDiagnosticPacket,
  BluetoothReading,
  BluetoothStatus,
  BodyMetrics,
  FastingPlanId,
  FastingSession,
  HabitLogEntry,
  HabitLogType,
  HabitModuleId,
  MealType,
  MeasurementRecord,
  PetProfile,
  PetWeightRecord,
  ProfileConflictContext,
  ProfileConflictDecision,
  SyncStatus,
  UserProfile
} from '../types';
import { OkokImportResult, StorageService } from '../services/storage';
import { PetStorageService } from '../services/petStorage';
import { applyThemeToDocument, subscribeToSystemTheme } from '../services/theme';
import { PhotoStorageService } from '../services/photoStorage';
import { calculateAge, calculateMetrics } from '../services/bioimpedance';
import { BluetoothScaleService, scaleService } from '../services/bluetooth';
import { App as CapacitorApp } from '@capacitor/app';
import { sheetsSyncService } from '../services/sheetsSync';
import { isNativeCapacitor } from '../services/googleOAuth';
import { syncReminderNotifications } from '../services/notifications';
import {
  checkAndApplyOtaUpdate,
  fetchRemoteVersionManifest,
  getCurrentOtaVersionInfo,
  OtaCheckResult,
  OtaUpdateStatus,
  OtaVersionInfo,
  resolveVersionManifestUrl
} from '../services/otaUpdater';
import { HabitModalMode } from '../components/HabitQuickLogModal';
import {
  resolveOpenWeighPetTarget,
  resolvePostPetCreateAction
} from '../services/petWeighFlow';
import type { ProfileSubView } from '../components/ProfileSettingsView';
import {
  NavigationOverlayContext,
  NavigationOverlayContextValue
} from '../hooks/useNavigationOverlay';
import {
  createPesaeHistoryState,
  NavigationHistoryBridge,
  NavigationSnapshot,
  NavModalId,
  resolveTopModal
} from '../services/navigationHistory';

export type AppTab = 'measure' | 'history' | 'report' | 'profile';

export type WeighingFlowState =
  | { stage: 'closed' }
  | { stage: 'in_progress' }
  | { stage: 'result'; record: MeasurementRecord };

export interface AppControllerValue {
  // Navegação
  activeTab: AppTab;
  setActiveTab: React.Dispatch<React.SetStateAction<AppTab>>;
  profileSubView: ProfileSubView;
  setProfileSubView: React.Dispatch<React.SetStateAction<ProfileSubView>>;
  selectedRecordId: string | null;
  setSelectedRecordId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedRecord: MeasurementRecord | null;
  latestRecord: MeasurementRecord | null;
  weighingFlow: WeighingFlowState;
  activePetWeighId: string | null;
  setActivePetWeighId: React.Dispatch<React.SetStateAction<string | null>>;
  activePetForWeigh: PetProfile | null;
  isFocusedFlow: boolean;
  isImportExportOpen: boolean;
  setIsImportExportOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isBioimpedanceGuideOpen: boolean;
  setIsBioimpedanceGuideOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isSyncModalOpen: boolean;
  setIsSyncModalOpen: React.Dispatch<React.SetStateAction<boolean>>;

  // Modais e sheets
  pendingProfileConflict: ProfileConflictContext | null;
  resolveProfileConflict: (decision: ProfileConflictDecision) => void;
  isUserModalOpen: boolean;
  setIsUserModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  userModalCreateNew: boolean;
  setUserModalCreateNew: React.Dispatch<React.SetStateAction<boolean>>;
  isTrendChartOpen: boolean;
  setIsTrendChartOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isActionSheetOpen: boolean;
  setIsActionSheetOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isManualWeightOpen: boolean;
  setIsManualWeightOpen: React.Dispatch<React.SetStateAction<boolean>>;
  isPetProfileModalOpen: boolean;
  setIsPetProfileModalOpen: React.Dispatch<React.SetStateAction<boolean>>;
  editingPet: PetProfile | null;
  setEditingPet: React.Dispatch<React.SetStateAction<PetProfile | null>>;
  selectedPetDetailId: string | null;
  setSelectedPetDetailId: React.Dispatch<React.SetStateAction<string | null>>;
  selectedPetForDetail: PetProfile | null;
  activeHabitType: HabitModalMode;
  setActiveHabitType: React.Dispatch<React.SetStateAction<HabitModalMode>>;
  activeMealType: MealType;

  // Dados de domínio
  users: UserProfile[];
  setUsers: React.Dispatch<React.SetStateAction<UserProfile[]>>;
  user: UserProfile;
  settings: AppSettings;
  privacyMode: boolean;
  records: MeasurementRecord[];
  habitLogs: HabitLogEntry[];
  fastingSessions: FastingSession[];
  enabledHabitModules: HabitModuleId[];
  pets: PetProfile[];
  petMeasurements: PetWeightRecord[];
  syncStatus: SyncStatus;

  // BLE / Balança / OTA
  status: BluetoothStatus;
  reading: BluetoothReading;
  metrics: BodyMetrics | null;
  deviceName?: string;
  diagnosticPackets: BleDiagnosticPacket[];
  clearDiagnosticPackets: () => void;
  errorMessage: string | null;
  isPassiveScanSupported: boolean;
  otaVersionInfo: OtaVersionInfo | null;
  otaStatus: OtaUpdateStatus;
  otaResult: OtaCheckResult | null;

  // Handlers
  handleCheckUpdates: () => Promise<void>;
  handleStartPassiveScan: () => Promise<void>;
  handleConnect: () => Promise<void>;
  handleDisconnect: () => void;
  handleSimulate: () => void;
  handleSaveUser: (updatedUser: UserProfile) => void;
  handleSelectUser: (selected: UserProfile) => void;
  handleDeleteUser: (userId: string) => void;
  handleUpdateSettings: (patch: Partial<AppSettings>) => void;
  handleImportComplete: (result: OkokImportResult) => void;
  handleSyncDataChanged: () => void;
  handleDeleteRecord: (id: string) => void;
  handleUpdateRecord: (updated: MeasurementRecord) => void;
  handleTogglePrivacy: () => void;
  handleSaveManualRecord: (record: MeasurementRecord) => void;
  handleSaveHabitLog: (entry: HabitLogEntry) => void;
  handleDeleteHabitLog: (id: string) => void;
  handleQuickAddWater: (amountMl: number) => void;
  handleOpenHabitModal: (type: HabitLogType, mealType?: MealType) => void;
  handleToggleHabitModule: (moduleId: HabitModuleId) => void;
  handleStartFasting: (planId: FastingPlanId, targetHours: number) => void;
  handleStopFasting: () => void;
  handleSavePet: (pet: PetProfile) => void;
  handleDeletePet: (petId: string) => void;
  handleOpenWeighPet: (petId?: string) => void;
  handleClosePetWeigh: () => void;
  clearPendingPetWeighAfterCreate: () => void;
  handleStartWeighingFlow: () => void;
  handleCancelWeighingFlow: () => void;
  handleSaveWeighingResult: (record: MeasurementRecord, openDetails?: boolean) => void;
  handleSavePetWeight: (
    record: PetWeightRecord,
    options: { alsoSaveOwnerWeight: boolean }
  ) => void;
  handleDeletePetMeasurement: (recordId: string) => void;
}

const AppControllerContext = createContext<AppControllerValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeTab, setActiveTabState] = useState<AppTab>('measure');
  const [profileSubView, setProfileSubView] = useState<ProfileSubView>('main');
  const [localOverlays, setLocalOverlays] = useState<
    Array<{ id: NavModalId; onClose: () => void }>
  >([]);
  const localOverlaysRef = useRef(localOverlays);
  localOverlaysRef.current = localOverlays;

  const setActiveTab: React.Dispatch<React.SetStateAction<AppTab>> = useCallback((nextTab) => {
    setActiveTabState((prev) => {
      const resolved = typeof nextTab === 'function' ? nextTab(prev) : nextTab;
      if (resolved !== 'profile') {
        setProfileSubView('main');
      }
      return resolved;
    });
  }, []);
  const [users, setUsers] = useState<UserProfile[]>(() => StorageService.getUsers());
  const [user, setUser] = useState<UserProfile>(StorageService.getActiveUser());
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userModalCreateNew, setUserModalCreateNew] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(() => StorageService.getSettings());
  const privacyMode = settings.privacyMode;
  const [habitLogs, setHabitLogs] = useState<HabitLogEntry[]>(() =>
    StorageService.getHabitLogs(StorageService.getActiveUser().id)
  );
  const [fastingSessions, setFastingSessions] = useState<FastingSession[]>(() =>
    StorageService.getFastingSessions(StorageService.getActiveUser().id)
  );
  const [enabledHabitModules, setEnabledHabitModules] = useState<HabitModuleId[]>(() =>
    StorageService.getEnabledHabitModules(StorageService.getActiveUser().id)
  );
  const [isTrendChartOpen, setIsTrendChartOpen] = useState(false);
  const [isActionSheetOpen, setIsActionSheetOpen] = useState(false);
  const [isManualWeightOpen, setIsManualWeightOpen] = useState(false);
  const [pets, setPets] = useState<PetProfile[]>(() => PetStorageService.getPets());
  const [petMeasurements, setPetMeasurements] = useState<PetWeightRecord[]>(() =>
    PetStorageService.getPetMeasurements()
  );
  const [isPetProfileModalOpen, setIsPetProfileModalOpen] = useState(false);
  const [editingPet, setEditingPet] = useState<PetProfile | null>(null);
  const [selectedPetDetailId, setSelectedPetDetailId] = useState<string | null>(null);
  const pendingWeighAfterPetCreateRef = useRef<boolean>(false);
  const [weighingFlow, setWeighingFlow] = useState<WeighingFlowState>({ stage: 'closed' });
  const weighingFlowStageRef = useRef<'closed' | 'in_progress' | 'result'>('closed');
  const [activePetWeighId, setActivePetWeighId] = useState<string | null>(null);
  const isPetWeighActiveRef = useRef<boolean>(false);
  const [activeHabitType, setActiveHabitType] = useState<HabitModalMode>(null);
  const [activeMealType, setActiveMealType] = useState<MealType>('lunch');
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [isImportExportOpen, setIsImportExportOpen] = useState(false);
  const [isBioimpedanceGuideOpen, setIsBioimpedanceGuideOpen] = useState(false);
  const [pendingProfileConflict, setPendingProfileConflict] =
    useState<ProfileConflictContext | null>(null);
  const pendingProfileConflictResolverRef = useRef<
    ((decision: ProfileConflictDecision) => void) | null
  >(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>(sheetsSyncService.getStatus());
  const [status, setStatus] = useState<BluetoothStatus>(scaleService.getStatus());
  const [reading, setReading] = useState<BluetoothReading>({ weightKg: 0, isStabilized: false });
  const [metrics, setMetrics] = useState<BodyMetrics | null>(null);
  const [records, setRecords] = useState<MeasurementRecord[]>(
    StorageService.getMeasurements(user.id)
  );
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [diagnosticPackets, setDiagnosticPackets] = useState<BleDiagnosticPacket[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [otaVersionInfo, setOtaVersionInfo] = useState<OtaVersionInfo | null>(null);
  const [otaStatus, setOtaStatus] = useState<OtaUpdateStatus>('idle');
  const [otaResult, setOtaResult] = useState<OtaCheckResult | null>(null);
  const isPassiveScanSupported = BluetoothScaleService.isPassiveScanSupported();

  const lastSavedTimestampRef = useRef<number>(0);
  const recordsRef = useRef(records);
  recordsRef.current = records;
  const petsRef = useRef(pets);
  petsRef.current = pets;
  const selectedRecord = records.find((r) => r.id === selectedRecordId) ?? null;
  const latestRecord = records[0] ?? null;

  useEffect(() => {
    isPetWeighActiveRef.current = Boolean(activePetWeighId);
  }, [activePetWeighId]);

  useEffect(() => {
    weighingFlowStageRef.current = weighingFlow.stage;
  }, [weighingFlow.stage]);

  useEffect(() => {
    scaleService.setUserProfile(user);

    scaleService.onStatusChange((newStatus) => {
      setStatus(newStatus);
    });

    scaleService.onDiagnosticPacket((packet) => {
      setDiagnosticPackets((prev) => [packet, ...prev].slice(0, 25));
    });

    scaleService.onReading((newReading) => {
      setReading(newReading);

      if (newReading.weightKg > 0 && !isPetWeighActiveRef.current) {
        const now = Date.now();
        const measurementDate = new Date(now);
        const calculated = calculateMetrics(
          newReading.weightKg,
          newReading.impedanceOhms,
          user,
          measurementDate
        );
        setMetrics(calculated);

        if (newReading.isStabilized && now - lastSavedTimestampRef.current > 5000) {
          lastSavedTimestampRef.current = now;
          const newRecord: MeasurementRecord = {
            id: `rec-${now}`,
            userId: user.id,
            timestamp: measurementDate.toISOString(),
            metrics: calculated,
            isStabilized: true,
            profileSnapshot: {
              age: calculateAge(user.birthDate, measurementDate),
              heightCm: user.heightCm,
              gender: user.gender,
              targetWeightKg: user.targetWeightKg
            }
          };
          if (weighingFlowStageRef.current === 'in_progress') {
            setWeighingFlow({ stage: 'result', record: newRecord });
          } else {
            StorageService.saveMeasurement(newRecord);
            setRecords(StorageService.getMeasurements(user.id));
            void sheetsSyncService.enqueueAndSyncMeasurement(newRecord);
          }
        }
      }
    });

    return () => {
      scaleService.stopSimulation();
    };
  }, [user]);

  useEffect(() => {
    const glassOptions = {
      glassEnabled: settings.glassEnabled,
      glassOpacity: settings.glassOpacity
    };
    applyThemeToDocument(settings.themeMode, glassOptions);
    return subscribeToSystemTheme(
      settings.themeMode,
      () => {
        // Tema e translucidez aplicados diretamente no documento
      },
      glassOptions
    );
  }, [settings.themeMode, settings.glassEnabled, settings.glassOpacity]);

  useEffect(() => {
    void syncReminderNotifications(settings.reminders, pets);
  }, [settings.reminders, pets]);

  const handleCheckUpdates = async () => {
    setOtaStatus('checking');
    const result = await checkAndApplyOtaUpdate({
      autoApply: true,
      onStatusChange: setOtaStatus
    });
    setOtaVersionInfo(result.current);
    setOtaStatus(result.status);
    setOtaResult((prev) =>
      result.apkUrl || result.remote
        ? result
        : {
            ...result,
            ...(prev?.remote ? { remote: prev.remote } : {}),
            ...(prev?.apkUrl ? { apkUrl: prev.apkUrl } : {})
          }
    );
  };

  useEffect(() => {
    let active = true;
    void (async () => {
      const info = await getCurrentOtaVersionInfo();
      if (!active) return;
      setOtaVersionInfo(info);
      if (info.isNative) {
        const result = await checkAndApplyOtaUpdate({
          autoApply: true,
          onStatusChange: (nextStatus) => {
            if (active) setOtaStatus(nextStatus);
          }
        });
        if (!active) return;
        setOtaVersionInfo(result.current);
        setOtaStatus(result.status);
        setOtaResult(result);
      } else if (import.meta.env.PROD && typeof fetch === 'function') {
        try {
          const manifestUrl = import.meta.env.VITE_OTA_VERSION_URL
            ? resolveVersionManifestUrl()
            : '/version.json';
          const remote = await fetchRemoteVersionManifest(manifestUrl);
          if (!active) return;
          setOtaResult((prev) =>
            prev ?? {
              status: 'unsupported',
              current: info,
              remote,
              apkUrl: remote.apkUrl
            }
          );
        } catch {
          // Offline ou version.json indisponível no ambiente atual: mantém fallback padrão
        }
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleSyncDataChanged = useCallback(() => {
    const allUsers = StorageService.getUsers();
    const active = StorageService.getActiveUser();
    const nextSettings = StorageService.getSettings();
    const nextPets = PetStorageService.getPets();
    setUsers(allUsers);
    setUser(active);
    setSettings(nextSettings);
    setRecords(StorageService.getMeasurements(active.id));
    setHabitLogs(StorageService.getHabitLogs(active.id));
    setFastingSessions(StorageService.getFastingSessions(active.id));
    setEnabledHabitModules(StorageService.getEnabledHabitModules(active.id));
    setPets(nextPets);
    setPetMeasurements(PetStorageService.getPetMeasurements());
    setSyncStatus(sheetsSyncService.getStatus());
  }, []);

  const resolveProfileConflict = useCallback((decision: ProfileConflictDecision) => {
    const resolver = pendingProfileConflictResolverRef.current;
    pendingProfileConflictResolverRef.current = null;
    setPendingProfileConflict(null);
    resolver?.(decision);
  }, []);

  useEffect(() => {
    sheetsSyncService.setProfileConflictResolver(
      (context) =>
        new Promise<ProfileConflictDecision>((resolve) => {
          if (pendingProfileConflictResolverRef.current) {
            pendingProfileConflictResolverRef.current('cancel');
          }
          pendingProfileConflictResolverRef.current = resolve;
          setPendingProfileConflict(context);
        })
    );

    const unsubscribeStatus = sheetsSyncService.subscribeStatus(setSyncStatus);
    const unsubscribePreferences = sheetsSyncService.subscribePreferencesChanged(
      (nextSettings) => {
        setSettings(nextSettings);
      }
    );
    const cleanupOnline = sheetsSyncService.initAutoSyncListeners(() => {
      handleSyncDataChanged();
    });

    if (
      typeof window !== 'undefined' &&
      window.location.search.includes('code=') &&
      window.location.search.includes('state=')
    ) {
      void sheetsSyncService
        .completeGoogleOAuthCallback(window.location.href)
        .then((handled) => {
          if (!handled) return;
          handleSyncDataChanged();
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState(window.history.state ?? {}, document.title, cleanUrl);
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Falha ao concluir login Google OAuth.';
          setErrorMessage(msg);
        });
    }

    let appUrlOpenListener: { remove: () => Promise<void> } | null = null;
    let mounted = true;

    const handleNativeAppUrl = (url: string) => {
      if (!url) return;
      void sheetsSyncService
        .handleNativeOAuthAppUrl(url)
        .then(({ handled, completedSync }) => {
          if (!handled || !completedSync || !mounted) return;
          handleSyncDataChanged();
        })
        .catch((err: unknown) => {
          if (!mounted) return;
          const msg =
            err instanceof Error
              ? err.message
              : 'Não foi possível concluir a conexão com sua conta Google.';
          setErrorMessage(msg);
        });
    };

    if (isNativeCapacitor() && typeof CapacitorApp?.addListener === 'function') {
      void CapacitorApp.addListener('appUrlOpen', ({ url }) => {
        handleNativeAppUrl(url);
      })
        .then((handle) => {
          if (!mounted) {
            void handle.remove().catch(() => undefined);
            return;
          }
          appUrlOpenListener = handle;
        })
        .catch(() => undefined);

      if (typeof CapacitorApp.getLaunchUrl === 'function') {
        void CapacitorApp.getLaunchUrl()
          .then((launch) => {
            if (mounted && launch?.url) {
              handleNativeAppUrl(launch.url);
            }
          })
          .catch(() => undefined);
      }
    }

    return () => {
      mounted = false;
      sheetsSyncService.setProfileConflictResolver(null);
      if (pendingProfileConflictResolverRef.current) {
        pendingProfileConflictResolverRef.current('cancel');
        pendingProfileConflictResolverRef.current = null;
      }
      unsubscribeStatus();
      unsubscribePreferences();
      cleanupOnline();
      if (preferencesSyncTimerRef.current !== null) {
        globalThis.clearTimeout(preferencesSyncTimerRef.current);
        preferencesSyncTimerRef.current = null;
      }
      if (appUrlOpenListener) {
        void appUrlOpenListener.remove().catch(() => undefined);
      }
    };
  }, [handleSyncDataChanged]);

  const handleStartPassiveScan = async () => {
    setErrorMessage(null);
    try {
      await scaleService.startPassiveScan();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Não foi possível iniciar o scanner BLE.';
      setErrorMessage(msg);
      console.warn('Scanner Passivo BLE cancelado ou com erro:', err);
    }
  };

  const handleConnect = async () => {
    setErrorMessage(null);
    try {
      await scaleService.connect();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Conexão Bluetooth cancelada ou com erro.';
      setErrorMessage(msg);
      console.warn('Conexão Bluetooth cancelada ou com erro:', err);
    }
  };

  const handleDisconnect = () => {
    setErrorMessage(null);
    scaleService.disconnect();
  };

  const handleSimulate = () => {
    setErrorMessage(null);
    const target = user.targetWeightKg ? user.targetWeightKg + 0.8 : 73.2;
    scaleService.startSimulation(target);
  };

  const handleSaveUser = (updatedUser: UserProfile) => {
    setUser(updatedUser);
    StorageService.saveUser(updatedUser);
    setUsers(StorageService.getUsers());
    void sheetsSyncService.enqueueAndSyncProfile(updatedUser);
    if (reading.weightKg > 0) {
      setMetrics(calculateMetrics(reading.weightKg, reading.impedanceOhms, updatedUser));
    }
  };

  const handleSelectUser = (selected: UserProfile) => {
    StorageService.setActiveUserId(selected.id);
    setUser(selected);
    setSelectedRecordId(null);
    setRecords(StorageService.getMeasurements(selected.id));
    setHabitLogs(StorageService.getHabitLogs(selected.id));
    setFastingSessions(StorageService.getFastingSessions(selected.id));
    setEnabledHabitModules(StorageService.getEnabledHabitModules(selected.id));
    if (reading.weightKg > 0) {
      setMetrics(calculateMetrics(reading.weightKg, reading.impedanceOhms, selected));
    } else {
      setMetrics(null);
    }
  };

  const handleDeleteUser = (userId: string) => {
    const remaining = StorageService.deleteUser(userId);
    setUsers(remaining);
    if (user.id === userId && remaining.length > 0) {
      handleSelectUser(remaining[0]);
    }
  };

  const preferencesSyncTimerRef = useRef<ReturnType<typeof globalThis.setTimeout> | null>(null);

  const handleUpdateSettings = (patch: Partial<AppSettings>) => {
    const next = StorageService.saveSettings(patch);
    setSettings(next);

    const isSliderOnlyUpdate =
      'glassOpacity' in patch &&
      Object.keys(patch).length === 1 &&
      patch.glassOpacity !== null;

    if (preferencesSyncTimerRef.current !== null) {
      globalThis.clearTimeout(preferencesSyncTimerRef.current);
      preferencesSyncTimerRef.current = null;
    }

    if (isSliderOnlyUpdate) {
      preferencesSyncTimerRef.current = globalThis.setTimeout(() => {
        preferencesSyncTimerRef.current = null;
        void sheetsSyncService.enqueueAndSyncPreferences();
      }, 400);
    } else {
      void sheetsSyncService.enqueueAndSyncPreferences();
    }
  };

  const handleImportComplete = (result: OkokImportResult) => {
    setRecords(StorageService.getMeasurements(user.id));
    result.importedRecords.forEach((rec) => {
      sheetsSyncService.enqueueMeasurement(rec);
    });
    if (result.importedRecords.length > 0) {
      void sheetsSyncService.flushQueue({ force: false }).catch(() => {
        // Mantém itens na fila para retry automático
      });
    }
  };

  const handleDeleteRecord = (id: string) => {
    const recordToDelete =
      records.find((r) => r.id === id) ??
      StorageService.getMeasurements().find((r) => r.id === id);
    StorageService.deleteMeasurement(id);
    void PhotoStorageService.deletePhoto(id).catch((err: unknown) => {
      console.warn('Falha ao remover foto local da medição:', err);
    });
    if (recordToDelete) {
      void sheetsSyncService.enqueueAndSyncMeasurementDeletion(recordToDelete);
    } else {
      void sheetsSyncService.enqueueAndSyncMeasurementDeletion({ id, userId: user.id });
    }
    if (selectedRecordId === id) {
      setSelectedRecordId(null);
    }
    setRecords(StorageService.getMeasurements(user.id));
  };

  const handleUpdateRecord = (updated: MeasurementRecord) => {
    setRecords((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleTogglePrivacy = () => {
    handleUpdateSettings({ privacyMode: !privacyMode });
  };

  const handleSaveManualRecord = (record: MeasurementRecord) => {
    StorageService.saveMeasurement(record);
    setRecords(StorageService.getMeasurements(user.id));
    void sheetsSyncService.enqueueAndSyncMeasurement(record);
    setMetrics(record.metrics);
    setActiveTab('measure');
    setSelectedRecordId(null);
  };

  const handleSaveHabitLog = (entry: HabitLogEntry) => {
    StorageService.saveHabitLog(entry);
    setHabitLogs(StorageService.getHabitLogs(user.id));
  };

  const handleDeleteHabitLog = (id: string) => {
    StorageService.deleteHabitLog(id);
    setHabitLogs(StorageService.getHabitLogs(user.id));
  };

  const handleQuickAddWater = (amountMl: number) => {
    handleSaveHabitLog({
      id: `habit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      type: 'water_ml',
      value: amountMl,
      timestamp: new Date().toISOString()
    });
  };

  const handleOpenHabitModal = (type: HabitLogType, mealType?: MealType) => {
    if (mealType) setActiveMealType(mealType);
    setActiveHabitType(type);
  };

  const handleToggleHabitModule = (moduleId: HabitModuleId) => {
    const exists = enabledHabitModules.includes(moduleId);
    const next = exists
      ? enabledHabitModules.filter((m) => m !== moduleId)
      : [...enabledHabitModules, moduleId];
    setEnabledHabitModules(StorageService.setEnabledHabitModules(user.id, next));
  };

  const handleStartFasting = (planId: FastingPlanId, targetHours: number) => {
    StorageService.startFastingSession(user.id, planId, targetHours);
    setFastingSessions(StorageService.getFastingSessions(user.id));
  };

  const handleStopFasting = () => {
    StorageService.stopFastingSession(user.id);
    setFastingSessions(StorageService.getFastingSessions(user.id));
  };

  const clearPendingPetWeighAfterCreate = () => {
    pendingWeighAfterPetCreateRef.current = false;
  };

  const startPetWeighFlow = (petId: string) => {
    isPetWeighActiveRef.current = true;
    setErrorMessage(null);
    if (status === 'disconnected' || status === 'error' || status === 'unsupported') {
      setReading({ weightKg: 0, isStabilized: false });
    }
    setActivePetWeighId(petId);
    if (isPassiveScanSupported && (status === 'disconnected' || status === 'error')) {
      void handleStartPassiveScan();
    }
  };

  const handleSavePet = (pet: PetProfile) => {
    const nextPets = PetStorageService.savePet(pet);
    setPets(nextPets);
    const savedPet = nextPets.find((p) => p.id === pet.id) ?? pet;
    void sheetsSyncService.enqueueAndSyncPet(savedPet);
    const postAction = resolvePostPetCreateAction(
      pendingWeighAfterPetCreateRef.current,
      pet.id
    );
    pendingWeighAfterPetCreateRef.current = postAction.nextPending;
    if (postAction.openWeighPetId) {
      startPetWeighFlow(postAction.openWeighPetId);
    }
  };

  const handleDeletePet = (petId: string) => {
    const affectedMeasurements = PetStorageService.getPetMeasurements(petId);
    setPets(PetStorageService.deletePet(petId));
    setPetMeasurements(PetStorageService.getPetMeasurements());
    void sheetsSyncService.enqueueAndSyncPetDeletion(petId, affectedMeasurements);
  };

  const handleOpenWeighPet = (petId?: string) => {
    const target = resolveOpenWeighPetTarget(pets, petId);
    if (target.action === 'open-weigh') {
      pendingWeighAfterPetCreateRef.current = false;
      startPetWeighFlow(target.petId);
      return;
    }
    pendingWeighAfterPetCreateRef.current = true;
    setEditingPet(null);
    setIsPetProfileModalOpen(true);
  };

  const handleClosePetWeigh = () => {
    isPetWeighActiveRef.current = false;
    scaleService.stopSimulation();
    void handleDisconnect();
    setActivePetWeighId(null);
  };

  const handleStartWeighingFlow = () => {
    setErrorMessage(null);
    setReading({ weightKg: 0, isStabilized: false });
    setWeighingFlow({ stage: 'in_progress' });
    void handleStartPassiveScan();
  };

  const handleCancelWeighingFlow = () => {
    scaleService.stopSimulation();
    void handleDisconnect();
    setWeighingFlow({ stage: 'closed' });
  };

  const handleSaveWeighingResult = (record: MeasurementRecord, openDetails = false) => {
    StorageService.saveMeasurement(record);
    setRecords(StorageService.getMeasurements(user.id));
    void sheetsSyncService.enqueueAndSyncMeasurement(record);
    setWeighingFlow({ stage: 'closed' });
    if (openDetails) {
      setSelectedRecordId(record.id);
    }
  };

  const handleSavePetWeight = (
    record: PetWeightRecord,
    options: { alsoSaveOwnerWeight: boolean }
  ) => {
    PetStorageService.savePetMeasurement(record);
    setPetMeasurements(PetStorageService.getPetMeasurements());
    void sheetsSyncService.enqueueAndSyncPetMeasurement(record);

    if (options.alsoSaveOwnerWeight && record.ownerWeightKg > 0) {
      const measurementDate = new Date(record.timestamp);
      const calculated = calculateMetrics(record.ownerWeightKg, undefined, user, measurementDate);
      const ownerRecord: MeasurementRecord = {
        id: `rec-owner-${Date.now()}`,
        userId: user.id,
        timestamp: record.timestamp,
        metrics: calculated,
        isStabilized: true,
        notes: 'Registrado durante pesagem do pet (etapa sozinho)',
        profileSnapshot: {
          age: calculateAge(user.birthDate, measurementDate),
          heightCm: user.heightCm,
          gender: user.gender,
          targetWeightKg: user.targetWeightKg
        }
      };
      StorageService.saveMeasurement(ownerRecord);
      setRecords(StorageService.getMeasurements(user.id));
      void sheetsSyncService.enqueueAndSyncMeasurement(ownerRecord);
    }
  };

  const handleDeletePetMeasurement = (recordId: string) => {
    const recordToDelete = petMeasurements.find((r) => r.id === recordId);
    PetStorageService.deletePetMeasurement(recordId);
    setPetMeasurements(PetStorageService.getPetMeasurements());
    if (recordToDelete) {
      void sheetsSyncService.enqueueAndSyncPetMeasurementDeletion(recordToDelete);
    } else {
      void sheetsSyncService.enqueueAndSyncPetMeasurementDeletion({ id: recordId });
    }
  };

  const registerOverlay = useCallback((id: NavModalId, onClose: () => void) => {
    const entry = { id, onClose };
    setLocalOverlays((prev) => [...prev.filter((item) => item.id !== id), entry]);
    return () => {
      setLocalOverlays((prev) => prev.filter((item) => item !== entry));
    };
  }, []);

  const overlayContextValue = useMemo<NavigationOverlayContextValue>(
    () => ({ registerOverlay }),
    [registerOverlay]
  );

  const activeLocalOverlayId =
    localOverlays.length > 0 ? localOverlays[localOverlays.length - 1].id : null;

  const navigationSnapshot = useMemo<NavigationSnapshot>(
    () => ({
      activeTab,
      profileSubView,
      selectedRecordId,
      weighingStage: weighingFlow.stage,
      activePetWeighId,
      isImportExportOpen,
      isBioimpedanceGuideOpen,
      isSyncModalOpen,
      openModal: resolveTopModal({
        isActionSheetOpen,
        isManualWeightOpen,
        isUserModalOpen,
        isTrendChartOpen,
        isPetProfileModalOpen,
        isPetDetailModalOpen: Boolean(selectedPetDetailId),
        hasActiveHabit: activeHabitType !== null,
        localOverlayId: activeLocalOverlayId
      })
    }),
    [
      activeTab,
      profileSubView,
      selectedRecordId,
      weighingFlow.stage,
      activePetWeighId,
      isImportExportOpen,
      isBioimpedanceGuideOpen,
      isSyncModalOpen,
      isActionSheetOpen,
      isManualWeightOpen,
      isUserModalOpen,
      isTrendChartOpen,
      isPetProfileModalOpen,
      selectedPetDetailId,
      activeHabitType,
      activeLocalOverlayId
    ]
  );

  const navigationSnapshotRef = useRef(navigationSnapshot);
  navigationSnapshotRef.current = navigationSnapshot;

  const restoreNavigationSnapshot = useCallback(
    (nextSnapshot: NavigationSnapshot) => {
      localOverlaysRef.current.forEach((overlay) => {
        if (overlay.id !== nextSnapshot.openModal) {
          overlay.onClose();
        }
      });

      if (weighingFlowStageRef.current !== 'closed' && nextSnapshot.weighingStage === 'closed') {
        scaleService.stopSimulation();
        void scaleService.disconnect();
        setErrorMessage(null);
      }

      if (isPetWeighActiveRef.current && !nextSnapshot.activePetWeighId) {
        isPetWeighActiveRef.current = false;
        scaleService.stopSimulation();
        void scaleService.disconnect();
        setErrorMessage(null);
      }

      setIsActionSheetOpen(nextSnapshot.openModal === 'action-sheet');
      setIsManualWeightOpen(nextSnapshot.openModal === 'manual-weight');

      const willOpenUser = nextSnapshot.openModal === 'user';
      setIsUserModalOpen(willOpenUser);
      if (!willOpenUser) {
        setUserModalCreateNew(false);
      }

      setIsTrendChartOpen(nextSnapshot.openModal === 'trend-chart');

      const willOpenPetModal = nextSnapshot.openModal === 'pet-profile';
      setIsPetProfileModalOpen(willOpenPetModal);
      if (!willOpenPetModal) {
        setEditingPet(null);
        pendingWeighAfterPetCreateRef.current = false;
      }

      if (nextSnapshot.openModal !== 'pet-detail') {
        setSelectedPetDetailId(null);
      }

      if (nextSnapshot.openModal !== 'habit-quick-log') {
        setActiveHabitType(null);
      }

      setIsImportExportOpen(nextSnapshot.isImportExportOpen);
      setIsBioimpedanceGuideOpen(nextSnapshot.isBioimpedanceGuideOpen);
      setIsSyncModalOpen(nextSnapshot.isSyncModalOpen);

      if (nextSnapshot.weighingStage === 'closed') {
        setWeighingFlow({ stage: 'closed' });
      } else if (weighingFlowStageRef.current === 'closed') {
        setWeighingFlow({ stage: 'closed' });
      }

      if (nextSnapshot.activePetWeighId) {
        const petExists = petsRef.current.some((p) => p.id === nextSnapshot.activePetWeighId);
        setActivePetWeighId(petExists ? nextSnapshot.activePetWeighId : null);
      } else {
        setActivePetWeighId(null);
      }

      if (nextSnapshot.selectedRecordId) {
        const recordExists = recordsRef.current.some((r) => r.id === nextSnapshot.selectedRecordId);
        setSelectedRecordId(recordExists ? nextSnapshot.selectedRecordId : null);
      } else {
        setSelectedRecordId(null);
      }

      setActiveTabState(nextSnapshot.activeTab);
      setProfileSubView(
        nextSnapshot.activeTab === 'profile' ? nextSnapshot.profileSubView : 'main'
      );
    },
    []
  );

  const navigationBridgeRef = useRef<NavigationHistoryBridge | null>(null);
  if (!navigationBridgeRef.current) {
    navigationBridgeRef.current = new NavigationHistoryBridge(restoreNavigationSnapshot);
  }

  useEffect(() => {
    const bridge = navigationBridgeRef.current;
    if (!bridge) return;
    bridge.init(navigationSnapshotRef.current);
    return () => {
      bridge.dispose();
    };
  }, []);

  const navigationStateKey = useMemo(
    () => createPesaeHistoryState(navigationSnapshot).key,
    [navigationSnapshot]
  );

  useEffect(() => {
    navigationBridgeRef.current?.sync(navigationSnapshot);
  }, [navigationSnapshot, navigationStateKey]);

  const activePetForWeigh = activePetWeighId
    ? pets.find((p) => p.id === activePetWeighId) ?? null
    : null;
  const isFocusedFlow =
    weighingFlow.stage !== 'closed' || activePetForWeigh !== null || isManualWeightOpen;

  const value: AppControllerValue = {
    activeTab,
    setActiveTab,
    profileSubView,
    setProfileSubView,
    selectedRecordId,
    setSelectedRecordId,
    selectedRecord,
    latestRecord,
    weighingFlow,
    activePetWeighId,
    setActivePetWeighId,
    activePetForWeigh,
    isFocusedFlow,
    isImportExportOpen,
    setIsImportExportOpen,
    isBioimpedanceGuideOpen,
    setIsBioimpedanceGuideOpen,
    isSyncModalOpen,
    setIsSyncModalOpen,
    pendingProfileConflict,
    resolveProfileConflict,
    isUserModalOpen,
    setIsUserModalOpen,
    userModalCreateNew,
    setUserModalCreateNew,
    isTrendChartOpen,
    setIsTrendChartOpen,
    isActionSheetOpen,
    setIsActionSheetOpen,
    isManualWeightOpen,
    setIsManualWeightOpen,
    isPetProfileModalOpen,
    setIsPetProfileModalOpen,
    editingPet,
    setEditingPet,
    selectedPetDetailId,
    setSelectedPetDetailId,
    selectedPetForDetail:
      pets.find((p) => p.id === selectedPetDetailId) ?? null,
    activeHabitType,
    setActiveHabitType,
    activeMealType,
    users,
    setUsers,
    user,
    settings,
    privacyMode,
    records,
    habitLogs,
    fastingSessions,
    enabledHabitModules,
    pets,
    petMeasurements,
    syncStatus,
    status,
    reading,
    metrics,
    deviceName: scaleService.getDeviceName(),
    diagnosticPackets,
    clearDiagnosticPackets: () => setDiagnosticPackets([]),
    errorMessage,
    isPassiveScanSupported,
    otaVersionInfo,
    otaStatus,
    otaResult,
    handleCheckUpdates,
    handleStartPassiveScan,
    handleConnect,
    handleDisconnect,
    handleSimulate,
    handleSaveUser,
    handleSelectUser,
    handleDeleteUser,
    handleUpdateSettings,
    handleImportComplete,
    handleSyncDataChanged,
    handleDeleteRecord,
    handleUpdateRecord,
    handleTogglePrivacy,
    handleSaveManualRecord,
    handleSaveHabitLog,
    handleDeleteHabitLog,
    handleQuickAddWater,
    handleOpenHabitModal,
    handleToggleHabitModule,
    handleStartFasting,
    handleStopFasting,
    handleSavePet,
    handleDeletePet,
    handleOpenWeighPet,
    handleClosePetWeigh,
    clearPendingPetWeighAfterCreate,
    handleStartWeighingFlow,
    handleCancelWeighingFlow,
    handleSaveWeighingResult,
    handleSavePetWeight,
    handleDeletePetMeasurement
  };

  return (
    <NavigationOverlayContext.Provider value={overlayContextValue}>
      <AppControllerContext.Provider value={value}>
        {children}
      </AppControllerContext.Provider>
    </NavigationOverlayContext.Provider>
  );
};

export const useAppController = (): AppControllerValue => {
  const ctx = useContext(AppControllerContext);
  if (!ctx) {
    throw new Error('useAppController deve ser usado dentro de <AppProvider>.');
  }
  return ctx;
};
