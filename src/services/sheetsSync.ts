import {
  ActivityLevel,
  AppSettings,
  ChartPeriod,
  Gender,
  HeightUnit,
  MeasurementRecord,
  PetProfile,
  PetSpecies,
  PetWeightRecord,
  ProfileConflictResolver,
  ReminderPreferences,
  RemoteSheetMeasurementDeleteRef,
  RemoteSheetMeasurementRow,
  RemoteSheetPetDeleteRef,
  RemoteSheetPetMeasurementDeleteRef,
  RemoteSheetPetMeasurementRow,
  RemoteSheetPetRow,
  RemoteSheetPreferenceRow,
  RemoteSheetProfileRow,
  SyncConfig,
  SyncConnectionResult,
  SyncProvider,
  SyncProviderId,
  SyncPullResult,
  SyncPushPayload,
  SyncPushResult,
  SyncQueueItem,
  SyncRunResult,
  SyncStatus,
  ThemeMode,
  UserProfile,
  WeightUnit
} from '../types';
import { normalizeGlassOpacity } from '../styles/tokens';
import {
  DEFAULT_USER_ID,
  StorageService,
  buildMeasurementFromOkokFields,
  extractOkokCsvRow,
  getTimestampDedupKey,
  isDefaultProfile,
  parseOptionalNumber,
  parseRowTimestamp
} from './storage';
import {
  PetStorageService,
  getDefaultPetEmoji,
  normalizePetReminder
} from './petStorage';
import {
  GoogleOAuthTokenState,
  connectGoogleOAuth as startGoogleOAuth,
  disconnectGoogleOAuth as revokeGoogleOAuth,
  getStoredOAuthToken,
  handleOAuthCallbackUrl,
  hasUsableOAuthSession,
  isGoogleOAuthConfigured,
  isOAuthSessionExpiredError,
  resolveNativeOAuthAppUrl
} from './googleOAuth';
import { OAuthSheetsProvider, ProvisionedSpreadsheet } from './oauthSheetsProvider';

export const SYNC_STORAGE_KEYS = {
  CONFIG: 'pesae_sync_config',
  QUEUE: 'pesae_sync_queue'
} as const;

export const SHEETS_UI_PREF_KEYS = {
  INCLUDE_METRICS: 'pesae_sheets_ui_include_metrics',
  INCLUDE_PETS: 'pesae_sheets_ui_include_pets'
} as const;

export const PREFERENCES_QUEUE_PAYLOAD_ID = 'app_preferences';

export interface SheetsUiPreferences {
  includeMetrics: boolean;
  includePets: boolean;
}

const readBooleanLocalPref = (key: string, fallback: boolean): boolean => {
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return raw === 'true';
  } catch {
    return fallback;
  }
};

const writeBooleanLocalPref = (key: string, value: boolean): void => {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage errors in restricted environments
  }
};

export const getSheetsUiPreferences = (): SheetsUiPreferences => ({
  includeMetrics: readBooleanLocalPref(SHEETS_UI_PREF_KEYS.INCLUDE_METRICS, true),
  includePets: readBooleanLocalPref(SHEETS_UI_PREF_KEYS.INCLUDE_PETS, true)
});

export const saveSheetsUiPreferences = (
  patch: Partial<SheetsUiPreferences>
): SheetsUiPreferences => {
  const current = getSheetsUiPreferences();
  const next: SheetsUiPreferences = {
    includeMetrics:
      typeof patch.includeMetrics === 'boolean' ? patch.includeMetrics : current.includeMetrics,
    includePets:
      typeof patch.includePets === 'boolean' ? patch.includePets : current.includePets
  };
  writeBooleanLocalPref(SHEETS_UI_PREF_KEYS.INCLUDE_METRICS, next.includeMetrics);
  writeBooleanLocalPref(SHEETS_UI_PREF_KEYS.INCLUDE_PETS, next.includePets);
  return next;
};

const DEFAULT_TIMEOUT_MS = 15_000;
const BASE_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 15 * 60_000;
const PRODUCTION_WORKER_ENDPOINT = 'https://pesae.apenasgabs.dev/api/sheets-sync';
const SPREADSHEET_ID_REGEX = /^[A-Za-z0-9_-]{20,120}$/;

export const getDefaultSyncProvider = (): SyncProviderId =>
  isGoogleOAuthConfigured() ? 'google_oauth' : 'service_account';

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  provider: 'service_account',
  enabled: false,
  webAppUrl: '',
  secretToken: '',
  spreadsheetUrl: '',
  spreadsheetId: '',
  autoSync: true
};

export interface UrlValidationResult {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
}

export interface SpreadsheetUrlValidationResult extends UrlValidationResult {
  spreadsheetId?: string;
}

export interface SheetsWorkerInfo {
  configured: boolean;
  serviceAccountEmail: string;
  templateSpreadsheetUrl: string;
}

const normalizeEnvValue = (val: unknown): string =>
  typeof val === 'string' ? val.trim() : '';

export const resolveSheetsWorkerEndpoint = (): string => {
  // Exact static access is required so Vite injects VITE_* at build time
  const envUrl = normalizeEnvValue(import.meta.env.VITE_SHEETS_WORKER_URL);
  if (envUrl) return envUrl;

  if (typeof window !== 'undefined') {
    const origin = window.location?.origin ?? '';
    if (origin === 'https://localhost' || origin.startsWith('capacitor://')) {
      return PRODUCTION_WORKER_ENDPOINT;
    }
  }

  return '/api/sheets-sync';
};

export const getEnvServiceAccountEmail = (): string =>
  normalizeEnvValue(import.meta.env.VITE_GOOGLE_SERVICE_ACCOUNT_EMAIL);

export const getEnvTemplateSpreadsheetUrl = (): string =>
  normalizeEnvValue(import.meta.env.VITE_SHEETS_TEMPLATE_URL);

/**
 * Extrai e valida o spreadsheetId a partir de uma URL normal do Google Sheets
 * (https://docs.google.com/spreadsheets/d/<id>/edit) ou de um ID direto.
 */
export const validateSpreadsheetUrl = (rawInput: string): SpreadsheetUrlValidationResult => {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { valid: false, error: 'Cole a URL da sua planilha do Google Sheets.' };
  }

  if (SPREADSHEET_ID_REGEX.test(trimmed)) {
    return {
      valid: true,
      spreadsheetId: trimmed,
      normalizedUrl: `https://docs.google.com/spreadsheets/d/${trimmed}/edit`
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'URL inválida. Copie o link da barra de endereços da planilha.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'A URL da planilha deve usar HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'A URL não deve conter credenciais embutidas.' };
  }

  if (parsed.hostname.toLowerCase() !== 'docs.google.com') {
    return {
      valid: false,
      error: 'Domínio não permitido. Use uma URL oficial de docs.google.com/spreadsheets.'
    };
  }

  if (parsed.pathname.startsWith('/spreadsheets/d/e/')) {
    return {
      valid: false,
      error:
        'Esse é um link de publicação na web (/d/e/...). Copie a URL normal de edição/compartilhamento (/spreadsheets/d/...).'
    };
  }

  const match = /^\/spreadsheets\/d\/([A-Za-z0-9_-]{20,120})(?:\/|$)/.exec(parsed.pathname);
  if (!match) {
    return {
      valid: false,
      error: 'Não foi possível identificar o ID da planilha na URL informada.'
    };
  }

  const spreadsheetId = match[1];
  return {
    valid: true,
    spreadsheetId,
    normalizedUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  };
};

/**
 * Valida estritamente URLs de Web App do Google Apps Script:
 * https://script.google.com/macros/s/<id>/exec
 */
export const validateAppsScriptUrl = (rawUrl: string): UrlValidationResult => {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, error: 'Informe a URL do Web App do Google Apps Script.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'URL inválida. Verifique o endereço copiado do Apps Script.' };
  }

  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'A URL do Apps Script deve usar HTTPS.' };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: 'A URL não deve conter credenciais embutidas.' };
  }

  if (parsed.hostname.toLowerCase() !== 'script.google.com') {
    return {
      valid: false,
      error: 'Domínio não permitido. Use uma URL oficial de script.google.com.'
    };
  }

  if (!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname)) {
    return {
      valid: false,
      error: 'Formato inválido. A URL deve seguir https://script.google.com/macros/s/.../exec'
    };
  }

  return {
    valid: true,
    normalizedUrl: `${parsed.origin}${parsed.pathname}`
  };
};

interface AppsScriptResponseEnvelope {
  ok?: boolean;
  error?: string;
  message?: string;
  sheetNames?: string[];
  templateVersion?: string;
  pushedMeasurements?: number;
  pushedProfiles?: number;
  pushedPreferences?: number;
  deletedMeasurements?: number;
  pushedPets?: number;
  pushedPetMeasurements?: number;
  deletedPets?: number;
  deletedPetMeasurements?: number;
  measurements?: RemoteSheetMeasurementRow[];
  profiles?: RemoteSheetProfileRow[];
  preferences?: RemoteSheetPreferenceRow[];
  pets?: RemoteSheetPetRow[];
  petMeasurements?: RemoteSheetPetMeasurementRow[];
}

const postToAppsScript = async (
  config: SyncConfig,
  body: Record<string, unknown>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<AppsScriptResponseEnvelope> => {
  const validation = validateAppsScriptUrl(config.webAppUrl);
  if (!validation.valid || !validation.normalizedUrl) {
    throw new Error(validation.error || 'URL do Google Apps Script inválida.');
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    // Content-Type text/plain evita CORS preflight (OPTIONS), que o Apps Script não suporta.
    const response = await fetch(validation.normalizedUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8'
      },
      body: JSON.stringify({
        ...body,
        ...(config.secretToken?.trim() ? { token: config.secretToken.trim() } : {})
      }),
      signal: controller.signal
    });

    if (!response.ok) {
      throw new Error(`Erro HTTP ${response.status} ao comunicar com o Google Apps Script.`);
    }

    const rawText = await response.text();
    let parsed: AppsScriptResponseEnvelope;
    try {
      parsed = JSON.parse(rawText) as AppsScriptResponseEnvelope;
    } catch {
      throw new Error(
        'Resposta inválida do Apps Script. Confirme se o Web App foi implantado com acesso "Qualquer pessoa".'
      );
    }

    if (parsed.ok === false) {
      throw new Error(parsed.error || 'O Google Apps Script recusou a requisição.');
    }

    return parsed;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao conectar com o Google Apps Script.');
    }
    throw err instanceof Error ? err : new Error('Falha desconhecida ao comunicar com o Google Apps Script.');
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

export class AppsScriptSyncProvider implements SyncProvider {
  readonly id = 'apps_script' as const;
  readonly name = 'Google Apps Script (Webhook Pessoal)';

  constructor(private readonly timeoutMs = DEFAULT_TIMEOUT_MS) {}

  isConfigured(config: SyncConfig): boolean {
    return Boolean(config.enabled && validateAppsScriptUrl(config.webAppUrl).valid);
  }

  async testConnection(config: SyncConfig): Promise<SyncConnectionResult> {
    const res = await postToAppsScript(config, { action: 'ping' }, this.timeoutMs);
    return {
      ok: true,
      message: res.message || 'Conexão validada com sucesso.',
      sheetNames: Array.isArray(res.sheetNames) ? res.sheetNames : undefined,
      templateVersion: typeof res.templateVersion === 'string' ? res.templateVersion : undefined
    };
  }

