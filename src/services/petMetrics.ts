import { ChartPeriod, PetWeightRecord, WeightUnit } from '../types';
import {
  buildSparklineGeometry,
  CustomDateRange,
  getChartPeriodHeading,
  parseDateBoundaryMs,
  SparklineGeometry,
  TrendPeriodKey
} from './dashboardMetrics';
import { convertWeightFromKg } from './units';

export interface PetTrendPoint {
  id: string;
  timestamp: string;
  ms: number;
  value: number;
  petWeightKg: number;
  shortDate: string;
}

export interface PetTrendSummary {
  latestValue: number | null;
  deltaValue: number | null;
  minValue: number | null;
  maxValue: number | null;
}

export interface PetChartGeometry extends SparklineGeometry {
  targetY: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

const PERIOD_DAYS: Record<Exclude<TrendPeriodKey, 'all' | 'custom'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
  '1y': 365
};

const isSameLocalDay = (a: Date, b: Date): boolean =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

const resolvePeriodBounds = (
  period: TrendPeriodKey,
  referenceDate: Date,
  customRange?: CustomDateRange
): { minMs: number; maxMs: number } => {
  const refMs = referenceDate.getTime();
  let minMs = -Infinity;
  let maxMs = refMs + DAY_MS;

  if (period === 'custom') {
    const startMs = parseDateBoundaryMs(customRange?.startDate, false);
    const endMs = parseDateBoundaryMs(customRange?.endDate, true);
    if (startMs !== null && endMs !== null && startMs > endMs) {
      minMs = parseDateBoundaryMs(customRange?.endDate, false) ?? endMs;
      maxMs = parseDateBoundaryMs(customRange?.startDate, true) ?? startMs;
    } else {
      if (startMs !== null) minMs = startMs;
      if (endMs !== null) maxMs = endMs;
    }
  } else if (period !== 'all') {
    minMs = refMs - PERIOD_DAYS[period] * DAY_MS;
  }

  return { minMs, maxMs };
};

export const formatPetShortDate = (
  date: Date,
  referenceDate: Date = new Date()
): string => {
  if (isSameLocalDay(date, referenceDate)) {
    return 'Hoje';
  }
  return date
    .toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
    .replace('.', '');
};

export const formatPetRecordDateTime = (
  iso: string,
  referenceDate: Date = new Date()
): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const timeStr = date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit'
  });

  const startOfToday = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  ).getTime();
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  ).getTime();
  const diffDays = Math.round((startOfToday - startOfDate) / DAY_MS);

  if (diffDays === 0) return `Hoje, ${timeStr}`;
  if (diffDays === 1) return `Ontem, ${timeStr}`;

  const datePart = date
    .toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
    .replace('.', '');
  return `${datePart}, ${timeStr}`;
};

export const getPetPeriodHeading = (period: TrendPeriodKey): string => {
  if (period === '7d') return 'Últimos 7 dias';
  if (period === 'custom') return 'Período personalizado';
  return getChartPeriodHeading(period as ChartPeriod);
};

export const filterPetRecordsByPeriod = (
  records: PetWeightRecord[],
  period: TrendPeriodKey,
  referenceDate: Date = new Date(),
  customRange?: CustomDateRange
): PetWeightRecord[] => {
  const { minMs, maxMs } = resolvePeriodBounds(period, referenceDate, customRange);
  return records
    .map((record) => ({ record, ms: Date.parse(record.timestamp) }))
    .filter(({ ms }) => Number.isFinite(ms) && ms >= minMs && ms <= maxMs)
    .sort((a, b) => b.ms - a.ms)
    .map(({ record }) => record);
};

export const buildPetTrendSeries = (
  records: PetWeightRecord[],
  period: TrendPeriodKey,
  referenceDate: Date = new Date(),
  weightUnit: WeightUnit = 'kg',
  customRange?: CustomDateRange
): PetTrendPoint[] => {
  const { minMs, maxMs } = resolvePeriodBounds(period, referenceDate, customRange);

  return records
    .map((record) => ({ record, ms: Date.parse(record.timestamp) }))
    .filter(({ ms }) => Number.isFinite(ms) && ms >= minMs && ms <= maxMs)
    .sort((a, b) => a.ms - b.ms)
    .map(({ record, ms }) => {
      const dateObj = new Date(ms);
      return {
        id: record.id,
        timestamp: record.timestamp,
        ms,
        value: Number(convertWeightFromKg(record.petWeightKg, weightUnit).toFixed(1)),
        petWeightKg: Number(record.petWeightKg.toFixed(2)),
        shortDate: formatPetShortDate(dateObj, referenceDate)
      };
    });
};

export const computePetTrendSummary = (points: PetTrendPoint[]): PetTrendSummary => {
  if (points.length === 0) {
    return {
      latestValue: null,
      deltaValue: null,
      minValue: null,
      maxValue: null
    };
  }

  const values = points.map((p) => p.value);
  const latestValue = values[values.length - 1];
  const deltaValue =
    points.length >= 2 ? Number((latestValue - values[0]).toFixed(1)) : null;

  return {
    latestValue,
    deltaValue,
    minValue: Math.min(...values),
    maxValue: Math.max(...values)
  };
};

export const buildPetChartGeometry = (
  values: number[],
  targetValue: number | null,
  width: number,
  height: number,
  padding = 24
): PetChartGeometry => {
  if (values.length === 0) {
    return { linePath: '', areaPath: '', points: [], targetY: null };
  }

  if (targetValue === null || !Number.isFinite(targetValue)) {
    return {
      ...buildSparklineGeometry(values, width, height, padding),
      targetY: null
    };
  }

  const innerW = Math.max(1, width - padding * 2);
  const innerH = Math.max(1, height - padding * 2);
  const min = Math.min(...values, targetValue);
  const max = Math.max(...values, targetValue);
  const range = max - min;

  const toY = (val: number): number => {
    const norm = range === 0 ? 0.5 : (val - min) / range;
    return Number((padding + innerH - norm * innerH).toFixed(2));
  };

  const points = values.map((val, index) => {
    const x =
      values.length === 1
        ? padding + innerW / 2
        : padding + (index / (values.length - 1)) * innerW;
    return {
      x: Number(x.toFixed(2)),
      y: toY(val)
    };
  });

  const linePath = points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');

  const baselineY = Number((height - padding).toFixed(2));
  const areaPath =
    points.length > 1
      ? `${linePath} L ${points[points.length - 1].x} ${baselineY} L ${points[0].x} ${baselineY} Z`
      : '';

  return {
    linePath,
    areaPath,
    points,
    targetY: toY(targetValue)
  };
};
