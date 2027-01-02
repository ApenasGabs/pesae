export type Gender = 'male' | 'female';

export type ActivityLevel = 'sedentary' | 'moderate' | 'active' | 'athlete';

export type WeightUnit = 'kg' | 'lb' | 'st';

export type HeightUnit = 'cm' | 'ft';

export type ThemeMode = 'light' | 'dark' | 'system';

export type ChartPeriod = '30d' | '90d' | '1y' | 'all';

export interface ReminderPreferences {
  weighInEnabled: boolean;
  weighInTime: string; // HH:mm
  hydrationEnabled: boolean;
  hydrationIntervalHours: number;
  hydrationStartTime: string; // HH:mm
  hydrationEndTime: string; // HH:mm
}

export interface UserProfile {
  id: string;
  name: string;
  gender: Gender;
  heightCm: number;
  birthDate: string; // YYYY-MM-DD
  activityLevel: ActivityLevel;
  targetWeightKg?: number;
  avatarColor?: string;
  avatarEmoji?: string;
  createdAt: string;
}

export type HealthRating = 'low' | 'healthy' | 'moderate' | 'high' | 'very_high';

export interface MetricDetail {
  value: number;
  unit: string;
  label: string;
  rating: HealthRating;
  ratingLabel: string;
  minHealthy?: number;
  maxHealthy?: number;
}

export type BodyTypeId =
  | 'athlete'
  | 'muscular_obesity'
  | 'obesity'
  | 'muscular'
  | 'healthy'
  | 'slightly_overweight'
  | 'lean_muscular'
  | 'thin'
  | 'hidden_obesity'
  | 'skeletal_thin'
  | 'slightly_underweight';

export interface BodyTypeAssessment {
  id: BodyTypeId;
  label: string;
  description: string;
  bmiCategory: 'low' | 'normal' | 'high';
  fatCategory: 'low' | 'normal' | 'high';
}

export interface WeightControlAdvice {
  idealWeightKg: number;
  weightDeltaKg: number;
  muscleDeltaKg: number;
  fatDeltaKg: number;
  summary: string;
}

export interface ProfileSnapshot {
  age: number;
  heightCm: number;
  gender: Gender;
  targetWeightKg?: number;
}

export interface BodyMetrics {
  weightKg: number;
  impedanceOhms?: number;
  idealWeightKg?: number;
  targetWeightKg?: number;
  weightGoalDeltaKg?: number;
  bmi: MetricDetail;
  bodyFatPercentage: MetricDetail;
  fatMassKg: MetricDetail;
  leanBodyMassKg: MetricDetail;
  muscleMassKg: MetricDetail;
  musclePercentage?: MetricDetail;
  skeletalMusclePercentage?: MetricDetail;
  skeletalMuscleMassKg?: MetricDetail;
  waterPercentage: MetricDetail;
  waterLiters: MetricDetail;
  visceralFat: MetricDetail;
  boneMassKg: MetricDetail;
  bmrKcal: MetricDetail;
  metabolicAge: MetricDetail;
  proteinPercentage: MetricDetail;
  obesityPercentage?: MetricDetail;
  bodyType?: BodyTypeAssessment;
  weightControlAdvice?: WeightControlAdvice;
}

export type CompleteBodyMetrics = BodyMetrics &
  Required<
    Pick<
      BodyMetrics,
      | 'idealWeightKg'
      | 'obesityPercentage'
      | 'musclePercentage'
      | 'skeletalMusclePercentage'
      | 'skeletalMuscleMassKg'
      | 'bodyType'
      | 'weightControlAdvice'
    >
  >;

export interface MeasurementRecord {
  id: string;
  userId: string;
  timestamp: string; // ISO string
  metrics: BodyMetrics;
  isStabilized: boolean;
  notes?: string;
  hasPhoto?: boolean;
  profileSnapshot?: ProfileSnapshot;
}

export type BluetoothStatus = 
  | 'unsupported'
  | 'disconnected'
  | 'scanning'
  | 'connecting'
  | 'connected'
  | 'measuring'
  | 'stabilized'
  | 'error';

export interface BluetoothReading {
  weightKg: number;
  impedanceOhms?: number;
  isStabilized: boolean;
  rawBytes?: string;
  unit?: 'kg' | 'lbs';
  deviceName?: string;
  protocol?: string;
}