  async push(config: SyncConfig, payload: SyncPushPayload): Promise<SyncPushResult> {
    const preferences = payload.preferences ?? [];
    const deletedMeasurements = payload.deletedMeasurements ?? [];
    const pets = payload.pets ?? [];
    const petMeasurements = payload.petMeasurements ?? [];
    const deletedPets = payload.deletedPets ?? [];
    const deletedPetMeasurements = payload.deletedPetMeasurements ?? [];
    if (
      payload.measurements.length === 0 &&
      payload.profiles.length === 0 &&
      preferences.length === 0 &&
      deletedMeasurements.length === 0 &&
      pets.length === 0 &&
      petMeasurements.length === 0 &&
      deletedPets.length === 0 &&
      deletedPetMeasurements.length === 0
    ) {
      return {
        pushedMeasurements: 0,
        pushedProfiles: 0,
        pushedPreferences: 0,
        deletedMeasurements: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0
      };
    }

    const res = await postToAppsScript(
      config,
      {
        action: 'push',
        measurements: payload.measurements,
        profiles: payload.profiles,
        ...(preferences.length > 0 ? { preferences } : {}),
        ...(deletedMeasurements.length > 0 ? { deletedMeasurements } : {}),
        ...(pets.length > 0 ? { pets } : {}),
        ...(petMeasurements.length > 0 ? { petMeasurements } : {}),
        ...(deletedPets.length > 0 ? { deletedPets } : {}),
        ...(deletedPetMeasurements.length > 0 ? { deletedPetMeasurements } : {})
      },
      this.timeoutMs
    );

    return {
      pushedMeasurements:
        typeof res.pushedMeasurements === 'number'
          ? res.pushedMeasurements
          : payload.measurements.length,
      pushedProfiles:
        typeof res.pushedProfiles === 'number' ? res.pushedProfiles : payload.profiles.length,
      pushedPreferences:
        typeof res.pushedPreferences === 'number' ? res.pushedPreferences : preferences.length,
      deletedMeasurements:
        typeof res.deletedMeasurements === 'number'
          ? res.deletedMeasurements
          : deletedMeasurements.length,
      pushedPets: typeof res.pushedPets === 'number' ? res.pushedPets : pets.length,
      pushedPetMeasurements:
        typeof res.pushedPetMeasurements === 'number'
          ? res.pushedPetMeasurements
          : petMeasurements.length,
      deletedPets: typeof res.deletedPets === 'number' ? res.deletedPets : deletedPets.length,
      deletedPetMeasurements:
        typeof res.deletedPetMeasurements === 'number'
          ? res.deletedPetMeasurements
          : deletedPetMeasurements.length
    };
  }

  async pull(config: SyncConfig): Promise<SyncPullResult> {
    const res = await postToAppsScript(config, { action: 'pull' }, this.timeoutMs);
    return {
      measurements: Array.isArray(res.measurements) ? res.measurements : [],
      profiles: Array.isArray(res.profiles) ? res.profiles : [],
      preferences: Array.isArray(res.preferences) ? res.preferences : [],
      pets: Array.isArray(res.pets) ? res.pets : [],
      petMeasurements: Array.isArray(res.petMeasurements) ? res.petMeasurements : []
    };
  }
}

export const fetchSheetsWorkerInfo = async (
  timeoutMs = 8_000
): Promise<SheetsWorkerInfo> => {
  const fallback: SheetsWorkerInfo = {
    configured: Boolean(getEnvServiceAccountEmail()),
    serviceAccountEmail: getEnvServiceAccountEmail(),
    templateSpreadsheetUrl: getEnvTemplateSpreadsheetUrl()
  };

  if (typeof fetch !== 'function') return fallback;

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(resolveSheetsWorkerEndpoint(), {
      method: 'GET',
      signal: controller.signal
    });
    if (!response.ok) return fallback;
    const data = (await response.json()) as Partial<SheetsWorkerInfo>;
    return {
      configured: Boolean(data.configured ?? fallback.configured),
      serviceAccountEmail:
        typeof data.serviceAccountEmail === 'string' && data.serviceAccountEmail.trim()
          ? data.serviceAccountEmail.trim()
          : fallback.serviceAccountEmail,
      templateSpreadsheetUrl:
        typeof data.templateSpreadsheetUrl === 'string' && data.templateSpreadsheetUrl.trim()
          ? data.templateSpreadsheetUrl.trim()
          : fallback.templateSpreadsheetUrl
    };
  } catch {
    return fallback;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

const postToSheetsWorker = async (
  config: SyncConfig,
  body: Record<string, unknown>,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<AppsScriptResponseEnvelope> => {
  const validation = validateSpreadsheetUrl(config.spreadsheetUrl || config.spreadsheetId || '');
  if (!validation.valid || !validation.spreadsheetId) {
    throw new Error(validation.error || 'URL da planilha Google Sheets inválida.');
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(resolveSheetsWorkerEndpoint(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify({
        ...body,
        spreadsheetId: validation.spreadsheetId
      }),
      signal: controller.signal
    });

    const rawText = await response.text();
    let parsed: AppsScriptResponseEnvelope;
    try {
      parsed = JSON.parse(rawText) as AppsScriptResponseEnvelope;
    } catch {
      throw new Error(
        `Resposta inválida do servidor de sincronização (HTTP ${response.status}).`
      );
    }

    if (!response.ok || parsed.ok === false) {
      throw new Error(
        parsed.error || `Erro HTTP ${response.status} ao sincronizar com Google Sheets.`
      );
    }

    return parsed;
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Tempo limite excedido ao conectar com o servidor de sincronização.');
    }
    throw err instanceof Error
      ? err
      : new Error('Falha desconhecida ao comunicar com o servidor de sincronização.');
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

export class ServiceAccountSyncProvider implements SyncProvider {
  readonly id = 'service_account' as const;
  readonly name = 'Planilha Padrão (Service Account)';

  constructor(private readonly timeoutMs = DEFAULT_TIMEOUT_MS) {}

  isConfigured(config: SyncConfig): boolean {
    return Boolean(
      config.enabled &&
        validateSpreadsheetUrl(config.spreadsheetUrl || config.spreadsheetId || '').valid
    );
  }

  async testConnection(config: SyncConfig): Promise<SyncConnectionResult> {
    const res = await postToSheetsWorker(config, { action: 'ping' }, this.timeoutMs);
    return {
      ok: true,
      message: res.message || 'Planilha conectada e abas verificadas.',
      sheetNames: Array.isArray(res.sheetNames) ? res.sheetNames : undefined,
      templateVersion: typeof res.templateVersion === 'string' ? res.templateVersion : undefined
    };
  }

  async push(config: SyncConfig, payload: SyncPushPayload): Promise<SyncPushResult> {
    const preferences = payload.preferences ?? [];
    const deletedMeasurements = payload.deletedMeasurements ?? [];
    const pets = payload.pets ?? [];
    const petMeasurements = payload.petMeasurements ?? [];
    const deletedPets = payload.deletedPets ?? [];
    const deletedPetMeasurements = payload.deletedPetMeasurements ?? [];
    if (
      payload.measurements.length === 0 &&
      payload.profiles.length === 0 &&
      preferences.length === 0 &&
      deletedMeasurements.length === 0 &&
      pets.length === 0 &&
      petMeasurements.length === 0 &&
      deletedPets.length === 0 &&
      deletedPetMeasurements.length === 0
    ) {
      return {
        pushedMeasurements: 0,
        pushedProfiles: 0,
        pushedPreferences: 0,
        deletedMeasurements: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0
      };
    }

    const res = await postToSheetsWorker(
      config,
      {
        action: 'push',
        measurements: payload.measurements,
        profiles: payload.profiles,
        ...(preferences.length > 0 ? { preferences } : {}),
        ...(deletedMeasurements.length > 0 ? { deletedMeasurements } : {}),
        ...(pets.length > 0 ? { pets } : {}),
        ...(petMeasurements.length > 0 ? { petMeasurements } : {}),
        ...(deletedPets.length > 0 ? { deletedPets } : {}),
        ...(deletedPetMeasurements.length > 0 ? { deletedPetMeasurements } : {})
      },
      this.timeoutMs
    );

    return {
      pushedMeasurements:
        typeof res.pushedMeasurements === 'number'
          ? res.pushedMeasurements
          : payload.measurements.length,
      pushedProfiles:
        typeof res.pushedProfiles === 'number' ? res.pushedProfiles : payload.profiles.length,
      pushedPreferences:
        typeof res.pushedPreferences === 'number' ? res.pushedPreferences : preferences.length,
      deletedMeasurements:
        typeof res.deletedMeasurements === 'number'
          ? res.deletedMeasurements
          : deletedMeasurements.length,
      pushedPets: typeof res.pushedPets === 'number' ? res.pushedPets : pets.length,
      pushedPetMeasurements:
        typeof res.pushedPetMeasurements === 'number'
          ? res.pushedPetMeasurements
          : petMeasurements.length,
      deletedPets: typeof res.deletedPets === 'number' ? res.deletedPets : deletedPets.length,
      deletedPetMeasurements:
        typeof res.deletedPetMeasurements === 'number'
          ? res.deletedPetMeasurements
          : deletedPetMeasurements.length
    };
  }

  async pull(config: SyncConfig): Promise<SyncPullResult> {
    const res = await postToSheetsWorker(config, { action: 'pull' }, this.timeoutMs);
    return {
      measurements: Array.isArray(res.measurements) ? res.measurements : [],
      profiles: Array.isArray(res.profiles) ? res.profiles : [],
      preferences: Array.isArray(res.preferences) ? res.preferences : [],
      pets: Array.isArray(res.pets) ? res.pets : [],
      petMeasurements: Array.isArray(res.petMeasurements) ? res.petMeasurements : []
    };
  }
}

export const measurementToSheetRow = (record: MeasurementRecord): RemoteSheetMeasurementRow => {
  const okokFields = extractOkokCsvRow(record);
  return {
    id: record.id,
    user_id: record.userId,
    timestamp: record.timestamp,
    ...okokFields,
    notes: record.notes ?? ''
  };
};

export const profileToSheetRow = (profile: UserProfile): RemoteSheetProfileRow => ({
  id: profile.id,
  name: profile.name,
  gender: profile.gender,
  height_cm: profile.heightCm,
  birth_date: profile.birthDate,
  activity_level: profile.activityLevel,
  target_weight_kg: profile.targetWeightKg ?? '',
  created_at: profile.createdAt,
  avatar_color: profile.avatarColor ?? '',
  avatar_emoji: profile.avatarEmoji ?? ''
});

const isValidGender = (value: unknown): value is Gender => value === 'male' || value === 'female';

const isValidActivityLevel = (value: unknown): value is ActivityLevel =>
  value === 'sedentary' || value === 'moderate' || value === 'active' || value === 'athlete';

export const sheetRowToProfile = (row: RemoteSheetProfileRow): UserProfile | null => {
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (!id || !name) return null;

  const heightCm = parseOptionalNumber(row.height_cm);
  const resolvedHeight =
    heightCm !== undefined && heightCm >= 50 && heightCm <= 250 ? Math.round(heightCm) : 175;
  const targetWeight = parseOptionalNumber(row.target_weight_kg);
  const birthDateRaw = typeof row.birth_date === 'string' ? row.birth_date.trim() : '';
  const birthDate = /^\d{4}-\d{2}-\d{2}/.test(birthDateRaw)
    ? birthDateRaw.slice(0, 10)
    : '1995-06-15';
  const createdAtRaw = typeof row.created_at === 'string' ? row.created_at.trim() : '';
  const createdAt =
    createdAtRaw && Number.isFinite(Date.parse(createdAtRaw))
      ? new Date(createdAtRaw).toISOString()
      : new Date().toISOString();
  const avatarColor =
    typeof row.avatar_color === 'string' && row.avatar_color.trim()
      ? row.avatar_color.trim()
      : undefined;
  const avatarEmoji =
    typeof row.avatar_emoji === 'string' && row.avatar_emoji.trim()
      ? row.avatar_emoji.trim()
      : undefined;

  return {
    id,
    name,
    gender: isValidGender(row.gender) ? row.gender : 'male',
    heightCm: resolvedHeight,
    birthDate,
    activityLevel: isValidActivityLevel(row.activity_level) ? row.activity_level : 'moderate',
    targetWeightKg: targetWeight !== undefined && targetWeight > 0 ? targetWeight : undefined,
    ...(avatarColor ? { avatarColor } : {}),
    ...(avatarEmoji ? { avatarEmoji } : {}),
    createdAt
  };
};

export const areProfilesEqual = (a: UserProfile, b: UserProfile): boolean => {
  const targetA = a.targetWeightKg;
  const targetB = b.targetWeightKg;
  const targetsMatch =
    (targetA === undefined && targetB === undefined) ||
    (targetA !== undefined && targetB !== undefined && Math.abs(targetA - targetB) < 0.05);

  return (
    a.name.trim() === b.name.trim() &&
    a.gender === b.gender &&
    a.heightCm === b.heightCm &&
    a.birthDate === b.birthDate &&
    a.activityLevel === b.activityLevel &&
    targetsMatch &&
    (a.avatarColor?.trim() || undefined) === (b.avatarColor?.trim() || undefined) &&
    (a.avatarEmoji?.trim() || undefined) === (b.avatarEmoji?.trim() || undefined)
  );
};

export const sheetRowToMeasurement = (
  row: RemoteSheetMeasurementRow,
  users: UserProfile[],
  fallbackUser: UserProfile
): MeasurementRecord | null => {
  const parsedDate = parseRowTimestamp(row.date, row.time, row.timestamp, false);
  if (!parsedDate) return null;

  const rawUserId = typeof row.user_id === 'string' ? row.user_id.trim() : '';
  const matchedUser = users.find((u) => u.id === rawUserId) ?? fallbackUser;
  const resolvedUser: UserProfile = rawUserId
    ? { ...matchedUser, id: rawUserId }
    : matchedUser;

  const rawId = typeof row.id === 'string' ? row.id.trim() : '';
  const recordId = rawId || `sheet-${resolvedUser.id}-${parsedDate.getTime()}`;
  const notes = typeof row.notes === 'string' ? row.notes : undefined;

  return buildMeasurementFromOkokFields(
    {
      weightKg: parseOptionalNumber(row.weight_kg),
      bmi: parseOptionalNumber(row.bmi),
      bodyFatPercentage: parseOptionalNumber(row.fat_percentage),
      fatMassKg: parseOptionalNumber(row.fat_mass_kg),
      obesityPercentage: parseOptionalNumber(row.obesity_percentage),
      musclePercentage: parseOptionalNumber(row.muscle_percentage),
      muscleMassKg: parseOptionalNumber(row.muscle_kg),
      skeletalMusclePercentage: parseOptionalNumber(row.skeletal_muscle_percentage),
      skeletalMuscleMassKg: parseOptionalNumber(row.skeletal_muscle_kg),
      proteinPercentage: parseOptionalNumber(row.protein_percentage),
      waterPercentage: parseOptionalNumber(row.water_percentage),
      waterLiters: parseOptionalNumber(row.water_liters),
      bmrKcal: parseOptionalNumber(row.bmr_kcal),
      boneMassKg: parseOptionalNumber(row.bone_kg),
      metabolicAge: parseOptionalNumber(row.metabolic_age),
      leanBodyMassKg: parseOptionalNumber(row.lean_body_mass_kg),
      visceralFat: parseOptionalNumber(row.visceral_fat),
      impedanceOhms: parseOptionalNumber(row.impedance_ohms),
      age: parseOptionalNumber(row.age),
      heightCm: parseOptionalNumber(row.height_cm),
      targetWeightKg: parseOptionalNumber(row.target_weight_kg),
      weightGoalDeltaKg: parseOptionalNumber(row.weight_goal_delta_kg)
    },
    resolvedUser,
    parsedDate,
    recordId,
    notes
  );
};

const DEFAULT_REMINDERS_FALLBACK: ReminderPreferences = {
  weighInEnabled: false,
  weighInTime: '07:30',
  hydrationEnabled: false,
  hydrationIntervalHours: 2,
  hydrationStartTime: '08:00',
  hydrationEndTime: '21:00'
};

const isThemeModeValue = (val: unknown): val is ThemeMode =>
  val === 'light' || val === 'dark' || val === 'system';

const isWeightUnitValue = (val: unknown): val is WeightUnit =>
  val === 'kg' || val === 'lb' || val === 'st';

const isHeightUnitValue = (val: unknown): val is HeightUnit =>
  val === 'cm' || val === 'ft';

const isChartPeriodValue = (val: unknown): val is ChartPeriod =>
  val === '30d' || val === '90d' || val === '1y' || val === 'all';

const parseRemoteBoolean = (raw: unknown): boolean | undefined => {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') {
    if (raw === 1) return true;
    if (raw === 0) return false;
    return undefined;
  }
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'sim') {
      return true;
    }
    if (
      normalized === 'false' ||
      normalized === '0' ||
      normalized === 'no' ||
      normalized === 'nao' ||
      normalized === 'não'
    ) {
      return false;
    }
  }
  return undefined;
};

