import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, PawPrint, Trash2, X } from 'lucide-react';
import { ChartPeriod, PetProfile, PetWeightRecord, WeightUnit } from '../types';
import { PET_SPECIES_LABELS } from '../services/petStorage';
import { convertWeightFromKg, formatWeightPtBr } from '../services/units';
import {
  buildSparklineGeometry,
  TrendPeriodKey
} from '../services/dashboardMetrics';
import {
  buildPetChartGeometry,
  buildPetTrendSeries,
  computePetTrendSummary,
  filterPetRecordsByPeriod,
  formatPetRecordDateTime,
  getPetPeriodHeading
} from '../services/petMetrics';
import { useEscapeKey } from '../hooks/useEscapeKey';

interface PetDetailModalProps {
  isOpen: boolean;
  pet: PetProfile | null;
  records: PetWeightRecord[];
  privacyMode: boolean;
  weightUnit?: WeightUnit;
  defaultPeriod?: ChartPeriod;
  onClose: () => void;
  onWeighPet: (petId: string) => void;
  onEditPet: (pet: PetProfile) => void;
  onDeleteMeasurement: (recordId: string) => void;
}

const PERIOD_OPTIONS: Array<{ key: TrendPeriodKey; label: string; titleLabel: string }> = [
  { key: '7d', label: '7d', titleLabel: '7 dias' },
  { key: '30d', label: '30d', titleLabel: '30 dias' },
  { key: '90d', label: '3 meses', titleLabel: '3 meses' },
  { key: '1y', label: '1 ano', titleLabel: '1 ano' },
  { key: 'all', label: 'Tudo', titleLabel: 'Tudo' },
  { key: 'custom', label: 'Data', titleLabel: 'Período personalizado' }
];

