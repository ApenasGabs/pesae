/**
 * Schema compartilhado entre o app web/Capacitor e a Cloudflare Pages Function.
 * Mantém zero dependências de DOM, React ou localStorage.
 */
export const OKOK_CSV_HEADERS = [
  'date',
  'time',
  'weight_kg',
  'bmi',
  'fat_percentage',
  'fat_mass_kg',
  'obesity_percentage',
  'muscle_percentage',
  'muscle_kg',
  'skeletal_muscle_percentage',
  'skeletal_muscle_kg',
  'protein_percentage',
  'water_percentage',
  'water_liters',
  'bmr_kcal',
  'bone_kg',
  'metabolic_age',
  'lean_body_mass_kg',
  'age',
  'height_cm',
  'target_weight_kg',
  'weight_goal_delta_kg',
  'visceral_fat',
  'impedance_ohms'
] as const;

export const MEDICOES_SHEET_HEADERS = [
  'id',
  'user_id',
  'timestamp',
  ...OKOK_CSV_HEADERS,
  'notes'
] as const;

export const PERFIL_SHEET_HEADERS = [
  'id',
  'name',
  'gender',
  'height_cm',
  'birth_date',
  'activity_level',
  'target_weight_kg',
  'created_at',
  'avatar_color',
  'avatar_emoji'
] as const;

export const HABITOS_SHEET_HEADERS = [
  'id',
  'user_id',
  'habit_type',
  'recorded_at',
  'value',
  'unit',
  'notes',
  'metadata_json'
] as const;

export const PREFERENCIAS_SHEET_HEADERS = [
  'key',
  'value',
  'updated_at'
] as const;

export const PETS_SHEET_HEADERS = [
  'id',
  'name',
  'species',
  'breed',
  'birth_date',
  'target_weight_kg',
  'avatar_emoji',
  'notes',
  'reminder_json',
  'created_at'
] as const;

export const PESAGENS_PETS_SHEET_HEADERS = [
  'id',
  'pet_id',
  'timestamp',
  'pet_weight_kg',
  'combined_weight_kg',
  'owner_weight_kg',
  'source',
  'notes'
] as const;

export const SHEET_SCHEMA_MAP = {
  Medicoes: MEDICOES_SHEET_HEADERS,
  Perfil: PERFIL_SHEET_HEADERS,
  Habitos: HABITOS_SHEET_HEADERS,
  Preferencias: PREFERENCIAS_SHEET_HEADERS,
  Pets: PETS_SHEET_HEADERS,
  PesagensPets: PESAGENS_PETS_SHEET_HEADERS
} as const;

export type SheetTabName = keyof typeof SHEET_SCHEMA_MAP;