const parseRemoteReminders = (raw: unknown): ReminderPreferences | null => {
  let obj: Record<string, unknown> | null = null;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const decoded = JSON.parse(raw);
      if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
        obj = decoded as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  if (!obj) return null;

  const rawInterval = obj.hydrationIntervalHours;
  const intervalNum =
    typeof rawInterval === 'number' || typeof rawInterval === 'string'
      ? parseOptionalNumber(rawInterval)
      : undefined;
  return {
    weighInEnabled:
      parseRemoteBoolean(obj.weighInEnabled) ?? DEFAULT_REMINDERS_FALLBACK.weighInEnabled,
    weighInTime:
      typeof obj.weighInTime === 'string' && /^\d{2}:\d{2}$/.test(obj.weighInTime.trim())
        ? obj.weighInTime.trim()
        : DEFAULT_REMINDERS_FALLBACK.weighInTime,
    hydrationEnabled:
      parseRemoteBoolean(obj.hydrationEnabled) ?? DEFAULT_REMINDERS_FALLBACK.hydrationEnabled,
    hydrationIntervalHours:
      intervalNum !== undefined && intervalNum >= 1
        ? Math.round(intervalNum)
        : DEFAULT_REMINDERS_FALLBACK.hydrationIntervalHours,
    hydrationStartTime:
      typeof obj.hydrationStartTime === 'string' &&
      /^\d{2}:\d{2}$/.test(obj.hydrationStartTime.trim())
        ? obj.hydrationStartTime.trim()
        : DEFAULT_REMINDERS_FALLBACK.hydrationStartTime,
    hydrationEndTime:
      typeof obj.hydrationEndTime === 'string' &&
      /^\d{2}:\d{2}$/.test(obj.hydrationEndTime.trim())
        ? obj.hydrationEndTime.trim()
        : DEFAULT_REMINDERS_FALLBACK.hydrationEndTime
  };
};

export interface ParsedRemotePreferences {
  hasPreferences: boolean;
  presentKeys: Set<string>;
  settingsPatch: Partial<AppSettings>;
  sheetsAutoSync?: boolean;
  sheetsIncludeMetrics?: boolean;
  sheetsIncludePets?: boolean;
}

export const preferencesToSheetRows = (
  settings: AppSettings,
  sheetsPrefs: { autoSync: boolean; includeMetrics: boolean; includePets: boolean },
  updatedAt = new Date().toISOString()
): RemoteSheetPreferenceRow[] => [
  { key: 'themeMode', value: settings.themeMode, updated_at: updatedAt },
  { key: 'glassEnabled', value: String(settings.glassEnabled), updated_at: updatedAt },
  {
    key: 'glassOpacity',
    value: settings.glassOpacity === null ? 'null' : String(settings.glassOpacity),
    updated_at: updatedAt
  },
  { key: 'weightUnit', value: settings.weightUnit, updated_at: updatedAt },
  { key: 'heightUnit', value: settings.heightUnit, updated_at: updatedAt },
  { key: 'defaultChartPeriod', value: settings.defaultChartPeriod, updated_at: updatedAt },
  { key: 'privacyMode', value: String(settings.privacyMode), updated_at: updatedAt },
  { key: 'reminders', value: JSON.stringify(settings.reminders), updated_at: updatedAt },
  { key: 'sheetsAutoSync', value: String(sheetsPrefs.autoSync), updated_at: updatedAt },
  { key: 'sheetsIncludeMetrics', value: String(sheetsPrefs.includeMetrics), updated_at: updatedAt },
  { key: 'sheetsIncludePets', value: String(sheetsPrefs.includePets), updated_at: updatedAt }
];