export interface BleDiagnosticPacket {
  id: string;
  timestamp: string;
  deviceName: string;
  rssi?: number;
  companyIdHex?: string;
  serviceUuid?: string;
  rawHex: string;
  decodedWeightKg?: number;
  matchedProtocol?: string;
}

export interface AppSettings {
  privacyMode: boolean;
  weightUnit: WeightUnit;
  heightUnit: HeightUnit;
  themeMode: ThemeMode;
  glassEnabled: boolean;
  glassOpacity: number | null;
  defaultChartPeriod: ChartPeriod;
  reminders: ReminderPreferences;
}

export type HabitModuleId = 'water' | 'measurements' | 'fasting' | 'calories';

export type BodyMeasurementField =
  | 'waist_cm'
  | 'hip_cm'
  | 'neck_cm'
  | 'arm_cm'
  | 'thigh_cm';

export type HabitLogType = 'water_ml' | BodyMeasurementField | 'calories_kcal';

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

export interface HabitLogEntry {
  id: string;
  userId: string;
  type: HabitLogType;
  value: number;
  timestamp: string; // ISO string
  mealType?: MealType;
  note?: string;
}

export type FastingPlanId = '16:8' | '14:10' | '18:6' | 'custom';

export interface FastingSession {
  id: string;
  userId: string;
  planId: FastingPlanId;
  targetHours: number;
  startTime: string; // ISO string
  endTime?: string; // ISO string
  status: 'active' | 'completed';
}

export type SyncProviderId = 'service_account' | 'apps_script' | 'google_oauth';

export type SyncStatusKind =
  | 'unconfigured'
  | 'idle'
  | 'syncing'
  | 'synced'
  | 'pending'
  | 'error';

export interface SyncConfig {
  provider: SyncProviderId;
  enabled: boolean;
  webAppUrl: string;
  secretToken?: string;
  spreadsheetUrl?: string;
  spreadsheetId?: string;
  autoSync: boolean;
  lastSyncAt?: string;
  lastError?: string;
}

export interface SyncQueueItem {
  id: string;
  entityType: 'measurement' | 'profile' | 'preferences' | 'pet' | 'pet_measurement';
  action: 'upsert' | 'delete';
  payloadId: string;
  userId?: string;
  petId?: string;
  timestamp?: string;
  enqueuedAt: string;
  attempts: number;
  nextRetryAt: string;
  lastError?: string;
}

export interface SyncStatus {
  kind: SyncStatusKind;
  pendingCount: number;
  lastSyncAt?: string;
  lastError?: string;
}

export interface SyncConnectionResult {
  ok: boolean;
  message: string;
  sheetNames?: string[];
  templateVersion?: string;
}

export interface RemoteSheetMeasurementRow {
  id?: string;
  user_id?: string;
  timestamp?: string;
  date?: string | number;
  time?: string | number;
  weight_kg?: string | number;
  bmi?: string | number;
  fat_percentage?: string | number;
  fat_mass_kg?: string | number;
  obesity_percentage?: string | number;
  muscle_percentage?: string | number;
  muscle_kg?: string | number;
  skeletal_muscle_percentage?: string | number;
  skeletal_muscle_kg?: string | number;
  protein_percentage?: string | number;
  water_percentage?: string | number;
  water_liters?: string | number;
  bmr_kcal?: string | number;
  bone_kg?: string | number;
  metabolic_age?: string | number;
  lean_body_mass_kg?: string | number;
  age?: string | number;
  height_cm?: string | number;
  target_weight_kg?: string | number;
  weight_goal_delta_kg?: string | number;
  visceral_fat?: string | number;
  impedance_ohms?: string | number;
  notes?: string;
}

export interface RemoteSheetProfileRow {
  id?: string;
  name?: string;
  gender?: string;
  height_cm?: string | number;
  birth_date?: string;
  activity_level?: string;
  target_weight_kg?: string | number;
  created_at?: string;
  avatar_color?: string;
  avatar_emoji?: string;
}

export type ProfileConflictDecision =
  | 'replace_with_remote'
  | 'keep_local'
  | 'keep_both'
  | 'cancel';

export interface ProfileConflictContext {
  localProfile: UserProfile;
  remoteProfile: UserProfile;
  remoteProfiles: UserProfile[];
}

