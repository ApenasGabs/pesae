import { describe, it, expect } from 'vitest';
import {
  buildPetChartGeometry,
  buildPetTrendSeries,
  computePetTrendSummary,
  filterPetRecordsByPeriod,
  formatPetRecordDateTime,
  getPetPeriodHeading
} from '../petMetrics';
import { PetWeightRecord } from '../../types';

const refDate = new Date('2027-01-02T12:00:00.000Z');

const sampleRecords: PetWeightRecord[] = [
  {
    id: 'r-today',
    petId: 'pet-thor',
    timestamp: '2027-01-02T08:14:00.000Z',
    petWeightKg: 24.6,
    combinedWeightKg: 91.2,
    ownerWeightKg: 66.6,
    source: 'ble'
  },
  {
    id: 'r-15d',
    petId: 'pet-thor',
    timestamp: '2026-12-18T09:05:00.000Z',
    petWeightKg: 24.8,
    combinedWeightKg: 0,
    ownerWeightKg: 0,
    source: 'manual'
  },
  {
    id: 'r-45d',
    petId: 'pet-thor',
    timestamp: '2026-11-15T10:00:00.000Z',
    petWeightKg: 25.0,
    combinedWeightKg: 91.6,
    ownerWeightKg: 66.6,
    source: 'ble'
  },
  {
    id: 'r-200d',
    petId: 'pet-thor',
    timestamp: '2026-06-10T10:00:00.000Z',
    petWeightKg: 23.9,
    combinedWeightKg: 90.5,
    ownerWeightKg: 66.6,
    source: 'ble'
  }
];

describe('petMetrics', () => {
  it('filtra pesagens por período padrão e intervalo customizado (incluindo datas invertidas)', () => {
    expect(filterPetRecordsByPeriod(sampleRecords, '7d', refDate).map((r) => r.id)).toEqual([
      'r-today'
    ]);
    expect(filterPetRecordsByPeriod(sampleRecords, '30d', refDate).map((r) => r.id)).toEqual([
      'r-today',
      'r-15d'
    ]);
    expect(filterPetRecordsByPeriod(sampleRecords, '90d', refDate).map((r) => r.id)).toEqual([
      'r-today',
      'r-15d',
      'r-45d'
    ]);
    expect(filterPetRecordsByPeriod(sampleRecords, 'all', refDate)).toHaveLength(4);

    const custom = filterPetRecordsByPeriod(sampleRecords, 'custom', refDate, {
      startDate: '2026-12-31',
      endDate: '2026-11-01'
    });
    expect(custom.map((r) => r.id)).toEqual(['r-15d', 'r-45d']);
  });

  it('constrói série cronológica convertida para a unidade configurada e calcula resumo', () => {
    const kgPoints = buildPetTrendSeries(sampleRecords, '90d', refDate, 'kg');
    expect(kgPoints.map((p) => p.id)).toEqual(['r-45d', 'r-15d', 'r-today']);
    expect(kgPoints[2].shortDate).toBe('Hoje');
    expect(kgPoints.map((p) => p.value)).toEqual([25.0, 24.8, 24.6]);

    const summary = computePetTrendSummary(kgPoints);
    expect(summary).toEqual({
      latestValue: 24.6,
      deltaValue: -0.4,
      minValue: 24.6,
      maxValue: 25.0
    });

    const lbPoints = buildPetTrendSeries(sampleRecords, '90d', refDate, 'lb');
    expect(lbPoints[2].value).toBeCloseTo(54.2, 1);

    const singleSummary = computePetTrendSummary([kgPoints[0]]);
    expect(singleSummary.deltaValue).toBeNull();
  });

  it('calcula geometria SVG incluindo targetY dentro da área do gráfico', () => {
    const geom = buildPetChartGeometry([25.0, 24.8, 24.6], 24.0, 520, 210, 24);
    expect(geom.points).toHaveLength(3);
    expect(geom.linePath).toContain('M ');
    expect(geom.areaPath).toContain(' Z');
    expect(geom.targetY).toBe(186);

    const noTarget = buildPetChartGeometry([25.0, 24.6], null, 520, 210, 24);
    expect(noTarget.targetY).toBeNull();
  });

  it('formata datas de histórico e títulos de período', () => {
    expect(formatPetRecordDateTime('2027-01-02T08:14:00.000Z', refDate)).toMatch(/^Hoje, \d{2}:\d{2}$/);
    expect(formatPetRecordDateTime('2027-01-01T08:14:00.000Z', refDate)).toMatch(/^Ontem, \d{2}:\d{2}$/);
    expect(getPetPeriodHeading('7d')).toBe('Últimos 7 dias');
    expect(getPetPeriodHeading('custom')).toBe('Período personalizado');
  });
});