export const sheetRowsToPreferences = (
  rows: RemoteSheetPreferenceRow[]
): ParsedRemotePreferences => {
  const presentKeys = new Set<string>();
  const settingsPatch: Partial<AppSettings> = {};
  let sheetsAutoSync: boolean | undefined;
  let sheetsIncludeMetrics: boolean | undefined;
  let sheetsIncludePets: boolean | undefined;

  for (const row of rows) {
    const key = typeof row?.key === 'string' ? row.key.trim() : '';
    if (!key) continue;
    const rawValue = row.value;

    switch (key) {
      case 'themeMode': {
        const val = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
        if (isThemeModeValue(val)) {
          settingsPatch.themeMode = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'glassEnabled': {
        const val = parseRemoteBoolean(rawValue);
        if (val !== undefined) {
          settingsPatch.glassEnabled = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'glassOpacity': {
        if (
          rawValue === null ||
          rawValue === '' ||
          (typeof rawValue === 'string' && rawValue.trim().toLowerCase() === 'null')
        ) {
          settingsPatch.glassOpacity = null;
          presentKeys.add(key);
        } else {
          const num = parseOptionalNumber(rawValue);
          if (num !== undefined) {
            settingsPatch.glassOpacity = normalizeGlassOpacity(num);
            presentKeys.add(key);
          }
        }
        break;
      }
      case 'weightUnit': {
        const val = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
        if (isWeightUnitValue(val)) {
          settingsPatch.weightUnit = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'heightUnit': {
        const val = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
        if (isHeightUnitValue(val)) {
          settingsPatch.heightUnit = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'defaultChartPeriod': {
        const val = typeof rawValue === 'string' ? rawValue.trim().toLowerCase() : '';
        if (isChartPeriodValue(val)) {
          settingsPatch.defaultChartPeriod = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'privacyMode': {
        const val = parseRemoteBoolean(rawValue);
        if (val !== undefined) {
          settingsPatch.privacyMode = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'reminders': {
        const parsed = parseRemoteReminders(rawValue);
        if (parsed) {
          settingsPatch.reminders = parsed;
          presentKeys.add(key);
        }
        break;
      }
      case 'sheetsAutoSync': {
        const val = parseRemoteBoolean(rawValue);
        if (val !== undefined) {
          sheetsAutoSync = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'sheetsIncludeMetrics': {
        const val = parseRemoteBoolean(rawValue);
        if (val !== undefined) {
          sheetsIncludeMetrics = val;
          presentKeys.add(key);
        }
        break;
      }
      case 'sheetsIncludePets': {
        const val = parseRemoteBoolean(rawValue);
        if (val !== undefined) {
          sheetsIncludePets = val;
          presentKeys.add(key);
        }
        break;
      }
      default:
        break;
    }
  }

  return {
    hasPreferences: presentKeys.size > 0,
    presentKeys,
    settingsPatch,
    sheetsAutoSync,
    sheetsIncludeMetrics,
    sheetsIncludePets
  };
};

export const buildMeasurementUserTimestampKey = (userId: string, timestamp: string): string =>
  `${userId}::${getTimestampDedupKey(timestamp)}`;

export const buildPetMeasurementTimestampKey = (petId: string, timestamp: string): string =>
  `${petId}::${getTimestampDedupKey(timestamp)}`;

const isValidPetSpecies = (value: unknown): value is PetSpecies =>
  value === 'dog' || value === 'cat' || value === 'other';

const parseRemotePetReminder = (raw: unknown): PetProfile['reminder'] => {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return normalizePetReminder(raw as Partial<PetProfile['reminder']>);
  }
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return normalizePetReminder(parsed as Partial<PetProfile['reminder']>);
      }
    } catch {
      return normalizePetReminder();
    }
  }
  return normalizePetReminder();
};

export const petToSheetRow = (pet: PetProfile): RemoteSheetPetRow => ({
  id: pet.id,
  name: pet.name,
  species: pet.species,
  breed: pet.breed ?? '',
  birth_date: pet.birthDate ?? '',
  target_weight_kg: pet.targetWeightKg ?? '',
  avatar_emoji: pet.avatarEmoji ?? '',
  notes: pet.notes ?? '',
  reminder_json: JSON.stringify(normalizePetReminder(pet.reminder)),
  created_at: pet.createdAt
});

export const sheetRowToPet = (row: RemoteSheetPetRow): PetProfile | null => {
  const id = typeof row.id === 'string' ? row.id.trim() : '';
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  if (!id || !name) return null;

  const species: PetSpecies = isValidPetSpecies(row.species) ? row.species : 'dog';
  const breed = typeof row.breed === 'string' && row.breed.trim() ? row.breed.trim() : undefined;
  const birthDateRaw = typeof row.birth_date === 'string' ? row.birth_date.trim() : '';
  const birthDate = /^\d{4}-\d{2}-\d{2}/.test(birthDateRaw)
    ? birthDateRaw.slice(0, 10)
    : undefined;
  const targetWeight = parseOptionalNumber(row.target_weight_kg);
  const avatarEmoji =
    typeof row.avatar_emoji === 'string' && row.avatar_emoji.trim()
      ? row.avatar_emoji.trim()
      : getDefaultPetEmoji(species);
  const notes = typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : undefined;
  const createdAtRaw = typeof row.created_at === 'string' ? row.created_at.trim() : '';
  const createdAt =
    createdAtRaw && Number.isFinite(Date.parse(createdAtRaw))
      ? new Date(createdAtRaw).toISOString()
      : new Date().toISOString();

  return {
    id,
    name,
    species,
    ...(breed ? { breed } : {}),
    ...(birthDate ? { birthDate } : {}),
    ...(targetWeight !== undefined && targetWeight > 0
      ? { targetWeightKg: Number(targetWeight.toFixed(2)) }
      : {}),
    avatarEmoji,
    ...(notes ? { notes } : {}),
    reminder: parseRemotePetReminder(row.reminder_json),
    createdAt
  };
};

export const arePetsEqual = (a: PetProfile, b: PetProfile): boolean => {
  const targetA = a.targetWeightKg;
  const targetB = b.targetWeightKg;
  const targetsMatch =
    (targetA === undefined && targetB === undefined) ||
    (targetA !== undefined && targetB !== undefined && Math.abs(targetA - targetB) < 0.01);

  const remA = normalizePetReminder(a.reminder);
  const remB = normalizePetReminder(b.reminder);

  return (
    a.name.trim() === b.name.trim() &&
    a.species === b.species &&
    (a.breed?.trim() || undefined) === (b.breed?.trim() || undefined) &&
    (a.birthDate?.trim() || undefined) === (b.birthDate?.trim() || undefined) &&
    targetsMatch &&
    (a.avatarEmoji?.trim() || getDefaultPetEmoji(a.species)) ===
      (b.avatarEmoji?.trim() || getDefaultPetEmoji(b.species)) &&
    (a.notes?.trim() || undefined) === (b.notes?.trim() || undefined) &&
    remA.enabled === remB.enabled &&
    remA.frequency === remB.frequency &&
    remA.intervalDays === remB.intervalDays &&
    remA.dayOfWeek === remB.dayOfWeek &&
    remA.dayOfMonth === remB.dayOfMonth &&
    remA.time === remB.time &&
    (remA.note ?? '') === (remB.note ?? '')
  );
};

export const petMeasurementToSheetRow = (
  record: PetWeightRecord
): RemoteSheetPetMeasurementRow => ({
  id: record.id,
  pet_id: record.petId,
  timestamp: record.timestamp,
  pet_weight_kg: record.petWeightKg,
  combined_weight_kg: record.combinedWeightKg,
  owner_weight_kg: record.ownerWeightKg,
  source: record.source,
  notes: record.notes ?? ''
});

export const sheetRowToPetMeasurement = (
  row: RemoteSheetPetMeasurementRow
): PetWeightRecord | null => {
  const petId = typeof row.pet_id === 'string' ? row.pet_id.trim() : '';
  if (!petId) return null;

  const parsedDate = parseRowTimestamp(undefined, undefined, row.timestamp, false);
  if (!parsedDate) return null;

  const petWeightKg = parseOptionalNumber(row.pet_weight_kg);
  if (petWeightKg === undefined || !Number.isFinite(petWeightKg) || petWeightKg <= 0) {
    return null;
  }

  const ownerWeightKg = parseOptionalNumber(row.owner_weight_kg) ?? 0;
  const combinedWeightKg =
    parseOptionalNumber(row.combined_weight_kg) ??
    Number((ownerWeightKg + petWeightKg).toFixed(2));

  const rawId = typeof row.id === 'string' ? row.id.trim() : '';
  const id = rawId || `sheet-pet-${petId}-${parsedDate.getTime()}`;
  const source: PetWeightRecord['source'] = row.source === 'ble' ? 'ble' : 'manual';
  const notes = typeof row.notes === 'string' && row.notes.trim() ? row.notes.trim() : undefined;

  return {
    id,
    petId,
    timestamp: parsedDate.toISOString(),
    petWeightKg: Number(petWeightKg.toFixed(2)),
    combinedWeightKg: Number(combinedWeightKg.toFixed(2)),
    ownerWeightKg: Number(ownerWeightKg.toFixed(2)),
    source,
    ...(notes ? { notes } : {})
  };
};

const computeNextRetryIso = (attempts: number, nowMs = Date.now()): string => {
  const exponent = Math.max(0, attempts - 1);
  const delay = Math.min(MAX_RETRY_DELAY_MS, BASE_RETRY_DELAY_MS * Math.pow(2, exponent));
  return new Date(nowMs + delay).toISOString();
};

const isOnline = (): boolean =>
  typeof navigator === 'undefined' || navigator.onLine !== false;

type StatusListener = (status: SyncStatus) => void;
type PreferencesListener = (settings: AppSettings) => void;

export class SheetsSyncService {
  private customProvider: SyncProvider | null;
  private readonly serviceAccountProvider = new ServiceAccountSyncProvider();
  private readonly appsScriptProvider = new AppsScriptSyncProvider();
  private readonly oauthProvider = new OAuthSheetsProvider();
  private statusListeners = new Set<StatusListener>();
  private preferencesListeners = new Set<PreferencesListener>();
  private profileConflictResolver: ProfileConflictResolver | null = null;
  private inFlightSync: Promise<SyncRunResult> | null = null;
  private flushChain: Promise<unknown> = Promise.resolve();
  private isSyncingFlag = false;

  constructor(provider?: SyncProvider) {
    this.customProvider = provider ?? null;
  }

  setProvider(provider: SyncProvider): void {
    this.customProvider = provider;
  }

  setProfileConflictResolver(resolver: ProfileConflictResolver | null): void {
    this.profileConflictResolver = resolver;
  }

  private getProvider(config: SyncConfig): SyncProvider {
    if (this.customProvider) return this.customProvider;
    if (config.provider === 'apps_script') return this.appsScriptProvider;
    if (config.provider === 'google_oauth') return this.oauthProvider;
    return this.serviceAccountProvider;
  }

  private async provisionOAuthSpreadsheet(
    tokenState: GoogleOAuthTokenState
  ): Promise<ProvisionedSpreadsheet> {
    const current = this.getConfig();
    const provisioned = await this.oauthProvider.ensureSpreadsheet(
      { ...current, provider: 'google_oauth' },
      tokenState.accessToken
    );

    this.saveConfig({
      ...current,
      provider: 'google_oauth',
      enabled: true,
      spreadsheetId: provisioned.spreadsheetId,
      spreadsheetUrl: provisioned.spreadsheetUrl,
      lastError: undefined
    });

    return provisioned;
  }

  async connectGoogleOAuth(options?: {
    preferSilent?: boolean;
  }): Promise<ProvisionedSpreadsheet> {
    const tokenState = await startGoogleOAuth(options);
    return this.provisionOAuthSpreadsheet(tokenState);
  }

  /**
   * Executa sincronização imediata; para Google OAuth, se a sessão estiver expirada
   * (ou falhar com 401/sessão expirada), reconecta diretamente preservando a planilha
   * configurada e conclui a sincronização em seguida.
   */
  async syncNowOrReconnect(options?: {
    preferSilent?: boolean;
    onProfileConflict?: ProfileConflictResolver;
  }): Promise<{ result: SyncRunResult; reconnected?: ProvisionedSpreadsheet }> {
    const config = this.getConfig();
    if (config.provider === 'google_oauth' && !hasUsableOAuthSession(getStoredOAuthToken())) {
      const reconnected = await this.connectGoogleOAuth({
        preferSilent: options?.preferSilent ?? true
      });
      const result = await this.syncNow({
        force: true,
        onProfileConflict: options?.onProfileConflict
      });
      return { result, reconnected };
    }

    try {
      const result = await this.syncNow({
        force: true,
        onProfileConflict: options?.onProfileConflict
      });
      return { result };
    } catch (err: unknown) {
      if (this.getConfig().provider === 'google_oauth' && isOAuthSessionExpiredError(err)) {
        const reconnected = await this.connectGoogleOAuth({
          preferSilent: options?.preferSilent ?? true
        });
        const result = await this.syncNow({
          force: true,
          onProfileConflict: options?.onProfileConflict
        });
        return { result, reconnected };
      }
      throw err;
    }
  }

  async disconnectGoogleOAuth(): Promise<void> {
    await revokeGoogleOAuth();
    const current = this.getConfig();
    if (current.provider === 'google_oauth') {
      this.saveConfig({
        ...current,
        enabled: false,
        lastError: undefined
      });
    } else {
      this.notifyListeners();
    }
  }

  async completeGoogleOAuthCallback(callbackUrl: string): Promise<boolean> {
    const tokenState = await handleOAuthCallbackUrl(callbackUrl);
    if (!tokenState) return false;

    await this.provisionOAuthSpreadsheet(tokenState);
    await this.syncNow({ force: true });
    return true;
  }

  async handleNativeOAuthAppUrl(
    callbackUrl: string
  ): Promise<{ handled: boolean; completedSync: boolean }> {
    const resolution = await resolveNativeOAuthAppUrl(callbackUrl);
    if (!resolution.handled) {
      return { handled: false, completedSync: false };
    }
    if (resolution.delegatedToPendingConnect || !resolution.tokenState) {
      return { handled: true, completedSync: false };
    }

    await this.provisionOAuthSpreadsheet(resolution.tokenState);
    await this.syncNow({ force: true });
    return { handled: true, completedSync: true };
  }

  getConfig(): SyncConfig {
    try {
      const raw = localStorage.getItem(SYNC_STORAGE_KEYS.CONFIG);
      if (!raw) {
        return {
          ...DEFAULT_SYNC_CONFIG,
          provider: getDefaultSyncProvider()
        };
      }
      const parsed = JSON.parse(raw) as Partial<SyncConfig>;
      const webAppUrl = typeof parsed.webAppUrl === 'string' ? parsed.webAppUrl : '';
      const spreadsheetUrl =
        typeof parsed.spreadsheetUrl === 'string' ? parsed.spreadsheetUrl : '';
      const spreadsheetId =
        typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId : '';
      const provider =
        parsed.provider === 'service_account' ||
        parsed.provider === 'apps_script' ||
        parsed.provider === 'google_oauth'
          ? parsed.provider
          : webAppUrl
            ? 'apps_script'
            : getDefaultSyncProvider();

      return {
        provider,
        enabled: Boolean(parsed.enabled),
        webAppUrl,
        secretToken: typeof parsed.secretToken === 'string' ? parsed.secretToken : '',
        spreadsheetUrl,
        spreadsheetId,
        autoSync: parsed.autoSync !== undefined ? Boolean(parsed.autoSync) : true,
        lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : undefined,
        lastError: typeof parsed.lastError === 'string' ? parsed.lastError : undefined
      };
    } catch {
      return {
        ...DEFAULT_SYNC_CONFIG,
        provider: getDefaultSyncProvider()
      };
    }
  }

  saveConfig(next: SyncConfig): SyncConfig {
    const webAppValidation = next.webAppUrl.trim()
      ? validateAppsScriptUrl(next.webAppUrl)
      : { valid: false, normalizedUrl: '' };
    const sheetValidation = (next.spreadsheetUrl ?? '').trim()
      ? validateSpreadsheetUrl(next.spreadsheetUrl ?? '')
      : next.spreadsheetId?.trim()
        ? validateSpreadsheetUrl(next.spreadsheetId)
        : { valid: false, normalizedUrl: '', spreadsheetId: '' };

    const sanitized: SyncConfig = {
      ...next,
      webAppUrl: webAppValidation.normalizedUrl ?? next.webAppUrl.trim(),
      secretToken: next.secretToken?.trim() ?? '',
      spreadsheetUrl: sheetValidation.normalizedUrl ?? (next.spreadsheetUrl?.trim() ?? ''),
      spreadsheetId: sheetValidation.spreadsheetId ?? (next.spreadsheetId?.trim() ?? '')
    };
    localStorage.setItem(SYNC_STORAGE_KEYS.CONFIG, JSON.stringify(sanitized));
    this.notifyListeners();
    return sanitized;
  }

  getQueue(): SyncQueueItem[] {
    try {
      const raw = localStorage.getItem(SYNC_STORAGE_KEYS.QUEUE);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (item): item is SyncQueueItem =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.id === 'string' &&
              (item.entityType === 'measurement' ||
                item.entityType === 'profile' ||
                item.entityType === 'preferences' ||
                item.entityType === 'pet' ||
                item.entityType === 'pet_measurement') &&
              typeof item.payloadId === 'string'
          )
      );
    } catch {
      return [];
    }
  }

  private saveQueue(queue: SyncQueueItem[]): void {
    localStorage.setItem(SYNC_STORAGE_KEYS.QUEUE, JSON.stringify(queue));
    this.notifyListeners();
  }

  clearQueue(): void {
    localStorage.removeItem(SYNC_STORAGE_KEYS.QUEUE);
    this.notifyListeners();
  }

  getStatus(): SyncStatus {
    const config = this.getConfig();
    const queue = this.getQueue();

    const provider = this.getProvider(config);
    if (!provider.isConfigured(config)) {
      if (
        config.enabled &&
        config.provider === 'google_oauth' &&
        config.spreadsheetId?.trim()
      ) {
        return {
          kind: 'error',
          pendingCount: queue.length,
          lastSyncAt: config.lastSyncAt,
          lastError:
            config.lastError || 'Sessão Google expirada. Reconecte sua conta Google.'
        };
      }
      return {
        kind: 'unconfigured',
        pendingCount: queue.length,
        lastSyncAt: config.lastSyncAt,
        lastError: config.lastError
      };
    }

    if (this.isSyncingFlag) {
      return {
        kind: 'syncing',
        pendingCount: queue.length,
        lastSyncAt: config.lastSyncAt,
        lastError: config.lastError
      };
    }

    if (config.lastError) {
      return {
        kind: 'error',
        pendingCount: queue.length,
        lastSyncAt: config.lastSyncAt,
        lastError: config.lastError
      };
    }

    if (queue.length > 0) {
      return {
        kind: 'pending',
        pendingCount: queue.length,
        lastSyncAt: config.lastSyncAt
      };
    }

    return {
      kind: config.lastSyncAt ? 'synced' : 'idle',
      pendingCount: 0,
      lastSyncAt: config.lastSyncAt
    };
  }

  subscribeStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  subscribePreferencesChanged(listener: PreferencesListener): () => void {
    this.preferencesListeners.add(listener);
    return () => {
      this.preferencesListeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    const status = this.getStatus();
    this.statusListeners.forEach((listener) => listener(status));
  }

  private notifyPreferencesListeners(settings: AppSettings): void {
    this.preferencesListeners.forEach((listener) => listener(settings));
  }

  /**
   * Enfileira apenas medições estabilizadas (nunca pacotes BLE intermediários).
   */
  enqueueMeasurement(record: MeasurementRecord): boolean {
    if (!record.isStabilized) {
      return false;
    }
    return this.upsertQueueItem('measurement', record.id);
  }

  enqueueProfile(profile: UserProfile): boolean {
    if (isDefaultProfile(profile)) {
      return false;
    }
    return this.upsertQueueItem('profile', profile.id);
  }

  enqueuePreferences(): boolean {
    return this.upsertQueueItem('preferences', PREFERENCES_QUEUE_PAYLOAD_ID);
  }

  enqueuePet(pet: PetProfile): boolean {
    const id = pet.id?.trim();
    if (!id) return false;
    return this.upsertQueueItem('pet', id);
  }

  enqueuePetDeletion(petId: string, affectedMeasurements?: PetWeightRecord[]): boolean {
    const id = petId?.trim();
    if (!id) return false;

    const nowIso = new Date().toISOString();
    const queue = this.getQueue();
    const existingIdx = queue.findIndex(
      (item) => item.entityType === 'pet' && item.payloadId === id
    );

    const deleteItem: SyncQueueItem = {
      id: `q-pet-${id}`,
      entityType: 'pet',
      action: 'delete',
      payloadId: id,
      enqueuedAt: nowIso,
      attempts: 0,
      nextRetryAt: nowIso
    };

    if (existingIdx >= 0) {
      queue[existingIdx] = deleteItem;
    } else {
      queue.push(deleteItem);
    }

    this.saveQueue(queue);

    if (Array.isArray(affectedMeasurements) && affectedMeasurements.length > 0) {
      for (const record of affectedMeasurements) {
        this.enqueuePetMeasurementDeletion(record);
      }
    }

    return true;
  }

  enqueuePetMeasurement(record: PetWeightRecord): boolean {
    if (!getSheetsUiPreferences().includePets) return false;
    const id = record.id?.trim();
    const petId = record.petId?.trim();
    if (!id || !petId || !Number.isFinite(record.petWeightKg) || record.petWeightKg <= 0) {
      return false;
    }
    return this.upsertQueueItem('pet_measurement', id);
  }

  enqueuePetMeasurementDeletion(
    record: Pick<PetWeightRecord, 'id'> & Partial<Pick<PetWeightRecord, 'petId' | 'timestamp'>>
  ): boolean {
    if (!getSheetsUiPreferences().includePets) return false;
    const id = record.id?.trim();
    if (!id) return false;

    const nowIso = new Date().toISOString();
    const queue = this.getQueue();
    const existingIdx = queue.findIndex(
      (item) => item.entityType === 'pet_measurement' && item.payloadId === id
    );

    const deleteItem: SyncQueueItem = {
      id: `q-pet_measurement-${id}`,
      entityType: 'pet_measurement',
      action: 'delete',
      payloadId: id,
      ...(record.petId ? { petId: record.petId } : {}),
      ...(record.timestamp ? { timestamp: record.timestamp } : {}),
      enqueuedAt: nowIso,
      attempts: 0,
      nextRetryAt: nowIso
    };

    if (existingIdx >= 0) {
      queue[existingIdx] = deleteItem;
    } else {
      queue.push(deleteItem);
    }

    this.saveQueue(queue);
    return true;
  }

  /**
   * Enfileira exclusão de medição para sincronizar com o Google Sheets (offline-first).
   * Substitui qualquer item de upsert pendente do mesmo registro na fila local.
   */
  enqueueMeasurementDeletion(
    record: Pick<MeasurementRecord, 'id'> & Partial<Pick<MeasurementRecord, 'userId' | 'timestamp'>>
  ): boolean {
    const id = record.id?.trim();
    if (!id) return false;

    const nowIso = new Date().toISOString();
    const queue = this.getQueue();
    const existingIdx = queue.findIndex(
      (item) => item.entityType === 'measurement' && item.payloadId === id
    );

    const deleteItem: SyncQueueItem = {
      id: `q-measurement-${id}`,
      entityType: 'measurement',
      action: 'delete',
      payloadId: id,
      ...(record.userId ? { userId: record.userId } : {}),
      ...(record.timestamp ? { timestamp: record.timestamp } : {}),
      enqueuedAt: nowIso,
      attempts: 0,
      nextRetryAt: nowIso
    };

    if (existingIdx >= 0) {
      queue[existingIdx] = deleteItem;
    } else {
      queue.push(deleteItem);
    }

    this.saveQueue(queue);
    return true;
  }

  private upsertQueueItem(
    entityType: 'measurement' | 'profile' | 'preferences' | 'pet' | 'pet_measurement',
    payloadId: string
  ): boolean {
    const nowIso = new Date().toISOString();
    const queue = this.getQueue();
    const existingIdx = queue.findIndex(
      (item) => item.entityType === entityType && item.payloadId === payloadId
    );

    if (existingIdx >= 0) {
      queue[existingIdx] = {
        ...queue[existingIdx],
        action: 'upsert',
        userId: undefined,
        petId: undefined,
        timestamp: undefined,
        enqueuedAt: nowIso,
        nextRetryAt: nowIso
      };
    } else {
      queue.push({
        id: `q-${entityType}-${payloadId}`,
        entityType,
        action: 'upsert',
        payloadId,
        enqueuedAt: nowIso,
        attempts: 0,
        nextRetryAt: nowIso
      });
    }

    this.saveQueue(queue);
    return true;
  }

  async testConnection(overrideConfig?: SyncConfig): Promise<SyncConnectionResult> {
    const config = overrideConfig ?? this.getConfig();
    return this.getProvider(config).testConnection(config);
  }

  async flushQueue(options: { force?: boolean; nowMs?: number } = {}): Promise<{
    pushedMeasurements: number;
    pushedProfiles: number;
    pushedPreferences: number;
    hasPushedPreferences: boolean;
    deletedMeasurements: number;
    pushedPets: number;
    pushedPetMeasurements: number;
    deletedPets: number;
    deletedPetMeasurements: number;
    pushedMeasurementIds: string[];
    pushedProfileIds: string[];
    deletedMeasurementIds: string[];
    pushedPetIds: string[];
    pushedPetMeasurementIds: string[];
    deletedPetIds: string[];
    deletedPetMeasurementIds: string[];
    remainingQueue: number;
  }> {
    // Serializa chamadas concorrentes de flushQueue para evitar dois provider.push()
    // simultâneos lendo/mutando índices de linhas da mesma planilha.
    const nextRun = this.flushChain
      .catch(() => undefined)
      .then(() => this.executeFlushQueue(options));
    this.flushChain = nextRun.catch(() => undefined);
    return nextRun;
  }

  private async executeFlushQueue(options: { force?: boolean; nowMs?: number } = {}): Promise<{
    pushedMeasurements: number;
    pushedProfiles: number;
    pushedPreferences: number;
    hasPushedPreferences: boolean;
    deletedMeasurements: number;
    pushedPets: number;
    pushedPetMeasurements: number;
    deletedPets: number;
    deletedPetMeasurements: number;
    pushedMeasurementIds: string[];
    pushedProfileIds: string[];
    deletedMeasurementIds: string[];
    pushedPetIds: string[];
    pushedPetMeasurementIds: string[];
    deletedPetIds: string[];
    deletedPetMeasurementIds: string[];
    remainingQueue: number;
  }> {
    const config = this.getConfig();
    const provider = this.getProvider(config);
    const queue = this.getQueue();
    if (!provider.isConfigured(config) || queue.length === 0) {
      return {
        pushedMeasurements: 0,
        pushedProfiles: 0,
        pushedPreferences: 0,
        hasPushedPreferences: false,
        deletedMeasurements: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0,
        pushedMeasurementIds: [],
        pushedProfileIds: [],
        deletedMeasurementIds: [],
        pushedPetIds: [],
        pushedPetMeasurementIds: [],
        deletedPetIds: [],
        deletedPetMeasurementIds: [],
        remainingQueue: queue.length
      };
    }

    const nowMs = options.nowMs ?? Date.now();
    const readyItems = options.force
      ? queue
      : queue.filter((item) => {
          const retryAtMs = Date.parse(item.nextRetryAt);
          return !Number.isFinite(retryAtMs) || retryAtMs <= nowMs;
        });

    if (readyItems.length === 0) {
      return {
        pushedMeasurements: 0,
        pushedProfiles: 0,
        pushedPreferences: 0,
        hasPushedPreferences: false,
        deletedMeasurements: 0,
        pushedPets: 0,
        pushedPetMeasurements: 0,
        deletedPets: 0,
        deletedPetMeasurements: 0,
        pushedMeasurementIds: [],
        pushedProfileIds: [],
        deletedMeasurementIds: [],
        pushedPetIds: [],
        pushedPetMeasurementIds: [],
        deletedPetIds: [],
        deletedPetMeasurementIds: [],
        remainingQueue: queue.length
      };
    }

    if (!isOnline()) {
      const errorMsg = 'Sem conexão com a internet. Os dados permanecem na fila offline.';
      this.markItemsFailed(readyItems, errorMsg, nowMs);
      throw new Error(errorMsg);
    }

    const allMeasurements = StorageService.getMeasurements();
    const allUsers = StorageService.getUsers();
    const allPets = PetStorageService.getPets();
    const allPetMeasurements = PetStorageService.getPetMeasurements();
    const includePets = getSheetsUiPreferences().includePets;

    const measurementMap = new Map(allMeasurements.map((m) => [m.id, m]));
    const userMap = new Map(allUsers.map((u) => [u.id, u]));
    const petMap = new Map(allPets.map((p) => [p.id, p]));
    const petMeasurementMap = new Map(allPetMeasurements.map((r) => [r.id, r]));

    const measurementsToPush: RemoteSheetMeasurementRow[] = [];
    const profilesToPush: RemoteSheetProfileRow[] = [];
    const preferencesToPush: RemoteSheetPreferenceRow[] = [];
    const deletedMeasurementsToPush: RemoteSheetMeasurementDeleteRef[] = [];
    const petsToPush: RemoteSheetPetRow[] = [];
    const petMeasurementsToPush: RemoteSheetPetMeasurementRow[] = [];
    const deletedPetsToPush: RemoteSheetPetDeleteRef[] = [];
    const deletedPetMeasurementsToPush: RemoteSheetPetMeasurementDeleteRef[] = [];
    const pushedMeasurementIds: string[] = [];
    const pushedProfileIds: string[] = [];
    const deletedMeasurementIds: string[] = [];
    const pushedPetIds: string[] = [];
    const pushedPetMeasurementIds: string[] = [];
    const deletedPetIds: string[] = [];
    const deletedPetMeasurementIds: string[] = [];
    let hasPushedPreferences = false;
    const sentItemSnapshots = new Map<
      string,
      { action: SyncQueueItem['action']; enqueuedAt: string }
    >();

    for (const item of readyItems) {
      if (item.entityType === 'measurement' && item.action === 'delete') {
        deletedMeasurementsToPush.push({
          id: item.payloadId,
          ...(item.userId ? { user_id: item.userId } : {}),
          ...(item.timestamp ? { timestamp: item.timestamp } : {})
        });
        deletedMeasurementIds.push(item.payloadId);
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'measurement') {
        const record = measurementMap.get(item.payloadId);
        if (record && record.isStabilized) {
          measurementsToPush.push(measurementToSheetRow(record));
          pushedMeasurementIds.push(record.id);
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'profile') {
        const user = userMap.get(item.payloadId);
        if (user && !isDefaultProfile(user)) {
          profilesToPush.push(profileToSheetRow(user));
          pushedProfileIds.push(user.id);
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'preferences') {
        if (!hasPushedPreferences) {
          const currentSettings = StorageService.getSettings();
          const currentSheetsUi = getSheetsUiPreferences();
          preferencesToPush.push(
            ...preferencesToSheetRows(currentSettings, {
              autoSync: config.autoSync,
              includeMetrics: currentSheetsUi.includeMetrics,
              includePets: currentSheetsUi.includePets
            })
          );
          hasPushedPreferences = true;
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'pet' && item.action === 'delete') {
        deletedPetsToPush.push({ id: item.payloadId });
        deletedPetIds.push(item.payloadId);
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'pet') {
        const pet = petMap.get(item.payloadId);
        if (pet) {
          petsToPush.push(petToSheetRow(pet));
          pushedPetIds.push(pet.id);
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'pet_measurement' && item.action === 'delete') {
        if (includePets) {
          deletedPetMeasurementsToPush.push({
            id: item.payloadId,
            ...(item.petId ? { pet_id: item.petId } : {}),
            ...(item.timestamp ? { timestamp: item.timestamp } : {})
          });
          deletedPetMeasurementIds.push(item.payloadId);
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      } else if (item.entityType === 'pet_measurement') {
        if (includePets) {
          const petRec = petMeasurementMap.get(item.payloadId);
          if (petRec) {
            petMeasurementsToPush.push(petMeasurementToSheetRow(petRec));
            pushedPetMeasurementIds.push(petRec.id);
          }
        }
        sentItemSnapshots.set(item.id, { action: item.action, enqueuedAt: item.enqueuedAt });
      }
    }

    const hasAnythingToPush =
      measurementsToPush.length > 0 ||
      profilesToPush.length > 0 ||
      preferencesToPush.length > 0 ||
      deletedMeasurementsToPush.length > 0 ||
      petsToPush.length > 0 ||
      petMeasurementsToPush.length > 0 ||
      deletedPetsToPush.length > 0 ||
      deletedPetMeasurementsToPush.length > 0;

    try {
      const result: SyncPushResult = hasAnythingToPush
        ? await provider.push(config, {
            measurements: measurementsToPush,
            profiles: profilesToPush,
            ...(preferencesToPush.length > 0 ? { preferences: preferencesToPush } : {}),
            ...(deletedMeasurementsToPush.length > 0
              ? { deletedMeasurements: deletedMeasurementsToPush }
              : {}),
            ...(petsToPush.length > 0 ? { pets: petsToPush } : {}),
            ...(petMeasurementsToPush.length > 0
              ? { petMeasurements: petMeasurementsToPush }
              : {}),
            ...(deletedPetsToPush.length > 0 ? { deletedPets: deletedPetsToPush } : {}),
            ...(deletedPetMeasurementsToPush.length > 0
              ? { deletedPetMeasurements: deletedPetMeasurementsToPush }
              : {})
          })
        : {
            pushedMeasurements: 0,
            pushedProfiles: 0,
            pushedPreferences: 0,
            deletedMeasurements: 0,
            pushedPets: 0,
            pushedPetMeasurements: 0,
            deletedPets: 0,
            deletedPetMeasurements: 0
          };

      const remaining = this.getQueue().filter((item) => {
        const snap = sentItemSnapshots.get(item.id);
        if (!snap) return true;
        // Só remove se o item ainda for exatamente o mesmo snapshot enviado
        // (protege delete enfileirado enquanto um upsert do mesmo id estava em voo).
        return item.action !== snap.action || item.enqueuedAt !== snap.enqueuedAt;
      });
      this.saveQueue(remaining);
      this.saveConfig({
        ...this.getConfig(),
        lastError: undefined
      });

      return {
        pushedMeasurements: result.pushedMeasurements,
        pushedProfiles: result.pushedProfiles,
        pushedPreferences:
          typeof result.pushedPreferences === 'number'
            ? result.pushedPreferences
            : preferencesToPush.length,
        hasPushedPreferences,
        deletedMeasurements:
          typeof result.deletedMeasurements === 'number'
            ? result.deletedMeasurements
            : deletedMeasurementsToPush.length,
        pushedPets:
          typeof result.pushedPets === 'number' ? result.pushedPets : petsToPush.length,
        pushedPetMeasurements:
          typeof result.pushedPetMeasurements === 'number'
            ? result.pushedPetMeasurements
            : petMeasurementsToPush.length,
        deletedPets:
          typeof result.deletedPets === 'number' ? result.deletedPets : deletedPetsToPush.length,
        deletedPetMeasurements:
          typeof result.deletedPetMeasurements === 'number'
            ? result.deletedPetMeasurements
            : deletedPetMeasurementsToPush.length,
        pushedMeasurementIds,
        pushedProfileIds,
        deletedMeasurementIds,
        pushedPetIds,
        pushedPetMeasurementIds,
        deletedPetIds,
        deletedPetMeasurementIds,
        remainingQueue: remaining.length
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao enviar fila de sincronização.';
      this.markItemsFailed(readyItems, msg, nowMs);
      throw err instanceof Error ? err : new Error(msg);
    }
  }

  private markItemsFailed(failedItems: SyncQueueItem[], errorMessage: string, nowMs: number): void {
    const failedSnapshots = new Map(
      failedItems.map((i) => [i.id, { action: i.action, enqueuedAt: i.enqueuedAt }])
    );
    const updatedQueue = this.getQueue().map((item) => {
      const snap = failedSnapshots.get(item.id);
      if (!snap || item.action !== snap.action || item.enqueuedAt !== snap.enqueuedAt) {
        return item;
      }
      const attempts = item.attempts + 1;
      return {
        ...item,
        attempts,
        nextRetryAt: computeNextRetryIso(attempts, nowMs),
        lastError: errorMessage
      };
    });
    this.saveQueue(updatedQueue);
    this.saveConfig({
      ...this.getConfig(),
      lastError: errorMessage
    });
  }

  /**
   * Executa sincronização bidirecional completa (Push da fila + Pull + Backfill local).
   */
  async syncNow(
    options: { force?: boolean; onProfileConflict?: ProfileConflictResolver } = {}
  ): Promise<SyncRunResult> {
    if (this.inFlightSync) {
      return this.inFlightSync;
    }

    const runPromise = this.executeSyncNow(options);
    this.inFlightSync = runPromise;
    try {
      return await runPromise;
    } finally {
      this.inFlightSync = null;
    }
  }

  private async executeSyncNow(options: {
    force?: boolean;
    onProfileConflict?: ProfileConflictResolver;
  }): Promise<SyncRunResult> {
    const config = this.getConfig();
    const provider = this.getProvider(config);
    if (!provider.isConfigured(config)) {
      throw new Error('Sincronização com Google Sheets não configurada ou desativada.');
    }

    if (!isOnline()) {
      const offlineMsg = 'Dispositivo offline. As alterações continuarão na fila até a conexão retornar.';
      this.saveConfig({ ...config, lastError: offlineMsg });
      throw new Error(offlineMsg);
    }

    this.isSyncingFlag = true;
    this.notifyListeners();

    try {
      const force = options.force !== false;
      const queuedResult = await this.flushQueue({ force });
      let pushedMeasurements = queuedResult.pushedMeasurements;
      let pushedProfiles = queuedResult.pushedProfiles;
      let pushedPreferences = queuedResult.pushedPreferences;
      const deletedMeasurements = queuedResult.deletedMeasurements;
      let pushedPets = queuedResult.pushedPets;
      let pushedPetMeasurements = queuedResult.pushedPetMeasurements;
      const deletedPets = queuedResult.deletedPets;
      const deletedPetMeasurements = queuedResult.deletedPetMeasurements;

      const pulled = await provider.pull(this.getConfig());

      // 1. Resolução de perfis (substituição automática do DEFAULT_USER vs confirmação quando editado)
      const pendingProfileIds = new Set(
        this.getQueue()
          .filter((q) => q.entityType === 'profile')
          .map((q) => q.payloadId)
      );
      const localUsers = StorageService.getUsers();
      const activeLocalUser = StorageService.getActiveUser();
      const parsedRemoteProfiles: UserProfile[] = [];
      const remoteProfileIds = new Set<string>();

      for (const rawProfile of pulled.profiles) {
        const parsed = sheetRowToProfile(rawProfile);
        if (!parsed) continue;
        if (!remoteProfileIds.has(parsed.id)) {
          remoteProfileIds.add(parsed.id);
          parsedRemoteProfiles.push(parsed);
        }
      }

      const nonDefaultRemoteProfiles = parsedRemoteProfiles.filter((p) => !isDefaultProfile(p));
      const effectiveRemoteProfiles =
        nonDefaultRemoteProfiles.length > 0 ? nonDefaultRemoteProfiles : parsedRemoteProfiles;

      const conflictResolver = options.onProfileConflict ?? this.profileConflictResolver;
      const forcePushProfileIds = new Set<string>();
      const skipBackfillProfileIds = new Set<string>();
      let pulledProfilesCount = 0;

      const isOnlyUntouchedDefault =
        localUsers.length === 1 && isDefaultProfile(localUsers[0]);

      if (effectiveRemoteProfiles.length > 0) {
        if (isOnlyUntouchedDefault) {
          const primaryRemote = effectiveRemoteProfiles[0];
          const defaultId = localUsers[0].id;
          StorageService.saveUsers(effectiveRemoteProfiles);
          StorageService.setActiveUserId(primaryRemote.id);
          if (defaultId !== primaryRemote.id) {
            StorageService.reassignUserData(defaultId, primaryRemote.id);
          }
          pulledProfilesCount = effectiveRemoteProfiles.length;
        } else {
          const localUserIds = new Set(localUsers.map((u) => u.id));
          const sameIdRemote = effectiveRemoteProfiles.find((r) => r.id === activeLocalUser.id);
          const hasAnyLinkedProfile = localUsers.some((u) => remoteProfileIds.has(u.id));
          const matchingEqualRemote = effectiveRemoteProfiles.find((r) =>
            areProfilesEqual(r, activeLocalUser)
          );

          let hasConflict = false;
          let conflictRemoteProfile: UserProfile | undefined;

          if (sameIdRemote) {
            if (!areProfilesEqual(activeLocalUser, sameIdRemote)) {
              hasConflict = true;
              conflictRemoteProfile = sameIdRemote;
            }
          } else if (!hasAnyLinkedProfile && !matchingEqualRemote) {
            hasConflict = true;
            conflictRemoteProfile = effectiveRemoteProfiles[0];
          }

          if (hasConflict && conflictRemoteProfile && conflictResolver) {
            const decision = await conflictResolver({
              localProfile: activeLocalUser,
              remoteProfile: conflictRemoteProfile,
              remoteProfiles: effectiveRemoteProfiles
            });

            if (decision === 'cancel') {
              return {
                pushedMeasurements,
                pushedProfiles,
                pushedPreferences,
                deletedMeasurements,
                pulledMeasurements: 0,
                pulledProfiles: 0,
                pulledPreferences: 0,
                pushedPets,
                pushedPetMeasurements,
                deletedPets,
                deletedPetMeasurements,
                pulledPets: 0,
                pulledPetMeasurements: 0,
                skippedDuplicates: 0,
                remainingQueue: this.getQueue().length,
                syncedAt: new Date().toISOString(),
                cancelled: true
              };
            }

            if (decision === 'replace_with_remote') {
              const primaryRemote = conflictRemoteProfile;
              if (sameIdRemote) {
                const updatedLocal = localUsers.map((u) =>
                  u.id === activeLocalUser.id ? sameIdRemote : u
                );
                const extraRemotes = effectiveRemoteProfiles.filter(
                  (r) => !localUserIds.has(r.id) && !pendingProfileIds.has(r.id)
                );
                StorageService.saveUsers([...updatedLocal, ...extraRemotes]);
                StorageService.setActiveUserId(sameIdRemote.id);
                pulledProfilesCount = 1 + extraRemotes.length;
              } else {
                const remainingLocals = localUsers.filter((u) => u.id !== activeLocalUser.id);
                const nextUsers = [
                  ...remainingLocals,
                  ...effectiveRemoteProfiles.filter(
                    (r) => !remainingLocals.some((l) => l.id === r.id)
                  )
                ];
                StorageService.saveUsers(nextUsers);
                StorageService.setActiveUserId(primaryRemote.id);
                StorageService.reassignUserData(activeLocalUser.id, primaryRemote.id);
                skipBackfillProfileIds.add(activeLocalUser.id);
                pulledProfilesCount = effectiveRemoteProfiles.length;
              }
            } else if (decision === 'keep_local') {
              if (sameIdRemote) {
                forcePushProfileIds.add(activeLocalUser.id);
              }
            } else {
              const resolvedExtras: UserProfile[] = [];
              for (const remote of effectiveRemoteProfiles) {
                if (pendingProfileIds.has(remote.id)) continue;
                if (remote.id === activeLocalUser.id && !areProfilesEqual(activeLocalUser, remote)) {
                  resolvedExtras.push({
                    ...remote,
                    id: `${remote.id}-cloud-${Date.now()}`
                  });
                } else if (!localUserIds.has(remote.id)) {
                  resolvedExtras.push(remote);
                }
              }
              if (resolvedExtras.length > 0) {
                StorageService.saveUsers([...localUsers, ...resolvedExtras]);
                pulledProfilesCount = resolvedExtras.length;
              }
            }
          } else if (
            !sameIdRemote &&
            !hasAnyLinkedProfile &&
            matchingEqualRemote &&
            activeLocalUser.id === DEFAULT_USER_ID &&
            localUsers.length === 1
          ) {
            StorageService.saveUsers(effectiveRemoteProfiles);
            StorageService.setActiveUserId(matchingEqualRemote.id);
            StorageService.reassignUserData(activeLocalUser.id, matchingEqualRemote.id);
            pulledProfilesCount = effectiveRemoteProfiles.length;
          } else {
            const newProfiles = effectiveRemoteProfiles.filter(
              (p) => !localUserIds.has(p.id) && !pendingProfileIds.has(p.id)
            );
            if (newProfiles.length > 0) {
              StorageService.saveUsers([...localUsers, ...newProfiles]);
              pulledProfilesCount = newProfiles.length;
            }
          }
        }
      }

      // 2. Merge medições remotas com deduplicação por id e fallback (userId, timestamp)
      const updatedUsers = StorageService.getUsers();
      const activeUser = StorageService.getActiveUser();
      const localMeasurements = StorageService.getMeasurements();

      const localIdSet = new Set(localMeasurements.map((m) => m.id));
      const localUserTsSet = new Set(
        localMeasurements.map((m) => buildMeasurementUserTimestampKey(m.userId, m.timestamp))
      );

      // Evita ressuscitar medições cuja exclusão ainda esteja pendente na fila
      const pendingDeleteItems = this.getQueue().filter(
        (q) => q.entityType === 'measurement' && q.action === 'delete'
      );
      const pendingDeleteIds = new Set(pendingDeleteItems.map((q) => q.payloadId));
      const pendingDeleteUserTsKeys = new Set(
        pendingDeleteItems
          .filter((q) => q.userId && q.timestamp)
          .map((q) => buildMeasurementUserTimestampKey(q.userId as string, q.timestamp as string))
      );

      const remoteIdSet = new Set<string>();
      const remoteUserTsSet = new Set<string>();
      const newMeasurements: MeasurementRecord[] = [];
      let skippedDuplicates = 0;

      for (const rawRow of pulled.measurements) {
        const parsed = sheetRowToMeasurement(rawRow, updatedUsers, activeUser);
        if (!parsed) continue;

        const userTsKey = buildMeasurementUserTimestampKey(parsed.userId, parsed.timestamp);
        remoteIdSet.add(parsed.id);
        remoteUserTsSet.add(userTsKey);

        if (
          pendingDeleteIds.has(parsed.id) ||
          pendingDeleteUserTsKeys.has(userTsKey)
        ) {
          skippedDuplicates++;
          continue;
        }

        if (localIdSet.has(parsed.id) || localUserTsSet.has(userTsKey)) {
          skippedDuplicates++;
          continue;
        }

        localIdSet.add(parsed.id);
        localUserTsSet.add(userTsKey);
        newMeasurements.push(parsed);
      }

      if (newMeasurements.length > 0) {
        StorageService.mergeMeasurements(newMeasurements);
      }

      // 2.5. Aplicar preferências remotas (substitui preferências locais pelas da planilha)
      const parsedPreferences = sheetRowsToPreferences(pulled.preferences ?? []);
      const hasPendingPreferences = this.getQueue().some(
        (q) => q.entityType === 'preferences'
      );
      let pulledPreferences = 0;

      if (parsedPreferences.hasPreferences && !hasPendingPreferences) {
        if (Object.keys(parsedPreferences.settingsPatch).length > 0) {
          StorageService.saveSettings(parsedPreferences.settingsPatch);
        }
        if (
          parsedPreferences.sheetsIncludeMetrics !== undefined ||
          parsedPreferences.sheetsIncludePets !== undefined
        ) {
          saveSheetsUiPreferences({
            ...(parsedPreferences.sheetsIncludeMetrics !== undefined
              ? { includeMetrics: parsedPreferences.sheetsIncludeMetrics }
              : {}),
            ...(parsedPreferences.sheetsIncludePets !== undefined
              ? { includePets: parsedPreferences.sheetsIncludePets }
              : {})
          });
        }
        if (parsedPreferences.sheetsAutoSync !== undefined) {
          const latestCfg = this.getConfig();
          if (latestCfg.autoSync !== parsedPreferences.sheetsAutoSync) {
            this.saveConfig({
              ...latestCfg,
              autoSync: parsedPreferences.sheetsAutoSync
            });
          }
        }
        this.notifyPreferencesListeners(StorageService.getSettings());
        pulledPreferences = parsedPreferences.presentKeys.size;
      }

      // 2.6. Merge perfis de pets (sempre sincronizados, respeitando exclusões/edições pendentes)
      const currentQueueAfterPrefs = this.getQueue();
      const pendingPetUpsertIds = new Set(
        currentQueueAfterPrefs
          .filter((q) => q.entityType === 'pet' && q.action === 'upsert')
          .map((q) => q.payloadId)
      );
      const pendingPetDeleteIds = new Set(
        currentQueueAfterPrefs
          .filter((q) => q.entityType === 'pet' && q.action === 'delete')
          .map((q) => q.payloadId)
      );

      const localPets = PetStorageService.getPets();
      const localPetMap = new Map(localPets.map((p) => [p.id, p]));
      const remotePetIds = new Set<string>();
      const petsToMerge: PetProfile[] = [];
      let pulledPetsCount = 0;

      for (const rawPet of pulled.pets ?? []) {
        const parsed = sheetRowToPet(rawPet);
        if (!parsed) continue;
        if (remotePetIds.has(parsed.id)) continue;
        remotePetIds.add(parsed.id);

        if (pendingPetDeleteIds.has(parsed.id)) {
          continue;
        }

        const localPet = localPetMap.get(parsed.id);
        if (!localPet) {
          petsToMerge.push(parsed);
          pulledPetsCount++;
        } else if (!pendingPetUpsertIds.has(parsed.id) && !arePetsEqual(localPet, parsed)) {
          petsToMerge.push(parsed);
          pulledPetsCount++;
        }
      }

      if (petsToMerge.length > 0) {
        PetStorageService.mergePets(petsToMerge);
      }

      // 2.7. Merge pesagens de pets (quando includePets está ativo)
      const includePetsAfterPrefs = getSheetsUiPreferences().includePets;
      const localPetMeasurements = PetStorageService.getPetMeasurements();
      const localPetMeasIdSet = new Set(localPetMeasurements.map((m) => m.id));
      const localPetMeasKeySet = new Set(
        localPetMeasurements.map((m) => buildPetMeasurementTimestampKey(m.petId, m.timestamp))
      );

      const pendingPetMeasDeleteItems = currentQueueAfterPrefs.filter(
        (q) => q.entityType === 'pet_measurement' && q.action === 'delete'
      );
      const pendingPetMeasDeleteIds = new Set(pendingPetMeasDeleteItems.map((q) => q.payloadId));
      const pendingPetMeasDeleteKeys = new Set(
        pendingPetMeasDeleteItems
          .filter((q) => q.petId && q.timestamp)
          .map((q) => buildPetMeasurementTimestampKey(q.petId as string, q.timestamp as string))
      );

      const remotePetMeasIdSet = new Set<string>();
      const remotePetMeasKeySet = new Set<string>();
      const newPetMeasurements: PetWeightRecord[] = [];

      if (includePetsAfterPrefs) {
        for (const rawRow of pulled.petMeasurements ?? []) {
          const parsed = sheetRowToPetMeasurement(rawRow);
          if (!parsed) continue;

          const petTsKey = buildPetMeasurementTimestampKey(parsed.petId, parsed.timestamp);
          remotePetMeasIdSet.add(parsed.id);
          remotePetMeasKeySet.add(petTsKey);

          if (
            pendingPetDeleteIds.has(parsed.petId) ||
            pendingPetMeasDeleteIds.has(parsed.id) ||
            pendingPetMeasDeleteKeys.has(petTsKey)
          ) {
            skippedDuplicates++;
            continue;
          }

          if (localPetMeasIdSet.has(parsed.id) || localPetMeasKeySet.has(petTsKey)) {
            skippedDuplicates++;
            continue;
          }

          localPetMeasIdSet.add(parsed.id);
          localPetMeasKeySet.add(petTsKey);
          newPetMeasurements.push(parsed);
        }

        if (newPetMeasurements.length > 0) {
          PetStorageService.mergePetMeasurements(newPetMeasurements);
        }
      }

      // 3. Backfill: envia registros locais estabilizados, pets e preferências que ainda não estão na planilha
      const justPushedMeasurementIds = new Set(queuedResult.pushedMeasurementIds);
      const justPushedProfileIds = new Set(queuedResult.pushedProfileIds);
      const justPushedPetIds = new Set(queuedResult.pushedPetIds);
      const justPushedPetMeasurementIds = new Set(queuedResult.pushedPetMeasurementIds);

      const missingMeasurements = localMeasurements
        .filter((m) => m.isStabilized && !justPushedMeasurementIds.has(m.id))
        .filter(
          (m) =>
            !remoteIdSet.has(m.id) &&
            !remoteUserTsSet.has(buildMeasurementUserTimestampKey(m.userId, m.timestamp))
        )
        .map(measurementToSheetRow);

      const missingProfiles = updatedUsers
        .filter((u) => !isDefaultProfile(u))
        .filter((u) => !skipBackfillProfileIds.has(u.id))
        .filter(
          (u) =>
            (!remoteProfileIds.has(u.id) && !justPushedProfileIds.has(u.id)) ||
            forcePushProfileIds.has(u.id)
        )
        .map(profileToSheetRow);

      const missingPets = PetStorageService.getPets()
        .filter((p) => !remotePetIds.has(p.id) && !justPushedPetIds.has(p.id))
        .map(petToSheetRow);

      const missingPetMeasurements = includePetsAfterPrefs
        ? localPetMeasurements
            .filter((m) => !justPushedPetMeasurementIds.has(m.id))
            .filter(
              (m) =>
                !remotePetMeasIdSet.has(m.id) &&
                !remotePetMeasKeySet.has(buildPetMeasurementTimestampKey(m.petId, m.timestamp))
            )
            .map(petMeasurementToSheetRow)
        : [];

      const currentSettings = StorageService.getSettings();
      const currentSheetsUi = getSheetsUiPreferences();
      const currentConfig = this.getConfig();
      const missingPreferences = queuedResult.hasPushedPreferences
        ? []
        : preferencesToSheetRows(currentSettings, {
            autoSync: currentConfig.autoSync,
            includeMetrics: currentSheetsUi.includeMetrics,
            includePets: currentSheetsUi.includePets
          }).filter((row) => row.key && !parsedPreferences.presentKeys.has(row.key));

      if (
        missingMeasurements.length > 0 ||
        missingProfiles.length > 0 ||
        missingPreferences.length > 0 ||
        missingPets.length > 0 ||
        missingPetMeasurements.length > 0
      ) {
        const backfillRes = await provider.push(this.getConfig(), {
          measurements: missingMeasurements,
          profiles: missingProfiles,
          ...(missingPreferences.length > 0 ? { preferences: missingPreferences } : {}),
          ...(missingPets.length > 0 ? { pets: missingPets } : {}),
          ...(missingPetMeasurements.length > 0
            ? { petMeasurements: missingPetMeasurements }
            : {})
        });
        pushedMeasurements += backfillRes.pushedMeasurements;
        pushedProfiles += backfillRes.pushedProfiles;
        if (missingPreferences.length > 0) {
          pushedPreferences +=
            typeof backfillRes.pushedPreferences === 'number'
              ? backfillRes.pushedPreferences
              : missingPreferences.length;
        }
        if (missingPets.length > 0) {
          pushedPets +=
            typeof backfillRes.pushedPets === 'number'
              ? backfillRes.pushedPets
              : missingPets.length;
        }
        if (missingPetMeasurements.length > 0) {
          pushedPetMeasurements +=
            typeof backfillRes.pushedPetMeasurements === 'number'
              ? backfillRes.pushedPetMeasurements
              : missingPetMeasurements.length;
        }
      }

      const syncedAt = new Date().toISOString();
      this.saveConfig({
        ...this.getConfig(),
        lastSyncAt: syncedAt,
        lastError: undefined
      });

      return {
        pushedMeasurements,
        pushedProfiles,
        pushedPreferences,
        deletedMeasurements,
        pulledMeasurements: newMeasurements.length,
        pulledProfiles: pulledProfilesCount,
        pulledPreferences,
        pushedPets,
        pushedPetMeasurements,
        deletedPets,
        deletedPetMeasurements,
        pulledPets: pulledPetsCount,
        pulledPetMeasurements: newPetMeasurements.length,
        skippedDuplicates,
        remainingQueue: this.getQueue().length,
        syncedAt
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Falha na sincronização com Google Sheets.';
      this.saveConfig({
        ...this.getConfig(),
        lastError: msg
      });
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      this.isSyncingFlag = false;
      this.notifyListeners();
    }
  }

  private async flushIfAutoSyncEnabled(): Promise<void> {
    const config = this.getConfig();
    if (!this.getProvider(config).isConfigured(config) || !config.autoSync) return;
    try {
      await this.flushQueue({ force: false });
      this.saveConfig({
        ...this.getConfig(),
        lastSyncAt: new Date().toISOString(),
        lastError: undefined
      });
    } catch {
      // Erro já registrado na fila/config com backoff para retry automático.
    }
  }

  /**
   * Dispara sincronização em segundo plano para medições estabilizadas sem bloquear a UI.
   */
  async enqueueAndSyncMeasurement(record: MeasurementRecord): Promise<void> {
    if (!this.enqueueMeasurement(record)) return;
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncMeasurementDeletion(
    record: Pick<MeasurementRecord, 'id'> & Partial<Pick<MeasurementRecord, 'userId' | 'timestamp'>>
  ): Promise<void> {
    if (!this.enqueueMeasurementDeletion(record)) return;
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncProfile(profile: UserProfile): Promise<void> {
    this.enqueueProfile(profile);
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncPreferences(): Promise<void> {
    const config = this.getConfig();
    const isLinked =
      config.enabled &&
      (this.getProvider(config).isConfigured(config) ||
        (config.provider === 'google_oauth' && Boolean(config.spreadsheetId?.trim())));
    if (!isLinked) return;

    this.enqueuePreferences();
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncPet(pet: PetProfile): Promise<void> {
    if (!this.enqueuePet(pet)) return;
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncPetDeletion(
    petId: string,
    affectedMeasurements?: PetWeightRecord[]
  ): Promise<void> {
    if (!this.enqueuePetDeletion(petId, affectedMeasurements)) return;
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncPetMeasurement(record: PetWeightRecord): Promise<void> {
    if (!this.enqueuePetMeasurement(record)) return;
    await this.flushIfAutoSyncEnabled();
  }

  async enqueueAndSyncPetMeasurementDeletion(
    record: Pick<PetWeightRecord, 'id'> & Partial<Pick<PetWeightRecord, 'petId' | 'timestamp'>>
  ): Promise<void> {
    if (!this.enqueuePetMeasurementDeletion(record)) return;
    await this.flushIfAutoSyncEnabled();
  }

  initAutoSyncListeners(onSyncComplete?: () => void): () => void {
    if (typeof window === 'undefined') return () => {};

    const handleOnline = () => {
      const config = this.getConfig();
      if (!this.getProvider(config).isConfigured(config) || !config.autoSync) return;
      if (this.getQueue().length === 0) return;

      void this.flushQueue({ force: true })
        .then(() => {
          this.saveConfig({
            ...this.getConfig(),
            lastSyncAt: new Date().toISOString(),
            lastError: undefined
          });
          onSyncComplete?.();
        })
        .catch(() => {
          // Mantém itens na fila com próximo retry agendado.
        });
    };

    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('online', handleOnline);
    };
  }
}

export const sheetsSyncService = new SheetsSyncService();