export const PetDetailModal: React.FC<PetDetailModalProps> = ({
  isOpen,
  pet,
  records,
  privacyMode,
  weightUnit = 'kg',
  defaultPeriod = '90d',
  onClose,
  onWeighPet,
  onEditPet,
  onDeleteMeasurement
}) => {
  const [period, setPeriod] = useState<TrendPeriodKey>(defaultPeriod);
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPeriod(defaultPeriod);
      setCustomStartDate('');
      setCustomEndDate('');
      setSelectedIndex(null);
    }
  }, [isOpen, defaultPeriod, pet?.id]);

  useEscapeKey(isOpen, onClose);

  const petRecords = useMemo(() => {
    if (!pet) return [];
    return records.filter((r) => r.petId === pet.id);
  }, [records, pet]);

  const customRange = useMemo(
    () => ({
      startDate: customStartDate || undefined,
      endDate: customEndDate || undefined
    }),
    [customStartDate, customEndDate]
  );

  const filteredRecords = useMemo(
    () => filterPetRecordsByPeriod(petRecords, period, new Date(), customRange),
    [petRecords, period, customRange]
  );

  const points = useMemo(
    () => buildPetTrendSeries(petRecords, period, new Date(), weightUnit, customRange),
    [petRecords, period, weightUnit, customRange]
  );

  const summary = useMemo(() => computePetTrendSummary(points), [points]);

  const targetConverted = useMemo(() => {
    if (!pet?.targetWeightKg) return null;
    return Number(convertWeightFromKg(pet.targetWeightKg, weightUnit).toFixed(1));
  }, [pet?.targetWeightKg, weightUnit]);

  const chart = useMemo(
    () =>
      buildPetChartGeometry(
        points.map((pt) => pt.value),
        targetConverted,
        520,
        210,
        24
      ),
    [points, targetConverted]
  );

  const miniSparkline = useMemo(
    () =>
      buildSparklineGeometry(
        points.map((pt) => pt.value),
        240,
        44,
        4
      ),
    [points]
  );

  if (!isOpen || !pet) return null;

  const activeIdx =
    selectedIndex !== null && selectedIndex < points.length
      ? selectedIndex
      : points.length > 0
        ? points.length - 1
        : null;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  const formatConvertedWeight = (val: number | null, signed = false): string => {
    if (val === null) return '--';
    if (privacyMode) return `***.** ${weightUnit}`;
    const sign = signed && val > 0 ? '+' : '';
    const formatted = val.toFixed(1).replace('.', ',');
    return `${sign}${formatted} ${weightUnit}`;
  };

  const speciesLabel = PET_SPECIES_LABELS[pet.species] ?? 'Pet';
  const subtitleParts = [
    speciesLabel,
    pet.breed,
    pet.targetWeightKg !== undefined
      ? `Meta ${formatWeightPtBr(pet.targetWeightKg, weightUnit, {
          decimals: 1,
          privacyMode
        })}`
      : null
  ].filter(Boolean);

  const targetLabel =
    pet.targetWeightKg !== undefined
      ? `Meta ${formatWeightPtBr(pet.targetWeightKg, weightUnit, {
          decimals: 1,
          privacyMode
        })}`
      : null;

  const targetDiff =
    summary.latestValue !== null && targetConverted !== null
      ? Number((summary.latestValue - targetConverted).toFixed(1))
      : null;

  const deltaColorClass =
    summary.deltaValue === null
      ? 'text-text-primary'
      : summary.deltaValue <= 0
        ? 'text-success'
        : 'text-warning';

  const periodHeading = getPetPeriodHeading(period);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detalhe do pet ${pet.name}`}
      data-testid="pet-detail-modal"
      className="fixed inset-0 z-50 bg-scrim/50 dark:bg-scrim/65 flex items-end sm:items-center justify-center safe-area-sheet-backdrop"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg lg:max-w-[920px] bg-surface glass-surface border border-border rounded-t-3xl sm:rounded-3xl max-h-[min(90dvh,100%)] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header fixo */}
        <div
          data-testid="pet-detail-modal-header"
          className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border shrink-0"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-warning-tint text-warning flex items-center justify-center shrink-0">
              <PawPrint className="w-5 h-5" strokeWidth={2} />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-text-primary truncate">
                {pet.name}
              </h2>
              <p className="text-xs text-text-muted truncate">
                {subtitleParts.join(' · ')}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={`Fechar detalhe de ${pet.name}`}
            data-testid="pet-detail-close-btn"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full sm:rounded-xl bg-bg-app hover:bg-border/40 text-text-secondary border border-border transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Corpo com scroll */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          <div className="lg:grid lg:grid-cols-12 lg:gap-6 items-start space-y-4 lg:space-y-0">
            {/* Coluna esquerda: Filtros + Gráfico + KPIs */}
            <div className="lg:col-span-7 space-y-4">
              {/* Filtros de período + leitura ativa mobile */}
              <div className="space-y-2.5">
                <div
                  role="group"
                  aria-label="Filtrar gráfico do pet por período"
                  className="flex flex-col gap-2 lg:flex-row lg:items-center lg:flex-wrap lg:gap-1.5"
                >
                  <div className="flex items-center gap-1.5 flex-wrap lg:contents">
                    {PERIOD_OPTIONS.filter((opt) => opt.key !== 'custom').map((opt) => {
                      const isActive = period === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          aria-pressed={isActive}
                          data-testid={`pet-period-${opt.key}`}
                          onClick={() => {
                            setPeriod(opt.key);
                            setSelectedIndex(null);
                          }}
                          className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                            isActive
                              ? 'bg-brand-tint border-brand text-brand dark:text-text-primary'
                              : 'bg-bg-app border-border text-text-secondary hover:text-text-primary'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2 w-full lg:w-auto">
                    <button
                      type="button"
                      aria-pressed={period === 'custom'}
                      data-testid="pet-period-custom"
                      onClick={() => {
                        setPeriod('custom');
                        setSelectedIndex(null);
                      }}
                      className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        period === 'custom'
                          ? 'bg-brand-tint border-brand text-brand dark:text-text-primary'
                          : 'bg-bg-app border-border text-text-secondary hover:text-text-primary'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                      Data
                    </button>

                    {activePoint && (
                      <div
                        data-testid="pet-detail-active-point"
                        className="lg:hidden text-right"
                      >
                        <span className="text-xs text-text-muted mr-1.5">
                          {activePoint.shortDate}:
                        </span>
                        <span className="text-sm font-extrabold tabular-nums text-text-primary">
                          {formatConvertedWeight(activePoint.value)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {period === 'custom' && (
                  <div
                    data-testid="pet-detail-custom-date-range"
                    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3 bg-bg-app border border-border rounded-2xl"
                  >
                    <label className="space-y-1">
                      <span className="text-xs font-semibold text-text-muted">
                        Data inicial
                      </span>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => {
                          setCustomStartDate(e.target.value);
                          setSelectedIndex(null);
                        }}
                        aria-label="Data inicial do gráfico do pet"
                        className="w-full min-h-[44px] px-3 rounded-xl bg-surface border border-border text-sm text-text-primary [color-scheme:light] dark:[color-scheme:dark]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-xs font-semibold text-text-muted">
                        Data final
                      </span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => {
                          setCustomEndDate(e.target.value);
                          setSelectedIndex(null);
                        }}
                        aria-label="Data final do gráfico do pet"
                        className="w-full min-h-[44px] px-3 rounded-xl bg-surface border border-border text-sm text-text-primary [color-scheme:light] dark:[color-scheme:dark]"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Card do gráfico */}
              <div
                data-testid="pet-detail-chart-card"
                className="p-4 bg-bg-app border border-border rounded-2xl space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <p className="text-text-muted font-medium truncate">
                    Curva de peso · {points.length}{' '}
                    {points.length === 1 ? 'pesagem' : 'pesagens'}
                    {activePoint && (
                      <span className="hidden lg:inline">
                        {' '}
                        · {activePoint.shortDate}:{' '}
                        <strong className="text-text-primary tabular-nums">
                          {formatConvertedWeight(activePoint.value)}
                        </strong>
                      </span>
                    )}
                  </p>
                  {targetLabel && (
                    <span className="font-semibold text-success shrink-0">
                      {targetLabel}
                    </span>
                  )}
                </div>

                {points.length >= 2 ? (
                  <>
                    <svg
                      viewBox="0 0 520 210"
                      className="w-full h-48 sm:h-52 overflow-visible text-border"
                      aria-label={`Gráfico de tendência de peso de ${pet.name}`}
                    >
                      <defs>
                        <linearGradient
                          id="petTrendFill"
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor="var(--color-brand)"
                            stopOpacity="0.32"
                          />
                          <stop
                            offset="100%"
                            stopColor="var(--color-brand)"
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>

                      {[0.25, 0.5, 0.75].map((ratio) => {
                        const y = 24 + ratio * (210 - 48);
                        return (
                          <line
                            key={ratio}
                            x1={24}
                            y1={y}
                            x2={520 - 24}
                            y2={y}
                            stroke="currentColor"
                            strokeDasharray="4 4"
                            strokeWidth="1"
                          />
                        );
                      })}

                      {chart.targetY !== null && (
                        <line
                          data-testid="pet-chart-target-line"
                          x1={24}
                          y1={chart.targetY}
                          x2={520 - 24}
                          y2={chart.targetY}
                          stroke="var(--color-success)"
                          strokeDasharray="5 5"
                          strokeWidth="1.5"
                        />
                      )}

                      {chart.areaPath && (
                        <path d={chart.areaPath} fill="url(#petTrendFill)" />
                      )}
                      {chart.linePath && (
                        <path
                          d={chart.linePath}
                          fill="none"
                          stroke="var(--color-brand)"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {chart.points.map((pt, idx) => {
                        const isSelected = idx === activeIdx;
                        return (
                          <g
                            key={points[idx].id}
                            role="button"
                            tabIndex={0}
                            aria-label={`${points[idx].shortDate}: ${formatConvertedWeight(points[idx].value)}`}
                            data-testid={`pet-chart-point-${idx}`}
                            className="cursor-pointer focus:outline-none"
                            onClick={() => setSelectedIndex(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedIndex(idx);
                              }
                            }}
                          >
                            <circle cx={pt.x} cy={pt.y} r={12} fill="transparent" />
                            <circle
                              cx={pt.x}
                              cy={pt.y}
                              r={isSelected ? 5.5 : 3.5}
                              fill={
                                isSelected
                                  ? 'var(--color-surface)'
                                  : 'var(--color-brand)'
                              }
                              stroke="var(--color-brand)"
                              strokeWidth={isSelected ? 2.5 : 1.5}
                            />
                          </g>
                        );
                      })}
                    </svg>

                    <div className="flex items-center justify-between text-[11px] tabular-nums text-text-muted px-2 pt-0.5">
                      <span>{points[0]?.shortDate}</span>
                      {points.length > 2 && (
                        <span>
                          {points[Math.floor(points.length / 2)]?.shortDate}
                        </span>
                      )}
                      <span>{points[points.length - 1]?.shortDate}</span>
                    </div>
                  </>
                ) : (
                  <div
                    data-testid="pet-detail-chart-empty"
                    className="p-6 text-center bg-surface border border-dashed border-border rounded-xl space-y-1.5"
                  >
                    <p className="text-sm font-bold text-text-primary">
                      Dados insuficientes para o gráfico
                    </p>
                    <p className="text-xs text-text-muted max-w-xs mx-auto">
                      Registre pelo menos 2 pesagens para visualizar a curva de
                      tendência.
                    </p>
                  </div>
                )}
              </div>

              {/* Grid de 4 KPIs */}
              <div
                data-testid="pet-detail-summary-grid"
                className="grid grid-cols-2 sm:grid-cols-4 gap-2.5"
              >
                <div className="p-3 rounded-2xl bg-surface glass-surface border border-border">
                  <p className="text-xs text-text-muted">Atual</p>
                  <p className="text-sm font-bold text-text-primary tabular-nums mt-0.5">
                    {formatConvertedWeight(summary.latestValue)}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-surface glass-surface border border-border">
                  <p className="text-xs text-text-muted">Variação</p>
                  <p className={`text-sm font-bold tabular-nums mt-0.5 ${deltaColorClass}`}>
                    {formatConvertedWeight(summary.deltaValue, true)}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-surface glass-surface border border-border">
                  <p className="text-xs text-text-muted">Mínimo</p>
                  <p className="text-sm font-bold text-text-primary tabular-nums mt-0.5">
                    {formatConvertedWeight(summary.minValue)}
                  </p>
                </div>
                <div className="p-3 rounded-2xl bg-surface glass-surface border border-border">
                  <p className="text-xs text-text-muted">Máximo</p>
                  <p className="text-sm font-bold text-text-primary tabular-nums mt-0.5">
                    {formatConvertedWeight(summary.maxValue)}
                  </p>
                </div>
              </div>
            </div>

            {/* Coluna direita: Mini-card de tendência (Desktop) + Histórico de pesagens */}
            <div className="lg:col-span-5 space-y-4">
              {/* Mini-card de tendência no padrão da Home humana (visível no desktop) */}
              <div
                data-testid="pet-detail-mini-trend"
                className="hidden lg:block p-4 bg-bg-app border border-border rounded-2xl space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-text-primary">
                      {periodHeading}
                    </p>
                    <p className="text-xl font-bold text-text-primary tabular-nums mt-0.5">
                      {formatConvertedWeight(summary.latestValue)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className={`text-sm font-bold tabular-nums ${deltaColorClass}`}>
                      {formatConvertedWeight(summary.deltaValue, true)}
                    </p>
                    {targetLabel && (
                      <p className="text-xs text-text-muted mt-0.5">
                        {targetLabel}
                        {targetDiff !== null && !privacyMode
                          ? ` · ${formatConvertedWeight(targetDiff, true)}`
                          : ''}
                      </p>
                    )}
                  </div>
                </div>

                {points.length >= 2 && (
                  <svg
                    viewBox="0 0 240 44"
                    className="w-full h-11 overflow-visible"
                    aria-hidden="true"
                  >
                    {miniSparkline.areaPath && (
                      <path
                        d={miniSparkline.areaPath}
                        fill="var(--color-brand-tint)"
                      />
                    )}
                    {miniSparkline.linePath && (
                      <path
                        d={miniSparkline.linePath}
                        fill="none"
                        stroke="var(--color-brand)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                  </svg>
                )}
              </div>

              {/* Histórico de pesagens */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-text-primary">
                    Histórico de pesagens
                  </h3>
                  <span className="text-xs text-text-muted">
                    {filteredRecords.length}{' '}
                    {filteredRecords.length === 1 ? 'registro' : 'registros'}
                  </span>
                </div>

                {filteredRecords.length === 0 ? (
                  <div
                    data-testid="pet-detail-history-empty"
                    className="p-4 rounded-2xl bg-bg-app border border-border text-center text-xs text-text-muted"
                  >
                    Nenhuma pesagem registrada neste período.
                  </div>
                ) : (
                  <div
                    data-testid="pet-detail-history-list"
                    className="rounded-2xl bg-bg-app/60 sm:bg-surface border border-border divide-y divide-border overflow-hidden"
                  >
                    {filteredRecords.map((rec) => {
                      const isBle = rec.source === 'ble';
                      const detailSubtitle = isBle
                        ? [
                            formatPetRecordDateTime(rec.timestamp),
                            rec.combinedWeightKg > 0
                              ? `Colo ${formatWeightPtBr(
                                  rec.combinedWeightKg,
                                  weightUnit,
                                  { decimals: 1, privacyMode }
                                )}`
                              : null,
                            rec.ownerWeightKg > 0
                              ? `Você ${formatWeightPtBr(
                                  rec.ownerWeightKg,
                                  weightUnit,
                                  { decimals: 1, privacyMode }
                                )}`
                              : null
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : `${formatPetRecordDateTime(rec.timestamp)} · Lançamento manual`;

                      return (
                        <div
                          key={rec.id}
                          data-testid={`pet-history-item-${rec.id}`}
                          className="px-3.5 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-bold text-text-primary tabular-nums">
                                {formatWeightPtBr(rec.petWeightKg, weightUnit, {
                                  decimals: 1,
                                  privacyMode
                                })}
                              </span>
                              <span
                                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                  isBle
                                    ? 'bg-brand-tint text-brand dark:text-text-primary'
                                    : 'bg-warning-tint text-warning'
                                }`}
                              >
                                {isBle ? 'BLE' : 'Manual'}
                              </span>
                            </div>
                            <p className="text-xs text-text-muted truncate">
                              {detailSubtitle}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => onDeleteMeasurement(rec.id)}
                            data-testid={`pet-record-delete-${rec.id}`}
                            aria-label={`Excluir pesagem de ${formatWeightPtBr(
                              rec.petWeightKg,
                              weightUnit,
                              { decimals: 1, privacyMode }
                            )}`}
                            title="Excluir pesagem"
                            className="min-w-[44px] min-h-[44px] rounded-xl bg-danger-tint text-danger hover:opacity-90 flex items-center justify-center shrink-0 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={2} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer fixo */}
        <div
          data-testid="pet-detail-modal-footer"
          className="px-5 py-3.5 pb-[calc(0.875rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))] border-t border-border bg-surface flex items-center gap-2.5 lg:justify-end shrink-0"
        >
          <button
            type="button"
            data-testid="pet-detail-edit-btn"
            onClick={() => {
              onClose();
              onEditPet(pet);
            }}
            className="flex-1 lg:flex-none min-h-[44px] px-4 rounded-xl bg-bg-app border border-border text-text-primary text-sm font-semibold hover:bg-border/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Editar / Lembrete
          </button>
          <button
            type="button"
            data-testid="pet-detail-weigh-btn"
            onClick={() => {
              onClose();
              onWeighPet(pet.id);
            }}
            className="flex-1 lg:flex-none min-h-[44px] px-5 rounded-xl bg-brand text-on-brand text-sm font-semibold hover:opacity-95 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            Pesar {pet.name}
          </button>
        </div>
      </div>
    </div>
  );
};