export type ProfileConflictResolver = (
  context: ProfileConflictContext
) => Promise<ProfileConflictDecision> | ProfileConflictDecision;

export interface RemoteSheetPreferenceRow {
  key?: string;
  value?: string | number | boolean | null;
  updated_at?: string;
}

export interface RemoteSheetMeasurementDeleteRef {
  id: string;
  user_id?: string;
  timestamp?: string;
}

export interface RemoteSheetPetRow {
  id?: string;
  name?: string;
  species?: string;
  breed?: string;
  birth_date?: string;
  target_weight_kg?: string | number;
  avatar_emoji?: string;
  notes?: string;
  reminder_json?: string;
  created_at?: string;
}

export interface RemoteSheetPetMeasurementRow {
  id?: string;
  pet_id?: string;
  timestamp?: string;
  pet_weight_kg?: string | number;
  combined_weight_kg?: string | number;
  owner_weight_kg?: string | number;
  source?: string;
  notes?: string;
}

export interface RemoteSheetPetDeleteRef {
  id: string;
}

export interface RemoteSheetPetMeasurementDeleteRef {
  id: string;
  pet_id?: string;
  timestamp?: string;
}

export interface SyncPushPayload {
  measurements: RemoteSheetMeasurementRow[];
  profiles: RemoteSheetProfileRow[];
  preferences?: RemoteSheetPreferenceRow[];
  deletedMeasurements?: RemoteSheetMeasurementDeleteRef[];
  pets?: RemoteSheetPetRow[];
  petMeasurements?: RemoteSheetPetMeasurementRow[];
  deletedPets?: RemoteSheetPetDeleteRef[];
  deletedPetMeasurements?: RemoteSheetPetMeasurementDeleteRef[];
}

export interface SyncPushResult {
  pushedMeasurements: number;
  pushedProfiles: number;
  pushedPreferences?: number;
  deletedMeasurements?: number;
  pushedPets?: number;
  pushedPetMeasurements?: number;
  deletedPets?: number;
  deletedPetMeasurements?: number;
}

export interface SyncPullResult {
  measurements: RemoteSheetMeasurementRow[];
  profiles: RemoteSheetProfileRow[];
  preferences?: RemoteSheetPreferenceRow[];
  pets?: RemoteSheetPetRow[];
  petMeasurements?: RemoteSheetPetMeasurementRow[];
}

export interface SyncRunResult {
  pushedMeasurements: number;
  pushedProfiles: number;
  pushedPreferences: number;
  deletedMeasurements: number;
  pulledMeasurements: number;
  pulledProfiles: number;
  pulledPreferences: number;
  pushedPets: number;
  pushedPetMeasurements: number;
  deletedPets: number;
  deletedPetMeasurements: number;
  pulledPets: number;
  pulledPetMeasurements: number;
  skippedDuplicates: number;
  remainingQueue: number;
  syncedAt: string;
  cancelled?: boolean;
}

export interface SyncProvider {
  readonly id: SyncProviderId;
  readonly name: string;
  isConfigured(config: SyncConfig): boolean;
  testConnection(config: SyncConfig): Promise<SyncConnectionResult>;
  push(config: SyncConfig, payload: SyncPushPayload): Promise<SyncPushResult>;
  pull(config: SyncConfig): Promise<SyncPullResult>;
}

export type PetSpecies = 'dog' | 'cat' | 'other';

export type PetReminderFrequency = 'weekly' | 'biweekly' | 'monthly' | 'custom';

export interface PetReminderConfig {
  enabled: boolean;
  frequency: PetReminderFrequency;
  intervalDays?: number;
  dayOfWeek?: number; // 0 (Dom) - 6 (Sáb)
  dayOfMonth?: number; // 1 - 28
  time: string; // HH:mm
  note?: string;
}

export interface PetProfile {
  id: string;
  name: string;
  species: PetSpecies;
  breed?: string;
  birthDate?: string; // YYYY-MM-DD
  targetWeightKg?: number;
  avatarEmoji?: string;
  notes?: string;
  reminder: PetReminderConfig;
  createdAt: string;
}

export interface PetWeightRecord {
  id: string;
  petId: string;
  timestamp: string; // ISO string
  petWeightKg: number;
  combinedWeightKg: number;
  ownerWeightKg: number;
  source: 'ble' | 'manual';
  notes?: string;
}
